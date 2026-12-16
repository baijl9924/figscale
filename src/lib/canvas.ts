import type { FitMode, PanelViewport } from '../types'

/** 创建离屏画布 */
export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

export function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法获取 Canvas 2D 上下文')
  return ctx
}

/** 生成用于图库的缩略图 data URL（全部在本地内存中完成） */
export function makeThumbnail(src: HTMLCanvasElement, maxWidth = 240): string {
  const scale = Math.min(1, maxWidth / src.width)
  const w = Math.max(1, Math.round(src.width * scale))
  const h = Math.max(1, Math.round(src.height * scale))
  const c = createCanvas(w, h)
  const ctx = ctx2d(c)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, w, h)
  return c.toDataURL('image/jpeg', 0.82)
}

/** 「适配」基线缩放：contain 取小（完整显示），cover 取大（裁切铺满） */
export function fitScale(dw: number, dh: number, sw: number, sh: number, fit: FitMode): number {
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return 1
  return fit === 'cover' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh)
}

/** 单一轴向上把归一化中心限制在可见范围内（图像小于视口时居中） */
function clampAxis(center: number, drawn: number, display: number): number {
  if (drawn <= display + 1e-6) return 0.5
  const half = display / (2 * drawn)
  return Math.min(1 - half, Math.max(half, center))
}

/** 约束视口中心，保证图像不会被拖出面板 */
export function clampViewport(
  vp: PanelViewport,
  dw: number,
  dh: number,
  sw: number,
  sh: number,
  fit: FitMode,
): PanelViewport {
  const scale = fitScale(dw, dh, sw, sh, fit) * vp.zoom
  return {
    zoom: vp.zoom,
    cx: clampAxis(vp.cx, sw * scale, dw),
    cy: clampAxis(vp.cy, sh * scale, dh),
  }
}

/** 计算视口在面板显示坐标系下的绘制位置（等比缩放，绝不拉伸） */
export function viewportRect(
  vp: PanelViewport,
  dw: number,
  dh: number,
  sw: number,
  sh: number,
  fit: FitMode,
): { x: number; y: number; w: number; h: number; scale: number } {
  const scale = fitScale(dw, dh, sw, sh, fit) * vp.zoom
  const c = clampViewport(vp, dw, dh, sw, sh, fit)
  const w = sw * scale
  const h = sh * scale
  return { x: dw / 2 - c.cx * w, y: dh / 2 - c.cy * h, w, h, scale }
}

/** 按无损视口把源图绘制进 dw × dh 的目标区域（等比，不拉伸压扁） */
export function drawViewport(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  dw: number,
  dh: number,
  fit: FitMode,
  vp: PanelViewport,
): void {
  const sw = src.width
  const sh = src.height
  if (!sw || !sh || dw <= 0 || dh <= 0) return
  const r = viewportRect(vp, dw, dh, sw, sh, fit)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, dw, dh)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, r.x, r.y, r.w, r.h)
  ctx.restore()
}

