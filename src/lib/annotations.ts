import type { FigureAnnotation } from '../types'
import { mmToPx } from './geometry'
import { LABEL_FONT_STACKS, PT_TO_PX } from './labels'
import { contrastHex } from './scalebar'

/**
 * 在印刷画布像素空间绘制科研矢量标注（箭头 / 高亮框 / 文字或显著性标记）。
 * 所有坐标与字号均基于 mm / pt，确保屏幕预览与 300/600 DPI 导出、矢量 PDF 完全一致。
 */
export function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: FigureAnnotation,
  supersample: number,
): void {
  const px = (mm: number) => mmToPx(mm) * supersample
  const contrast = contrastHex(ann.color)
  const lw = Math.max(1, px(ann.strokeMM))

  ctx.save()

  if (ann.kind === 'arrow') {
    const x1 = px(ann.x1MM)
    const y1 = px(ann.y1MM)
    const x2 = px(ann.x2MM)
    const y2 = px(ann.y2MM)
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const headLen = Math.max(lw * 4.2, px(2.4))
    const spread = Math.PI / 6.5

    const drawShaftAndHead = (stroke: string, width: number, fill: string) => {
      const tipBackX = x2 - Math.cos(angle) * headLen * 0.65
      const tipBackY = y2 - Math.sin(angle) * headLen * 0.65
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(tipBackX, tipBackY)
      ctx.stroke()

      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - headLen * Math.cos(angle - spread), y2 - headLen * Math.sin(angle - spread))
      ctx.lineTo(x2 - headLen * Math.cos(angle + spread), y2 - headLen * Math.sin(angle + spread))
      ctx.closePath()
      if (stroke !== fill) {
        ctx.strokeStyle = stroke
        ctx.lineWidth = Math.max(1, width - lw)
        ctx.lineJoin = 'round'
        ctx.stroke()
      }
      ctx.fill()
    }

    if (ann.outline) {
      drawShaftAndHead(contrast, lw + Math.max(1.5, px(0.32)), contrast)
    }
    drawShaftAndHead(ann.color, lw, ann.color)
  } else if (ann.kind === 'rect') {
    const x = px(Math.min(ann.x1MM, ann.x2MM))
    const y = px(Math.min(ann.y1MM, ann.y2MM))
    const w = Math.max(2, px(Math.abs(ann.x2MM - ann.x1MM)))
    const h = Math.max(2, px(Math.abs(ann.y2MM - ann.y1MM)))

    if (ann.outline) {
      ctx.strokeStyle = contrast
      ctx.lineWidth = lw + Math.max(1.5, px(0.28))
      ctx.strokeRect(x, y, w, h)
    }
    ctx.strokeStyle = ann.color
    ctx.lineWidth = lw
    ctx.strokeRect(x, y, w, h)
  } else if (ann.kind === 'text') {
    const text = ann.text?.trim() || 'Label'
    const fontPt = ann.fontPt ?? 8
    const fontPx = fontPt * PT_TO_PX * supersample
    ctx.font = `${ann.bold ? '700' : '500'} ${fontPx}px ${LABEL_FONT_STACKS.Arial}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const x = px(ann.x1MM)
    const y = px(ann.y1MM)

    if (ann.outline) {
      ctx.strokeStyle = contrast
      ctx.lineWidth = Math.max(1.5, px(0.35))
      ctx.lineJoin = 'round'
      ctx.strokeText(text, x, y)
    }
    ctx.fillStyle = ann.color
    ctx.fillText(text, x, y)
  }

  ctx.restore()
}
