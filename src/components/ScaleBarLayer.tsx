import { useEffect, useRef } from 'react'
import type { FigureItem, MmRect, PanelSlot, ScaleBarConfig } from '../types'
import { clamp } from '../lib/geometry'
import { drawScaleBar, scaleBarLengthMM } from '../lib/scalebar'

/**
 * 物理标尺叠加层：覆盖整块印刷画布，逐个面板按物理 mm 绘制标尺。
 * 标尺印刷长度由「物理长度 / 校准 × 面板显示缩放」推导，因此放大后长度自动变长、含义不变。
 */
export function ScaleBarLayer({
  rects,
  panels,
  figureMap,
  config,
  paperW,
  paperH,
}: {
  rects: MmRect[]
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  config: ScaleBarConfig
  paperW: number
  paperH: number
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
    if (!config.enabled) return

    for (let i = 0; i < panels.length; i++) {
      const rect = rects[i]
      const panel = panels[i]
      if (!rect || !panel) continue
      const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
      if (!figure || !panel.scaleBar.enabled || !figure.umPerPx) continue
      const barMM = scaleBarLengthMM(panel.scaleBar, figure, rect, panel.fit, panel.viewport)
      if (barMM <= 0) continue
      drawScaleBar(ctx, panel.scaleBar.lengthUM, barMM, rect, config, ss)
    }
  }, [rects, panels, figureMap, config, paperW, paperH])

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 z-[25] h-full w-full"
      style={{ width: '100%', height: '100%' }}
    />
  )
}
