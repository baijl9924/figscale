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

export interface DecodedTiffPage {
  canvas: HTMLCanvasElement
  umPerPx: number | null
  calibrationSource?: string
}

let cached: UtifApi | null = null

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

function asString(val: unknown): string {
  if (typeof val === 'string') return val
  if (Array.isArray(val)) {
    if (typeof val[0] === 'string') return val.join('\n')
    if (typeof val[0] === 'number') {
      return new TextDecoder('latin1').decode(Uint8Array.from(val as number[]))
    }
  }
  if (val instanceof Uint8Array) {
    return new TextDecoder('latin1').decode(val)
  }
  return ''
}

function rationalToNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (Array.isArray(val)) {
    if (val.length === 2 && typeof val[0] === 'number' && typeof val[1] === 'number' && val[1] !== 0) {
      return val[0] / val[1]
    }
    if (val.length >= 1) return rationalToNumber(val[0])
  }
  return null
}

function unitToUmFactor(unitRaw: string): number {
  const u = unitRaw.trim().toLowerCase()
  if (u === 'nm' || u.includes('nano')) return 0.001
  if (u === 'mm' || u.includes('milli')) return 1000
  if (u === 'cm' || u.includes('centi')) return 10000
  if (u === 'm' || u === 'meter' || u === 'metre') return 1_000_000
  // µm / um / micron
  return 1
}

/**
 * 解析科研 TIFF 私有与标准物理标尺元数据（参考 sem_io / tomo_mapper / ImageJ Wiki）：
 * 1. Zeiss SmartSEM 私有标签 `t34118` (`AP_IMAGE_PIXEL_SIZE` / `Image Pixel Size`)
 * 2. Thermo Fisher / FEI 私有标签 `t34682` (`PixelWidth=` / `HFW=`)
 * 3. OME-XML (`PhysicalSizeX="..."`) 与 ImageJ `t270` (`unit=micron` + `t282` XResolution)
 */
function extractTiffCalibration(
  ifd: TiffIfd,
  width: number,
): { umPerPx: number | null; source?: string } {
  // 1) Zeiss SmartSEM (Tag 34118)
  const zeissRaw = asString(ifd['t34118'])
  if (zeissRaw) {
    const m =
      /(?:AP_IMAGE_PIXEL_SIZE|Image Pixel Size)[^\d]*([\d.]+(?:e[+-]?\d+)?)\s*(nm|µm|um|mm|m)?/i.exec(
        zeissRaw,
      )
    if (m) {
      const val = Number(m[1])
      const factor = m[2] ? unitToUmFactor(m[2]) : val < 1e-4 ? 1_000_000 : 1
      const umPerPx = val * factor
      if (Number.isFinite(umPerPx) && umPerPx > 0) {
        return { umPerPx, source: 'Zeiss SmartSEM (Tag 34118)' }
      }
    }
  }

  // 2) Thermo Fisher / FEI xT (Tag 34682)
  const feiRaw = asString(ifd['t34682'])
  if (feiRaw) {
    const pw = /PixelWidth\s*=\s*([\d.]+(?:e[+-]?\d+)?)/i.exec(feiRaw)
    if (pw) {
      const meters = Number(pw[1])
      const umPerPx = meters * 1_000_000
      if (Number.isFinite(umPerPx) && umPerPx > 0 && umPerPx < 1e5) {
        return { umPerPx, source: 'FEI / Thermo Fisher (Tag 34682)' }
      }
    }
    const hfw = /HFW\s*=\s*([\d.]+(?:e[+-]?\d+)?)/i.exec(feiRaw)
    if (hfw && width > 0) {
      const meters = Number(hfw[1])
      const umPerPx = (meters * 1_000_000) / width
      if (Number.isFinite(umPerPx) && umPerPx > 0 && umPerPx < 1e5) {
        return { umPerPx, source: 'FEI HFW (Tag 34682)' }
      }
    }
  }

  // 3) OME-XML / ImageJ Description (Tag 270)
  const desc = asString(ifd['t270'])
  if (desc) {
    const ome = /PhysicalSizeX="([\d.]+(?:e[+-]?\d+)?)"(?:\s+PhysicalSizeXUnit="([^"]+)")?/i.exec(
      desc,
    )
    if (ome) {
      const val = Number(ome[1])
      const factor = unitToUmFactor(ome[2] ?? 'µm')
      const umPerPx = val * factor
      if (Number.isFinite(umPerPx) && umPerPx > 0) {
        return { umPerPx, source: 'OME-TIFF 元数据' }
      }
    }

    if (/ImageJ=/i.test(desc)) {
      const xRes = rationalToNumber(ifd['t282'])
      const unitMatch = /unit=([^\s\r\n]+)/i.exec(desc)
      if (xRes && xRes > 0) {
        const factor = unitMatch ? unitToUmFactor(unitMatch[1]) : 1
        const umPerPx = factor / xRes
        if (Number.isFinite(umPerPx) && umPerPx > 0 && umPerPx < 1e5) {
          return { umPerPx, source: 'ImageJ TIFF 标尺头' }
        }
      }
    }
  }

  return { umPerPx: null }
}

/**
 * 在浏览器本地把 .tif / .tiff 解码为离屏 Canvas 并自动解析科研物理标尺元数据。
 */
export async function decodeTiff(buffer: ArrayBuffer, maxPages = 12): Promise<DecodedTiffPage[]> {
  const utif = await loadUtif()
  const ifds = utif.decode(buffer)
  if (!ifds || ifds.length === 0) return []

  const pages: DecodedTiffPage[] = []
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

    const calib = extractTiffCalibration(ifd, width)
    pages.push({
      canvas,
      umPerPx: calib.umPerPx,
      calibrationSource: calib.source,
    })
  }

  return pages
}
