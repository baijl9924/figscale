import type { jsPDF } from 'jspdf'
import type {
  FigureAnnotation,
  FigureItem,
  FigureSheet,
  InsetBox,
  IntegrityChecklist,
  LabelConfig,
  LayoutState,
  MmRect,
  PanelAdjustments,
  PanelSlot,
  ScaleBarConfig,
  ScientificLutId,
  VisionMode,
} from '../types'
import { defaultIntegrityChecklist } from '../types'
import { drawAnnotation } from './annotations'
import { createCanvas, ctx2d, drawViewport, makeThumbnail } from './canvas'
import { computeColorbarBoxMM, drawColorbar, sampleLutStops, SCIENTIFIC_LUTS } from './colormaps'
import type { QualityReport } from './quality'
import { clamp, mmToPx, MM_PER_INCH, round1 } from './geometry'
import { detectInstrumentStrip, getProcessedCanvas } from './imageProcessing'
import {
  connectorPairs,
  drawInsetContent,
  insetHeightMM,
  insetMiniScaleBar,
  roiPaperMM,
  type InsetMapContext,
} from './inset'
import { computeLabelBoxMM, drawPanelLabel, formatLabel, PT_TO_MM, PT_TO_PX } from './labels'
import { contrastHex, drawScaleBar, formatPhysicalLength, scaleBarLengthMM } from './scalebar'
import { encodeBaselineTiffRgb } from './tiffEncoder'
import { applyVisionMatrixToImageData, type PixelRect } from './vision'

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

/** 绘制面板右上角通道/实验短标签（支持中英文与希腊符号） */
export function drawPanelHeaderTag(
  ctx: CanvasRenderingContext2D,
  tag: string,
  rect: MmRect,
  supersample: number,
): void {
  const px = (mm: number) => mmToPx(mm) * supersample
  const fontPx = 6.8 * PT_TO_PX * supersample
  ctx.save()
  ctx.font = `700 ${fontPx}px Arial, "PingFang SC", "Microsoft YaHei", Helvetica, sans-serif`
  const tw = ctx.measureText(tag).width
  const padX = px(1.1)
  const padY = px(0.65)
  const boxW = tw + padX * 2
  const boxH = fontPx + padY * 1.6
  const x = px(rect.x + rect.w) - px(1.2) - boxW
  const y = px(rect.y) + px(1.2)
  ctx.fillStyle = 'rgba(15, 17, 22, 0.72)'
  ctx.fillRect(x, y, boxW, boxH)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(tag, x + padX, y + boxH / 2 + fontPx * 0.04)
  ctx.restore()
}

