import { useEffect, useRef } from 'react'
import type { FigureItem, InsetBox, MmRect, PanelSlot, ScaleBarConfig } from '../types'
import { clamp, mmToPx } from '../lib/geometry'
import {
  connectorPairs,
  drawInsetContent,
  insetHeightMM,
  insetMiniScaleBar,
  roiPaperMM,
  type InsetMapContext,
} from '../lib/inset'
import { drawScaleBar } from '../lib/scalebar'

/**
 * 局部放大连线框叠加层（修复旧版取消选中后源图 ROI 框消失的问题，并新增自动换算微缩标尺）。
 */
export function InsetLayer({
  rects,
  panels,
  figureMap,
  insets,
  scaleBarConfig,
  paperW,
  paperH,
  selectedInsetId,
}: {
  rects: MmRect[]
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  insets: InsetBox[]
  scaleBarConfig: ScaleBarConfig
  paperW: number
  paperH: number
  selectedInsetId: string | null
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ss = clamp(2400 / Math.max(1, Math.max(paperW, paperH)), 1.5, 3)
    const bw = Math.max(2, Math.round(paperW * ss))
    const bh = Math.max(2, Math.round(paperH * ss))
    if (canvas.width !== bw) canvas.width = bw
    if (canvas.height !== bh) canvas.height = bh

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, bw, bh)

    const px = (mm: number) => mmToPx(mm) * ss
    const strokeMmRect = (r: MmRect, color: string, widthMM: number, dash?: number[]) => {
      ctx.save()
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(1, px(widthMM))
      if (dash) ctx.setLineDash(dash.map((d) => px(d)))
      ctx.strokeRect(px(r.x), px(r.y), px(r.w), px(r.h))
      ctx.restore()
    }

    for (const inset of insets) {
      const index = panels.findIndex((p) => p.id === inset.sourcePanelId)
      if (index < 0) continue
      const rect = rects[index]
      const panel = panels[index]
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!rect || !figure) continue

      const map: InsetMapContext = {
        rect,
        figure,
        fit: panel.fit,
        viewport: panel.viewport,
        adjustments: panel.adjustments,
      }
      const roiRect = roiPaperMM(map, inset.roi)
      const hMM = insetHeightMM(inset, figure, panel.adjustments)
      const box: MmRect = { x: inset.xMM, y: inset.yMM, w: inset.wMM, h: hMM }
      const selected = inset.id === selectedInsetId

      // 1) 源图 ROI 选框：无论是否选中，始终清晰绘制（彻底修复旧版缺失问题）
      strokeMmRect(
        roiRect,
        inset.color,
        selected ? Math.max(0.32, inset.borderMM * 1.1) : Math.max(0.24, inset.borderMM * 0.85),
      )

      // 2) 连接折线
      if (inset.connect) {
        ctx.save()
        ctx.strokeStyle = inset.color
        ctx.lineWidth = Math.max(1, px(Math.max(0.2, inset.borderMM * 0.65)))
        ctx.globalAlpha = selected ? 0.95 : 0.85
        for (const [a, b] of connectorPairs(roiRect, box)) {
          ctx.beginPath()
          ctx.moveTo(px(a.x), px(a.y))
          ctx.lineTo(px(b.x), px(b.y))
          ctx.stroke()
        }
        ctx.restore()
      }

      // 3) 放大框图像内容
      const bx = px(box.x)
      const by = px(box.y)
      const bwBox = px(box.w)
      const bhBox = px(box.h)
      ctx.save()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bx, by, bwBox, bhBox)
      ctx.translate(bx, by)
      drawInsetContent(ctx, figure, inset.roi, bwBox, bhBox, panel.adjustments)
      ctx.restore()

      // 4) 放大框微缩物理标尺
      const mini = insetMiniScaleBar(inset, figure, panel.adjustments)
      if (mini && scaleBarConfig.enabled) {
        drawScaleBar(ctx, mini.lengthUM, mini.barMM, box, scaleBarConfig, ss, true)
      }

      // 5) 放大框边框
      strokeMmRect(box, inset.color, selected ? inset.borderMM * 1.45 : inset.borderMM)
    }
  }, [rects, panels, figureMap, insets, scaleBarConfig, paperW, paperH, selectedInsetId])

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 z-[25] h-full w-full"
      style={{ width: '100%', height: '100%' }}
    />
  )
}
