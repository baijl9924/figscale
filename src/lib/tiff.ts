import { createCanvas, ctx2d } from './canvas'

interface TiffIfd {
  width: number
  height: number
  [key: string]: unknown
}

interface UtifApi {
  decode(buffer: ArrayBuffer): TiffIfd[]
  decodeImage(buffer: ArrayBuffer, ifd: TiffIfd): void
  toRGBA8(ifd: TiffIfd): Uint8Array
}

let cached: UtifApi | null = null

/** utif2 是 CommonJS 包，这里做一次兼容取默认导出 */
async function loadUtif(): Promise<UtifApi> {
  if (cached) return cached
  const mod: unknown = await import('utif2')
  const holder = mod as { default?: UtifApi } & Partial<UtifApi>
  const api = (holder.default ?? holder) as UtifApi
  if (typeof api?.decode !== 'function') {
    throw new Error('TIFF 解码器初始化失败')
  }
  cached = api
  return cached
}

/**
 * 在浏览器本地把 .tif / .tiff 解码为离屏 Canvas 数组。
 * 多页 TIFF（如 z-stack）会逐帧返回，不做任何上传。
 */
export async function decodeTiff(buffer: ArrayBuffer, maxPages = 12): Promise<HTMLCanvasElement[]> {
  const utif = await loadUtif()
  const ifds = utif.decode(buffer)
  if (!ifds || ifds.length === 0) return []

  const pages: HTMLCanvasElement[] = []
  const total = Math.min(ifds.length, maxPages)

  for (let i = 0; i < total; i++) {
    const ifd = ifds[i]
    utif.decodeImage(buffer, ifd)
    const width = Math.floor(ifd.width ?? 0)
    const height = Math.floor(ifd.height ?? 0)
    if (!width || !height) continue

    const rgba = utif.toRGBA8(ifd)
    if (!rgba || rgba.length < width * height * 4) continue

    const canvas = createCanvas(width, height)
    const ctx = ctx2d(canvas)
    const pixels = new Uint8ClampedArray(rgba.length)
    pixels.set(rgba)
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0)
    pages.push(canvas)
  }

  return pages
}
