import type { jsPDF } from 'jspdf'
import type {
  FigureAnnotation,
  FigureItem,
  InsetBox,
  LabelConfig,
  LayoutState,
  MmRect,
  PanelSlot,
  ScaleBarConfig,
} from '../types'
import { drawAnnotation } from './annotations'
import { createCanvas, ctx2d, drawViewport, makeThumbnail } from './canvas'
import { mmToPx, MM_PER_INCH, round1 } from './geometry'
import { detectInstrumentStrip, getProcessedCanvas } from './imageProcessing'
import {
  connectorPairs,
  drawInsetContent,
  insetHeightMM,
  insetMiniScaleBar,
  roiPaperMM,
  type InsetMapContext,
} from './inset'
import { computeLabelBoxMM, drawPanelLabel, formatLabel, PT_TO_MM } from './labels'
import { contrastHex, drawScaleBar, formatPhysicalLength, scaleBarLengthMM } from './scalebar'
import { encodeBaselineTiffRgb } from './tiffEncoder'

export const EXPORT_DPI_OPTIONS = [300, 600] as const

export interface FigureRenderInput {
  canvasW: number
  canvasH: number
  rects: MmRect[]
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
}

export function exportPixelSize(
  canvasW: number,
  canvasH: number,
  dpi: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round((canvasW / MM_PER_INCH) * dpi)),
    height: Math.max(1, Math.round((canvasH / MM_PER_INCH) * dpi)),
  }
}

/**
 * 统一高分印刷渲染引擎（同时驱动屏幕复合预览、300/600 DPI TIFF 与 PNG 导出）。
 * 修复了旧版导出丢失源图 ROI 选框的缺陷，并完整渲染：
 * 非破坏性线性调节 -> 主面板物理标尺 -> 源图 ROI 框 + 连接线 + Inset 放大图 + Inset 微缩标尺 -> 矢量标注 -> 锁定磅值标号。
 */
export function renderFigureToCanvas(input: FigureRenderInput, dpi: number): HTMLCanvasElement {
  const supersample = dpi / 96
  const px = (mm: number) => mmToPx(mm) * supersample
  const { width, height } = exportPixelSize(input.canvasW, input.canvasH, dpi)

  const canvas = createCanvas(width, height)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const { rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input

  // 1) 面板图像内容（应用非破坏性线性调节）
  panels.forEach((panel, index) => {
    const rect = rects[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    const processed = getProcessedCanvas(figure, panel.adjustments)
    ctx.save()
    ctx.translate(px(rect.x), px(rect.y))
    drawViewport(ctx, processed, px(rect.w), px(rect.h), panel.fit, panel.viewport)
    ctx.restore()
  })

  // 2) 主面板物理标尺
  if (scaleBarConfig.enabled) {
    panels.forEach((panel, index) => {
      const rect = rects[index]
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !figure || !panel.scaleBar.enabled || !figure.umPerPx) return
      const barMM = scaleBarLengthMM(
        panel.scaleBar,
        figure,
        rect,
        panel.fit,
        panel.viewport,
        panel.adjustments,
      )
      if (barMM <= 0) return
      drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, supersample)
    })
  }

  // 3) 局部放大连线框（Inset Zoom）：源图 ROI 选框 + 连接线 + 放大内容 + 自动微缩标尺
  for (const inset of insets) {
    const index = panels.findIndex((p) => p.id === inset.sourcePanelId)
    if (index < 0) continue
    const rect = rects[index]
    const panel = panels[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) continue

    const map: InsetMapContext = {
      rect,
      figure,
      fit: panel.fit,
      viewport: panel.viewport,
      adjustments: panel.adjustments,
    }
    const roiRect = roiPaperMM(map, inset.roi)
    const box: MmRect = {
      x: inset.xMM,
      y: inset.yMM,
      w: inset.wMM,
      h: insetHeightMM(inset, figure, panel.adjustments),
    }

    // 3a) 始终在源图上绘制清晰的 ROI 框（修复旧版导出无源框 Bug）
    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(Math.max(0.24, inset.borderMM * 0.85)))
    ctx.strokeRect(px(roiRect.x), px(roiRect.y), px(roiRect.w), px(roiRect.h))
    ctx.restore()

    // 3b) 连接线
    if (inset.connect) {
      ctx.save()
      ctx.strokeStyle = inset.color
      ctx.lineWidth = Math.max(1, px(Math.max(0.2, inset.borderMM * 0.65)))
      ctx.globalAlpha = 0.88
      for (const [a, b] of connectorPairs(roiRect, box)) {
        ctx.beginPath()
        ctx.moveTo(px(a.x), px(a.y))
        ctx.lineTo(px(b.x), px(b.y))
        ctx.stroke()
      }
      ctx.restore()
    }

    // 3c) 放大框图像内容
    const bx = px(box.x)
    const by = px(box.y)
    const bw = px(box.w)
    const bh = px(box.h)
    ctx.save()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(bx, by, bw, bh)
    ctx.translate(bx, by)
    drawInsetContent(ctx, figure, inset.roi, bw, bh, panel.adjustments)
    ctx.restore()

    // 3d) 放大框内部自动换算微缩标尺
    const miniBar = insetMiniScaleBar(inset, figure, panel.adjustments)
    if (miniBar && scaleBarConfig.enabled) {
      drawScaleBar(ctx, miniBar.lengthUM, miniBar.barMM, box, scaleBarConfig, supersample, true)
    }

    // 3e) 放大框外框
    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(inset.borderMM))
    ctx.strokeRect(bx, by, bw, bh)
    ctx.restore()
  }

  // 4) 科研矢量标注
  for (const ann of annotations) {
    drawAnnotation(ctx, ann, supersample)
  }

  // 5) 锁定印刷磅值的面板标号
  if (labelConfig.enabled) {
    panels.forEach((panel, index) => {
      const rect = rects[index]
      if (!rect) return
      drawPanelLabel(
        ctx,
        formatLabel(panel.label, labelConfig.style),
        rect,
        labelConfig,
        supersample,
        input.canvasW,
        input.canvasH,
      )
    })
  }

  return canvas
}

