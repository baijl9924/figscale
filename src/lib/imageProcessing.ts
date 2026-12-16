import type { FigureItem, PanelAdjustments } from '../types'
import { createCanvas, ctx2d } from './canvas'
import { clamp } from './geometry'

/**
 * 精准检测 SEM / TEM 电镜图底部的纯黑仪器信息栏高度：
 * - 底部边界必须为高纯度黑底（无荧光彩色像素），排除暗场荧光图误报；
 * - 允许信息栏内部出现文字与自带标尺（要求每行纯黑占比 >= 45% 且无彩度像素）；
 * - 校验黑栏上方 16 行必须存在真实亮场/灰场图像过渡（非全黑背景），彻底杜绝荧光图误报。
 */
export function detectInstrumentStrip(canvas: HTMLCanvasElement): number {
  const w = canvas.width
  const h = canvas.height
  if (w < 64 || h < 120) return 0
  const maxScan = Math.floor(h * 0.2)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 0

  const img = ctx.getImageData(0, h - maxScan, w, maxScan).data
  const stepX = Math.max(1, Math.floor(w / 200))

  const rowStats = (localY: number) => {
    let pureBlack = 0
    let colored = 0
    let lumaSum = 0
    let total = 0
    for (let x = 0; x < w; x += stepX) {
      const idx = (localY * w + x) * 4
      const r = img[idx]
      const g = img[idx + 1]
      const b = img[idx + 2]
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const chroma = Math.max(r, g, b) - Math.min(r, g, b)
      if (r <= 10 && g <= 10 && b <= 10) pureBlack++
      if (chroma >= 18) colored++
      lumaSum += luma
      total++
    }
    return {
      blackRatio: total > 0 ? pureBlack / total : 0,
      coloredRatio: total > 0 ? colored / total : 0,
      meanLuma: total > 0 ? lumaSum / total : 0,
    }
  }

  // 底边 3 行必须几乎纯黑且无荧光彩色
  for (let offset = 0; offset < 3; offset++) {
    const s = rowStats(maxScan - 1 - offset)
    if (s.blackRatio < 0.85 || s.coloredRatio > 0.02) return 0
  }

  let stripRows = 0
  let nonBlackStreak = 0
  for (let offset = 0; offset < maxScan; offset++) {
    const s = rowStats(maxScan - 1 - offset)
    const isBarRow = s.blackRatio >= 0.42 && s.coloredRatio < 0.03
    if (isBarRow) {
      stripRows = offset + 1
      nonBlackStreak = 0
    } else {
      nonBlackStreak++
      if (nonBlackStreak >= 3) break
    }
  }

  if (stripRows < 24 || stripRows >= maxScan - 12) return 0

  // 校验黑条正上方 12 行存在真实非纯黑显微图（拒绝全黑底暗场荧光显微图）
  const checkStart = Math.max(0, maxScan - stripRows - 14)
  const checkEnd = Math.max(checkStart + 1, maxScan - stripRows - 2)
  let aboveBlackSum = 0
  let aboveLumaSum = 0
  let aboveColoredSum = 0
  let rowsChecked = 0
  for (let y = checkStart; y < checkEnd; y++) {
    const s = rowStats(y)
    aboveBlackSum += s.blackRatio
    aboveLumaSum += s.meanLuma
    aboveColoredSum += s.coloredRatio
    rowsChecked++
  }
  const avgAboveBlack = aboveBlackSum / rowsChecked
  const avgAboveLuma = aboveLumaSum / rowsChecked
  const avgAboveColored = aboveColoredSum / rowsChecked

  // 若上方本身就是大面积纯黑暗场（如荧光显微），判定并非仪器黑栏
  if (avgAboveBlack > 0.45 || avgAboveLuma < 18 || avgAboveColored > 0.25) return 0

  return stripRows
}

