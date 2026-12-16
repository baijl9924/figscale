import type { LabelConfig, LabelStyle, MmRect } from '../types'
import { mmToPx } from './geometry'

/** 各字体的 CSS font-family 栈（均为系统自带字体，无外部请求） */
export const LABEL_FONT_STACKS: Record<LabelConfig['font'], string> = {
  Arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
  Helvetica: 'Helvetica, Arial, sans-serif',
  'Times New Roman': '"Times New Roman", Times, serif',
}

export const LABEL_FONT_OPTIONS: Array<LabelConfig['font']> = [
  'Arial',
  'Helvetica',
  'Times New Roman',
]

/** 1 pt = 96/72 CSS 像素（96 dpi 基准），与面板尺寸无关 */
export const PT_TO_PX = 96 / 72

/** 按全局风格格式化标号 */
export function formatLabel(base: string, style: LabelStyle): string {
  if (style === 'upper') return base.toUpperCase()
  if (style === 'paren') return `(${base})`
  return base
}

/** pt 字号 → 印刷画布像素（严格按物理比例，不随面板尺寸变化） */
export function labelFontPx(sizePt: number, supersample: number): number {
  return sizePt * PT_TO_PX * supersample
}

/** 1 mm → 叠加层像素 */
export function mmToLayerPx(mm: number, supersample: number): number {
  return mmToPx(mm) * supersample
}

const BACKDROPS: Record<LabelConfig['backdrop'], string | null> = {
  none: null,
  white: 'rgba(255,255,255,0.86)',
  black: 'rgba(0,0,0,0.55)',
}

/**
 * 在印刷画布上绘制单个面板标号。
 * 位置一律以物理 mm 计算、字号一律以 pt 计算，故不随面板大小或单栏/双栏切换而改变。
 */
export function drawPanelLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  rect: MmRect,
  config: LabelConfig,
  supersample: number,
  canvasW: number,
  canvasH: number,
): void {
  const fontPx = labelFontPx(config.sizePt, supersample)
  const weight = config.bold ? '700' : '400'
  ctx.font = `${weight} ${fontPx}px ${LABEL_FONT_STACKS[config.font]}`

  const metrics = ctx.measureText(text)
  const textW = metrics.width
  const asc = metrics.actualBoundingBoxAscent || fontPx * 0.78
  const desc = metrics.actualBoundingBoxDescent || fontPx * 0.22
  const textH = asc + desc

  const pad = mmToLayerPx(0.6, supersample)
  const px = (mm: number) => mmToLayerPx(mm, supersample)

  let left: number
  let top: number
  switch (config.anchor) {
    case 'inside-tl':
      left = px(rect.x) + pad
      top = px(rect.y) + pad
      break
    case 'inside-bl':
      left = px(rect.x) + pad
      top = px(rect.y + rect.h) - pad - textH
      break
    default:
      // 左上角外：置于面板左上角之外的间隙 / 留白区
      left = px(rect.x)
      top = px(rect.y) - pad - textH
  }

  // 限制在画布内，避免标号被裁掉
  left = Math.min(Math.max(0, left), Math.max(0, px(canvasW) - textW))
  top = Math.min(Math.max(0, top), Math.max(0, px(canvasH) - textH))

  const backdrop = BACKDROPS[config.backdrop]
  if (backdrop) {
    const bx = fontPx * 0.24
    const by = fontPx * 0.14
    const rx = left - bx
    const ry = top - by
    const rw = textW + bx * 2
    const rh = textH + by * 2
    const radius = Math.min(3 * supersample, rh / 2)
    ctx.fillStyle = backdrop
    ctx.beginPath()
    ctx.moveTo(rx + radius, ry)
    ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, radius)
    ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, radius)
    ctx.arcTo(rx, ry + rh, rx, ry, radius)
    ctx.arcTo(rx, ry, rx + rw, ry, radius)
    ctx.closePath()
    ctx.fill()
  }

  ctx.fillStyle = config.color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(text, left, top + asc)
}
