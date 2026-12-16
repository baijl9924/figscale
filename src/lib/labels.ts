import type { LabelConfig, LabelStyle, MmRect } from '../types'
import { mmToPx } from './geometry'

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

/** 1 pt = 96/72 CSS px (96 dpi 基准) */
export const PT_TO_PX = 96 / 72
/** 1 pt = 25.4 / 72 mm */
export const PT_TO_MM = 25.4 / 72

export function formatLabel(base: string, style: LabelStyle): string {
  if (style === 'upper') return base.toUpperCase()
  if (style === 'paren') return `(${base})`
  if (style === 'upper-paren') return `(${base.toUpperCase()})`
  return base
}

export function labelFontPx(sizePt: number, supersample: number): number {
  return sizePt * PT_TO_PX * supersample
}

export function mmToLayerPx(mm: number, supersample: number): number {
  return mmToPx(mm) * supersample
}

const BACKDROPS: Record<LabelConfig['backdrop'], string | null> = {
  none: null,
  white: 'rgba(255,255,255,0.88)',
  black: 'rgba(15,17,21,0.68)',
}

/** 计算标号在画布中的物理 mm 锚点位置（Canvas 与矢量 PDF 共享同一套数学） */
export function computeLabelBoxMM(
  rect: MmRect,
  config: LabelConfig,
  textWidthMM: number,
  textHeightMM: number,
  canvasW: number,
  canvasH: number,
): { xMM: number; yMM: number; wMM: number; hMM: number } {
  const padMM = 1.1
  let xMM: number
  let yMM: number
  switch (config.anchor) {
    case 'inside-tl':
      xMM = rect.x + padMM
      yMM = rect.y + padMM
      break
    case 'inside-bl':
      xMM = rect.x + padMM
      yMM = rect.y + rect.h - padMM - textHeightMM
      break
    default:
      xMM = rect.x
      yMM = rect.y - 0.8 - textHeightMM
  }
  xMM = Math.min(Math.max(0.2, xMM), Math.max(0.2, canvasW - textWidthMM - 0.2))
  yMM = Math.min(Math.max(0.2, yMM), Math.max(0.2, canvasH - textHeightMM - 0.2))
  return { xMM, yMM, wMM: textWidthMM, hMM: textHeightMM }
}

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
  ctx.save()
  ctx.font = `${weight} ${fontPx}px ${LABEL_FONT_STACKS[config.font]}`

  const metrics = ctx.measureText(text)
  const textW = metrics.width
  const asc = metrics.actualBoundingBoxAscent || fontPx * 0.78
  const desc = metrics.actualBoundingBoxDescent || fontPx * 0.22
  const textH = asc + desc

  const pxPerMM = mmToLayerPx(1, supersample)
  const box = computeLabelBoxMM(
    rect,
    config,
    textW / pxPerMM,
    textH / pxPerMM,
    canvasW,
    canvasH,
  )
  const left = box.xMM * pxPerMM
  const top = box.yMM * pxPerMM

  const backdrop = BACKDROPS[config.backdrop]
  if (backdrop) {
    const bx = fontPx * 0.28
    const by = fontPx * 0.16
    const rx = left - bx
    const ry = top - by
    const rw = textW + bx * 2
    const rh = textH + by * 2
    const radius = Math.min(2.2 * supersample, rh / 2)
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
  ctx.restore()
}
