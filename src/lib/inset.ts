import type {
  FigureItem,
  FitMode,
  InsetBox,
  InsetRoi,
  MmRect,
  PanelAdjustments,
  PanelViewport,
} from '../types'
import { effectiveSourceSize, mmToPx, MM_TO_PX } from './geometry'
import { viewportRect } from './canvas'
import { getProcessedCanvas } from './imageProcessing'
import { suggestInsetBarLength } from './scalebar'

export interface InsetMapContext {
  rect: MmRect
  figure: FigureItem
  fit: FitMode
  viewport: PanelViewport
  adjustments?: PanelAdjustments
}

function drawnRect(c: InsetMapContext) {
  const src = effectiveSourceSize(c.figure, c.adjustments)
  const dw = mmToPx(c.rect.w)
  const dh = mmToPx(c.rect.h)
  return viewportRect(c.viewport, dw, dh, src.width, src.height, c.fit)
}

export function normToPaperMM(u: number, v: number, c: InsetMapContext): { x: number; y: number } {
  const r = drawnRect(c)
  return {
    x: c.rect.x + (r.x + u * r.w) / MM_TO_PX,
    y: c.rect.y + (r.y + v * r.h) / MM_TO_PX,
  }
}

export function paperMMToNorm(x: number, y: number, c: InsetMapContext): { u: number; v: number } {
  const r = drawnRect(c)
  return {
    u: ((x - c.rect.x) * MM_TO_PX - r.x) / Math.max(1e-6, r.w),
    v: ((y - c.rect.y) * MM_TO_PX - r.y) / Math.max(1e-6, r.h),
  }
}

export function roiPaperMM(c: InsetMapContext, roi: InsetRoi): MmRect {
  const tl = normToPaperMM(roi.x, roi.y, c)
  const br = normToPaperMM(roi.x + roi.w, roi.y + roi.h, c)
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y }
}

/** 放大框高度（mm）：锁定为处理后 ROI 的精确纵横比，绝不拉伸变形 */
export function insetHeightMM(
  inset: InsetBox,
  figure: FigureItem,
  adjustments?: PanelAdjustments,
): number {
  const src = effectiveSourceSize(figure, adjustments)
  const srcW = inset.roi.w * src.width
  const srcH = inset.roi.h * src.height
  if (srcW <= 0) return inset.wMM
  return inset.wMM * (srcH / srcW)
}

export function magnificationOf(insetWMM: number, roiPaperWidthMM: number): number {
  return roiPaperWidthMM > 0 ? insetWMM / roiPaperWidthMM : 1
}

export function clampRoi(roi: InsetRoi, minSize = 0.04): InsetRoi {
  const w = Math.min(1, Math.max(minSize, roi.w))
  const h = Math.min(1, Math.max(minSize, roi.h))
  const x = Math.min(1 - w, Math.max(0, roi.x))
  const y = Math.min(1 - h, Math.max(0, roi.y))
  return { x, y, w, h }
}

/** 计算放大框内自动微缩物理标尺的 (物理长度 µm, 印刷长度 mm) */
export function insetMiniScaleBar(
  inset: InsetBox,
  figure: FigureItem,
  adjustments?: PanelAdjustments,
): { lengthUM: number; barMM: number } | null {
  if (!inset.showScaleBar || !figure.umPerPx || figure.umPerPx <= 0) return null
  const src = effectiveSourceSize(figure, adjustments)
  const roiPxW = inset.roi.w * src.width
  const roiPhysUM = roiPxW * figure.umPerPx
  if (roiPhysUM <= 0) return null
  const lengthUM = suggestInsetBarLength(roiPhysUM)
  const barMM = (lengthUM / roiPhysUM) * inset.wMM
  if (barMM <= 0.8 || barMM > inset.wMM * 0.7) return null
  return { lengthUM, barMM }
}

export function drawInsetContent(
  ctx: CanvasRenderingContext2D,
  figure: FigureItem,
  roi: InsetRoi,
  bw: number,
  bh: number,
  adjustments?: PanelAdjustments,
): void {
  const srcCanvas = getProcessedCanvas(figure, adjustments)
  const sx = roi.x * srcCanvas.width
  const sy = roi.y * srcCanvas.height
  const sw = roi.w * srcCanvas.width
  const sh = roi.h * srcCanvas.height
  if (sw <= 0 || sh <= 0 || bw <= 0 || bh <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, bw, bh)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, bw, bh)
  ctx.restore()
}

export function connectorPairs(
  a: MmRect,
  b: MmRect,
): Array<[{ x: number; y: number }, { x: number; y: number }]> {
  const corners = (r: MmRect) => [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x, y: r.y + r.h },
    { x: r.x + r.w, y: r.y + r.h },
  ]
  const ca = corners(a)
  const cb = corners(b)
  const bcx = b.x + b.w / 2
  const bcy = b.y + b.h / 2
  const acx = a.x + a.w / 2
  const acy = a.y + a.h / 2

  const nearA = [...ca].sort(
    (p, q) => Math.hypot(p.x - bcx, p.y - bcy) - Math.hypot(q.x - bcx, q.y - bcy),
  )
  const nearB = [...cb].sort(
    (p, q) => Math.hypot(p.x - acx, p.y - acy) - Math.hypot(q.x - acx, q.y - acy),
  )

  const used = new Set<number>()
  const pairs: Array<[{ x: number; y: number }, { x: number; y: number }]> = []
  for (const pa of nearA.slice(0, 2)) {
    let best = 0
    let bestD = Number.POSITIVE_INFINITY
    nearB.forEach((pb, i) => {
      if (used.has(i)) return
      const d = Math.hypot(pa.x - pb.x, pa.y - pb.y)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    used.add(best)
    pairs.push([pa, nearB[best]])
  }
  return pairs
}
