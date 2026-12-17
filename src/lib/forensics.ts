import type { FigureItem, MmRect, PanelSlot } from '../types'
import { drawViewport } from './canvas'
import { getProcessedCanvas } from './imageProcessing'

export interface DuplicationMatch {
  id: string
  panelAId: string
  panelBId: string
  panelALabel: string
  panelBLabel: string
  kind: 'exact-same-asset' | 'transformed-duplicate' | 'partial-overlap'
  /** 相似度（0..1，归一化互相关 |ZNCC|，对亮度/对比度与反色不变） */
  similarity: number
  /** 检测到的几何/光度变换描述 */
  transform: string
  /** 若为局部视野重叠，标注在两张处理后图中的归一化重叠框 */
  overlapA?: { x: number; y: number; w: number; h: number }
  overlapB?: { x: number; y: number; w: number; h: number }
}

const HASH_SIZE = 32
const PATCH_GRID = 48

function downsampleGray(canvas: HTMLCanvasElement, size: number): Float32Array {
  const tmp = document.createElement('canvas')
  tmp.width = size
  tmp.height = size
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  const out = new Float32Array(size * size)
  if (!ctx) return out
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'medium'
  ctx.drawImage(canvas, 0, 0, size, size)
  const d = ctx.getImageData(0, 0, size, size).data
  for (let i = 0; i < size * size; i++) {
    out[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]
  }
  return out
}

function renderVisibleCanvas(
  processed: HTMLCanvasElement,
  panel: PanelSlot,
  rect?: MmRect,
): HTMLCanvasElement {
  const aspect = rect && rect.h > 0 ? rect.w / rect.h : processed.width / Math.max(1, processed.height)
  const w = 96
  const h = Math.max(24, Math.min(192, Math.round(w / Math.max(0.25, aspect))))
  const tmp = document.createElement('canvas')
  tmp.width = w
  tmp.height = h
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  if (ctx) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    drawViewport(ctx, processed, w, h, panel.fit, panel.viewport)
  }
  return tmp
}

/** 对 size×size 灰度图施加 8 种 D4 对称变换（0/90/180/270 × 原向/水平镜像） */
const TRANSFORM_NAMES = [
  '原向相同',
  '顺时针旋转 90°',
  '旋转 180°',
  '逆时针旋转 90°',
  '水平镜像翻转',
  '镜像 + 旋转 90°',
  '垂直镜像翻转',
  '镜像 + 旋转 270°',
] as const

function transformGray(src: Float32Array, size: number, mode: number): Float32Array {
  if (mode === 0) return src
  const dst = new Float32Array(size * size)
  const flip = mode >= 4
  const rot = mode % 4
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sx = flip ? size - 1 - x : x
      let sy = y
      let tx = sx
      let ty = sy
      if (rot === 1) {
        tx = size - 1 - sy
        ty = sx
      } else if (rot === 2) {
        tx = size - 1 - sx
        ty = size - 1 - sy
      } else if (rot === 3) {
        tx = sy
        ty = size - 1 - sx
      }
      dst[ty * size + tx] = src[y * size + x]
    }
  }
  return dst
}

/** 零均值归一化互相关（ZNCC）：对线性亮度与对比度变化不变；取绝对值可同时检出反色伪造 */
export function zncc(a: Float32Array, b: Float32Array): number {
  const n = a.length
  let meanA = 0
  let meanB = 0
  for (let i = 0; i < n; i++) {
    meanA += a[i]
    meanB += b[i]
  }
  meanA /= n
  meanB /= n
  let num = 0
  let denA = 0
  let denB = 0
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA
    const db = b[i] - meanB
    num += da * db
    denA += da * da
    denB += db * db
  }
  const denom = Math.sqrt(denA * denB)
  return denom > 1e-5 ? num / denom : 0
}

/**
 * 局部裁剪视野重叠检测（滑窗分块 |ZNCC|）：
 * 从图 A 取 5 块代表性高纹理子块（16×16 @ 48×48），在图 B 全图滑动搜索最大归一化互相关（含反色检测）。
 */
