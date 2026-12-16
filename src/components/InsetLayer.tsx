import { useEffect, useRef } from 'react'
import type { FigureItem, InsetBox, MmRect, PanelSlot } from '../types'
import { clamp, mmToPx } from '../lib/geometry'
import {
  connectorPairs,
  drawInsetContent,
  insetHeightMM,
  roiPaperMM,
  type InsetMapContext,
} from '../lib/inset'

/**
 * 局部放大连线框（Inset Zoom）叠加层。
 * 在整块印刷画布上绘制：源面板中的 ROI 选区、连接折线、以及放大框内容与边框。
 * 放大框高度锁定 ROI 源图比例，绝不拉伸变形。
 */
export function InsetLayer({
  rects,
  panels,
  figureMap,
  insets,
  paperW,
  paperH,
  selectedInsetId,
}: {
  rects: MmRect[]
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  insets: InsetBox[]
  paperW: number
  paperH: number
  selectedInsetId: string | null
}) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ss = clamp(2600 / Math.max(1, Math.max(paperW, paperH)), 1.5, 3)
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
      }
      const roiRect = roiPaperMM(map, inset.roi)
      const hMM = insetHeightMM(inset, figure)
      const box: MmRect = { x: inset.xMM, y: inset.yMM, w: inset.wMM, h: hMM }
      const selected = inset.id === selectedInsetId

      // 连接折线
      if (inset.connect) {
        ctx.save()
        ctx.strokeStyle = inset.color
        ctx.lineWidth = Math.max(1, px(Math.max(0.18, inset.borderMM * 0.6)))
        ctx.globalAlpha = selected ? 0.95 : 0.8
        for (const [a, b] of connectorPairs(roiRect, box)) {
          ctx.beginPath()
          ctx.moveTo(px(a.x), px(a.y))
          ctx.lineTo(px(b.x), px(b.y))
          ctx.stroke()
        }
        ctx.restore()
      }

      // 放大框内容 + 白底（防止空面板透出底板）
      const bx = px(box.x)
      const by = px(box.y)
      const bwBox = px(box.w)
      const bhBox = px(box.h)
      ctx.save()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bx, by, bwBox, bhBox)
      ctx.translate(bx, by)
      drawInsetContent(ctx, figure, inset.roi, bwBox, bhBox)
      ctx.restore()

      // 放大框边框
      strokeMmRect(box, inset.color, selected ? inset.borderMM * 1.6 : inset.borderMM)
      if (selected) {
        strokeMmRect(
          { x: box.x - 0.5, y: box.y - 0.5, w: box.w + 1, h: box.h + 1 },
          inset.color,
          0.2,
          [1.2, 0.8],
        )
      }

      // ROI 选区（仅当该放大框被选中时高亮显示，避免画面杂乱）
      if (selected) {
        strokeMmRect(roiRect, inset.color, Math.max(0.22, inset.borderMM * 0.7))
      }
    }
  }, [rects, panels, figureMap, insets, paperW, paperH, selectedInsetId])

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 z-[26] h-full w-full"
      style={{ width: '100%', height: '100%' }}
    />
  )
}
