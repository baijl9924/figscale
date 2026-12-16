import { useEffect, useRef } from 'react'
import type { FigureAnnotation } from '../types'
import { drawAnnotation } from '../lib/annotations'
import { clamp } from '../lib/geometry'

export function AnnotationLayer({
  annotations,
  paperW,
  paperH,
}: {
  annotations: FigureAnnotation[]
  paperW: number
  paperH: number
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

    for (const ann of annotations) {
      drawAnnotation(ctx, ann, ss)
    }
  }, [annotations, paperW, paperH])

  return (
    <canvas
      ref={ref}
      className="pointer-events-none absolute inset-0 z-[26] h-full w-full"
      style={{ width: '100%', height: '100%' }}
    />
  )
}
