import type { FigureItem } from '../types'
import { createCanvas, ctx2d, makeThumbnail } from './canvas'
import { decodeTiff } from './tiff'
import { uid } from './utils'

const TIFF_RE = /\.tiff?$/i
const RASTER_RE = /\.(png|jpe?g|webp)$/i

export interface ImportResult {
  figures: FigureItem[]
  errors: string[]
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

function figureFromCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  origin: FigureItem['origin'],
  note?: string,
): FigureItem {
  return {
    id: uid('fig'),
    name,
    width: canvas.width,
    height: canvas.height,
    canvas,
    previewUrl: makeThumbnail(canvas),
    origin,
    note,
    // 导入图无自带物理信息，等待用户在右栏「物理标尺 → 校准」中填写
    umPerPx: null,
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

/** 本地导入 PNG / JPG / WebP / TIF，全部在浏览器内完成解码 */
export async function importImageFiles(files: File[]): Promise<ImportResult> {
  const figures: FigureItem[] = []
  const errors: string[] = []

  for (const file of files) {
    const isTiff = TIFF_RE.test(file.name) || /tiff/i.test(file.type)
    const isRaster = RASTER_RE.test(file.name) || /^image\/(png|jpeg|webp)$/i.test(file.type)

    try {
      if (isTiff) {
        const buffer = await file.arrayBuffer()
        const pages = await decodeTiff(buffer)
        if (pages.length === 0) {
          errors.push(`${file.name}：TIFF 中未解析到图像`)
          continue
        }
        pages.forEach((canvas, index) => {
          figures.push(
            figureFromCanvas(
              canvas,
              pages.length > 1 ? `${baseName(file.name)} · 第 ${index + 1} 帧` : baseName(file.name),
              'imported',
              'TIFF 本地解码',
            ),
          )
        })
      } else if (isRaster) {
        const canvas = await fileToCanvas(file)
        figures.push(figureFromCanvas(canvas, baseName(file.name), 'imported'))
      } else {
        errors.push(`${file.name}：暂不支持该格式（支持 PNG / JPG / WebP / TIF）`)
      }
    } catch (error) {
      errors.push(`${file.name}：${error instanceof Error ? error.message : '导入失败'}`)
    }
  }

  return { figures, errors }
}