/** 统一高分印刷渲染引擎（驱动屏幕核验叠加、300/600 DPI TIFF 与 PNG 导出） */
export function renderFigureToCanvas(input: FigureRenderInput, dpi: number): HTMLCanvasElement {
  const supersample = dpi / 96
  const px = (mm: number) => mmToPx(mm) * supersample
  const { width, height } = exportPixelSize(input.canvasW, input.canvasH, dpi)

  const canvas = createCanvas(width, height)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const { rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input

  // 1) 面板图像内容 + 伪彩 Colorbar + 顶部通道短标签
  panels.forEach((panel, index) => {
    const rect = rects[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    const processed = getProcessedCanvas(figure, panel.adjustments)
    ctx.save()
    ctx.translate(px(rect.x), px(rect.y))
    drawViewport(ctx, processed, px(rect.w), px(rect.h), panel.fit, panel.viewport)
    ctx.restore()

    if (panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
      const cb = computeColorbarBoxMM(rect)
      drawColorbar(
        ctx,
        panel.adjustments.lut,
        px(cb.x),
        px(cb.y),
        px(cb.w),
        px(cb.h),
        cb.fontPt * PT_TO_PX * supersample,
      )
    }

    if (panel.headerTag?.trim()) {
      drawPanelHeaderTag(ctx, panel.headerTag.trim(), rect, supersample)
    }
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

  // 3) 局部放大连线框（Inset Zoom）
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

    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(Math.max(0.24, inset.borderMM * 0.85)))
    ctx.strokeRect(px(roiRect.x), px(roiRect.y), px(roiRect.w), px(roiRect.h))
    ctx.restore()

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

    const miniBar = insetMiniScaleBar(inset, figure, panel.adjustments)
    if (miniBar && scaleBarConfig.enabled) {
      drawScaleBar(ctx, miniBar.lengthUM, miniBar.barMM, box, scaleBarConfig, supersample, true)
    }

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

  // 5) 锁定物理磅值的面板标号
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

/**
 * 光学核验离屏渲染：
 * - `hilo`: 仅对图像面板与放大框内容像素应用 ImageJ HiLo 红蓝诊断（灰度纯白 255 也精准标红），
 *   纸张留白保持干净浅灰，再将标尺/边框/标注/标号叠绘在上方保持可读；
 * - 其余色盲/灰度模式：对整张终稿（含色标、标尺与标注）执行线性 Machado (2009) / BT.709 变换。
 */
export function renderFigureWithVision(
  input: FigureRenderInput,
  dpi: number,
  mode: Exclude<VisionMode, 'normal'>,
): HTMLCanvasElement {
  if (mode !== 'hilo') {
    const rendered = renderFigureToCanvas(input, dpi)
    const rctx = ctx2d(rendered)
    const imgData = rctx.getImageData(0, 0, rendered.width, rendered.height)
    applyVisionMatrixToImageData(imgData, mode)
    rctx.putImageData(imgData, 0, 0)
    return rendered
  }

  const supersample = dpi / 96
  const px = (mm: number) => mmToPx(mm) * supersample
  const { width, height } = exportPixelSize(input.canvasW, input.canvasH, dpi)
  const canvas = createCanvas(width, height)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const { rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input
  const imageRects: PixelRect[] = []

  // 1) 仅绘制面板图像像素
  panels.forEach((panel, index) => {
    const rect = rects[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    const processed = getProcessedCanvas(figure, panel.adjustments)
    const rx = px(rect.x)
    const ry = px(rect.y)
    const rw = px(rect.w)
    const rh = px(rect.h)
    ctx.save()
    ctx.translate(rx, ry)
    drawViewport(ctx, processed, rw, rh, panel.fit, panel.viewport)
    ctx.restore()
    imageRects.push({ x: rx, y: ry, w: rw, h: rh })
  })

  // 2) 绘制局部放大框图像像素
  for (const inset of insets) {
    const index = panels.findIndex((p) => p.id === inset.sourcePanelId)
    if (index < 0) continue
    const panel = panels[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!figure) continue
    const hMM = insetHeightMM(inset, figure, panel.adjustments)
    const bx = px(inset.xMM)
    const by = px(inset.yMM)
    const bw = px(inset.wMM)
    const bh = px(hMM)
    ctx.save()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(bx, by, bw, bh)
    ctx.translate(bx, by)
    drawInsetContent(ctx, figure, inset.roi, bw, bh, panel.adjustments)
    ctx.restore()
    imageRects.push({ x: bx, y: by, w: bw, h: bh })
  }

  // 3) 仅在图像面板/放大框像素内执行 HiLo 红蓝诊断（灰度过曝 255 准确标红，画板留白保持浅灰）
  const imgData = ctx.getImageData(0, 0, width, height)
  applyVisionMatrixToImageData(imgData, 'hilo', imageRects)
  ctx.putImageData(imgData, 0, 0)

  // 4) 叠绘色标、角标、标尺、放大框连线与面板标号，保持 UI 叠加元素清晰不被染红
  panels.forEach((panel, index) => {
    const rect = rects[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    if (panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
      const cb = computeColorbarBoxMM(rect)
      drawColorbar(
        ctx,
        panel.adjustments.lut,
        px(cb.x),
        px(cb.y),
        px(cb.w),
        px(cb.h),
        cb.fontPt * PT_TO_PX * supersample,
      )
    }
    if (panel.headerTag?.trim()) {
      drawPanelHeaderTag(ctx, panel.headerTag.trim(), rect, supersample)
    }
    if (scaleBarConfig.enabled && panel.scaleBar.enabled && figure.umPerPx) {
      const barMM = scaleBarLengthMM(
        panel.scaleBar,
        figure,
        rect,
        panel.fit,
        panel.viewport,
        panel.adjustments,
      )
      if (barMM > 0) drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, supersample)
    }
  })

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
    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(Math.max(0.24, inset.borderMM * 0.85)))
    ctx.strokeRect(px(roiRect.x), px(roiRect.y), px(roiRect.w), px(roiRect.h))
    ctx.restore()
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
    const miniBar = insetMiniScaleBar(inset, figure, panel.adjustments)
    if (miniBar && scaleBarConfig.enabled) {
      drawScaleBar(ctx, miniBar.lengthUM, miniBar.barMM, box, scaleBarConfig, supersample, true)
    }
    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(inset.borderMM))
    ctx.strokeRect(px(box.x), px(box.y), px(box.w), px(box.h))
    ctx.restore()
  }

  for (const ann of annotations) {
    drawAnnotation(ctx, ann, supersample)
  }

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

/* ---------------- PNG pHYs DPI 注入 ---------------- */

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
  chunk[4] = 0x70
  chunk[5] = 0x48
  chunk[6] = 0x59
  chunk[7] = 0x73
  view.setUint32(8, ppm)
  view.setUint32(12, ppm)
  chunk[16] = 1
  view.setUint32(17, crc32(chunk, 4, 17))
  const ihdrEnd = 33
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

export function downloadFigureTiff(
  canvas: HTMLCanvasElement,
  dpi: number,
  canvasW: number,
  canvasH: number,
  prefix = 'figscale',
): void {
  const imgData = ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height)
  const tiffBuffer = encodeBaselineTiffRgb(imgData.data, canvas.width, canvas.height, dpi, 'FigScale v3')
  triggerDownload(
    new Blob([tiffBuffer], { type: 'image/tiff' }),
    `${prefix}-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.tif`,
  )
}

export async function downloadFigurePng(
  canvas: HTMLCanvasElement,
  dpi: number,
  canvasW: number,
  canvasH: number,
  prefix = 'figscale',
): Promise<void> {
  const raw = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!raw) throw new Error('导出 PNG 失败')
  const blob = await withPngDpi(raw, dpi)
  triggerDownload(blob, `${prefix}-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.png`)
}

/* ---------------- 可编辑矢量 SVG 导出（直连 Adobe Illustrator / Inkscape / PowerPoint） ---------------- */

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 生成 Illustrator / Inkscape / 浏览器全兼容的描边文字（避免 AI 不支持 paint-order="stroke" 导致描边压字） */
function svgOutlinedText(opts: {
  x: number
  y: number
  text: string
  fontFamily: string
  fontSize: number
  fontWeight: string
  fill: string
  anchor?: 'start' | 'end'
  outlineColor?: string
  outlineWidth?: number
}): string {
  const anchorAttr = opts.anchor ? ` text-anchor="${opts.anchor}"` : ''
  const common = `x="${opts.x.toFixed(3)}" y="${opts.y.toFixed(3)}"${anchorAttr} font-family="${escXml(opts.fontFamily)}" font-size="${opts.fontSize.toFixed(3)}" font-weight="${opts.fontWeight}"`
  const content = escXml(opts.text)
  const parts: string[] = []
  if (opts.outlineColor && (opts.outlineWidth ?? 0) > 0) {
    parts.push(
      `<text ${common} fill="none" stroke="${escXml(opts.outlineColor)}" stroke-width="${(opts.outlineWidth ?? 0.28).toFixed(3)}" stroke-linejoin="round">${content}</text>`,
    )
  }
  parts.push(`<text ${common} fill="${escXml(opts.fill)}">${content}</text>`)
  return parts.join('')
}

function panelTileDataUrl(
  panel: PanelSlot,
  figure: FigureItem,
  rect: MmRect,
  dpi: number,
): string {
  const w = Math.max(2, Math.round((rect.w / MM_PER_INCH) * dpi))
  const h = Math.max(2, Math.round((rect.h / MM_PER_INCH) * dpi))
  const tile = createCanvas(w, h)
  const tctx = ctx2d(tile)
  tctx.fillStyle = '#ffffff'
  tctx.fillRect(0, 0, w, h)
  drawViewport(tctx, getProcessedCanvas(figure, panel.adjustments), w, h, panel.fit, panel.viewport)
  return tile.toDataURL('image/png')
}

function svgScaleBarMarkup(
  lengthUM: number,
  barMM: number,
  rect: MmRect,
  config: ScaleBarConfig,
  compact = false,
): string {
  const padMM = compact ? Math.min(1.2, config.padMM * 0.65) : config.padMM
  const thicknessMM = compact ? Math.max(0.24, config.thicknessMM * 0.8) : config.thicknessMM
  const fontPt = compact ? Math.max(5.5, config.fontPt * 0.82) : config.fontPt
  const fontMM = fontPt * PT_TO_MM
  const atBottom = config.position === 'bl' || config.position === 'br'
  const atRight = config.position === 'br' || config.position === 'tr'
  const gapMM = Math.max(0.55, padMM * 0.42)
  const barX = atRight ? rect.x + rect.w - padMM - barMM : rect.x + padMM
  const barY = atBottom ? rect.y + rect.h - padMM - thicknessMM : rect.y + padMM
  const contrast = contrastHex(config.color)
  const text = formatPhysicalLength(lengthUM)
  const anchor = atRight ? 'end' : 'start'
  const textX = atRight ? barX + barMM : barX
  const textY = atBottom ? barY - gapMM : barY + thicknessMM + gapMM + fontMM * 0.85

  const parts: string[] = ['<g class="scale-bar">']
  if (config.outline) {
    parts.push(
      `<rect x="${(barX - 0.16).toFixed(3)}" y="${(barY - 0.16).toFixed(3)}" width="${(barMM + 0.32).toFixed(3)}" height="${(thicknessMM + 0.32).toFixed(3)}" fill="${escXml(contrast)}"/>`,
    )
  }
  parts.push(
    `<rect x="${barX.toFixed(3)}" y="${barY.toFixed(3)}" width="${barMM.toFixed(3)}" height="${thicknessMM.toFixed(3)}" fill="${escXml(config.color)}"/>`,
  )
  if (config.showLabel) {
    parts.push(
      svgOutlinedText({
        x: textX,
        y: textY,
        text,
        fontFamily: `${config.font}, Arial, sans-serif`,
        fontSize: fontMM,
        fontWeight: config.bold ? '700' : '400',
        fill: config.color,
        anchor,
        outlineColor: config.outline ? contrast : undefined,
        outlineWidth: 0.28,
      }),
    )
  }
  parts.push('</g>')
  return parts.join('')
}

/** 区分 CJK 宽字符与拉丁字符估算文本毫米宽度（确保 SVG 中文短签底框不溢出） */
function estimateTextWidthMM(text: string, fontMM: number): number {
  let width = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    width += code > 0x2e80 ? fontMM * 1.04 : fontMM * 0.58
  }
  return width
}

/** 生成完全符合物理毫米坐标、可在 Illustrator / Inkscape 中独立编辑每一层的出版级 SVG */
export function buildEditableSvg(input: FigureRenderInput, dpi: number): string {
  const { canvasW, canvasH, rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input
  const colorbarEntries: Array<{ idx: number; label: string; lut: ScientificLutId; rect: MmRect }> = []
  panels.forEach((panel, idx) => {
    const rect = rects[idx]
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (rect && fig && panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
      colorbarEntries.push({ idx, label: panel.label, lut: panel.adjustments.lut, rect })
    }
  })

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round1(canvasW)}mm" height="${round1(canvasH)}mm" viewBox="0 0 ${canvasW.toFixed(3)} ${canvasH.toFixed(3)}">`,
  ]

  if (colorbarEntries.length > 0) {
    lines.push(`  <defs>`)
    for (const entry of colorbarEntries) {
      const stops = sampleLutStops(entry.lut, 17)
      lines.push(`    <linearGradient id="lut-grad-${entry.idx}" x1="0" y1="1" x2="0" y2="0">`)
      for (const s of stops) {
        lines.push(`      <stop offset="${s.offsetPct}%" stop-color="${s.rgb}"/>`)
      }
      lines.push(`    </linearGradient>`)
    }
    lines.push(`  </defs>`)
  }

  lines.push(
    `  <rect width="100%" height="100%" fill="#ffffff"/>`,
    `  <g id="layer-panels">`,
  )

  panels.forEach((panel, idx) => {
    const rect = rects[idx]
    const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !fig) return
    const href = panelTileDataUrl(panel, fig, rect, dpi)
    lines.push(
      `    <g id="panel-${escXml(panel.label)}">`,
      `      <image x="${rect.x.toFixed(3)}" y="${rect.y.toFixed(3)}" width="${rect.w.toFixed(3)}" height="${rect.h.toFixed(3)}" href="${href}" preserveAspectRatio="none"/>`,
    )
    const tag = panel.headerTag?.trim()
    if (tag) {
      const fmm = 6.8 * PT_TO_MM
      const tw = estimateTextWidthMM(tag, fmm) + 2.2
      const bh = fmm + 1.3
      const bx = rect.x + rect.w - 1.2 - tw
      const by = rect.y + 1.2
      lines.push(
        `      <rect x="${bx.toFixed(3)}" y="${by.toFixed(3)}" width="${tw.toFixed(3)}" height="${bh.toFixed(3)}" fill="#0f1116" fill-opacity="0.72"/>`,
        `      <text x="${(bx + 1.1).toFixed(3)}" y="${(by + fmm + 0.15).toFixed(3)}" font-family="Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif" font-size="${fmm.toFixed(3)}" font-weight="700" fill="#ffffff">${escXml(tag)}</text>`,
      )
    }
    lines.push(`    </g>`)
  })
  lines.push(`  </g>`)

  // Colorbars layer（矢量线性渐变色标条，与画布 / PNG / PDF 1:1 一致）
  if (colorbarEntries.length > 0) {
    lines.push(`  <g id="layer-colorbars">`)
    for (const entry of colorbarEntries) {
      const cb = computeColorbarBoxMM(entry.rect)
      const fmm = cb.fontPt * PT_TO_MM
      const labelX = cb.x - 0.85
      lines.push(
        `    <g class="colorbar" id="colorbar-${escXml(entry.label)}">`,
        `      <rect x="${cb.x.toFixed(3)}" y="${cb.y.toFixed(3)}" width="${cb.w.toFixed(3)}" height="${cb.h.toFixed(3)}" fill="url(#lut-grad-${entry.idx})" stroke="#ffffff" stroke-opacity="0.88" stroke-width="0.24"/>`,
        `      ${svgOutlinedText({ x: labelX, y: cb.y + fmm * 0.85, text: 'Max', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: fmm, fontWeight: '700', fill: '#ffffff', anchor: 'end', outlineColor: '#000000', outlineWidth: 0.28 })}`,
        `      ${svgOutlinedText({ x: labelX, y: cb.y + cb.h, text: 'Min', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: fmm, fontWeight: '700', fill: '#ffffff', anchor: 'end', outlineColor: '#000000', outlineWidth: 0.28 })}`,
        `    </g>`,
      )
    }
    lines.push(`  </g>`)
  }

  // Scale bars layer
  if (scaleBarConfig.enabled) {
    lines.push(`  <g id="layer-scalebars">`)
    panels.forEach((panel, idx) => {
      const rect = rects[idx]
      const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !fig || !panel.scaleBar.enabled || !fig.umPerPx) return
      const barMM = scaleBarLengthMM(
        panel.scaleBar,
        fig,
        rect,
        panel.fit,
        panel.viewport,
        panel.adjustments,
      )
      if (barMM > 0) {
        lines.push(`    ${svgScaleBarMarkup(panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, false)}`)
      }
    })
    lines.push(`  </g>`)
  }

  // Insets layer
  if (insets.length > 0) {
    lines.push(`  <g id="layer-insets">`)
    for (const inset of insets) {
      const idx = panels.findIndex((p) => p.id === inset.sourcePanelId)
      if (idx < 0) continue
      const rect = rects[idx]
      const panel = panels[idx]
      const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !fig) continue
      const map: InsetMapContext = {
        rect,
        figure: fig,
        fit: panel.fit,
        viewport: panel.viewport,
        adjustments: panel.adjustments,
      }
      const roi = roiPaperMM(map, inset.roi)
      const box: MmRect = {
        x: inset.xMM,
        y: inset.yMM,
        w: inset.wMM,
        h: insetHeightMM(inset, fig, panel.adjustments),
      }
      lines.push(
        `    <rect x="${roi.x.toFixed(3)}" y="${roi.y.toFixed(3)}" width="${roi.w.toFixed(3)}" height="${roi.h.toFixed(3)}" fill="none" stroke="${inset.color}" stroke-width="${Math.max(0.24, inset.borderMM * 0.85).toFixed(3)}"/>`,
      )
      if (inset.connect) {
        for (const [a, b] of connectorPairs(roi, box)) {
          lines.push(
            `    <line x1="${a.x.toFixed(3)}" y1="${a.y.toFixed(3)}" x2="${b.x.toFixed(3)}" y2="${b.y.toFixed(3)}" stroke="${inset.color}" stroke-width="${Math.max(0.2, inset.borderMM * 0.65).toFixed(3)}" stroke-opacity="0.88"/>`,
          )
        }
      }
      const iw = Math.max(2, Math.round((box.w / MM_PER_INCH) * dpi))
      const ih = Math.max(2, Math.round((box.h / MM_PER_INCH) * dpi))
      const tile = createCanvas(iw, ih)
      const tctx = ctx2d(tile)
      tctx.fillStyle = '#ffffff'
      tctx.fillRect(0, 0, iw, ih)
      drawInsetContent(tctx, fig, inset.roi, iw, ih, panel.adjustments)
      lines.push(
        `    <image x="${box.x.toFixed(3)}" y="${box.y.toFixed(3)}" width="${box.w.toFixed(3)}" height="${box.h.toFixed(3)}" href="${tile.toDataURL('image/png')}" preserveAspectRatio="none"/>`,
      )
      const mini = insetMiniScaleBar(inset, fig, panel.adjustments)
      if (mini && scaleBarConfig.enabled) {
        lines.push(`    ${svgScaleBarMarkup(mini.lengthUM, mini.barMM, box, scaleBarConfig, true)}`)
      }
      lines.push(
        `    <rect x="${box.x.toFixed(3)}" y="${box.y.toFixed(3)}" width="${box.w.toFixed(3)}" height="${box.h.toFixed(3)}" fill="none" stroke="${inset.color}" stroke-width="${inset.borderMM.toFixed(3)}"/>`,
      )
    }
    lines.push(`  </g>`)
  }

  // Annotations layer
  if (annotations.length > 0) {
    lines.push(`  <g id="layer-annotations">`)
    for (const ann of annotations) {
      const contrast = contrastHex(ann.color)
      if (ann.kind === 'arrow') {
        const angle = Math.atan2(ann.y2MM - ann.y1MM, ann.x2MM - ann.x1MM)
        const headLen = Math.max(ann.strokeMM * 4.2, 2.4)
        const spread = Math.PI / 6.5
        const bx = ann.x2MM - Math.cos(angle) * headLen * 0.65
        const by = ann.y2MM - Math.sin(angle) * headLen * 0.65
        const p1x = ann.x2MM - headLen * Math.cos(angle - spread)
        const p1y = ann.y2MM - headLen * Math.sin(angle - spread)
        const p2x = ann.x2MM - headLen * Math.cos(angle + spread)
        const p2y = ann.y2MM - headLen * Math.sin(angle + spread)
        if (ann.outline) {
          lines.push(
            `    <line x1="${ann.x1MM.toFixed(3)}" y1="${ann.y1MM.toFixed(3)}" x2="${bx.toFixed(3)}" y2="${by.toFixed(3)}" stroke="${contrast}" stroke-width="${(ann.strokeMM + 0.35).toFixed(3)}" stroke-linecap="round"/>`,
          )
        }
        lines.push(
          `    <line x1="${ann.x1MM.toFixed(3)}" y1="${ann.y1MM.toFixed(3)}" x2="${bx.toFixed(3)}" y2="${by.toFixed(3)}" stroke="${ann.color}" stroke-width="${ann.strokeMM.toFixed(3)}" stroke-linecap="round"/>`,
          `    <polygon points="${ann.x2MM.toFixed(3)},${ann.y2MM.toFixed(3)} ${p1x.toFixed(3)},${p1y.toFixed(3)} ${p2x.toFixed(3)},${p2y.toFixed(3)}" fill="${ann.color}"${ann.outline ? ` stroke="${contrast}" stroke-width="0.22"` : ''}/>`,
        )
      } else if (ann.kind === 'rect') {
        const x = Math.min(ann.x1MM, ann.x2MM)
        const y = Math.min(ann.y1MM, ann.y2MM)
        const w = Math.abs(ann.x2MM - ann.x1MM)
        const h = Math.abs(ann.y2MM - ann.y1MM)
        if (ann.outline) {
          lines.push(
            `    <rect x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" fill="none" stroke="${escXml(contrast)}" stroke-width="${(ann.strokeMM + 0.3).toFixed(3)}"/>`,
          )
        }
        lines.push(
          `    <rect x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${w.toFixed(3)}" height="${h.toFixed(3)}" fill="none" stroke="${escXml(ann.color)}" stroke-width="${ann.strokeMM.toFixed(3)}"/>`,
        )
      } else if (ann.kind === 'text') {
        const fmm = (ann.fontPt ?? 8) * PT_TO_MM
        lines.push(
          `    ${svgOutlinedText({
            x: ann.x1MM,
            y: ann.y1MM + fmm * 0.85,
            text: ann.text ?? 'Label',
            fontFamily: 'Arial, sans-serif',
            fontSize: fmm,
            fontWeight: ann.bold ? '700' : '500',
            fill: ann.color,
            outlineColor: ann.outline ? contrast : undefined,
            outlineWidth: 0.32,
          })}`,
        )
      }
    }
    lines.push(`  </g>`)
  }

  // Labels layer
  if (labelConfig.enabled) {
    lines.push(`  <g id="layer-labels">`)
    const fmm = labelConfig.sizePt * PT_TO_MM
    panels.forEach((panel, idx) => {
      const rect = rects[idx]
      if (!rect) return
      const text = formatLabel(panel.label, labelConfig.style)
      const tw = text.length * fmm * 0.62
      const th = fmm * 0.85
      const box = computeLabelBoxMM(rect, labelConfig, tw, th, canvasW, canvasH)
      if (labelConfig.backdrop !== 'none') {
        const bx = fmm * 0.28
        const by = fmm * 0.16
        const fillHex = labelConfig.backdrop === 'white' ? '#ffffff' : '#0f1115'
        const fillOp = labelConfig.backdrop === 'white' ? '0.88' : '0.68'
        lines.push(
          `    <rect x="${(box.xMM - bx).toFixed(3)}" y="${(box.yMM - by).toFixed(3)}" width="${(tw + bx * 2).toFixed(3)}" height="${(th + by * 2).toFixed(3)}" rx="0.6" fill="${fillHex}" fill-opacity="${fillOp}"/>`,
        )
      }
      lines.push(
        `    <text x="${box.xMM.toFixed(3)}" y="${(box.yMM + th).toFixed(3)}" font-family="${escXml(labelConfig.font)}, Arial, sans-serif" font-size="${fmm.toFixed(3)}" font-weight="${labelConfig.bold ? '700' : '400'}" fill="${escXml(labelConfig.color)}">${escXml(text)}</text>`,
      )
    })
    lines.push(`  </g>`)
  }

  lines.push(`</svg>`)
  return lines.join('\n')
}

