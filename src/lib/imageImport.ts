import type { FigureItem } from '../types'
import { createCanvas, ctx2d, makeThumbnail } from './canvas'
import { detectInstrumentStrip } from './imageProcessing'
import { decodeTiff } from './tiff'
import { uid } from './utils'

const TIFF_RE = /\.tiff?$/i
const RASTER_RE = /\.(png|jpe?g|webp|svg)$/i

export interface ImportResult {
  figures: FigureItem[]
  errors: string[]
  calibratedNotes: string[]
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return 'unavailable'
  const hash = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function figureFromCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  origin: FigureItem['origin'],
  opts: {
    note?: string
    umPerPx?: number | null
    calibrationSource?: string
    sha256?: string
  } = {},
): FigureItem {
  const detectedStripPx = detectInstrumentStrip(canvas)
  return {
    id: uid('fig'),
    name,
    width: canvas.width,
    height: canvas.height,
    canvas,
    previewUrl: makeThumbnail(canvas),
    origin,
    note: opts.note,
    umPerPx: opts.umPerPx ?? null,
    calibrationSource: opts.calibrationSource,
    sha256: opts.sha256,
    detectedStripPx,
  }
}

async function fileToCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('位图解码失败'))
      el.src = url
    })
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    if (!width || !height) throw new Error('图片尺寸无效')
    const canvas = createCanvas(width, height)
    ctx2d(canvas).drawImage(img, 0, 0)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** 本地导入 PNG / JPG / WebP / SVG / TIF，全部在浏览器内存完成，同步计算原图 SHA-256 与 TIFF 物理标尺元数据 */
export async function importImageFiles(files: File[]): Promise<ImportResult> {
  const figures: FigureItem[] = []
  const errors: string[] = []
  const calibratedNotes: string[] = []

  for (const file of files) {
    const isTiff = TIFF_RE.test(file.name) || /tiff/i.test(file.type)
    const isRaster = RASTER_RE.test(file.name) || /^image\/(png|jpeg|webp|svg\+xml)$/i.test(file.type)

    try {
      const rawBuffer = await file.arrayBuffer()
      const hash = await sha256Hex(rawBuffer)

      if (isTiff) {
        const pages = await decodeTiff(rawBuffer)
        if (pages.length === 0) {
          errors.push(`${file.name}：TIFF 中未解析到图像`)
          continue
        }
        pages.forEach((page, index) => {
          const displayName =
            pages.length > 1 ? `${baseName(file.name)} · 第 ${index + 1} 帧` : baseName(file.name)
          if (page.umPerPx && page.calibrationSource) {
            calibratedNotes.push(
              `${displayName} 已自动读取 ${page.calibrationSource}（${(page.umPerPx * 1000).toFixed(1)} nm/px）`,
            )
          }
          figures.push(
            figureFromCanvas(page.canvas, displayName, 'imported', {
              note: page.calibrationSource ?? 'TIFF 本地解码',
              umPerPx: page.umPerPx,
              calibrationSource: page.calibrationSource,
              // 多页 TIFF 为每帧追加帧序号后缀，避免 Z-stack / 多通道不同帧被误判为同源重复
              sha256: pages.length > 1 && hash !== 'unavailable' ? `${hash}#frame-${index + 1}` : hash,
            }),
          )
        })
      } else if (isRaster) {
        const canvas = await fileToCanvas(file)
        figures.push(
          figureFromCanvas(canvas, baseName(file.name), 'imported', {
            sha256: hash,
          }),
        )
      } else {
        errors.push(`${file.name}：暂不支持该格式（支持 PNG / JPG / WebP / SVG / TIF）`)
      }
    } catch (error) {
      errors.push(`${file.name}：${error instanceof Error ? error.message : '导入失败'}`)
    }
  }

  return { figures, errors, calibratedNotes }
}