/* ---------------- 二进制 PNG pHYs DPI 注入 ---------------- */

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export async function withPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buffer = new Uint8Array(await blob.arrayBuffer())
  if (buffer.length < 33 || PNG_SIGNATURE.some((b, i) => buffer[i] !== b)) return blob

  const ppm = Math.round(dpi / 0.0254)
  const chunk = new Uint8Array(21)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9)
  chunk[4] = 0x70 // p
  chunk[5] = 0x48 // H
  chunk[6] = 0x59 // Y
  chunk[7] = 0x73 // s
  view.setUint32(8, ppm)
  view.setUint32(12, ppm)
  chunk[16] = 1
  view.setUint32(17, crc32(chunk, 4, 17))

  const ihdrEnd = 8 + 25
  const out = new Uint8Array(buffer.length + chunk.length)
  out.set(buffer.subarray(0, ihdrEnd), 0)
  out.set(chunk, ihdrEnd)
  out.set(buffer.subarray(ihdrEnd), ihdrEnd + chunk.length)
  return new Blob([out], { type: 'image/png' })
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/** 导出真 300/600 DPI Baseline TIFF 6.0 (.tif) */
export function downloadFigureTiff(
  canvas: HTMLCanvasElement,
  dpi: number,
  canvasW: number,
  canvasH: number,
): void {
  const ctx = ctx2d(canvas)
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const tiffBuffer = encodeBaselineTiffRgb(imgData.data, canvas.width, canvas.height, dpi)
  const blob = new Blob([tiffBuffer], { type: 'image/tiff' })
  triggerDownload(blob, `figscale-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.tif`)
}

/** 导出真 300/600 DPI PNG (.png) */
export async function downloadFigurePng(
  canvas: HTMLCanvasElement,
  dpi: number,
  canvasW: number,
  canvasH: number,
): Promise<void> {
  const raw = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!raw) throw new Error('导出 PNG 失败，请重试')
  const blob = await withPngDpi(raw, dpi)
  triggerDownload(blob, `figscale-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.png`)
}

/* ---------------- 印刷级矢量 PDF 导出（jsPDF unit:'mm'） ---------------- */

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [17, 17, 17]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function pdfFontName(font: LabelConfig['font']): 'helvetica' | 'times' {
  return font === 'Times New Roman' ? 'times' : 'helvetica'
}

function isLatin1(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 255) return false
  }
  return true
}