export function downloadFigureSvg(input: FigureRenderInput, dpi: number, prefix = 'figscale'): void {
  const svg = buildEditableSvg(input, dpi)
  triggerDownload(
    new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    `${prefix}-editable-${round1(input.canvasW)}x${round1(input.canvasH)}mm.svg`,
  )
}

/* ---------------- 单文件交互式审稿验证 HTML（BioInfograph × Nature Source Data） ---------------- */

/**
 * 为交互式审稿自证包生成像素严格 1:1 对齐的「未裁切原始图 vs 处理后图」对比对：
 * - 若面板裁切了底部仪器黑条或旋转了 90°/180°/270°，按同一坐标系对齐两张图，
 *   并在处理后图的裁切带标注 `Cropped strip (-Npx)`，确保拖动对比滑块时每个像素完全重合不错位。
 */
export function buildAlignedComparePair(
  fig: FigureItem,
  adj: PanelAdjustments,
  maxWidth = 760,
): { rawUrl: string; procUrl: string; width: number; height: number } {
  const proc = getProcessedCanvas(fig, adj)
  const crop = clamp(Math.round(adj.cropBottomPx), 0, Math.max(0, fig.height - 20))
  const rot = adj.rotation

  if (crop === 0 && rot === 0) {
    return {
      rawUrl: makeThumbnail(fig.canvas, maxWidth),
      procUrl: makeThumbnail(proc, maxWidth),
      width: fig.width,
      height: fig.height,
    }
  }

  const swap = rot === 90 || rot === 270
  const outW = swap ? fig.height : fig.width
  const outH = swap ? fig.width : fig.height

  // 1) 将完整未裁切原图按面板旋转角摆放至同一输出坐标系
  const rawAligned = createCanvas(outW, outH)
  const rctx = ctx2d(rawAligned)
  rctx.save()
  if (rot === 90) {
    rctx.translate(outW, 0)
    rctx.rotate(Math.PI / 2)
  } else if (rot === 180) {
    rctx.translate(outW, outH)
    rctx.rotate(Math.PI)
  } else if (rot === 270) {
    rctx.translate(0, outH)
    rctx.rotate(-Math.PI / 2)
  }
  rctx.drawImage(fig.canvas, 0, 0)
  rctx.restore()

  // 2) 将处理后图精准叠放到未裁切原图的对应偏移位置，裁切区域用透明遮罩标注
  const procAligned = createCanvas(outW, outH)
  const pctx = ctx2d(procAligned)
  pctx.fillStyle = '#0f1218'
  pctx.fillRect(0, 0, outW, outH)

  let dx = 0
  let dy = 0
  let stripRect = { x: 0, y: 0, w: 0, h: 0 }
  if (rot === 0) {
    dx = 0
    dy = 0
    stripRect = { x: 0, y: outH - crop, w: outW, h: crop }
  } else if (rot === 90) {
    dx = crop
    dy = 0
    stripRect = { x: 0, y: 0, w: crop, h: outH }
  } else if (rot === 180) {
    dx = 0
    dy = crop
    stripRect = { x: 0, y: 0, w: outW, h: crop }
  } else {
    dx = 0
    dy = 0
    stripRect = { x: outW - crop, y: 0, w: crop, h: outH }
  }

  pctx.drawImage(proc, dx, dy)
  if (crop > 0 && stripRect.w > 0 && stripRect.h > 0) {
    pctx.save()
    pctx.fillStyle = 'rgba(20, 24, 33, 0.92)'
    pctx.fillRect(stripRect.x, stripRect.y, stripRect.w, stripRect.h)
    pctx.strokeStyle = 'rgba(96, 165, 250, 0.55)'
    pctx.lineWidth = Math.max(2, Math.round(Math.min(outW, outH) * 0.0025))
    pctx.strokeRect(stripRect.x + 1, stripRect.y + 1, Math.max(1, stripRect.w - 2), Math.max(1, stripRect.h - 2))
    const fontPx = Math.max(14, Math.min(34, Math.round(Math.min(stripRect.w, stripRect.h) * 0.34)))
    pctx.font = `600 ${fontPx}px Arial, sans-serif`
    pctx.fillStyle = '#93c5fd'
    pctx.textAlign = 'center'
    pctx.textBaseline = 'middle'
    const label = `Cropped strip (-${crop} px)`
    if (stripRect.w >= stripRect.h) {
      pctx.fillText(label, stripRect.x + stripRect.w / 2, stripRect.y + stripRect.h / 2)
    } else {
      pctx.translate(stripRect.x + stripRect.w / 2, stripRect.y + stripRect.h / 2)
      pctx.rotate(-Math.PI / 2)
      pctx.fillText(label, 0, 0)
    }
    pctx.restore()
  }

  return {
    rawUrl: makeThumbnail(rawAligned, maxWidth),
    procUrl: makeThumbnail(procAligned, maxWidth),
    width: outW,
    height: outH,
  }
}

