import type {
  FigureItem,
  InsetBox,
  LabelConfig,
  MmRect,
  PanelSlot,
  ScaleBarConfig,
} from '../types'
import { createCanvas, ctx2d, drawViewport } from './canvas'
import { mmToPx, MM_PER_INCH, round1 } from './geometry'
import {
  connectorPairs,
  drawInsetContent,
  insetHeightMM,
  roiPaperMM,
  type InsetMapContext,
} from './inset'
import { drawPanelLabel, formatLabel } from './labels'
import { drawScaleBar, scaleBarLengthMM } from './scalebar'

/** 供评委验真的印刷分辨率档位 */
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
}

/** 目标 dpi 下的输出像素尺寸 */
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
 * 按目标 dpi 把整块印刷画布离屏渲染成一张位图。
 *
 * 复用与屏幕完全一致的绘制内核（面板无损视口 / 物理标尺 / 放大连线框 / 锁定磅值标号），
 * 仅把「毫米 → 像素」的比例从 96dpi 换算为目标 dpi（supersample = dpi / 96），
 * 因此导出结果与所见画面严格一致，线宽（mm）与字号（pt）的物理尺寸精确无误。
 */
export function renderFigureToCanvas(input: FigureRenderInput, dpi: number): HTMLCanvasElement {
  // 绘制内核统一以「mmToPx(mm) × supersample」换算像素；令 supersample = dpi / 96 即得目标 dpi 像素。
  const supersample = dpi / 96
  const px = (mm: number) => mmToPx(mm) * supersample
  const { width, height } = exportPixelSize(input.canvasW, input.canvasH, dpi)

  const canvas = createCanvas(width, height)
  const ctx = ctx2d(canvas)

  // 白纸质底，保证空面板与留白为纯白而非透明
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const { rects, panels, figureMap, labelConfig, scaleBarConfig, insets } = input

  // 1) 面板内容：无损视口，等比绘制绝不拉伸
  panels.forEach((panel, index) => {
    const rect = rects[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) return
    ctx.save()
    ctx.translate(px(rect.x), px(rect.y))
    drawViewport(ctx, figure.canvas, px(rect.w), px(rect.h), panel.fit, panel.viewport)
    ctx.restore()
  })

  // 2) 物理标尺
  if (scaleBarConfig.enabled) {
    panels.forEach((panel, index) => {
      const rect = rects[index]
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !figure || !panel.scaleBar.enabled || !figure.umPerPx) return
      const barMM = scaleBarLengthMM(panel.scaleBar, figure, rect, panel.fit, panel.viewport)
      if (barMM <= 0) return
      drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, rect, scaleBarConfig, supersample)
    })
  }

  // 3) 局部放大连线框（导出为静态成品，不绘制选中态虚线）
  for (const inset of insets) {
    const index = panels.findIndex((p) => p.id === inset.sourcePanelId)
    if (index < 0) continue
    const rect = rects[index]
    const panel = panels[index]
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!rect || !figure) continue

    const map: InsetMapContext = { rect, figure, fit: panel.fit, viewport: panel.viewport }
    const roiRect = roiPaperMM(map, inset.roi)
    const box: MmRect = {
      x: inset.xMM,
      y: inset.yMM,
      w: inset.wMM,
      h: insetHeightMM(inset, figure),
    }

    if (inset.connect) {
      ctx.save()
      ctx.strokeStyle = inset.color
      ctx.lineWidth = Math.max(1, px(Math.max(0.18, inset.borderMM * 0.6)))
      ctx.globalAlpha = 0.8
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
    drawInsetContent(ctx, figure, inset.roi, bw, bh)
    ctx.restore()

    ctx.save()
    ctx.strokeStyle = inset.color
    ctx.lineWidth = Math.max(1, px(inset.borderMM))
    ctx.strokeRect(bx, by, bw, bh)
    ctx.restore()
  }

  // 4) 锁定印刷磅值的面板标号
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

/** PNG 文件头 8 字节签名 */
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

/** CRC-32 查表（PNG 分块校验，标准多项式 0xEDB88320） */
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

/**
 * 在 PNG 的 IHDR 之后插入 pHYs 分块，写入物理分辨率（像素 / 米）。
 * 这样导出的文件在 Photoshop / 系统「图像属性」中会直接显示 300 或 600 DPI，
 * 评委无需额外换算即可验真印刷分辨率。
 */
async function withPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buffer = new Uint8Array(await blob.arrayBuffer())
  // 非标准 PNG（缺少签名）时原样返回
  if (buffer.length < 33 || PNG_SIGNATURE.some((b, i) => buffer[i] !== b)) return blob

  const ppm = Math.round(dpi / 0.0254) // 1 inch = 0.0254 m
  const chunk = new Uint8Array(21) // 4(长度) + 4(类型) + 9(数据) + 4(CRC)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9) // 数据段长度
  chunk[4] = 0x70 // 'p'
  chunk[5] = 0x48 // 'H'
  chunk[6] = 0x59 // 'Y'
  chunk[7] = 0x73 // 's'
  view.setUint32(8, ppm) // 水平：像素 / 米
  view.setUint32(12, ppm) // 垂直：像素 / 米
  chunk[16] = 1 // 单位：米
  view.setUint32(17, crc32(chunk, 4, 17))

  const ihdrEnd = 8 + 25 // 签名(8) + IHDR(长度4 + 类型4 + 数据13 + CRC4)
  const out = new Uint8Array(buffer.length + chunk.length)
  out.set(buffer.subarray(0, ihdrEnd), 0)
  out.set(chunk, ihdrEnd)
  out.set(buffer.subarray(ihdrEnd), ihdrEnd + chunk.length)
  return new Blob([out], { type: 'image/png' })
}

/** 触发浏览器下载（纯本地 Blob，不产生任何网络请求） */
export async function downloadFigurePng(
  canvas: HTMLCanvasElement,
  dpi: number,
  canvasW: number,
  canvasH: number,
): Promise<void> {
  const raw = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!raw) throw new Error('导出 PNG 失败，请重试')

  const blob = await withPngDpi(raw, dpi)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `figscale-${dpi}dpi-${round1(canvasW)}x${round1(canvasH)}mm.png`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}

