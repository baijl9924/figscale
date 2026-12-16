import { createCanvas, ctx2d } from './canvas'

export interface TiffIfd {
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

function decodeBytesBestEffort(bytes: Uint8Array): string {
  // 去掉 TIFF ASCII 标签末尾的 NUL 填充字节，避免 XML 解析器报错
  let end = bytes.length
  while (end > 0 && bytes[end - 1] === 0) end--
  const slice = end === bytes.length ? bytes : bytes.subarray(0, end)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice)
  } catch {
    return new TextDecoder('latin1').decode(slice)
  }
}

function asString(val: unknown): string {
  if (typeof val === 'string') return val.replace(/\0+$/g, '')
  if (Array.isArray(val)) {
    if (typeof val[0] === 'string') return val.join('\n').replace(/\0+$/g, '')
    if (typeof val[0] === 'number') {
      return decodeBytesBestEffort(Uint8Array.from(val as number[]))
    }
  }
  if (val instanceof Uint8Array) {
    return decodeBytesBestEffort(val)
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

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&micro;/gi, 'µ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
}

/**
 * 将长度单位精确换算为 µm 系数；遇到像素/非物理单位返回 null。
 * 兼容 OME-XML 标准单位（含大小写 SI 前缀、µ U+00B5、μ U+03BC、ImageJ \\u00B5m 及 XML 实体）。
 */
export function unitToUmFactor(unitRaw: string): number | null {
  const cleaned = decodeXmlEntities(unitRaw)
    .replace(/\\u00b5/gi, 'µ')
    .replace(/\\u03bc/gi, 'μ')
    .replace(/^Âµ/i, 'µ')
    .trim()

  if (!cleaned) return 1

  // 先严格区分大小写敏感的 SI 缩写（避免 Mm/mm、Pm/pm 等混淆）
  switch (cleaned) {
    case 'fm':
      return 1e-9
    case 'pm':
      return 1e-6
    case 'Å':
    case 'Å':
      return 1e-4
    case 'nm':
      return 1e-3
    case 'µm':
    case 'μm':
    case 'um':
      return 1
    case 'mm':
      return 1e3
    case 'cm':
      return 1e4
    case 'dm':
      return 1e5
    case 'm':
      return 1e6
    case 'km':
      return 1e9
  }

  const lower = cleaned.toLowerCase()
  if (lower === 'pixel' || lower === 'pixels' || lower === 'px' || lower === 'reference frame') {
    return null
  }
  if (lower.includes('femto')) return 1e-9
  if (lower.includes('pico')) return 1e-6
  if (lower.includes('angstrom') || lower === 'a') return 1e-4
  if (lower === 'nm' || lower.includes('nano')) return 1e-3
  if (lower === 'µm' || lower === 'μm' || lower === 'um' || lower.includes('micro')) return 1
  if (lower === 'mm' || lower.includes('milli')) return 1e3
  if (lower === 'cm' || lower.includes('centi')) return 1e4
  if (lower === 'dm' || lower.includes('deci')) return 1e5
  if (lower === 'm' || lower === 'meter' || lower === 'metre') return 1e6
  if (lower === 'km' || lower.includes('kilo')) return 1e9
  if (lower === 'in' || lower === 'inch' || lower === 'inches') return 25400

  return null
}

/**
 * 与属性顺序无关的 OME-XML `<Pixels ...>` 标尺解析器（严格遵守 W3C XML 属性无序规范）：
 * - 浏览器环境优先使用原生 DOMParser 按元素属性表读取；
 * - 兼容命名空间前缀（如 `<ome:Pixels>`）、单/双引号、任意属性排列顺序及非浏览器运行环境。
 */
export function parseOmeXmlPhysicalSizeX(
  xmlRaw: string,
): { umPerPx: number; unit: string } | null {
  const xml = xmlRaw.replace(/\0+$/g, '').trim()
  if (!xml || !/PhysicalSizeX/i.test(xml)) return null

  const resolvePair = (
    sizeStr: string | null | undefined,
    unitStr: string | null | undefined,
  ): { umPerPx: number; unit: string } | null => {
    if (!sizeStr) return null
    const val = Number(sizeStr.trim())
    if (!Number.isFinite(val) || val <= 0) return null
    const unitText = unitStr?.trim() || 'µm'
    const factor = unitToUmFactor(unitText)
    if (factor === null) return null
    const umPerPx = val * factor
    if (!Number.isFinite(umPerPx) || umPerPx <= 0) return null
    return { umPerPx, unit: decodeXmlEntities(unitText) }
  }

  // 1) 浏览器原生 XML DOMParser（天然属性无序、自动解实体、支持命名空间）
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      const hasError = doc.getElementsByTagName('parsererror').length > 0
      if (!hasError) {
        const allEls = doc.getElementsByTagName('*')
        for (let i = 0; i < allEls.length; i++) {
          const el = allEls[i]
          if (el.localName.toLowerCase() !== 'pixels') continue
          let sizeVal: string | null = null
          let unitVal: string | null = null
          for (let a = 0; a < el.attributes.length; a++) {
            const attr = el.attributes[a]
            const name = attr.localName.toLowerCase()
            if (name === 'physicalsizex') sizeVal = attr.value
            else if (name === 'physicalsizexunit') unitVal = attr.value
          }
          const resolved = resolvePair(sizeVal, unitVal)
          if (resolved) return resolved
        }
      }
    } catch {
      // 容错回退到词法属性解析器（处理截断或轻微非标准 OME-XML）
    }
  }

  // 2) 属性无序词法解析回退：逐个提取 <Pixels ...> 起始标签内的全部键值对
  const pixelsTagRe = /<(?:[a-zA-Z_][\w.-]*:)?Pixels\b([^>]*?)\/?\s*>/gi
  let tagMatch: RegExpExecArray | null
  while ((tagMatch = pixelsTagRe.exec(xml)) !== null) {
    const attrsText = tagMatch[1]
    const attrs = new Map<string, string>()
    const attrRe = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    let attrMatch: RegExpExecArray | null
    while ((attrMatch = attrRe.exec(attrsText)) !== null) {
      const rawName = attrMatch[1]
      const localName = rawName.includes(':') ? rawName.slice(rawName.indexOf(':') + 1) : rawName
      const value = attrMatch[2] ?? attrMatch[3] ?? ''
      attrs.set(localName.toLowerCase(), decodeXmlEntities(value))
    }
    const resolved = resolvePair(attrs.get('physicalsizex'), attrs.get('physicalsizexunit'))
    if (resolved) return resolved
  }

  return null
}