function drawPdfScaleBar(
  doc: jsPDF,
  lengthUM: number,
  barMM: number,
  rect: MmRect,
  config: ScaleBarConfig,
  compact = false,
): void {
  const padMM = compact ? Math.min(1.2, config.padMM * 0.65) : config.padMM
  const thicknessMM = compact ? Math.max(0.24, config.thicknessMM * 0.8) : config.thicknessMM
  const fontPt = compact ? Math.max(5.5, config.fontPt * 0.82) : config.fontPt
  const atBottom = config.position === 'bl' || config.position === 'br'
  const atRight = config.position === 'br' || config.position === 'tr'
  const gapMM = Math.max(0.55, padMM * 0.42)

  const barX = atRight ? rect.x + rect.w - padMM - barMM : rect.x + padMM
  const barY = atBottom ? rect.y + rect.h - padMM - thicknessMM : rect.y + padMM
  const [r, g, b] = hexToRgb(config.color)
  const [cr, cg, cb] = hexToRgb(contrastHex(config.color))

  if (config.outline) {
    doc.setFillColor(cr, cg, cb)
    doc.rect(barX - 0.16, barY - 0.16, barMM + 0.32, thicknessMM + 0.32, 'F')
  }
  doc.setFillColor(r, g, b)
  doc.rect(barX, barY, barMM, thicknessMM, 'F')

  if (config.showLabel) {
    const labelText = formatPhysicalLength(lengthUM)
    doc.setFont(pdfFontName(config.font), config.bold ? 'bold' : 'normal')
    doc.setFontSize(fontPt)
    const textW = doc.getTextWidth(labelText)
    const textH = fontPt * PT_TO_MM * 0.78
    const tx = atRight ? barX + barMM - textW : barX
    const ty = atBottom ? barY - gapMM : barY + thicknessMM + gapMM + textH

    if (config.outline) {
      doc.setTextColor(cr, cg, cb)
      for (const [ox, oy] of [
        [-0.14, 0],
        [0.14, 0],
        [0, -0.14],
        [0, 0.14],
      ]) {
        doc.text(labelText, tx + ox, ty + oy)
      }
    }
    doc.setTextColor(r, g, b)
    doc.text(labelText, tx, ty)
  }
}

/**
 * 导出出版级矢量 PDF：
 * - 图像面板以 300/600 DPI 嵌入精确 mm 区域；
 * - 面板标号、物理标尺、Inset 选框与连线、箭头、高亮框与英文/星号标注均由 jsPDF 原生矢量绘制，放大 800% 依然锐利无锯齿。
 */
