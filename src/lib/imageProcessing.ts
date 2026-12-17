import type { FigureItem, PanelAdjustments } from '../types'
import { createCanvas, ctx2d } from './canvas'
import { SCIENTIFIC_LUTS } from './colormaps'
import { clamp } from './geometry'

/**
 * 精准检测 SEM / TEM 电镜图底部的纯黑仪器信息栏高度（拒绝暗场荧光图误报）。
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

  if (avgAboveBlack > 0.45 || avgAboveLuma < 18 || avgAboveColored > 0.25) return 0
  return stripRows
}

export function hasActiveAdjustments(adj?: PanelAdjustments): boolean {
  if (!adj) return false
  return (
    adj.minVal !== 0 ||
    adj.maxVal !== 255 ||
    Math.abs(adj.gamma - 1) > 0.005 ||
    adj.invert ||
    adj.rotation !== 0 ||
    adj.cropBottomPx > 0 ||
    adj.channelMode !== 'rgb' ||
    adj.lut !== 'none'
  )
}

export interface HistogramStats {
  /** 256 级亮度分布（归一化 0..1） */
  bins: Float32Array
  /** 当前处理后像素等于 0（欠曝截断）占比（0..1） */
  underClippedRatio: number
  /** 当前处理后像素等于 255（过曝饱和截断）占比（0..1） */
  overClippedRatio: number
  /** ImageJ 推荐 0.1%–99.9% 无损自动线性拉伸建议 [min, max] */
  autoMin: number
  autoMax: number
}

/** 计算原图（经黑条裁切与通道提取后）的 256 级直方图，以及当前线性窗应用后的过曝/欠曝截断率 */
export function computePanelHistogram(
  figure: FigureItem,
  adj: PanelAdjustments,
): HistogramStats {
  const cropBottom = clamp(Math.round(adj.cropBottomPx), 0, Math.max(0, figure.height - 20))
  const srcH = Math.max(1, figure.height - cropBottom)
  const sw = Math.min(180, figure.width)
  const sh = Math.max(1, Math.round((srcH / Math.max(1, figure.width)) * sw))

  const tmp = createCanvas(sw, sh)
  const ctx = ctx2d(tmp)
  ctx.drawImage(figure.canvas, 0, 0, figure.width, srcH, 0, 0, sw, sh)
  const data = ctx.getImageData(0, 0, sw, sh).data

  const counts = new Uint32Array(256)
  const total = sw * sh
  let under = 0
  let over = 0
  const minV = clamp(adj.minVal, 0, 254)
  const maxV = clamp(adj.maxVal, minV + 1, 255)
  const span = Math.max(1, maxV - minV)
  const invGamma = 1 / Math.max(0.2, adj.gamma)
  const useGamma = Math.abs(adj.gamma - 1) > 0.005

  const ramp = new Uint8Array(256)
  for (let i = 0; i < 256; i++) {
    let t = (i - minV) / span
    if (t <= 0) t = 0
    else if (t >= 1) t = 1
    else if (useGamma) t = Math.pow(t, invGamma)
    let mapped = Math.round(t * 255)
    if (adj.invert) mapped = 255 - mapped
    ramp[i] = mapped
  }

  for (let i = 0; i < total; i++) {
    const o = i * 4
    const r = data[o]
    const g = data[o + 1]
    const b = data[o + 2]
    let v: number
    let outLevel: number
    if (adj.channelMode === 'red') {
      v = r
      outLevel = ramp[r]
    } else if (adj.channelMode === 'green') {
      v = g
      outLevel = ramp[g]
    } else if (adj.channelMode === 'blue') {
      v = b
      outLevel = ramp[b]
    } else {
      v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
      // RGB 全彩通道按任意通道最高输出评估饱和截断（与 HiLo 红蓝诊断保持严格一致，不漏报纯红/纯绿荧光过曝）
      outLevel = Math.max(ramp[r], ramp[g], ramp[b])
    }
    counts[v]++

    if (outLevel <= 2) under++
    if (outLevel >= 253) over++
  }

  let maxBin = 1
  for (let i = 0; i < 256; i++) {
    if (counts[i] > maxBin) maxBin = counts[i]
  }
  const bins = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    // 轻微 log 压缩放，防止暗场背景 0 值把其余直方图压成一条线
    bins[i] = Math.log1p(counts[i]) / Math.log1p(maxBin)
  }

  // 计算 0.2% 和 99.8% 分位点供一键 Auto-Stretch（严格约束在 0..255 内）
  const lowTarget = total * 0.002
  const highTarget = total * 0.998
  let acc = 0
  let autoMin = 0
  let autoMax = 255
  let foundLow = false
  for (let i = 0; i < 256; i++) {
    acc += counts[i]
    if (!foundLow && acc >= lowTarget) {
      autoMin = i
      foundLow = true
    }
    if (acc >= highTarget) {
      autoMax = Math.min(255, Math.max(autoMin + 8, i))
      break
    }
  }
  autoMin = Math.min(autoMin, Math.max(0, autoMax - 8))

  return {
    bins,
    underClippedRatio: under / Math.max(1, total),
    overClippedRatio: over / Math.max(1, total),
    autoMin,
    autoMax,
  }
}

const processedCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>()

function adjustmentKey(adj: PanelAdjustments): string {
  return `${adj.minVal}|${adj.maxVal}|${adj.gamma.toFixed(2)}|${adj.invert ? 1 : 0}|${adj.rotation}|${Math.round(adj.cropBottomPx)}|${adj.channelMode}|${adj.lut}`
}

/**
 * QUAREP-LiMi 非破坏性离屏渲染引擎：
 * 按严格顺序执行：底部黑条无损裁切 -> 正交旋转 -> 通道提取 -> Min/Max 线性窗 -> 反色 -> 科学色表 LUT。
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
    adj.minVal !== 0 ||
    adj.maxVal !== 255 ||
    Math.abs(adj.gamma - 1) > 0.005 ||
    adj.invert ||
    adj.channelMode !== 'rgb' ||
    adj.lut !== 'none'

  if (needsPixelOp) {
    const img = ctx.getImageData(0, 0, outW, outH)
    const d = img.data
    const minV = clamp(adj.minVal, 0, 254)
    const maxV = clamp(adj.maxVal, minV + 1, 255)
    const span = maxV - minV
    const invGamma = 1 / Math.max(0.2, adj.gamma)
    const useGamma = Math.abs(adj.gamma - 1) > 0.005

    // 预构建 256 级线性/Gamma 映射表，极速 O(1) 查表
    const ramp = new Uint8Array(256)
    for (let i = 0; i < 256; i++) {
      let t = (i - minV) / span
      if (t <= 0) t = 0
      else if (t >= 1) t = 1
      else if (useGamma) t = Math.pow(t, invGamma)
      let v = Math.round(t * 255)
      if (adj.invert) v = 255 - v
      ramp[i] = v
    }

    const lutDef = SCIENTIFIC_LUTS[adj.lut]
    const lutTable = lutDef?.table
    const isMagentaCyan = adj.lut === 'magenta-cyan'
    const ch = adj.channelMode

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i]
      let g = d[i + 1]
      let b = d[i + 2]

      if (ch === 'red') {
        const v = ramp[r]
        if (lutTable) {
          r = lutTable[v * 3]
          g = lutTable[v * 3 + 1]
          b = lutTable[v * 3 + 2]
        } else {
          r = v
          g = v
          b = v
        }
      } else if (ch === 'green') {
        const v = ramp[g]
        if (lutTable) {
          r = lutTable[v * 3]
          g = lutTable[v * 3 + 1]
          b = lutTable[v * 3 + 2]
        } else {
          r = v
          g = v
          b = v
        }
      } else if (ch === 'blue') {
        const v = ramp[b]
        if (lutTable) {
          r = lutTable[v * 3]
          g = lutTable[v * 3 + 1]
          b = lutTable[v * 3 + 2]
        } else {
          r = v
          g = v
          b = v
        }
      } else {
        // RGB 全彩通道
        r = ramp[r]
        g = ramp[g]
        b = ramp[b]

        if (isMagentaCyan) {
          const maxC = Math.max(r, g, b)
          const minC = Math.min(r, g, b)
          const sat = maxC > 0 ? (maxC - minC) / maxC : 0
          if (sat > 0.14) {
            const redSig = Math.max(0, r - b * 0.35)
            const greenSig = Math.max(0, g - b * 0.25)
            r = clamp(Math.round(redSig * 1.05 + b * 0.25), 0, 255)
            g = clamp(Math.round(greenSig * 1.02 + b * 0.25), 0, 255)
            b = clamp(Math.round(redSig * 0.92 + greenSig * 0.65 + b * 0.5), 0, 255)
          }
        } else if (lutTable) {
          const luma = Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b))
          r = lutTable[luma * 3]
          g = lutTable[luma * 3 + 1]
          b = lutTable[luma * 3 + 2]
        }
      }

      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
    }

    ctx.putImageData(img, 0, 0)
  }

  map.set(key, out)
  return out
}
