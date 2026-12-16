import { detectInstrumentStrip } from './imageProcessing'

export interface DetectedScaleBarSegment {
  /** 像素起点/终点（原图坐标） */
  x1: number
  y: number
  x2: number
  pxLength: number
  confidence: 'high' | 'medium'
}

/**
 * 自动视觉吸附 SEM / 显微图自带的水平白色标尺线段（参考 2025/2026 SEM Scale-Bar Metrology 方法）：
 * 在检测到的底部黑色仪器栏（或图像底部 22% 区域）内扫描长宽比 > 8 的连续纯白水平实线段，
 * 自动给出精确到像素的旧标尺起止点与长度，省去纯手工对齐。
 */
export function detectBakedScaleBar(canvas: HTMLCanvasElement): DetectedScaleBarSegment | null {
  const w = canvas.width
  const h = canvas.height
  if (w < 120 || h < 120) return null

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null

  const stripH = detectInstrumentStrip(canvas)
  const scanTop = stripH > 0 ? Math.max(0, h - stripH) : Math.floor(h * 0.78)
  const scanH = h - scanTop
  if (scanH < 12) return null

  const data = ctx.getImageData(0, scanTop, w, scanH).data

  interface Run {
    y: number
    x1: number
    x2: number
    len: number
  }

  const minBarLen = Math.max(28, Math.round(w * 0.035))
  const maxBarLen = Math.round(w * 0.42)
  const runsByRow: Run[][] = []

  for (let ly = 0; ly < scanH; ly++) {
    const rowRuns: Run[] = []
    let runStart = -1
    for (let x = 0; x < w; x++) {
      const idx = (ly * w + x) * 4
      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]
      const isBrightWhite = r > 225 && g > 225 && b > 225
      if (isBrightWhite) {
        if (runStart < 0) runStart = x
      } else if (runStart >= 0) {
        const len = x - runStart
        if (len >= minBarLen && len <= maxBarLen) {
          rowRuns.push({ y: scanTop + ly, x1: runStart, x2: x, len })
        }
        runStart = -1
      }
    }
    if (runStart >= 0) {
      const len = w - runStart
      if (len >= minBarLen && len <= maxBarLen) {
        rowRuns.push({ y: scanTop + ly, x1: runStart, x2: w, len })
      }
    }
    runsByRow.push(rowRuns)
  }

  // 把相邻行上 x1/x2 基本对齐（±3px）的白色水平线段聚类为实心矩形标尺
  let best: { x1: number; x2: number; ySum: number; count: number; score: number } | null = null

  for (let ly = 0; ly < scanH; ly++) {
    for (const run of runsByRow[ly]) {
      let count = 1
      let ySum = run.y
      let minX1 = run.x1
      let maxX2 = run.x2
      for (let ny = ly + 1; ny < Math.min(scanH, ly + 16); ny++) {
        const match = runsByRow[ny].find(
          (r) => Math.abs(r.x1 - run.x1) <= 3 && Math.abs(r.x2 - run.x2) <= 3,
        )
        if (match) {
          count++
          ySum += match.y
          minX1 = Math.min(minX1, match.x1)
          maxX2 = Math.max(maxX2, match.x2)
        } else {
          break
        }
      }
      const len = maxX2 - minX1
      const aspect = len / Math.max(1, count)
      // 真实标尺：厚度 2–14px，长宽比 >= 8
      if (count >= 2 && count <= 14 && aspect >= 8) {
        // 偏向位于右下/左下经典标尺位置
        const rightBonus = minX1 > w * 0.5 ? 25 : 0
        const score = count * 10 + Math.min(len, 240) * 0.35 + rightBonus
        if (!best || score > best.score) {
          best = { x1: minX1, x2: maxX2, ySum, count, score }
        }
      }
    }
  }

  if (!best) return null
  return {
    x1: best.x1,
    y: Math.round(best.ySum / best.count),
    x2: best.x2,
    pxLength: best.x2 - best.x1,
    confidence: stripH > 0 ? 'high' : 'medium',
  }
}