export async function downloadFigurePdf(input: FigureRenderInput, dpi: number): Promise<void> {
  const { jsPDF: JsPDF } = await import('jspdf')
  const { canvasW, canvasH, rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input
  const orientation = canvasW >= canvasH ? 'landscape' : 'portrait'
  const doc = new JsPDF({
    orientation,
    unit: 'mm',
    format: [canvasW, canvasH],
    compress: true,
  })

  // 1) 白底 + 高分辨率面板图像嵌入
  doc.setFillColor(255, 255, 255)
  doc.rect(0, 0, canvasW, canvasH, 'F')

  panels.forEach((panel, idx) => {
    const rect = rects[idx]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    const pw = Math.max(2, Math.round((rect.w / MM_PER_INCH) * dpi))
    const ph = Math.max(2, Math.round((rect.h / MM_PER_INCH) * dpi))
    const tile = createCanvas(pw, ph)
    const tctx = ctx2d(tile)
    tctx.fillStyle = '#ffffff'
    tctx.fillRect(0, 0, pw, ph)
    const processed = getProcessedCanvas(figure, panel.adjustments)
    drawViewport(tctx, processed, pw, ph, panel.fit, panel.viewport)
    doc.addImage(tile.toDataURL('image/png'), 'PNG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST')
  })

  // 2) 主面板矢量标尺
  if (scaleBarConfig.enabled) {
    panels.forEach((panel, idx) => {
      const rect = rects[idx]
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !figure || !panel.scaleBar.enabled || !figure.umPerPx) return
      const barMM = scaleBarLengthMM(
        panel.scaleBar,
        figure,
        rect,
        panel.fit,
        panel.viewport,
        panel.adjustments,
      )
      if (barMM <= 0) return
      drawPdfScaleBar(doc, panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, false)
    })
  }

  // 3) Inset 源图矢量选框 + 矢量连线 + 高分放大内容 + 矢量微缩标尺
  for (const inset of insets) {
    const idx = panels.findIndex((p) => p.id === inset.sourcePanelId)
    if (idx < 0) continue
    const rect = rects[idx]
    const panel = panels[idx]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) continue

    const map: InsetMapContext = {
      rect,
      figure,
      fit: panel.fit,
      viewport: panel.viewport,
      adjustments: panel.adjustments,
    }
    const roiRect = roiPaperMM(map, inset.roi)
    const box: MmRect = {
      x: inset.xMM,
      y: inset.yMM,
      w: inset.wMM,
      h: insetHeightMM(inset, figure, panel.adjustments),
    }
    const [ir, ig, ib] = hexToRgb(inset.color)

    // 源图 ROI 矢量框
    doc.setDrawColor(ir, ig, ib)
    doc.setLineWidth(Math.max(0.24, inset.borderMM * 0.85))
    doc.rect(roiRect.x, roiRect.y, roiRect.w, roiRect.h, 'S')

    // 连接折线（纯矢量）
    if (inset.connect) {
      doc.setLineWidth(Math.max(0.2, inset.borderMM * 0.65))
      for (const [a, b] of connectorPairs(roiRect, box)) {
        doc.line(a.x, a.y, b.x, b.y)
      }
    }

    // 放大框位图内容
    const iw = Math.max(2, Math.round((box.w / MM_PER_INCH) * dpi))
    const ih = Math.max(2, Math.round((box.h / MM_PER_INCH) * dpi))
    const tile = createCanvas(iw, ih)
    const tctx = ctx2d(tile)
    tctx.fillStyle = '#ffffff'
    tctx.fillRect(0, 0, iw, ih)
    drawInsetContent(tctx, figure, inset.roi, iw, ih, panel.adjustments)
    doc.addImage(tile.toDataURL('image/png'), 'PNG', box.x, box.y, box.w, box.h, undefined, 'FAST')

    const mini = insetMiniScaleBar(inset, figure, panel.adjustments)
    if (mini && scaleBarConfig.enabled) {
      drawPdfScaleBar(doc, mini.lengthUM, mini.barMM, box, scaleBarConfig, true)
    }

    doc.setDrawColor(ir, ig, ib)
    doc.setLineWidth(inset.borderMM)
    doc.rect(box.x, box.y, box.w, box.h, 'S')
  }

  // 4) 科研矢量标注
  for (const ann of annotations) {
    const [r, g, b] = hexToRgb(ann.color)
    const [cr, cg, cb] = hexToRgb(contrastHex(ann.color))
    if (ann.kind === 'arrow') {
      const angle = Math.atan2(ann.y2MM - ann.y1MM, ann.x2MM - ann.x1MM)
      const headLen = Math.max(ann.strokeMM * 4.2, 2.4)
      const spread = Math.PI / 6.5
      const drawArrowVec = (col: [number, number, number], lw: number) => {
        const backX = ann.x2MM - Math.cos(angle) * headLen * 0.65
        const backY = ann.y2MM - Math.sin(angle) * headLen * 0.65
        doc.setDrawColor(col[0], col[1], col[2])
        doc.setFillColor(col[0], col[1], col[2])
        doc.setLineWidth(lw)
        doc.line(ann.x1MM, ann.y1MM, backX, backY)
        const p1x = ann.x2MM - headLen * Math.cos(angle - spread)
        const p1y = ann.y2MM - headLen * Math.sin(angle - spread)
        const p2x = ann.x2MM - headLen * Math.cos(angle + spread)
        const p2y = ann.y2MM - headLen * Math.sin(angle + spread)
        doc.triangle(ann.x2MM, ann.y2MM, p1x, p1y, p2x, p2y, 'F')
      }
      if (ann.outline) drawArrowVec([cr, cg, cb], ann.strokeMM + 0.35)
      drawArrowVec([r, g, b], ann.strokeMM)
    } else if (ann.kind === 'rect') {
      const x = Math.min(ann.x1MM, ann.x2MM)
      const y = Math.min(ann.y1MM, ann.y2MM)
      const w = Math.abs(ann.x2MM - ann.x1MM)
      const h = Math.abs(ann.y2MM - ann.y1MM)
      if (ann.outline) {
        doc.setDrawColor(cr, cg, cb)
        doc.setLineWidth(ann.strokeMM + 0.3)
        doc.rect(x, y, w, h, 'S')
      }
      doc.setDrawColor(r, g, b)
      doc.setLineWidth(ann.strokeMM)
      doc.rect(x, y, w, h, 'S')
    } else if (ann.kind === 'text') {
      const txt = ann.text?.trim() || 'Label'
      const fontPt = ann.fontPt ?? 8
      if (isLatin1(txt)) {
        doc.setFont('helvetica', ann.bold ? 'bold' : 'normal')
        doc.setFontSize(fontPt)
        const ty = ann.y1MM + fontPt * PT_TO_MM * 0.85
        if (ann.outline) {
          doc.setTextColor(cr, cg, cb)
          for (const [ox, oy] of [
            [-0.14, 0],
            [0.14, 0],
            [0, -0.14],
            [0, 0.14],
          ]) {
            doc.text(txt, ann.x1MM + ox, ty + oy)
          }
        }
        doc.setTextColor(r, g, b)
        doc.text(txt, ann.x1MM, ty)
      } else {
        // CJK 文字以 600 DPI 透明位图精准嵌入，彻底避免 PDF 缺字乱码
        const ss = 600 / 96
        const tmp = createCanvas(Math.round(mmToPx(60) * ss), Math.round(mmToPx(14) * ss))
        const tctx = ctx2d(tmp)
        drawAnnotation(tctx, { ...ann, x1MM: 1, y1MM: 1 }, ss)
        doc.addImage(tmp.toDataURL('image/png'), 'PNG', ann.x1MM - 1, ann.y1MM - 1, 60, 14)
      }
    }
  }

  // 5) 锁定物理磅值的纯矢量面板标号
  if (labelConfig.enabled) {
    const [lr, lg, lb] = hexToRgb(labelConfig.color)
    doc.setFont(pdfFontName(labelConfig.font), labelConfig.bold ? 'bold' : 'normal')
    doc.setFontSize(labelConfig.sizePt)

    panels.forEach((panel, idx) => {
      const rect = rects[idx]
      if (!rect) return
      const text = formatLabel(panel.label, labelConfig.style)
      const textW = doc.getTextWidth(text)
      const textH = labelConfig.sizePt * PT_TO_MM * 0.82
      const box = computeLabelBoxMM(rect, labelConfig, textW, textH, canvasW, canvasH)

      if (labelConfig.backdrop !== 'none') {
        const bx = labelConfig.sizePt * PT_TO_MM * 0.28
        const by = labelConfig.sizePt * PT_TO_MM * 0.18
        if (labelConfig.backdrop === 'white') doc.setFillColor(255, 255, 255)
        else doc.setFillColor(18, 20, 24)
        doc.roundedRect(
          box.xMM - bx,
          box.yMM - by,
          textW + bx * 2,
          textH + by * 2,
          0.6,
          0.6,
          'F',
        )
      }

      doc.setTextColor(lr, lg, lb)
      doc.text(text, box.xMM, box.yMM + textH)
    })
  }

  doc.save(`figscale-vector-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.pdf`)
}

