import type {
  FigureItem,
  FitMode,
  InsetBox,
  InsetRoi,
  MmRect,
  PanelViewport,
} from '../types'
import { mmToPx, MM_TO_PX } from './geometry'
import { viewportRect } from './canvas'

/** 计算所需的上下文：源面板在画布上的 mm 矩形 + 其图片 + 显示参数 */
export interface InsetMapContext {
  rect: MmRect
  figure: FigureItem
  fit: FitMode
  viewport: PanelViewport
}

/** 源图实际被绘制的显示矩形（面板 CSS 像素坐标系） */
function drawnRect(c: InsetMapContext) {
  const dw = mmToPx(c.rect.w)
  const dh = mmToPx(c.rect.h)
  return viewportRect(c.viewport, dw, dh, c.figure.width, c.figure.height, c.fit)
}

/** 源图归一化坐标 (u,v) → 画布 mm 坐标 */
export function normToPaperMM(u: number, v: number, c: InsetMapContext): { x: number; y: number } {
  const r = drawnRect(c)
  return {
    x: c.rect.x + (r.x + u * r.w) / MM_TO_PX,
    y: c.rect.y + (r.y + v * r.h) / MM_TO_PX,
  }
}

/** 画布 mm 坐标 → 源图归一化坐标 (u,v) */
export function paperMMToNorm(x: number, y: number, c: InsetMapContext): { u: number; v: number } {
  const r = drawnRect(c)
  return {
    u: ((x - c.rect.x) * MM_TO_PX - r.x) / r.w,
    v: ((y - c.rect.y) * MM_TO_PX - r.y) / r.h,
  }
}

/** ROI → 画布 mm 矩形 */
export function roiPaperMM(c: InsetMapContext, roi: InsetRoi): MmRect {
  const tl = normToPaperMM(roi.x, roi.y, c)
  const br = normToPaperMM(roi.x + roi.w, roi.y + roi.h, c)
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y }
}

/** 放大框高度（mm）：锁定为 ROI 的源图比例，绝不拉伸变形 */
export function insetHeightMM(inset: InsetBox, figure: FigureItem): number {
  const srcW = inset.roi.w * figure.width
  const srcH = inset.roi.h * figure.height
  if (srcW <= 0) return inset.wMM
  return inset.wMM * (srcH / srcW)
}

/** 放大倍率：放大框物理宽 / ROI 在源面板上实际占用的物理宽（画布 mm） */
export function magnificationOf(insetWMM: number, roiPaperWidthMM: number): number {
  return roiPaperWidthMM > 0 ? insetWMM / roiPaperWidthMM : 1
}

/** 约束 ROI 在 [0,1] 内且不小于最小尺寸 */
export function clampRoi(roi: InsetRoi, minSize = 0.04): InsetRoi {
  const w = Math.min(1, Math.max(minSize, roi.w))
  const h = Math.min(1, Math.max(minSize, roi.h))
  const x = Math.min(1 - w, Math.max(0, roi.x))
  const y = Math.min(1 - h, Math.max(0, roi.y))
  return { x, y, w, h }
}

/** 把 ROI 区域按等比方式绘制进放大框（bw × bh 为图层像素空间尺寸） */
export function drawInsetContent(
  ctx: CanvasRenderingContext2D,
  figure: FigureItem,
  roi: InsetRoi,
  bw: number,
  bh: number,
): void {
  const sx = roi.x * figure.width
  const sy = roi.y * figure.height
  const sw = roi.w * figure.width
  const sh = roi.h * figure.height
  if (sw <= 0 || sh <= 0 || bw <= 0 || bh <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, bw, bh)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(figure.canvas, sx, sy, sw, sh, 0, 0, bw, bh)
  ctx.restore()
}

/** 从 a / b 两组四角中，按最近邻配对出两条连接线（QuickFigures 连线风格） */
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
