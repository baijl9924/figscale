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

/**
 * 原位应用视觉核验滤镜：
 * - `hilo`: 经典 ImageJ / QUAREP-LiMi 诊断 LUT：像素 <= 1 标纯蓝（欠曝截断），>= 254 标纯红（过曝饱和），中间调灰度显示；
 * - 其余模式：精确线性 RGB 空间 Machado (2009) 矩阵 / BT.709 灰度。
 */
export function applyVisionMatrixToImageData(
  imageData: ImageData,
  mode: Exclude<VisionMode, 'normal'>,
): void {
  const d = imageData.data

  if (mode === 'hilo') {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      const maxC = Math.max(r, g, b)
      const minC = Math.min(r, g, b)
      if (maxC >= 254 && minC >= 254) {
        // 留白底色（纯白纸底）保持极浅灰，仅对非纸张饱和高光或边缘单通道过曝标红
        d[i] = 246
        d[i + 1] = 247
        d[i + 2] = 249
      } else if (maxC >= 253) {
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