/** 导出单个选中面板（带非破坏性调节与物理标尺） */
export async function downloadSinglePanel(
  panel: PanelSlot,
  figure: FigureItem,
  rect: MmRect,
  scaleBarConfig: ScaleBarConfig,
  dpi: number,
): Promise<void> {
  const supersample = dpi / 96
  const w = Math.max(2, Math.round((rect.w / MM_PER_INCH) * dpi))
  const h = Math.max(2, Math.round((rect.h / MM_PER_INCH) * dpi))
  const canvas = createCanvas(w, h)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  const processed = getProcessedCanvas(figure, panel.adjustments)
  drawViewport(ctx, processed, w, h, panel.fit, panel.viewport)

  if (scaleBarConfig.enabled && panel.scaleBar.enabled && figure.umPerPx) {
    const localRect: MmRect = { x: 0, y: 0, w: rect.w, h: rect.h }
    const barMM = scaleBarLengthMM(
      panel.scaleBar,
      figure,
      localRect,
      panel.fit,
      panel.viewport,
      panel.adjustments,
    )
    if (barMM > 0) {
      drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, localRect, scaleBarConfig, supersample)
    }
  }
  const raw = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!raw) throw new Error('单面板导出失败')
  const blob = await withPngDpi(raw, dpi)
  triggerDownload(blob, `figscale-panel-${panel.label}-${dpi}dpi.png`)
}

/**
 * 学术诚信溯源清单（参考 FigureJ 理念）：
 * 完整记录每张源图 SHA-256 哈希、非破坏性线性调节参数、标尺校准来源与时间戳。
 */
