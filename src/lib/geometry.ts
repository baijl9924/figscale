import type {
  ComputedLayout,
  FigureItem,
  GridPlacement,
  InsetBox,
  LayoutState,
  MmRect,
  PanelAdjustments,
  PanelSlot,
} from '../types'
import { findJournal } from './journals'

/** CSS 像素 / 毫米（96 dpi 基准） */
export const MM_TO_PX = 96 / 25.4
export const MM_PER_INCH = 25.4
export const PRINT_DPI = 300

export function mmToPx(mm: number): number {
  return mm * MM_TO_PX
}

export function pxToMm(px: number): number {
  return px / MM_TO_PX
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** 计算经过底部黑条裁切与正交旋转后的有效源图像素尺寸 */
export function effectiveSourceSize(
  figure: Pick<FigureItem, 'width' | 'height'>,
  adjustments?: PanelAdjustments,
): { width: number; height: number } {
  const cropBottom = adjustments ? clamp(Math.round(adjustments.cropBottomPx), 0, Math.max(0, figure.height - 20)) : 0
  const croppedW = figure.width
  const croppedH = Math.max(1, figure.height - cropBottom)
  const rot = adjustments?.rotation ?? 0
  if (rot === 90 || rot === 270) {
    return { width: croppedH, height: croppedW }
  }
  return { width: croppedW, height: croppedH }
}

/**
 * 跨行跨列 Spanning Grid 布局引擎（借鉴 EasyFigAssembler `layoutSpanningGrid`）：
 * 使用 2D 占位矩阵为每个面板分配 (row, col, colSpan, rowSpan)，
 * 支持统一比例与自然宽高比两种行高推导策略，所有坐标严格按印刷毫米计算。
 */
export function computeLayout(
  layout: LayoutState,
  panels: PanelSlot[],
  figureMap: Map<string, FigureItem>,
): ComputedLayout {
  const { widthMM, grid, panelAspect, aspectMode } = layout
  const cols = Math.max(1, Math.min(6, Math.floor(grid.cols)))
  const gap = Math.max(0, grid.gapMM)
  const maxMargin = Math.max(0, (widthMM - (cols - 1) * gap) / 2 - 2)
  const margin = clamp(grid.marginMM, 0, maxMargin)
  const colWidthMM = Math.max(4, (widthMM - margin * 2 - (cols - 1) * gap) / cols)
  const baseRowHeightMM = Math.max(4, colWidthMM / Math.max(0.2, panelAspect))

  if (panels.length === 0) {
    return {
      canvasW: widthMM,
      canvasH: margin * 2 + baseRowHeightMM,
      colWidthMM,
      rows: 1,
      rects: [],
      placements: [],
    }
  }

  // 1) 2D 占位矩阵排布每个面板
  const occupied: boolean[][] = []
  const placements: GridPlacement[] = []
  let maxRow = 0

  for (const panel of panels) {
    const colSpan = clamp(Math.floor(panel.colSpan || 1), 1, cols)
    const rowSpan = clamp(Math.floor(panel.rowSpan || 1), 1, 4)

    let placed = false
    let r = 0
    let c = 0

    while (!placed && r < 200) {
      let fits = c + colSpan <= cols
      if (fits) {
        for (let dr = 0; dr < rowSpan && fits; dr++) {
          const rowArr = occupied[r + dr]
          if (!rowArr) continue
          for (let dc = 0; dc < colSpan; dc++) {
            if (rowArr[c + dc]) {
              fits = false
              break
            }
          }
        }
      }

      if (fits) {
        for (let dr = 0; dr < rowSpan; dr++) {
          if (!occupied[r + dr]) occupied[r + dr] = []
          for (let dc = 0; dc < colSpan; dc++) {
            occupied[r + dr][c + dc] = true
          }
        }
        placements.push({ row: r, col: c, rowSpan, colSpan })
        maxRow = Math.max(maxRow, r + rowSpan)
        placed = true
      } else {
        c++
        if (c >= cols) {
          c = 0
          r++
        }
      }
    }

    if (!placed) {
      placements.push({ row: maxRow, col: 0, rowSpan: 1, colSpan: 1 })
      maxRow += 1
    }
  }

  // 2) 计算每行物理高度（mm）
  const rowHeights = new Array<number>(Math.max(1, maxRow)).fill(0)

  if (aspectMode === 'uniform') {
    rowHeights.fill(baseRowHeightMM)
  } else {
    panels.forEach((panel, i) => {
      const p = placements[i]
      const spanW = colWidthMM * p.colSpan + gap * (p.colSpan - 1)
      const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
      let desiredH: number
      if (fig) {
        const src = effectiveSourceSize(fig, panel.adjustments)
        desiredH = spanW * (src.height / Math.max(1, src.width))
      } else {
        desiredH = baseRowHeightMM * p.rowSpan + gap * (p.rowSpan - 1)
      }
      const perRowH = Math.max(8, (desiredH - gap * (p.rowSpan - 1)) / p.rowSpan)
      for (let dr = 0; dr < p.rowSpan; dr++) {
        rowHeights[p.row + dr] = Math.max(rowHeights[p.row + dr], perRowH)
      }
    })
    for (let r = 0; r < rowHeights.length; r++) {
      if (rowHeights[r] <= 0) rowHeights[r] = baseRowHeightMM
    }
  }

  // 3) 累加行 Y 坐标与最终面板 mm 矩形
  const rowTops: number[] = []
  let cursorY = margin
  for (let r = 0; r < rowHeights.length; r++) {
    rowTops.push(cursorY)
    cursorY += rowHeights[r] + (r < rowHeights.length - 1 ? gap : 0)
  }
  const canvasH = Math.max(10, cursorY + margin)

  const rects: MmRect[] = placements.map((p) => {
    const x = margin + p.col * (colWidthMM + gap)
    const y = rowTops[p.row]
    const w = colWidthMM * p.colSpan + gap * (p.colSpan - 1)
    let h = 0
    for (let dr = 0; dr < p.rowSpan; dr++) {
      h += rowHeights[p.row + dr]
    }
    h += gap * (p.rowSpan - 1)
    return { x, y, w, h }
  })

  return {
    canvasW: widthMM,
    canvasH,
    colWidthMM,
    rows: rowHeights.length,
    rects,
    placements,
  }
}

/**
 * 面板真实有效 DPI：计入底部黑条裁切、fill/contain 显示映射以及视口放大倍率 `viewport.zoom`！
 * 彻底修复旧版放大 400% 糊成马赛克仍虚报 338 DPI 的缺陷。
 */
export function panelEffectiveDpi(
  panel: PanelSlot,
  figure: FigureItem,
  rect: MmRect,
): { dpi: number; drawnWMM: number; drawnHMM: number; visibleSrcW: number; visibleSrcH: number } {
  const src = effectiveSourceSize(figure, panel.adjustments)
  if (rect.w <= 0 || rect.h <= 0 || src.width <= 0 || src.height <= 0) {
    return { dpi: 0, drawnWMM: 0, drawnHMM: 0, visibleSrcW: 0, visibleSrcH: 0 }
  }
  const baseScale =
    panel.fit === 'cover'
      ? Math.max(rect.w / src.width, rect.h / src.height)
      : Math.min(rect.w / src.width, rect.h / src.height)
  const mmPerSrcPx = baseScale * Math.max(1, panel.viewport.zoom)
  const drawnWMM = Math.min(rect.w, src.width * mmPerSrcPx)
  const drawnHMM = Math.min(rect.h, src.height * mmPerSrcPx)
  const visibleSrcW = drawnWMM / mmPerSrcPx
  const visibleSrcH = drawnHMM / mmPerSrcPx
  // 1 inch = 25.4 mm -> src pixels per printed inch
  const dpi = MM_PER_INCH / mmPerSrcPx
  return { dpi, drawnWMM, drawnHMM, visibleSrcW, visibleSrcH }
}

/** 局部放大框（Inset）的有效印刷 DPI */
export function insetEffectiveDpi(
  inset: InsetBox,
  figure: FigureItem,
  adjustments?: PanelAdjustments,
): number {
  if (inset.wMM <= 0 || inset.roi.w <= 0) return 0
  const src = effectiveSourceSize(figure, adjustments)
  const roiSrcPxW = inset.roi.w * src.width
  return roiSrcPxW / (inset.wMM / MM_PER_INCH)
}

export interface SmartLayoutSuggestion {
  cols: number
  aspectMode: LayoutState['aspectMode']
  spans: Array<{ colSpan: number; rowSpan: number }>
  minDpi: number
  canvasW: number
  canvasH: number
  summary: string
}

/**
 * 智能版式寻优（借鉴 EasyFigAssembler `selectSmartLayout`）：
 * 依据当前图片数量与自然宽高比，枚举 1..4 列及跨栏组合，
 * 在不超目标期刊 maxHeightMM 的前提下最大化最低有效 DPI 并保持紧凑和谐。
 */
export function computeSmartLayout(
  layout: LayoutState,
  panels: PanelSlot[],
  figureMap: Map<string, FigureItem>,
): SmartLayoutSuggestion {
  const journal = findJournal(layout.journalId)
  const count = panels.length

  interface Candidate {
    cols: number
    spans: Array<{ colSpan: number; rowSpan: number }>
    label: string
    bonus: number
  }

  const candidates: Candidate[] = []
  for (const cols of [1, 2, 3, 4]) {
    if (cols > Math.max(1, count)) continue
    const uniformSpans = panels.map(() => ({ colSpan: 1, rowSpan: 1 }))
    candidates.push({
      cols,
      spans: uniformSpans,
      label: `${cols} 列网格`,
      bonus: count === 4 && cols === 2 ? 25 : count === 3 && cols === 3 ? 20 : 0,
    })

    // 针对存在宽幅图（>1.75）或焦点主图时，测试跨栏版式
    if (cols >= 2 && count >= 3) {
      const smartSpans = panels.map((panel, idx) => {
        const fig = panel.figureId ? figureMap.get(panel.figureId) : undefined
        if (!fig) return { colSpan: 1, rowSpan: 1 }
        const src = effectiveSourceSize(fig, panel.adjustments)
        const aspect = src.width / Math.max(1, src.height)
        if (aspect > 1.85) return { colSpan: cols, rowSpan: 1 }
        if (idx === 0 && count === 3 && cols === 3) return { colSpan: 2, rowSpan: 2 }
        if (idx === 0 && count >= 5 && cols >= 3) return { colSpan: 2, rowSpan: 2 }
        return { colSpan: 1, rowSpan: 1 }
      })
      const hasSpan = smartSpans.some((s) => s.colSpan > 1 || s.rowSpan > 1)
      if (hasSpan) {
        candidates.push({
          cols,
          spans: smartSpans,
          label: `${cols} 列智能跨栏`,
          bonus: 35,
        })
      }
    }
  }

  let best: SmartLayoutSuggestion | null = null
  let bestScore = Number.NEGATIVE_INFINITY

  for (const cand of candidates) {
    const testPanels = panels.map((p, i) => ({
      ...p,
      colSpan: cand.spans[i]?.colSpan ?? 1,
      rowSpan: cand.spans[i]?.rowSpan ?? 1,
    }))
    const testLayout: LayoutState = {
      ...layout,
      aspectMode: 'natural',
      grid: { ...layout.grid, cols: cand.cols },
    }
    const comp = computeLayout(testLayout, testPanels, figureMap)

    let minDpi = Number.POSITIVE_INFINITY
    testPanels.forEach((p, i) => {
      const fig = p.figureId ? figureMap.get(p.figureId) : undefined
      if (!fig || !comp.rects[i]) return
      const { dpi } = panelEffectiveDpi(p, fig, comp.rects[i])
      minDpi = Math.min(minDpi, dpi)
    })
    if (!Number.isFinite(minDpi)) minDpi = 300

    const heightOk = comp.canvasH <= journal.maxHeightMM
    const ratioPenalty = Math.abs(comp.canvasW / Math.max(1, comp.canvasH) - 1.25) * 45
    const score =
      (heightOk ? 200 : -200 - (comp.canvasH - journal.maxHeightMM) * 2) +
      Math.min(minDpi, 600) * 0.45 +
      cand.bonus -
      ratioPenalty

    if (score > bestScore) {
      bestScore = score
      best = {
        cols: cand.cols,
        aspectMode: 'natural',
        spans: cand.spans,
        minDpi: Math.round(minDpi),
        canvasW: comp.canvasW,
        canvasH: comp.canvasH,
        summary: `${cand.label} · ${round1(comp.canvasW)}×${round1(comp.canvasH)}mm · 最低 ${Math.round(minDpi)} dpi`,
      }
    }
  }

  return (
    best ?? {
      cols: 2,
      aspectMode: 'natural',
      spans: panels.map(() => ({ colSpan: 1, rowSpan: 1 })),
      minDpi: 300,
      canvasW: layout.widthMM,
      canvasH: layout.widthMM * 0.75,
      summary: '2 列默认布局',
    }
  )
}