/** 判断是否存在需要离屏重绘的非默认线性调节 */
export function hasActiveAdjustments(adj?: PanelAdjustments): boolean {
  if (!adj) return false
  return (
    adj.brightness !== 100 ||
    adj.contrast !== 100 ||
    adj.invert ||
    adj.rotation !== 0 ||
    adj.cropBottomPx > 0 ||
    adj.cvdRemap !== 'none'
  )
}

const processedCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>()

function adjustmentKey(adj: PanelAdjustments): string {
  return `${adj.brightness}|${adj.contrast}|${adj.invert ? 1 : 0}|${adj.rotation}|${Math.round(adj.cropBottomPx)}|${adj.cvdRemap}`
}

/**
 * 获取应用了非破坏性线性调节后的离屏画布（按参数哈希 WeakMap 缓存）。
 */
export function getProcessedCanvas(
  figure: FigureItem,
  adj?: PanelAdjustments,
): HTMLCanvasElement {
  if (!adj || !hasActiveAdjustments(adj)) return figure.canvas

  const key = adjustmentKey(adj)
  let map = processedCache.get(figure.canvas)
  if (!map) {
    map = new Map<string, HTMLCanvasElement>()
    processedCache.set(figure.canvas, map)
  }
  const hit = map.get(key)
  if (hit) return hit

  if (map.size > 6) {
    const firstKey = map.keys().next().value
    if (firstKey !== undefined) map.delete(firstKey)
  }

  const cropBottom = clamp(Math.round(adj.cropBottomPx), 0, Math.max(0, figure.height - 20))
  const srcW = figure.width
  const srcH = Math.max(1, figure.height - cropBottom)
  const swap = adj.rotation === 90 || adj.rotation === 270
  const outW = swap ? srcH : srcW
  const outH = swap ? srcW : srcH

  const out = createCanvas(outW, outH)
  const ctx = ctx2d(out)

  ctx.save()
  if (adj.rotation === 90) {
    ctx.translate(outW, 0)
    ctx.rotate(Math.PI / 2)
  } else if (adj.rotation === 180) {
    ctx.translate(outW, outH)
    ctx.rotate(Math.PI)
  } else if (adj.rotation === 270) {
    ctx.translate(0, outH)
    ctx.rotate(-Math.PI / 2)
  }
  ctx.drawImage(figure.canvas, 0, 0, srcW, srcH, 0, 0, srcW, srcH)
  ctx.restore()

  const needsPixelOp =
    adj.brightness !== 100 || adj.contrast !== 100 || adj.invert || adj.cvdRemap !== 'none'

  if (needsPixelOp) {
    const img = ctx.getImageData(0, 0, outW, outH)
    const d = img.data
    const bFactor = adj.brightness / 100
    const cFactor = adj.contrast / 100
    const invert = adj.invert
    const remap = adj.cvdRemap === 'magenta-cyan'

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i]
      let g = d[i + 1]
      let b = d[i + 2]

      if (remap) {
        const maxC = Math.max(r, g, b)
        const minC = Math.min(r, g, b)
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0
        if (sat > 0.14) {
          const redSig = Math.max(0, r - b * 0.35)
          const greenSig = Math.max(0, g - b * 0.25)
          const nr = clamp(redSig * 1.05 + b * 0.25, 0, 255)
          const ng = clamp(greenSig * 1.02 + b * 0.25, 0, 255)
          const nb = clamp(redSig * 0.92 + greenSig * 0.65 + b * 0.5, 0, 255)
          r = nr
          g = ng
          b = nb
        }
      }

      if (bFactor !== 1) {
        r *= bFactor
        g *= bFactor
        b *= bFactor
      }
      if (cFactor !== 1) {
        r = (r - 128) * cFactor + 128
        g = (g - 128) * cFactor + 128
        b = (b - 128) * cFactor + 128
      }
      if (invert) {
        r = 255 - r
        g = 255 - g
        b = 255 - b
      }

      d[i] = r < 0 ? 0 : r > 255 ? 255 : r
      d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g
      d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b
    }

    ctx.putImageData(img, 0, 0)
  }

  map.set(key, out)
  return out
}
