/**
 * 零依赖纯前端 Baseline TIFF 6.0 编码器（24-bit 无压缩 RGB）。
 *
 * 严格按 TIFF 6.0 规范升序写入 IFD 标签，特别是：
 * - Tag 282 (XResolution): RATIONAL [dpi, 1]
 * - Tag 283 (YResolution): RATIONAL [dpi, 1]
 * - Tag 296 (ResolutionUnit): SHORT 2 (英寸 DPI)
 * 导出的 .tif 可在 Windows 属性、macOS 预览、Photoshop、ImageJ 及所有 SCI 投稿系统中直接验真 DPI。
 */
export function encodeBaselineTiffRgb(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  dpi: number,
  software = 'FigScale v3',
): ArrayBuffer {
  const safeDpi = Math.max(1, Math.round(dpi))
  const pixelBytes = width * height * 3
  const swText = `${software}\0`
  const swBytes = new TextEncoder().encode(swText)
  // 保持 4 字节对齐，确保像素数据区对齐良好；若 ASCII <= 4 字节则补齐至外置偏移避免短值内联特例
  const paddedSwBytes = swBytes.length > 4 ? swBytes : new TextEncoder().encode(`${software.padEnd(4, ' ')}\0`)
  const swPaddedLen = (paddedSwBytes.length + 3) & ~3

  const entryCount = 13
  const headerSize = 8
  const ifdSize = 2 + entryCount * 12 + 4 // 162 bytes
  const bitsOffset = headerSize + ifdSize // 170 (even)
  const xResOffset = bitsOffset + 6 // 176 (4-byte aligned)
  const yResOffset = xResOffset + 8 // 184 (4-byte aligned)
  const swOffset = yResOffset + 8 // 192 (4-byte aligned)
  const pixelOffset = swOffset + swPaddedLen

  const totalSize = pixelOffset + pixelBytes
  const buffer = new ArrayBuffer(totalSize)
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)

  // 1. TIFF Little-Endian Header ('II', 42, IFD offset = 8)
  bytes[0] = 0x49
  bytes[1] = 0x49
  view.setUint16(2, 42, true)
  view.setUint32(4, headerSize, true)

  // 2. IFD Entries (严格按 Tag ID 升序)
  let pos = headerSize
  view.setUint16(pos, entryCount, true)
  pos += 2

  const writeEntry = (tag: number, type: number, count: number, valueOrOffset: number) => {
    view.setUint16(pos, tag, true)
    view.setUint16(pos + 2, type, true)
    view.setUint32(pos + 4, count, true)
    if (type === 3 && count === 1) {
      view.setUint16(pos + 8, valueOrOffset, true)
      view.setUint16(pos + 10, 0, true)
    } else {
      view.setUint32(pos + 8, valueOrOffset, true)
    }
    pos += 12
  }

  writeEntry(256, 4, 1, width) // ImageWidth (LONG)
  writeEntry(257, 4, 1, height) // ImageLength (LONG)
  writeEntry(258, 3, 3, bitsOffset) // BitsPerSample (3x SHORT -> [8,8,8])
  writeEntry(259, 3, 1, 1) // Compression = 1 (Uncompressed)
  writeEntry(262, 3, 1, 2) // PhotometricInterpretation = 2 (RGB)
  writeEntry(273, 4, 1, pixelOffset) // StripOffsets
  writeEntry(277, 3, 1, 3) // SamplesPerPixel = 3
  writeEntry(278, 4, 1, height) // RowsPerStrip = full image
  writeEntry(279, 4, 1, pixelBytes) // StripByteCounts
  writeEntry(282, 5, 1, xResOffset) // XResolution (RATIONAL)
  writeEntry(283, 5, 1, yResOffset) // YResolution (RATIONAL)
  writeEntry(296, 3, 1, 2) // ResolutionUnit = 2 (Inch / DPI)
  writeEntry(305, 2, paddedSwBytes.length, swOffset) // Software (ASCII)

  // Next IFD Offset = 0 (单页 TIFF)
  view.setUint32(pos, 0, true)

  // 3. Extra tag payload values
  view.setUint16(bitsOffset, 8, true)
  view.setUint16(bitsOffset + 2, 8, true)
  view.setUint16(bitsOffset + 4, 8, true)

  view.setUint32(xResOffset, safeDpi, true)
  view.setUint32(xResOffset + 4, 1, true)

  view.setUint32(yResOffset, safeDpi, true)
  view.setUint32(yResOffset + 4, 1, true)

  bytes.set(paddedSwBytes, swOffset)

  // 4. Pixel data (RGBA -> RGB)
  let dst = pixelOffset
  const totalPixels = width * height
  for (let i = 0; i < totalPixels; i++) {
    const src = i * 4
    bytes[dst++] = rgba[src]
    bytes[dst++] = rgba[src + 1]
    bytes[dst++] = rgba[src + 2]
  }

  return buffer
}