function findPartialOverlap(
  a: Float32Array,
  b: Float32Array,
  size: number,
): {
  score: number
  inverted: boolean
  rectA: { x: number; y: number; w: number; h: number }
  rectB: { x: number; y: number; w: number; h: number }
} | null {
  const patch = 16
  const probes = [
    { x: 6, y: 6 },
    { x: size - patch - 6, y: 6 },
    { x: 6, y: size - patch - 6 },
    { x: size - patch - 6, y: size - patch - 6 },
    { x: Math.floor((size - patch) / 2), y: Math.floor((size - patch) / 2) },
  ]

  let bestScore = 0
  let bestInverted = false
  let bestA = probes[0]
  let bestB = { x: 0, y: 0 }
  const patchBufA = new Float32Array(patch * patch)
  const patchBufB = new Float32Array(patch * patch)

  for (const p of probes) {
    // 提取子块 A 并检查其纹理方差（排除纯黑或空白无纹理背景误报）
    let mean = 0
    let k = 0
    for (let dy = 0; dy < patch; dy++) {
      const row = (p.y + dy) * size + p.x
      for (let dx = 0; dx < patch; dx++) {
        const v = a[row + dx]
        patchBufA[k++] = v
        mean += v
      }
    }
    mean /= k
    let variance = 0
    for (let i = 0; i < k; i++) {
      const d = patchBufA[i] - mean
      variance += d * d
    }
    if (variance / k < 90) continue

    // 在图 B 中以步长 2 滑窗搜索（提升亚像素平移召回，仍保持毫秒级）
    for (let by = 0; by <= size - patch; by += 2) {
      for (let bx = 0; bx <= size - patch; bx += 2) {
        let kb = 0
        for (let dy = 0; dy < patch; dy++) {
          const row = (by + dy) * size + bx
          for (let dx = 0; dx < patch; dx++) {
            patchBufB[kb++] = b[row + dx]
          }
        }
        const rawScore = zncc(patchBufA, patchBufB)
        const absScore = Math.abs(rawScore)
        if (absScore > bestScore) {
          bestScore = absScore
          bestInverted = rawScore < 0
          bestA = p
          bestB = { x: bx, y: by }
        }
      }
    }
  }

  if (bestScore < 0.86) return null
  return {
    score: bestScore,
    inverted: bestInverted,
    rectA: { x: bestA.x / size, y: bestA.y / size, w: patch / size, h: patch / size },
    rectB: { x: bestB.x / size, y: bestB.y / size, w: patch / size, h: patch / size },
  }
}

function bestD4Match(
  a32: Float32Array,
  b32: Float32Array,
): { score: number; mode: number; inverted: boolean } {
  let bestScore = 0
  let bestMode = 0
  let bestInverted = false
  for (let mode = 0; mode < 8; mode++) {
    const tb = transformGray(b32, HASH_SIZE, mode)
    const raw = zncc(a32, tb)
    const abs = Math.abs(raw)
    if (abs > bestScore) {
      bestScore = abs
      bestMode = mode
      bestInverted = raw < 0
    }
  }
  return { score: bestScore, mode: bestMode, inverted: bestInverted }
}

/**
 * 论文级投稿前防误贴查重引擎（参考 ASM / Proofig / Imagetwin 2023–2025 实证筛查流程）：
 * 100% 本地浏览器计算，支持 D4 8 姿态几何变换、反色伪造检测、视口缩放裁切区比对及局部视野重叠，
 * 自动豁免合理荧光拆通道组合（同一原图且明确设置了不同单通道提取模式）。
 */