export function downloadProvenanceJson(params: {
  layout: LayoutState
  canvasW: number
  canvasH: number
  dpi: number
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
}): void {
  const manifest = {
    schema: 'figscale.provenance.v2',
    generatedAt: new Date().toISOString(),
    offlineVerified: true,
    outputSpec: {
      journalId: params.layout.journalId,
      widthMM: round1(params.canvasW),
      heightMM: round1(params.canvasH),
      exportDpi: params.dpi,
      pixels: exportPixelSize(params.canvasW, params.canvasH, params.dpi),
    },
    panels: params.panels.map((p) => {
      const fig = p.figureId ? params.figureMap.get(p.figureId) : undefined
      return {
        label: p.label,
        span: { colSpan: p.colSpan, rowSpan: p.rowSpan },
        source: fig
          ? {
              name: fig.name,
              origin: fig.origin,
              dimensionsPx: [fig.width, fig.height],
              sha256: fig.sha256 ?? 'procedural-sample',
              umPerPx: fig.umPerPx,
              calibrationSource: fig.calibrationSource ?? 'uncalibrated',
            }
          : null,
        viewport: p.viewport,
        fit: p.fit,
        linearAdjustments: p.adjustments,
        scaleBar: p.scaleBar,
      }
    }),
    insets: params.insets,
    annotations: params.annotations,
    figureLegend: params.legendText,
  }
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' })
  triggerDownload(
    blob,
    `figscale-provenance-${round1(params.canvasW)}x${round1(params.canvasH)}mm.json`,
  )
}

/* ---------------- 工程文件 .figscale.json 保存与恢复 ---------------- */

interface SerializedFigure {
  id: string
  name: string
  width: number
  height: number
  origin: FigureItem['origin']
  note?: string
  umPerPx: number | null
  calibrationSource?: string
  sha256?: string
  dataUrl: string
}

interface SerializedProject {
  schema: 'figscale.project.v2'
  savedAt: string
  layout: LayoutState
  panels: PanelSlot[]
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
  figures: SerializedFigure[]
}

export function downloadProjectFile(params: {
  layout: LayoutState
  panels: PanelSlot[]
  figures: FigureItem[]
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
}): void {
  const payload: SerializedProject = {
    schema: 'figscale.project.v2',
    savedAt: new Date().toISOString(),
    layout: params.layout,
    panels: params.panels,
    labelConfig: params.labelConfig,
    scaleBarConfig: params.scaleBarConfig,
    insets: params.insets,
    annotations: params.annotations,
    legendText: params.legendText,
    figures: params.figures.map((f) => ({
      id: f.id,
      name: f.name,
      width: f.width,
      height: f.height,
      origin: f.origin,
      note: f.note,
      umPerPx: f.umPerPx,
      calibrationSource: f.calibrationSource,
      sha256: f.sha256,
      dataUrl: f.canvas.toDataURL('image/png'),
    })),
  }
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  triggerDownload(blob, `figscale-project-${new Date().toISOString().slice(0, 10)}.figscale.json`)
}

export async function loadProjectFile(file: File): Promise<{
  layout: LayoutState
  panels: PanelSlot[]
  figures: FigureItem[]
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
}> {
  const text = await file.text()
  const raw = JSON.parse(text) as Partial<SerializedProject>
  if (raw.schema !== 'figscale.project.v2' || !Array.isArray(raw.figures) || !raw.layout || !raw.panels) {
    throw new Error('无效的 FigScale v2 工程文件')
  }

  const figures: FigureItem[] = []
  for (const sf of raw.figures) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error(`恢复图片 ${sf.name} 失败`))
      el.src = sf.dataUrl
    })
    const canvas = createCanvas(sf.width || img.naturalWidth, sf.height || img.naturalHeight)
    ctx2d(canvas).drawImage(img, 0, 0)
    figures.push({
      id: sf.id,
      name: sf.name,
      width: canvas.width,
      height: canvas.height,
      canvas,
      previewUrl: makeThumbnail(canvas),
      origin: sf.origin,
      note: sf.note,
      umPerPx: sf.umPerPx,
      calibrationSource: sf.calibrationSource,
      sha256: sf.sha256,
      detectedStripPx: detectInstrumentStrip(canvas),
    })
  }

  return {
    layout: raw.layout,
    panels: raw.panels,
    figures,
    labelConfig: raw.labelConfig!,
    scaleBarConfig: raw.scaleBarConfig!,
    insets: raw.insets ?? [],
    annotations: raw.annotations ?? [],
    legendText: raw.legendText ?? '',
  }
}
