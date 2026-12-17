import type { VisionMode } from '../types'

/**
 * Machado, Oliveira, & Fernandes (2009), IEEE TVCG — 线性 sRGB 空间 3×3 变换矩阵
 * + ITU-R BT.709 物理亮度灰度 + ImageJ HiLo 过曝/欠曝诊断模式。
 */
export const MACHADO_MATRICES: Record<Exclude<VisionMode, 'normal' | 'hilo'>, readonly number[]> = {
  grayscale: [
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
}

export const VISION_MODE_OPTIONS: Array<{
  value: VisionMode
  label: string
  short: string
  hint: string
}> = [
  { value: 'normal', label: '正常彩色视图', short: '原图', hint: '标准 sRGB 真实预览' },
  { value: 'grayscale', label: '盲审黑白打印', short: '灰度', hint: 'ITU-R BT.709 亮度灰度印刷核验' },
  { value: 'deuteranopia', label: '绿盲模拟 (Deuteranopia)', short: '绿盲', hint: 'Machado 2009 线性色觉障碍模拟' },
  { value: 'protanopia', label: '红盲模拟 (Protanopia)', short: '红盲', hint: 'Machado 2009 红锥缺失视觉模拟' },
  { value: 'tritanopia', label: '蓝盲模拟 (Tritanopia)', short: '蓝盲', hint: 'Machado 2009 蓝黄视觉障碍模拟' },
  { value: 'hilo', label: 'HiLo 过曝/欠曝体检', short: 'HiLo', hint: '蓝 = 0 死黑截断 · 红 = 255 饱和截断' },
]

const SRGB_TO_LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linToSrgbByte(lin: number): number {
  const c = lin <= 0 ? 0 : lin >= 1 ? 1 : lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055
  return Math.round(c * 255)
}

export interface PixelRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * 原位应用视觉核验滤镜：
 * - `hilo`: 经典 ImageJ / QUAREP-LiMi 诊断 LUT：图像面板内像素 <= 2 标纯蓝（欠曝截断），>= 253（含灰度纯白 255）标纯红（过曝饱和），中间调灰度显示；
 *   当传入 `imageRects` 时，面板外纸张留白保持干净极浅灰，避免干扰图像饱和度诊断。
 * - 其余模式：精确线性 RGB 空间 Machado (2009) 矩阵 / BT.709 灰度。
 */
export function applyVisionMatrixToImageData(
  imageData: ImageData,
  mode: Exclude<VisionMode, 'normal'>,
  imageRects?: PixelRect[],
): void {
  const d = imageData.data

  if (mode === 'hilo') {
    const w = imageData.width
    const h = imageData.height
    let mask: Uint8Array | null = null
    if (imageRects) {
      mask = new Uint8Array(w * h)
      for (const rect of imageRects) {
        const x0 = Math.max(0, Math.floor(rect.x))
        const y0 = Math.max(0, Math.floor(rect.y))
        const x1 = Math.min(w, Math.ceil(rect.x + rect.w))
        const y1 = Math.min(h, Math.ceil(rect.y + rect.h))
        for (let y = y0; y < y1; y++) {
          const row = y * w
          for (let x = x0; x < x1; x++) {
            mask[row + x] = 1
          }
        }
      }
    }

    const total = w * h
    for (let p = 0; p < total; p++) {
      const i = p * 4
      if (mask && mask[p] === 0) {
        // 面板外白色画板留白/边距保持中性极浅灰，不误报过曝
        d[i] = 246
        d[i + 1] = 247
        d[i + 2] = 249
        continue
      }
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      const maxC = Math.max(r, g, b)
      if (maxC >= 253) {
        d[i] = 239
        d[i + 1] = 35
        d[i + 2] = 60
      } else if (maxC <= 2) {
        d[i] = 29
        d[i + 1] = 78
        d[i + 2] = 216
      } else {
        const luma = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)
        d[i] = luma
        d[i + 1] = luma
        d[i + 2] = luma
      }
    }
    return
  }

  const m = MACHADO_MATRICES[mode]
  const m0 = m[0], m1 = m[1], m2 = m[2]
  const m3 = m[3], m4 = m[4], m5 = m[5]
  const m6 = m[6], m7 = m[7], m8 = m[8]

  for (let i = 0; i < d.length; i += 4) {
    const lr = SRGB_TO_LIN[d[i]]
    const lg = SRGB_TO_LIN[d[i + 1]]
    const lb = SRGB_TO_LIN[d[i + 2]]
    d[i] = linToSrgbByte(m0 * lr + m1 * lg + m2 * lb)
    d[i + 1] = linToSrgbByte(m3 * lr + m4 * lg + m5 * lb)
    d[i + 2] = linToSrgbByte(m6 * lr + m7 * lg + m8 * lb)
  }
}

/** 判断图像是否为实质单色/灰度图（用于拦截对 SEM/TEM/Blot 误点「一键拆荧光单通道」） */
export function isMonochromeCanvas(canvas: HTMLCanvasElement): boolean {
  const sampleW = Math.min(96, canvas.width)
  const sampleH = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * sampleW))
  const tmp = document.createElement('canvas')
  tmp.width = sampleW
  tmp.height = sampleH
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  if (!ctx) return false
  ctx.drawImage(canvas, 0, 0, sampleW, sampleH)
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data
  const total = sampleW * sampleH
  let chromatic = 0
  for (let i = 0; i < data.length; i += 4) {
    const maxC = Math.max(data[i], data[i + 1], data[i + 2])
    const minC = Math.min(data[i], data[i + 1], data[i + 2])
    if (maxC - minC > 14) chromatic++
  }
  return chromatic / Math.max(1, total) < 0.008
}

export interface ColorConflictResult {
  hasRedGreenConflict: boolean
  redRatio: number
  greenRatio: number
}

export function detectRedGreenConflict(canvas: HTMLCanvasElement): ColorConflictResult {
  const sampleW = Math.min(120, canvas.width)
  const sampleH = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * sampleW))
  const tmp = document.createElement('canvas')
  tmp.width = sampleW
  tmp.height = sampleH
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { hasRedGreenConflict: false, redRatio: 0, greenRatio: 0 }

  ctx.drawImage(canvas, 0, 0, sampleW, sampleH)
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data
  const total = sampleW * sampleH
  let redCount = 0
  let greenCount = 0

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    if (r > 135 && r - g > 48 && r - b > 55) redCount++
    if (g > 135 && g - r > 45 && g - b > 40) greenCount++
  }

  const redRatio = redCount / total
  const greenRatio = greenCount / total
  return {
    hasRedGreenConflict: redRatio > 0.008 && greenRatio > 0.008,
    redRatio,
    greenRatio,
  }
}
