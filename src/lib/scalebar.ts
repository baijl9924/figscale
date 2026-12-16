import type {
  FigureItem,
  FitMode,
  MmRect,
  PanelScaleBar,
  PanelViewport,
  ScaleBarConfig,
} from '../types'
import { mmToPx, MM_TO_PX } from './geometry'
import { fitScale } from './canvas'
import { LABEL_FONT_STACKS, PT_TO_PX } from './labels'

/**
 * 物理标尺内核。
 *
 * 科研论文（PLOS Biology 等）要求标尺长度真实反映物理尺寸：
 *   标尺印刷长度(mm) = 标尺物理长度(µm) / 校准(µm/px) × 面板显示缩放(px/px) ÷ (px/mm)
 * 其中「面板显示缩放 = fitScale(...) × 视口 zoom」，故放大倍率越高，标尺印刷越长，物理含义始终正确。
 * 线宽按物理 mm、文字按 pt 渲染，与面板尺寸、单栏 / 双栏无关。
 */

const NICE_STEPS = [1, 2, 5]

/** 取「1 / 2 / 5 × 10ⁿ」中最接近且不超过目标值的物理长度 */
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

/** 把 µm 数值格式化为带单位的可读文字（<1µm → nm，≥1000µm → mm） */
export function formatPhysicalLength(um: number): string {
  if (!Number.isFinite(um) || um <= 0) return '—'
  if (um >= 1000) return `${trimNumber(um / 1000)} mm`
  if (um >= 1) return `${trimNumber(um)} µm`
  return `${trimNumber(um * 1000)} nm`
}

/** 依据校准给出默认标尺长度：取整幅物理宽度约 1/5，归一到 1/2/5×10ⁿ */
export function suggestBarLength(figure: FigureItem): number {
  if (!figure.umPerPx || figure.umPerPx <= 0) return 10
  return niceScaleLength((figure.width * figure.umPerPx) / 5)
}

/** 标尺在印刷画布上的长度（mm），已计入面板显示缩放与视口放大倍率 */
export function scaleBarLengthMM(
  bar: PanelScaleBar,
  figure: FigureItem,
  rect: MmRect,
  fit: FitMode,
  viewport: PanelViewport,
): number {
  const umPerPx = figure.umPerPx
  if (!umPerPx || umPerPx <= 0 || bar.lengthUM <= 0) return 0
  const base = fitScale(mmToPx(rect.w), mmToPx(rect.h), figure.width, figure.height, fit)
  const srcPx = bar.lengthUM / umPerPx
  const displayPx = srcPx * base * viewport.zoom
  return displayPx / MM_TO_PX
}

/** 由颜色推算对比色（用于标尺与文字的描边） */
function contrastHex(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#000000'
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return luma > 0.55 ? '#000000' : '#ffffff'
}

/**
 * 在叠加层（超级采样像素空间）绘制单个面板的物理标尺。
 * @param lengthUM 标尺代表的物理长度
 * @param barMM    标尺在画布上的物理长度
 */
export function drawScaleBar(
  ctx: CanvasRenderingContext2D,
  lengthUM: number,
  barMM: number,
  rect: MmRect,
  config: ScaleBarConfig,
  supersample: number,
): void {
  const px = (mm: number) => mmToPx(mm) * supersample
  const barPx = Math.max(1, px(barMM))
  const thickness = Math.max(1, px(config.thicknessMM))
  const pad = px(config.padMM)
  const fontPx = Math.max(1, config.fontPt * PT_TO_PX * supersample)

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
  const gap = pad * 0.5

  const barX = atRight ? left + width - pad - barPx : left + pad
  const barY = atBottom ? top + height - pad - thickness : top + pad
  const textX = atRight ? barX + barPx - textW : barX
  const textBaselineY = atBottom ? barY - gap - desc : barY + thickness + gap + asc

  const contrast = contrastHex(config.color)

  if (config.outline) {
    ctx.strokeStyle = contrast
    ctx.lineWidth = thickness + Math.max(1, px(0.18)) * 2
    ctx.beginPath()
    ctx.moveTo(barX - Math.max(1, px(0.18)), barY + thickness / 2)
    ctx.lineTo(barX + barPx + Math.max(1, px(0.18)), barY + thickness / 2)
    ctx.stroke()
  }
  ctx.fillStyle = config.color
  ctx.fillRect(barX, barY, barPx, thickness)

  if (config.showLabel) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    if (config.outline) {
      ctx.strokeStyle = contrast
      ctx.lineWidth = Math.max(1, px(0.16)) * 2
      ctx.lineJoin = 'round'
      ctx.strokeText(text, textX, textBaselineY)
    }
    ctx.fillStyle = config.color
    ctx.fillText(text, textX, textBaselineY)
  }
  ctx.restore()
}
