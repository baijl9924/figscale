import type { ScientificLutId } from '../types'

export interface LutDefinition {
  id: ScientificLutId
  label: string
  short: string
  citation: string
  /** 256×3 RGB 查找表（仅单通道感知色表有值；none/magenta-cyan 特殊处理） */
  table?: Uint8Array
  /** CSS 渐变预览条 */
  cssGradient?: string
}

type RgbStop = [number, number, number, number] // [pos 0..1, r, g, b]

function buildLut256(stops: RgbStop[]): Uint8Array {
  const out = new Uint8Array(256 * 3)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let s0 = stops[0]
    let s1 = stops[stops.length - 1]
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j][0] && t <= stops[j + 1][0]) {
        s0 = stops[j]
        s1 = stops[j + 1]
        break
      }
    }
    const span = Math.max(1e-6, s1[0] - s0[0])
    const f = (t - s0[0]) / span
    out[i * 3] = Math.round(s0[1] + (s1[1] - s0[1]) * f)
    out[i * 3 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * f)
    out[i * 3 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * f)
  }
  return out
}

function stopsToCss(stops: RgbStop[]): string {
  const parts = stops.map(
    ([p, r, g, b]) => `rgb(${r},${g},${b}) ${Math.round(p * 100)}%`,
  )
  return `linear-gradient(90deg, ${parts.join(', ')})`
}

// 严格依据 Crameri et al. (2020) Nature Communications & matplotlib 感知均匀色表控制点
const GRAYS_STOPS: RgbStop[] = [
  [0, 0, 0, 0],
  [1, 255, 255, 255],
]

const VIRIDIS_STOPS: RgbStop[] = [
  [0.0, 68, 1, 84],
  [0.25, 59, 82, 139],
  [0.5, 33, 145, 140],
  [0.75, 94, 201, 98],
  [1.0, 253, 231, 37],
]

const CIVIDIS_STOPS: RgbStop[] = [
  [0.0, 0, 32, 77],
  [0.25, 65, 77, 107],
  [0.5, 124, 123, 120],
  [0.75, 188, 175, 111],
  [1.0, 255, 234, 70],
]

// Fabio Crameri 'batlow' — Nature Communications (2020) 首推无伪边界、全色盲安全、灰度单调色表
const BATLOW_STOPS: RgbStop[] = [
  [0.0, 1, 25, 89],
  [0.2, 24, 69, 98],
  [0.4, 77, 114, 77],
  [0.6, 157, 141, 61],
  [0.8, 234, 158, 122],
  [1.0, 250, 204, 250],
]

const INFERNO_STOPS: RgbStop[] = [
  [0.0, 0, 0, 4],
  [0.25, 87, 16, 110],
  [0.5, 188, 55, 84],
  [0.75, 249, 142, 9],
  [1.0, 252, 255, 164],
]

export const SCIENTIFIC_LUTS: Record<ScientificLutId, LutDefinition> = {
  none: {
    id: 'none',
    label: '原始色彩',
    short: '原色',
    citation: '保持原图 RGB 通道',
  },
  'magenta-cyan': {
    id: 'magenta-cyan',
    label: '品红 / 青（双通道安全）',
    short: '品红/青',
    citation: 'PLOS Biology (Jambor et al. 2021)',
    cssGradient: 'linear-gradient(90deg, #000000 0%, #e11d9f 50%, #06d6d6 100%)',
  },
  grays: {
    id: 'grays',
    label: '纯灰度（高亮度分辨）',
    short: '灰度',
    citation: 'PLOS Biology (Jambor et al. 2021)',
    table: buildLut256(GRAYS_STOPS),
    cssGradient: stopsToCss(GRAYS_STOPS),
  },
  batlow: {
    id: 'batlow',
    label: 'Batlow（Crameri 首推）',
    short: 'Batlow',
    citation: 'Nature Communications (Crameri et al. 2020)',
    table: buildLut256(BATLOW_STOPS),
    cssGradient: stopsToCss(BATLOW_STOPS),
  },
  viridis: {
    id: 'viridis',
    label: 'Viridis（感知均匀）',
    short: 'Viridis',
    citation: 'Perceptually Uniform Sequential',
    table: buildLut256(VIRIDIS_STOPS),
    cssGradient: stopsToCss(VIRIDIS_STOPS),
  },
  cividis: {
    id: 'cividis',
    label: 'Cividis（全色盲优化）',
    short: 'Cividis',
    citation: 'PLOS ONE (Nuñez et al. 2018)',
    table: buildLut256(CIVIDIS_STOPS),
    cssGradient: stopsToCss(CIVIDIS_STOPS),
  },
  inferno: {
    id: 'inferno',
    label: 'Inferno（暗场荧光高反差）',
    short: 'Inferno',
    citation: 'Perceptually Uniform Sequential',
    table: buildLut256(INFERNO_STOPS),
    cssGradient: stopsToCss(INFERNO_STOPS),
  },
}