export function buildReviewerHtml(params: {
  sheetTitle: string
  input: FigureRenderInput
  dpi: number
  legendText: string
  methodsDisclosure: string
  quality: QualityReport
  checklist: IntegrityChecklist
}): string {
  const { sheetTitle, input, dpi, legendText, methodsDisclosure, quality, checklist } = params
  const duplications = quality.duplications
  const automatedOk = quality.errorCount === 0 && quality.warnCount === 0
  const authorDone = checklist.cvdChecked && checklist.rawArchived && checklist.ethicsVerified
  const statusBanner =
    duplications.length > 0
      ? `FLAG · ${duplications.length} Duplication Conflict(s) Detected`
      : !automatedOk
        ? `REVIEW · ${quality.errorCount} Error(s), ${quality.warnCount} Warning(s) Flagged`
        : authorDone
          ? 'VERIFIED · Automated Checks Passed & Author Confirmed'
          : 'PENDING · Automated Checks Passed (Awaiting Author Checklist Sign-Off)'
  const statusClass = duplications.length > 0 || !automatedOk ? 'err' : authorDone ? 'ok' : ''
  // 尊重用户所选 DPI（上限 300 DPI 以保持离线单文件可顺畅分享）
  const previewDpi = clamp(Math.round(dpi || 300), 150, 300)
  const finalCanvas = renderFigureToCanvas(input, previewDpi)
  const finalUrl = finalCanvas.toDataURL('image/png')

  // 生成所有面板像素对齐的「未裁切原始图 vs 处理后图」数据
  const sourceCards = input.panels
    .map((p) => {
      const fig = p.figureId ? input.figureMap.get(p.figureId) : undefined
      if (!fig) return null
      const aligned = buildAlignedComparePair(fig, p.adjustments, 760)
      return {
        label: formatLabel(p.label, input.labelConfig.style),
        name: fig.name,
        dims: `${fig.width}×${fig.height} px`,
        sha256: fig.sha256 ?? 'procedural-sample',
        calib: fig.calibrationSource ?? (fig.umPerPx ? `${(fig.umPerPx * 1000).toFixed(1)} nm/px` : 'uncalibrated'),
        window: `Min ${p.adjustments.minVal} / Max ${p.adjustments.maxVal} / γ=${p.adjustments.gamma.toFixed(2)}${p.adjustments.invert ? ' · Invert' : ''}`,
        lut: SCIENTIFIC_LUTS[p.adjustments.lut].short,
        cropBottom: p.adjustments.cropBottomPx,
        rotation: p.adjustments.rotation,
        locked: p.adjustments.lutLocked,
        rawUrl: aligned.rawUrl,
        procUrl: aligned.procUrl,
        aspect: `${aligned.width} / ${aligned.height}`,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escXml(sheetTitle)} — FigScale v3 Reviewer Integrity Package</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC",sans-serif;background:#16171a;color:#eceef2;line-height:1.55}
  header{padding:16px 28px;border-bottom:1px solid #2e313a;background:#1e2025;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px}
  h1{margin:0;font-size:16px;font-weight:600}
  .meta{font-size:12px;color:#969ba8}
  main{max-width:1180px;margin:24px auto;padding:0 24px 60px}
  .card{background:#1e2025;border:1px solid #2e313a;border-radius:6px;padding:18px;margin-bottom:20px}
  .card h2{margin:0 0 12px;font-size:14px;font-weight:600}
  .figure-wrap{background:#fff;padding:10px;border-radius:4px;overflow:auto;text-align:center}
  .figure-wrap img{max-width:100%;height:auto;display:block;margin:0 auto}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}
  .cmp{position:relative;background:#0d0e11;overflow:hidden;border-radius:4px;border:1px solid #343843;user-select:none}
  .cmp img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
  .cmp .top{clip-path:inset(0 50% 0 0)}
  .cmp input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;z-index:5}
  .cmp .line{position:absolute;top:0;bottom:0;left:50%;width:2px;background:#2563eb;pointer-events:none;z-index:4}
  .tag{position:absolute;top:6px;padding:2px 6px;border-radius:3px;font-size:10px;font-weight:600;z-index:3;pointer-events:none}
  .tag-l{left:6px;background:rgba(15,17,22,.82);color:#fff}
  .tag-r{right:6px;background:#2563eb;color:#fff}
  .kv{margin-top:8px;font-size:11.5px;color:#a2a7b4}
  .kv div{display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid #282b33}
  .sha{font-family:monospace;font-size:10px;word-break:break-all;text-align:right;max-width:70%}
  .ok{color:#4ade80}.err{color:#f87171}
  pre{white-space:pre-wrap;background:#16171a;border:1px solid #2e313a;padding:12px;border-radius:4px;font-size:12px;color:#d8dce4;margin:8px 0 0}
</style>
</head>
<body>
<header>
  <div>
    <h1>${escXml(sheetTitle)} · Reviewer Source-Data &amp; Integrity Package</h1>
    <div class="meta">Generated locally offline by FigScale v3 · ${round1(input.canvasW)} × ${round1(input.canvasH)} mm @ ${previewDpi} DPI · ${new Date().toISOString()}</div>
  </div>
  <div class="meta ${statusClass}">
    ${escXml(statusBanner)}
  </div>
</header>
<main>
  <section class="card">
    <h2>1. Assembled Publication Figure</h2>
    <div class="figure-wrap"><img src="${finalUrl}" alt="Assembled Figure"/></div>
    <pre>${escXml(legendText)}</pre>
  </section>
  <section class="card">
    <h2>2. QUAREP-LiMi Methods &amp; Integrity Disclosure</h2>
    <pre>${escXml(methodsDisclosure)}</pre>
  </section>
  <section class="card">
    <h2>3. Interactive Source-Data Verification (Drag Slider: Left = Unmodified Raw · Right = Processed)</h2>
    <div class="grid">
      ${sourceCards
        .map(
          (c, i) => `<div>
        <div class="cmp" id="cmp-${i}" style="aspect-ratio:${c.aspect}">
          <img src="${c.procUrl}" alt="Processed ${escXml(c.label)}"/>
          <img class="top" src="${c.rawUrl}" alt="Raw ${escXml(c.label)}"/>
          <div class="line"></div>
          <span class="tag tag-l">Raw (${escXml(c.label)})</span>
          <span class="tag tag-r">Processed</span>
          <input type="range" min="0" max="100" value="50" oninput="var p=this.parentElement;p.querySelector('.top').style.clipPath='inset(0 '+(100-this.value)+'% 0 0)';p.querySelector('.line').style.left=this.value+'%';"/>
        </div>
        <div class="kv">
          <div><span>Panel ${escXml(c.label)}</span><strong>${escXml(c.name)}</strong></div>
          <div><span>Dimensions</span><span>${escXml(c.dims)}</span></div>
          <div><span>Linear Window</span><span>${escXml(c.window)}${c.locked ? ' · Locked' : ''}</span></div>
          <div><span>LUT / Strip Crop / Rot</span><span>${escXml(c.lut)} / −${c.cropBottom}px / ${c.rotation}°</span></div>
          <div><span>Calibration</span><span>${escXml(c.calib)}</span></div>
          <div><span>Source SHA-256</span><span class="sha" title="${escXml(c.sha256)}">${escXml(c.sha256)}</span></div>
        </div>
      </div>`,
        )
        .join('')}
    </div>
  </section>
</main>
</body>
</html>`
}

export function downloadReviewerHtml(params: {
  sheetTitle: string
  input: FigureRenderInput
  dpi: number
  legendText: string
  methodsDisclosure: string
  quality: QualityReport
  checklist: IntegrityChecklist
}): void {
  const html = buildReviewerHtml(params)
  triggerDownload(
    new Blob([html], { type: 'text/html;charset=utf-8' }),
    `figscale-reviewer-package-${round1(params.input.canvasW)}x${round1(params.input.canvasH)}mm.html`,
  )
}

/* ---------------- 印刷级矢量 PDF 导出（按需懒加载 jsPDF） ---------------- */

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

function drawPdfColorbar(
  doc: jsPDF,
  lutId: ScientificLutId,
  cb: { x: number; y: number; w: number; h: number; fontPt: number },
): void {
  const def = SCIENTIFIC_LUTS[lutId]
  if (!def?.table) return
  const slices = 64
  for (let i = 0; i < slices; i++) {
    const idx = Math.min(255, Math.round(((slices - 1 - i) / Math.max(1, slices - 1)) * 255))
    const r = def.table[idx * 3]
    const g = def.table[idx * 3 + 1]
    const b = def.table[idx * 3 + 2]
    const sy = cb.y + (i / slices) * cb.h
    const sh = cb.h / slices + 0.06
    doc.setFillColor(r, g, b)
    doc.rect(cb.x, sy, cb.w, sh, 'F')
  }
  doc.setDrawColor(255, 255, 255)
  doc.setLineWidth(0.24)
  doc.rect(cb.x, cb.y, cb.w, cb.h, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(cb.fontPt)
  const fmm = cb.fontPt * PT_TO_MM
  const maxW = doc.getTextWidth('Max')
  const minW = doc.getTextWidth('Min')
  const maxX = cb.x - 0.85 - maxW
  const maxY = cb.y + fmm * 0.82
  const minX = cb.x - 0.85 - minW
  const minY = cb.y + cb.h

  const drawOutlinedText = (txt: string, tx: number, ty: number) => {
    doc.setTextColor(0, 0, 0)
    for (const [ox, oy] of [
      [-0.12, 0],
      [0.12, 0],
      [0, -0.12],
      [0, 0.12],
    ]) {
      doc.text(txt, tx + ox, ty + oy)
    }
    doc.setTextColor(255, 255, 255)
    doc.text(txt, tx, ty)
  }

  drawOutlinedText('Max', maxX, maxY)
  drawOutlinedText('Min', minX, minY)
}

function renderUnicodeHeaderTagTile(
  tag: string,
): { dataUrl: string; widthMM: number; heightMM: number } {
  const ss = 600 / 96
  const fontPx = 6.8 * PT_TO_PX * ss
  const font = `700 ${fontPx}px "PingFang SC", "Microsoft YaHei", Arial, sans-serif`
  const probe = ctx2d(createCanvas(4, 4))
  probe.font = font
  const twPx = probe.measureText(tag).width
  const padXPx = mmToPx(1.1) * ss
  const padYPx = mmToPx(0.65) * ss
  const boxWPx = Math.max(4, Math.ceil(twPx + padXPx * 2))
  const boxHPx = Math.max(4, Math.ceil(fontPx + padYPx * 1.6))

  const tile = createCanvas(boxWPx, boxHPx)
  const ctx = ctx2d(tile)
  ctx.fillStyle = 'rgba(15, 17, 22, 0.78)'
  ctx.fillRect(0, 0, boxWPx, boxHPx)
  ctx.font = font
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(tag, padXPx, boxHPx / 2 + fontPx * 0.04)

  const pxPerMM = mmToPx(1) * ss
  return {
    dataUrl: tile.toDataURL('image/png'),
    widthMM: boxWPx / pxPerMM,
    heightMM: boxHPx / pxPerMM,
  }
}

export async function buildFigurePdf(input: FigureRenderInput, dpi: number): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import('jspdf')
  const { canvasW, canvasH, rects, panels, figureMap, labelConfig, scaleBarConfig, insets, annotations } = input
  const orientation = canvasW >= canvasH ? 'landscape' : 'portrait'
  const doc = new JsPDF({
    orientation,
    unit: 'mm',
    format: [canvasW, canvasH],
    compress: true,
  })

  doc.setFillColor(255, 255, 255)
  doc.rect(0, 0, canvasW, canvasH, 'F')

  panels.forEach((panel, idx) => {
    const rect = rects[idx]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    const href = panelTileDataUrl(panel, figure, rect, dpi)
    doc.addImage(href, 'PNG', rect.x, rect.y, rect.w, rect.h, undefined, 'FAST')

    if (panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
      drawPdfColorbar(doc, panel.adjustments.lut, computeColorbarBoxMM(rect))
    }

    const tag = panel.headerTag?.trim()
    if (tag) {
      if (isLatin1(tag)) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(6.8)
        const tw = doc.getTextWidth(tag)
        const bw = tw + 2.2
        const bh = 3.2
        const bx = rect.x + rect.w - 1.2 - bw
        const by = rect.y + 1.2
        doc.setFillColor(15, 17, 22)
        doc.rect(bx, by, bw, bh, 'F')
        doc.setTextColor(255, 255, 255)
        doc.text(tag, bx + 1.1, by + 2.3)
      } else {
        const tile = renderUnicodeHeaderTagTile(tag)
        const bx = rect.x + rect.w - 1.2 - tile.widthMM
        const by = rect.y + 1.2
        doc.addImage(tile.dataUrl, 'PNG', bx, by, tile.widthMM, tile.heightMM, undefined, 'FAST')
      }
    }
  })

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
      if (barMM > 0) drawPdfScaleBar(doc, panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, false)
    })
  }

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

    doc.setDrawColor(ir, ig, ib)
    doc.setLineWidth(Math.max(0.24, inset.borderMM * 0.85))
    doc.rect(roiRect.x, roiRect.y, roiRect.w, roiRect.h, 'S')

    if (inset.connect) {
      doc.setLineWidth(Math.max(0.2, inset.borderMM * 0.65))
      for (const [a, b] of connectorPairs(roiRect, box)) {
        doc.line(a.x, a.y, b.x, b.y)
      }
    }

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
        const ss = 600 / 96
        const fontPx = fontPt * PT_TO_PX * ss
        const probe = ctx2d(createCanvas(4, 4))
        probe.font = `${ann.bold ? 700 : 500} ${fontPx}px Arial, "PingFang SC", "Microsoft YaHei", sans-serif`
        const wMM = Math.max(8, probe.measureText(txt).width / (mmToPx(1) * ss) + 3)
        const hMM = Math.max(5, fontPt * PT_TO_MM * 1.6 + 2)
        const tmp = createCanvas(Math.ceil(mmToPx(wMM) * ss), Math.ceil(mmToPx(hMM) * ss))
        drawAnnotation(ctx2d(tmp), { ...ann, x1MM: 1, y1MM: 1 }, ss)
        doc.addImage(tmp.toDataURL('image/png'), 'PNG', ann.x1MM - 1, ann.y1MM - 1, wMM, hMM)
      }
    }
  }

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
        doc.roundedRect(box.xMM - bx, box.yMM - by, textW + bx * 2, textH + by * 2, 0.6, 0.6, 'F')
      }

      doc.setTextColor(lr, lg, lb)
      doc.text(text, box.xMM, box.yMM + textH)
    })
  }

  return doc
}

export async function downloadFigurePdf(
  input: FigureRenderInput,
  dpi: number,
  prefix = 'figscale',
): Promise<void> {
  const doc = await buildFigurePdf(input, dpi)
  doc.save(`${prefix}-vector-${dpi}dpi-${round1(input.canvasW)}x${round1(input.canvasH)}mm.pdf`)
}

export async function downloadSinglePanel(
  panel: PanelSlot,
  figure: FigureItem,
  rect: MmRect,
  scaleBarConfig: ScaleBarConfig,
  dpi: number,
): Promise<void> {
  const supersample = dpi / 96
  const px = (mm: number) => mmToPx(mm) * supersample
  const w = Math.max(2, Math.round((rect.w / MM_PER_INCH) * dpi))
  const h = Math.max(2, Math.round((rect.h / MM_PER_INCH) * dpi))
  const canvas = createCanvas(w, h)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  drawViewport(ctx, getProcessedCanvas(figure, panel.adjustments), w, h, panel.fit, panel.viewport)

  const localRect: MmRect = { x: 0, y: 0, w: rect.w, h: rect.h }
  if (panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
    const cb = computeColorbarBoxMM(localRect)
    drawColorbar(ctx, panel.adjustments.lut, px(cb.x), px(cb.y), px(cb.w), px(cb.h), cb.fontPt * PT_TO_PX * supersample)
  }
  if (panel.headerTag?.trim()) {
    drawPanelHeaderTag(ctx, panel.headerTag.trim(), localRect, supersample)
  }

  if (scaleBarConfig.enabled && panel.scaleBar.enabled && figure.umPerPx) {
    const barMM = scaleBarLengthMM(
      panel.scaleBar,
      figure,
      localRect,
      panel.fit,
      panel.viewport,
      panel.adjustments,
    )
    if (barMM > 0) drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, localRect, scaleBarConfig, supersample)
  }
  const raw = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!raw) throw new Error('单面板导出失败')
  const blob = await withPngDpi(raw, dpi)
  triggerDownload(blob, `figscale-panel-${panel.label}-${dpi}dpi.png`)
}

export interface ProvenanceManifestParams {
  sheetTitle: string
  layout: LayoutState
  canvasW: number
  canvasH: number
  dpi: number
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  legendText: string
  methodsDisclosure: string
  quality: QualityReport
  checklist: IntegrityChecklist
}

export function buildProvenanceManifest(params: ProvenanceManifestParams) {
  const { quality, checklist } = params
  const automatedChecksPassed = quality.errorCount === 0 && quality.warnCount === 0
  const allAuthorConfirmed =
    checklist.cvdChecked && checklist.rawArchived && checklist.ethicsVerified
  const quarepLiMiStatus: 'verified_by_author' | 'needs_author_confirmation' | 'issues_flagged' =
    !automatedChecksPassed
      ? 'issues_flagged'
      : allAuthorConfirmed
        ? 'verified_by_author'
        : 'needs_author_confirmation'

  return {
    schema: 'figscale.provenance.v3',
    generatedAt: new Date().toISOString(),
    figureTitle: params.sheetTitle,
    offlineVerified: true,
    // 严格遵守实事求是原则：仅当全部自动质检无错无警且作者已明确勾选三项人工核验清单时才为 true
    quarepLiMiCompliant: quarepLiMiStatus === 'verified_by_author',
    quarepLiMiStatus,
    automatedChecks: {
      passed: automatedChecksPassed,
      errorCount: quality.errorCount,
      warnCount: quality.warnCount,
      passCount: quality.passCount,
      minEffectiveDpi: quality.minPanelDpi,
      findings: quality.items.map((item) => ({
        id: item.id,
        severity: item.severity,
        category: item.category,
        title: item.title,
      })),
    },
    authorChecklist: {
      cvdChecked: checklist.cvdChecked,
      rawArchived: checklist.rawArchived,
      ethicsVerified: checklist.ethicsVerified,
    },
    duplicationScreening: {
      engine: 'local-8-pose-zncc-and-patch-overlap',
      conflictCount: quality.duplications.length,
      matches: quality.duplications,
    },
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
        headerTag: p.headerTag ?? null,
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
        quarepAdjustments: p.adjustments,
        scaleBar: p.scaleBar,
      }
    }),
    insets: params.insets,
    annotations: params.annotations,
    figureLegend: params.legendText,
    methodsDisclosure: params.methodsDisclosure,
  }
}

export function downloadProvenanceJson(params: ProvenanceManifestParams): void {
  const manifest = buildProvenanceManifest(params)
  triggerDownload(
    new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
    `figscale-provenance-${round1(params.canvasW)}x${round1(params.canvasH)}mm.json`,
  )
}

/* ---------------- 多图工程 .figscale.json 存取（v3 schema） ---------------- */

interface SerializedFigure {
  id: string
  name: string
  enName?: string
  width: number
  height: number
  origin: FigureItem['origin']
  note?: string
  umPerPx: number | null
  nonMicroscopy?: boolean
  calibrationSource?: string
  sha256?: string
  dataUrl: string
}

interface SerializedProjectV3 {
  schema: 'figscale.project.v3'
  savedAt: string
  activeSheetId: string
  sheets: FigureSheet[]
  figures: SerializedFigure[]
}

export function downloadProjectFile(params: {
  sheets: FigureSheet[]
  activeSheetId: string
  figures: FigureItem[]
}): void {
  const payload: SerializedProjectV3 = {
    schema: 'figscale.project.v3',
    savedAt: new Date().toISOString(),
    activeSheetId: params.activeSheetId,
    sheets: params.sheets,
    figures: params.figures.map((f) => ({
      id: f.id,
      name: f.name,
      enName: f.enName,
      width: f.width,
      height: f.height,
      origin: f.origin,
      note: f.note,
      umPerPx: f.umPerPx,
      nonMicroscopy: f.nonMicroscopy,
      calibrationSource: f.calibrationSource,
      sha256: f.sha256,
      dataUrl: f.canvas.toDataURL('image/png'),
    })),
  }
  triggerDownload(
    new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    `figscale-manuscript-${new Date().toISOString().slice(0, 10)}.figscale.json`,
  )
}

export async function loadProjectFile(file: File): Promise<{
  sheets: FigureSheet[]
  activeSheetId: string
  figures: FigureItem[]
}> {
  const text = await file.text()
  const raw = JSON.parse(text) as Partial<SerializedProjectV3>
  if (raw.schema !== 'figscale.project.v3' || !Array.isArray(raw.figures) || !Array.isArray(raw.sheets)) {
    throw new Error('请载入有效的 FigScale v3 工程文件 (.figscale.json)')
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
      enName: sf.enName,
      width: canvas.width,
      height: canvas.height,
      canvas,
      previewUrl: makeThumbnail(canvas),
      origin: sf.origin,
      note: sf.note,
      umPerPx: sf.umPerPx,
      nonMicroscopy: sf.nonMicroscopy,
      calibrationSource: sf.calibrationSource,
      sha256: sf.sha256,
      detectedStripPx: detectInstrumentStrip(canvas),
    })
  }

  return {
    sheets: raw.sheets.map((s) => ({
      ...s,
      checklist: s.checklist ?? defaultIntegrityChecklist(),
    })),
    activeSheetId: raw.activeSheetId ?? raw.sheets[0]?.id ?? '',
    figures,
  }
}
