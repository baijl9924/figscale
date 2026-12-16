import type {
  FigureItem,
  FitMode,
  MmRect,
  PanelAdjustments,
  PanelScaleBar,
  PanelViewport,
  ScaleBarConfig,
} from '../types'
import { effectiveSourceSize, mmToPx, MM_TO_PX } from './geometry'
import { fitScale } from './canvas'
import { LABEL_FONT_STACKS, PT_TO_PX } from './labels'

const NICE_STEPS = [1, 2, 5]

/** 取 1 / 2 / 5 × 10ⁿ 中最接近且不超过目标值的物理长度 */
export function niceScaleLength(um: number): number {
  if (!Number.isFinite(um) || um <= 0) return 1
  const exp = Math.floor(Math.log10(um))
  const base = Math.pow(10, exp)
  let pick = 1
  for (const step of NICE_STEPS) {
    if (um / base >= step) pick = step
  }
  return pick * base
}

function trimNumber(value: number): string {
  return String(Number(value.toFixed(value < 1 ? 3 : value < 10 ? 2 : 1)))
}

export function formatPhysicalLength(um: number): string {
  if (!Number.isFinite(um) || um <= 0) return '—'
  if (um >= 1000) return `${trimNumber(um / 1000)} mm`
  if (um >= 1) return `${trimNumber(um)} µm`
  return `${trimNumber(um * 1000)} nm`
}

export function suggestBarLength(figure: Pick<FigureItem, 'width' | 'umPerPx'>): number {
  if (!figure.umPerPx || figure.umPerPx <= 0) return 10
  return niceScaleLength((figure.width * figure.umPerPx) / 5)
}

/** 根据放大框的真实物理视场宽度，自动挑一个最合适的微缩标尺长度（约为框宽 22%–35%） */
export function suggestInsetBarLength(roiPhysicalWidthUM: number): number {
  if (!Number.isFinite(roiPhysicalWidthUM) || roiPhysicalWidthUM <= 0) return 1
  return niceScaleLength(roiPhysicalWidthUM * 0.28)
}

/** 标尺在印刷画布上的长度（mm），已计入黑条裁切/旋转、适配缩放与视口放大倍率 */
export function scaleBarLengthMM(
  bar: PanelScaleBar,
  figure: FigureItem,
  rect: MmRect,
  fit: FitMode,
  viewport: PanelViewport,
  adjustments?: PanelAdjustments,
): number {
  const umPerPx = figure.umPerPx
  if (!umPerPx || umPerPx <= 0 || bar.lengthUM <= 0) return 0
  const src = effectiveSourceSize(figure, adjustments)
  const base = fitScale(mmToPx(rect.w), mmToPx(rect.h), src.width, src.height, fit)
  const srcPx = bar.lengthUM / umPerPx
  const displayPx = srcPx * base * viewport.zoom
  return displayPx / MM_TO_PX
}

export function contrastHex(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#000000'
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return luma > 0.55 ? '#000000' : '#ffffff'
}

export function drawScaleBar(
  ctx: CanvasRenderingContext2D,
  lengthUM: number,
  barMM: number,
  rect: MmRect,
  config: ScaleBarConfig,
  supersample: number,
  compact = false,
): void {
  const px = (mm: number) => mmToPx(mm) * supersample
  const padMM = compact ? Math.min(1.2, config.padMM * 0.65) : config.padMM
  const thicknessMM = compact ? Math.max(0.24, config.thicknessMM * 0.8) : config.thicknessMM
  const fontPt = compact ? Math.max(5.5, config.fontPt * 0.82) : config.fontPt

  const barPx = Math.max(1, px(barMM))
  const thickness = Math.max(1, px(thicknessMM))
  const pad = px(padMM)
  const fontPx = Math.max(1, fontPt * PT_TO_PX * supersample)

  const left = px(rect.x)
  const top = px(rect.y)
  const width = px(rect.w)
  const height = px(rect.h)

  ctx.save()
  ctx.font = `${config.bold ? '700' : '400'} ${fontPx}px ${LABEL_FONT_STACKS[config.font]}`
  const text = formatPhysicalLength(lengthUM)
  const textW = config.showLabel ? ctx.measureText(text).width : 0
  const metrics = ctx.measureText('Hg')
  const asc = metrics.actualBoundingBoxAscent || fontPx * 0.78
  const desc = metrics.actualBoundingBoxDescent || fontPx * 0.22

  const atBottom = config.position === 'bl' || config.position === 'br'
  const atRight = config.position === 'br' || config.position === 'tr'
  const gap = Math.max(px(0.55), pad * 0.42)

  const barX = atRight ? left + width - pad - barPx : left + pad
  const barY = atBottom ? top + height - pad - thickness : top + pad
  const textX = atRight ? barX + barPx - textW : barX
  const textBaselineY = atBottom ? barY - gap - desc : barY + thickness + gap + asc

  const contrast = contrastHex(config.color)
  const halo = Math.max(1, px(0.16))

  if (config.outline) {
    ctx.strokeStyle = contrast
    ctx.lineWidth = thickness + halo * 2
    ctx.beginPath()
    ctx.moveTo(barX - halo, barY + thickness / 2)
    ctx.lineTo(barX + barPx + halo, barY + thickness / 2)
    ctx.stroke()
  }
  ctx.fillStyle = config.color
  ctx.fillRect(barX, barY, barPx, thickness)

  if (config.showLabel) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    if (config.outline) {
      ctx.strokeStyle = contrast
      ctx.lineWidth = halo * 2
      ctx.lineJoin = 'round'
      ctx.strokeText(text, textX, textBaselineY)
    }
    ctx.fillStyle = config.color
    ctx.fillText(text, textX, textBaselineY)
  }
  ctx.restore()
}