export const LUT_LIST: LutDefinition[] = [
  SCIENTIFIC_LUTS.none,
  SCIENTIFIC_LUTS['magenta-cyan'],
  SCIENTIFIC_LUTS.grays,
  SCIENTIFIC_LUTS.batlow,
  SCIENTIFIC_LUTS.viridis,
  SCIENTIFIC_LUTS.cividis,
  SCIENTIFIC_LUTS.inferno,
]

/** 统一物理毫米级色标条几何（画布预览 / PNG / TIFF / SVG / PDF 五端严格 1:1 一致） */
export function computeColorbarBoxMM(rect: {
  x: number
  y: number
  w: number
  h: number
}): { x: number; y: number; w: number; h: number; fontPt: number } {
  const w = Math.min(2.8, Math.max(1.8, rect.w * 0.032))
  const h = Math.min(Math.max(8, rect.h * 0.48), 24)
  const x = rect.x + rect.w - 2.2 - w
  const y = rect.y + Math.max(4.5, rect.h * 0.16)
  return { x, y, w, h, fontPt: 5.5 }
}

/** 采样 LUT 渐变停点（供可编辑 SVG `<linearGradient>` 使用） */
export function sampleLutStops(
  lutId: ScientificLutId,
  count = 17,
): Array<{ offsetPct: number; rgb: string }> {
  const def = SCIENTIFIC_LUTS[lutId]
  if (!def?.table) return []
  const stops: Array<{ offsetPct: number; rgb: string }> = []
  const n = Math.max(2, count)
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1)
    const idx = Math.min(255, Math.round(t * 255))
    const r = def.table[idx * 3]
    const g = def.table[idx * 3 + 1]
    const b = def.table[idx * 3 + 2]
    stops.push({ offsetPct: Math.round(t * 1000) / 10, rgb: `rgb(${r},${g},${b})` })
  }
  return stops
}

/** 在面板右内侧绘制精巧的科学色标条（Colorbar） */
export function drawColorbar(
  ctx: CanvasRenderingContext2D,
  lutId: ScientificLutId,
  x: number,
  y: number,
  w: number,
  h: number,
  fontPx: number,
): void {
  const def = SCIENTIFIC_LUTS[lutId]
  if (!def?.table) return
  ctx.save()
  const steps = Math.max(24, Math.min(256, Math.round(h)))
  for (let i = 0; i < steps; i++) {
    const idx = Math.min(255, Math.round(((steps - 1 - i) / Math.max(1, steps - 1)) * 255))
    const r = def.table[idx * 3]
    const g = def.table[idx * 3 + 1]
    const b = def.table[idx * 3 + 2]
    ctx.fillStyle = `rgb(${r},${g},${b})`
    const sy = y + (i / steps) * h
    const sh = h / steps + 0.6
    ctx.fillRect(x, sy, w, sh)
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  ctx.lineWidth = Math.max(1, w * 0.14)
  ctx.strokeRect(x, y, w, h)

  ctx.font = `700 ${fontPx}px Arial, Helvetica, sans-serif`
  ctx.textAlign = 'right'
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'
  ctx.lineWidth = Math.max(1, fontPx * 0.22)
  // 标签与色条间距随物理宽度等比缩放，确保 300/600 DPI 导出与 SVG/PDF 间距 1:1 一致
  const labelGap = Math.max(2, w * 0.35)
  ctx.textBaseline = 'top'
  ctx.strokeText('Max', x - labelGap, y)
  ctx.fillStyle = '#ffffff'
  ctx.fillText('Max', x - labelGap, y)

  ctx.textBaseline = 'bottom'
  ctx.strokeText('Min', x - labelGap, y + h)
  ctx.fillText('Min', x - labelGap, y + h)
  ctx.restore()
}
