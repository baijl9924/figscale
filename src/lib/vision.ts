import type { VisionMode } from '../types'

/**
 * Machado, Oliveira, & Fernandes (2009), IEEE TVCG
 * "A Physiologically-based Model for Simulation of Color Vision Deficiency"
 * 严重度 s = 1.0（完全二色视觉）在线性 sRGB 空间下的 3×3 变换矩阵（行优先）。
 */
export const MACHADO_MATRICES: Record<Exclude<VisionMode, 'normal'>, readonly number[]> = {
  // ITU-R BT.709 物理亮度灰度（用于盲审黑白打印核验）
  grayscale: [
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
    0.2126, 0.7152, 0.0722,
  ],
  // Deuteranopia (绿盲, s = 1.0)
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  // Protanopia (红盲, s = 1.0)
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  // Tritanopia (蓝盲, s = 1.0)
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
}

export const VISION_MODE_OPTIONS: Array<{ value: VisionMode; label: string; short: string }> = [
  { value: 'normal', label: '正常彩色视图', short: '原图' },
  { value: 'grayscale', label: '盲审黑白打印（BT.709）', short: '灰度' },
  { value: 'deuteranopia', label: '绿盲模拟（Machado 2009）', short: '绿盲' },
  { value: 'protanopia', label: '红盲模拟（Machado 2009）', short: '红盲' },
  { value: 'tritanopia', label: '蓝盲模拟（Machado 2009）', short: '蓝盲' },
]

/** 生成 SVG <feColorMatrix> 使用的 4×5 矩阵字符串（配合 color-interpolation-filters="linearRGB" 即得精确线性空间模拟） */
export function svgColorMatrixString(mode: Exclude<VisionMode, 'normal'>): string {
  const m = MACHADO_MATRICES[mode]
  return [
    m[0], m[1], m[2], 0, 0,
    m[3], m[4], m[5], 0, 0,
    m[6], m[7], m[8], 0, 0,
    0, 0, 0, 1, 0,
  ].join(' ')
}

// 预计算 sRGB <-> Linear RGB 查找表（精确 IEC 61966-2-1 gamma）
const SRGB_TO_LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  SRGB_TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linToSrgbByte(lin: number): number {
  const c = lin <= 0 ? 0 : lin >= 1 ? 1 : lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055
  return Math.round(c * 255)
}

/** 对 Canvas 原位执行精确线性 RGB 空间的 Machado 2009 色觉模拟（用于分屏对比画布与质检核验） */
export function applyVisionMatrixToImageData(
  imageData: ImageData,
  mode: Exclude<VisionMode, 'normal'>,
): void {
  const d = imageData.data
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

/**
 * 红绿色盲冲突扫描（升级自 EasyFigAssembler `quality.js:analyzePanelColors`）：
 * 降采样后统计纯红主导与纯绿主导像素占比，避免单个噪点误报。
 */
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
    // 纯红系（排除品红：要求蓝色通道远低于红色）
    if (r > 135 && r - g > 48 && r - b > 55) redCount++
    // 纯绿系（排除青色：要求蓝色通道低于绿色）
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