/**
 * 解析科研 TIFF 私有与标准物理标尺元数据（参考 sem_io / tomo_mapper / ImageJ Wiki）：
 * 1. Zeiss SmartSEM 私有标签 `t34118` (`AP_IMAGE_PIXEL_SIZE` / `Image Pixel Size`)
 * 2. Thermo Fisher / FEI 私有标签 `t34682` (`PixelWidth=` / `HFW=`)
 * 3. OME-XML `<Pixels>` 属性无序解析 (`PhysicalSizeX` + `PhysicalSizeXUnit`)
 * 4. ImageJ `t270` (`unit=...` + `t282` XResolution)
 */
export function extractTiffCalibration(
  ifd: TiffIfd,
  width: number,
  fallbackDesc = '',
): { umPerPx: number | null; source?: string } {
  // 1) Zeiss SmartSEM (Tag 34118)
  const zeissRaw = asString(ifd['t34118'])
  if (zeissRaw) {
    const m =
      /(?:AP_IMAGE_PIXEL_SIZE|Image Pixel Size)[^\d]*([\d.]+(?:e[+-]?\d+)?)\s*(nm|µm|μm|um|mm|cm|m)?/i.exec(
        zeissRaw,
      )
    if (m) {
      const val = Number(m[1])
      const factor = m[2] ? (unitToUmFactor(m[2]) ?? 1) : val < 1e-4 ? 1_000_000 : 1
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

  // 3) OME-XML / ImageJ Description (Tag 270，多页 OME-TIFF 兼容回退到 IFD 0 的描述)
  const desc = asString(ifd['t270']) || fallbackDesc
  if (desc) {
    const ome = parseOmeXmlPhysicalSizeX(desc)
    if (ome) {
      return { umPerPx: ome.umPerPx, source: `OME-TIFF (${ome.unit})` }
    }

    if (/ImageJ=/i.test(desc)) {
      const xRes = rationalToNumber(ifd['t282'])
      const unitMatch = /unit=([^\s\r\n]+)/i.exec(desc)
      if (xRes && xRes > 0) {
        const factor = unitMatch ? unitToUmFactor(unitMatch[1]) : 1
        if (factor !== null) {
          const umPerPx = factor / xRes
          if (Number.isFinite(umPerPx) && umPerPx > 0 && umPerPx < 1e5) {
            return { umPerPx, source: 'ImageJ TIFF 标尺头' }
          }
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

  const firstDesc = asString(ifds[0]['t270'])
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

    const calib = extractTiffCalibration(ifd, width, i > 0 ? firstDesc : '')
    pages.push({
      canvas,
      umPerPx: calib.umPerPx,
      calibrationSource: calib.source,
    })
  }

  return pages
}
