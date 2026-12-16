import type { ComputedLayout, LayoutState, MmRect } from '../types'

/** CSS 像素 / 毫米（96 dpi 基准） */
export const MM_TO_PX = 96 / 25.4
export const MM_PER_INCH = 25.4
export const PRINT_DPI = 300

export function mmToPx(mm: number): number {
  return mm * MM_TO_PX
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** 圆整到 0.1 显示的数值 */
export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * 由「物理宽度 + 网格列数 + 面板数量 + 面板比例」推导整块画布几何。
 * 行数由面板数量与列数自动推导（`ceil(count / cols)`），确保增删面板后 mm 布局自洽。
 */
export function computeLayout(layout: LayoutState, panelCount: number): ComputedLayout {
  const { widthMM, grid, panelAspect } = layout
  const cols = Math.max(1, Math.floor(grid.cols))
  const rows = Math.max(1, Math.ceil(Math.max(1, panelCount) / cols))
  const gap = Math.max(0, grid.gapMM)
  const maxMargin = Math.max(0, (widthMM - (cols - 1) * gap) / 2 - 1)
  const margin = clamp(grid.marginMM, 0, maxMargin)

  const panelW = Math.max(1, (widthMM - margin * 2 - (cols - 1) * gap) / cols)
  const panelH = Math.max(1, panelW / panelAspect)
  const canvasH = margin * 2 + rows * panelH + (rows - 1) * gap

  const rects: MmRect[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      rects.push({
        x: margin + c * (panelW + gap),
        y: margin + r * (panelH + gap),
        w: panelW,
        h: panelH,
      })
    }
  }

  return { canvasW: widthMM, canvasH, panelW, panelH, rects }
}

/** 在指定印刷宽度下的有效分辨率（dpi） */
export function effectiveDpi(pxWidth: number, widthMM: number): number {
  if (widthMM <= 0) return 0
  return pxWidth / (widthMM / MM_PER_INCH)
}
