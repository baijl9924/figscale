import { useEffect, useRef } from 'react'
import type { LabelConfig, MmRect, PanelSlot } from '../types'
import { clamp } from '../lib/geometry'
import { drawPanelLabel, formatLabel } from '../lib/labels'

/**
 * 面板标号叠加层：覆盖整块印刷画布，严格按物理 mm 定位、按 pt 设定字号。
 * 因此无论面板如何缩放、或切换单栏 / 双栏，所有子图标号的印刷字号始终一致。
 */
export function LabelLayer({
  rects,
  panels,
  config,
  paperW,
  paperH,
  canvasW,
  canvasH,
}: {
  rects: MmRect[]
  panels: PanelSlot[]
  config: LabelConfig
  paperW: number
  paperH: number
  canvasW: number
  canvasH: number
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
      if (!rect) continue
      drawPanelLabel(ctx, formatLabel(panels[i].label, config.style), rect, config, ss, canvasW, canvasH)
    }
  }, [rects, panels, config, paperW, paperH, canvasW, canvasH])

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
      style={{ width: '100%', height: '100%' }}
    />
  )
}
