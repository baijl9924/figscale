import { useEffect, useRef } from 'react'
import { MM_TO_PX } from '../lib/geometry'

export const RULER_SIZE = 20

interface CanvasRulersProps {
  viewportW: number
  viewportH: number
  paperW: number
  paperH: number
  canvasWMM: number
  canvasHMM: number
  zoom: number
  panX: number
  panY: number
  cursorMM: { x: number; y: number } | null
  dark: boolean
}

function chooseMajorStepMM(pxPerMM: number): { major: number; minorDiv: number } {
  if (pxPerMM >= 16) return { major: 5, minorDiv: 5 }
  if (pxPerMM >= 7) return { major: 10, minorDiv: 5 }
  if (pxPerMM >= 3.2) return { major: 20, minorDiv: 4 }
  if (pxPerMM >= 1.5) return { major: 50, minorDiv: 5 }
  return { major: 100, minorDiv: 5 }
}

/**
 * 顶部 + 左侧精密毫米刻度尺：
 * 严格同步画布 zoom/pan 变换，实时投射光标的物理毫米准星线（#DC2626）。
 */
export function CanvasRulers({
  viewportW,
  viewportH,
  paperW,
  paperH,
  canvasWMM,
  canvasHMM,
  zoom,
  panX,
  panY,
  cursorMM,
  dark,
}: CanvasRulersProps) {
  const topRef = useRef<HTMLCanvasElement>(null)
  const leftRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const dpr = window.devicePixelRatio || 1
    const pxPerMM = MM_TO_PX * zoom
    const { major, minorDiv } = chooseMajorStepMM(pxPerMM)
    const minor = major / minorDiv

    const bg = dark ? '#111317' : '#f6f7f9'
    const paperBand = dark ? 'rgba(59,130,246,0.12)' : 'rgba(29,95,224,0.07)'
    const border = dark ? 'rgba(255,255,255,0.07)' : '#e4e6ec'
    const tick = dark ? '#464d5c' : '#b2b7c4'
    const tickMajor = dark ? '#7e8699' : '#646975'
    const text = dark ? '#7e8699' : '#646975'

    // 纸张左上角在 viewport（扣除刻度尺后）内的屏幕像素位置
    const originX = viewportW / 2 + panX - (paperW * zoom) / 2
    const originY = viewportH / 2 + panY - (paperH * zoom) / 2

    // 1) 顶部水平毫米刻度尺
    const topCanvas = topRef.current
    if (topCanvas && viewportW > 0) {
      const w = Math.max(1, Math.floor(viewportW))
      topCanvas.width = Math.round(w * dpr)
      topCanvas.height = Math.round(RULER_SIZE * dpr)
      const ctx = topCanvas.getContext('2d')
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, w, RULER_SIZE)

        // 标出有效印刷纸幅区间 [0, canvasWMM]
        ctx.fillStyle = paperBand
        ctx.fillRect(originX, 0, canvasWMM * pxPerMM, RULER_SIZE)

        const startMM = Math.floor((0 - originX) / pxPerMM / minor) * minor
        const endMM = Math.ceil((w - originX) / pxPerMM / minor) * minor

        ctx.font = '9px ui-sans-serif, system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'

        for (let mm = startMM; mm <= endMM + 1e-6; mm += minor) {
          const sx = Math.round(originX + mm * pxPerMM) + 0.5
          if (sx < -2 || sx > w + 2) continue
          const isMajor = Math.abs(Math.round(mm / major) * major - mm) < 1e-4
          ctx.strokeStyle = isMajor ? tickMajor : tick
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(sx, isMajor ? 5 : 13)
          ctx.lineTo(sx, RULER_SIZE)
          ctx.stroke()
          if (isMajor) {
            ctx.fillStyle = text
            ctx.fillText(String(Math.round(mm)), sx + 2.5, 2)
          }
        }

        if (cursorMM) {
          const cx = originX + cursorMM.x * pxPerMM
          if (cx >= 0 && cx <= w) {
            ctx.strokeStyle = '#dc2626'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(cx + 0.5, 0)
            ctx.lineTo(cx + 0.5, RULER_SIZE)
            ctx.stroke()
          }
        }

        ctx.strokeStyle = border
        ctx.beginPath()
        ctx.moveTo(0, RULER_SIZE - 0.5)
        ctx.lineTo(w, RULER_SIZE - 0.5)
        ctx.stroke()
      }
    }

    // 2) 左侧垂直毫米刻度尺
    const leftCanvas = leftRef.current
    if (leftCanvas && viewportH > 0) {
      const h = Math.max(1, Math.floor(viewportH))
      leftCanvas.width = Math.round(RULER_SIZE * dpr)
      leftCanvas.height = Math.round(h * dpr)
      const ctx = leftCanvas.getContext('2d')
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, RULER_SIZE, h)

        ctx.fillStyle = paperBand
        ctx.fillRect(0, originY, RULER_SIZE, canvasHMM * pxPerMM)

        const startMM = Math.floor((0 - originY) / pxPerMM / minor) * minor
        const endMM = Math.ceil((h - originY) / pxPerMM / minor) * minor

        ctx.font = '9px ui-sans-serif, system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'

        for (let mm = startMM; mm <= endMM + 1e-6; mm += minor) {
          const sy = Math.round(originY + mm * pxPerMM) + 0.5
          if (sy < -2 || sy > h + 2) continue
          const isMajor = Math.abs(Math.round(mm / major) * major - mm) < 1e-4
          ctx.strokeStyle = isMajor ? tickMajor : tick
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(isMajor ? 5 : 13, sy)
          ctx.lineTo(RULER_SIZE, sy)
          ctx.stroke()
          if (isMajor) {
            ctx.save()
            ctx.translate(2, sy + 2.5)
            ctx.rotate(Math.PI / 2)
            ctx.fillStyle = text
            ctx.fillText(String(Math.round(mm)), 0, -10)
            ctx.restore()
          }
        }

        if (cursorMM) {
          const cy = originY + cursorMM.y * pxPerMM
          if (cy >= 0 && cy <= h) {
            ctx.strokeStyle = '#dc2626'
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(0, cy + 0.5)
            ctx.lineTo(RULER_SIZE, cy + 0.5)
            ctx.stroke()
          }
        }

        ctx.strokeStyle = border
        ctx.beginPath()
        ctx.moveTo(RULER_SIZE - 0.5, 0)
        ctx.lineTo(RULER_SIZE - 0.5, h)
        ctx.stroke()
      }
    }
  }, [viewportW, viewportH, paperW, paperH, canvasWMM, canvasHMM, zoom, panX, panY, cursorMM, dark])

  return (
    <>
      {/* 左上角毫米单位块 */}
      <div
        className="pointer-events-none absolute left-0 top-0 z-20 flex items-center justify-center border-b border-r border-[#e4e6ec] bg-[#f6f7f9] text-[9px] font-medium text-[#707584] dark:border-white/[0.07] dark:bg-[#111317] dark:text-[#7e8699]"
        style={{ width: RULER_SIZE, height: RULER_SIZE }}
      >
        mm
      </div>
      <canvas
        ref={topRef}
        className="pointer-events-none absolute top-0 z-20"
        style={{ left: RULER_SIZE, width: Math.max(0, viewportW), height: RULER_SIZE }}
      />
      <canvas
        ref={leftRef}
        className="pointer-events-none absolute left-0 z-20"
        style={{ top: RULER_SIZE, width: RULER_SIZE, height: Math.max(0, viewportH) }}
      />
    </>
  )
}