export function scanPanelDuplications(
  panels: PanelSlot[],
  figureMap: Map<string, FigureItem>,
  rects?: MmRect[],
): DuplicationMatch[] {
  const active = panels
    .map((panel, index) => {
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!figure) return null
      const processed = getProcessedCanvas(figure, panel.adjustments)
      const hasZoom = panel.viewport.zoom > 1.02
      const visible = hasZoom ? renderVisibleCanvas(processed, panel, rects?.[index]) : null
      return {
        panel,
        figure,
        gray32: downsampleGray(processed, HASH_SIZE),
        gray48: downsampleGray(processed, PATCH_GRID),
        vis32: visible ? downsampleGray(visible, HASH_SIZE) : null,
        vis48: visible ? downsampleGray(visible, PATCH_GRID) : null,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  const matches: DuplicationMatch[] = []

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]

      // 合法的「一键拆通道」对照（同源图且通道提取模式不同，如 red vs green vs rgb）不误报为学术重复！
      const isLegitSplitChannel =
        a.figure.id === b.figure.id &&
        a.panel.adjustments.channelMode !== b.panel.adjustments.channelMode
      if (isLegitSplitChannel) continue

      // 1) 同源原图或相同 SHA-256 哈希被重复贴入两个面板
      const sameSource =
        a.figure.id === b.figure.id ||
        (Boolean(a.figure.sha256) &&
          a.figure.sha256 !== 'unavailable' &&
          a.figure.sha256 === b.figure.sha256)

      // 检查 8 种几何姿态（旋转/翻转 + 反色）|ZNCC|；若有视口缩放同时比对可见视野
      let best = bestD4Match(a.gray32, b.gray32)
      if (a.vis32 || b.vis32) {
        const visMatch = bestD4Match(a.vis32 ?? a.gray32, b.vis32 ?? b.gray32)
        if (visMatch.score > best.score) best = visMatch
      }

      const invSuffix = best.inverted ? ' + 反色' : ''
      const transformLabel =
        best.mode === 0
          ? best.inverted
            ? '原向反色'
            : '相同原图重复置入'
          : `${TRANSFORM_NAMES[best.mode]}${invSuffix}`

      if (sameSource && best.score >= 0.72) {
        matches.push({
          id: `dup-${a.panel.id}-${b.panel.id}`,
          panelAId: a.panel.id,
          panelBId: b.panel.id,
          panelALabel: a.panel.label,
          panelBLabel: b.panel.label,
          kind: best.mode === 0 && !best.inverted ? 'exact-same-asset' : 'transformed-duplicate',
          similarity: best.score,
          transform:
            best.mode === 0 && !best.inverted ? '相同原图重复置入' : `同源图 · ${transformLabel}`,
        })
        continue
      }

      if (best.score >= 0.84) {
        matches.push({
          id: `dup-${a.panel.id}-${b.panel.id}`,
          panelAId: a.panel.id,
          panelBId: b.panel.id,
          panelALabel: a.panel.label,
          panelBLabel: b.panel.label,
          kind: 'transformed-duplicate',
          similarity: best.score,
          transform: best.mode === 0 && !best.inverted ? TRANSFORM_NAMES[0] : transformLabel,
        })
        continue
      }

      // 2) 局部视野滑窗重叠检测（含平移裁剪重合 + 反色 + 视口缩放区域）
      let partial = findPartialOverlap(a.vis48 ?? a.gray48, b.vis48 ?? b.gray48, PATCH_GRID)
      if (!partial && (a.vis48 || b.vis48)) {
        partial = findPartialOverlap(a.gray48, b.gray48, PATCH_GRID)
      }
      if (partial) {
        matches.push({
          id: `ovl-${a.panel.id}-${b.panel.id}`,
          panelAId: a.panel.id,
          panelBId: b.panel.id,
          panelALabel: a.panel.label,
          panelBLabel: b.panel.label,
          kind: 'partial-overlap',
          similarity: partial.score,
          transform: partial.inverted ? '疑似局部视野裁剪重叠（反色）' : '疑似局部视野裁剪重叠',
          overlapA: partial.rectA,
          overlapB: partial.rectB,
        })
      }
    }
  }

  return matches
}
