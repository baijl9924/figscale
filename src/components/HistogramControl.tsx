import { useEffect, useMemo, useRef } from 'react'
import { computePanelHistogram } from '../lib/imageProcessing'
import type { FigureItem, PanelAdjustments } from '../types'

interface HistogramControlProps {
  figure: FigureItem
  adjustments: PanelAdjustments
  onChange: (patch: Partial<PanelAdjustments>) => void
  dark?: boolean
}

/**
 * OMERO.figure / ImageJ 显微镜级 256 级实时像素直方图 + Min/Max 线性显示窗：
 * - 实时绘制灰度/单通道分布与当前线性映射斜线；
 * - 蓝区提示欠曝（0 截断）、红区提示过曝（255 饱和），严守 QUAREP-LiMi 规范。
 */
export function HistogramControl({
  figure,
  adjustments,
  onChange,
  dark = false,
}: HistogramControlProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stats = useMemo(
    () => computePanelHistogram(figure, adjustments),
    [figure, adjustments],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const W = 244
    const H = 54
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = dark ? '#16181d' : '#f1f2f5'
    ctx.fillRect(0, 0, W, H)

    const minX = (adjustments.minVal / 255) * W
    const maxX = (adjustments.maxVal / 255) * W

    // 欠曝/过曝截断区底色
    if (minX > 0.5) {
      ctx.fillStyle = 'rgba(37, 99, 235, 0.16)'
      ctx.fillRect(0, 0, minX, H)
    }
    if (maxX < W - 0.5) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.16)'
      ctx.fillRect(maxX, 0, W - maxX, H)
    }

    // 256 级直方图柱
    ctx.fillStyle = dark ? '#7e8494' : '#646977'
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * W
      const bh = stats.bins[i] * (H - 6)
      if (bh > 0.4) {
        ctx.fillRect(x, H - bh, Math.max(1, W / 256 + 0.2), bh)
      }
    }

    // 线性/Gamma 映射曲线
    ctx.strokeStyle = '#2563eb'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    const invG = 1 / Math.max(0.2, adjustments.gamma)
    for (let px = 0; px <= W; px += 2) {
      const v = (px / W) * 255
      let t = (v - adjustments.minVal) / Math.max(1, adjustments.maxVal - adjustments.minVal)
      t = t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(t, invG)
      const py = H - 2 - t * (H - 4)
      if (px === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()

    // Min / Max 垂直标线
    ctx.strokeStyle = '#2563eb'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(minX + 0.5, 0)
    ctx.lineTo(minX + 0.5, H)
    ctx.stroke()

    ctx.strokeStyle = '#dc2626'
    ctx.beginPath()
    ctx.moveTo(maxX - 0.5, 0)
    ctx.lineTo(maxX - 0.5, H)
    ctx.stroke()
  }, [stats, adjustments.minVal, adjustments.maxVal, adjustments.gamma, dark])

  const overPct = (stats.overClippedRatio * 100).toFixed(1)
  const underPct = (stats.underClippedRatio * 100).toFixed(1)

  return (
    <div className="space-y-1.5">
      <div className="overflow-hidden rounded-[4px] border border-[#cfd2d9] dark:border-[#353944]">
        <canvas ref={canvasRef} className="block h-[54px] w-full" />
      </div>

      <div className="flex items-center justify-between text-[10px] tabular-nums text-[#6b707d] dark:text-[#969ba8]">
        <span>欠曝(0): {underPct}%</span>
        <span
          className={
            stats.overClippedRatio > 0.025 ? 'font-semibold text-[#dc2626] dark:text-[#f87171]' : ''
          }
        >
          过曝(255): {overPct}%
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="w-[26px] shrink-0 text-[10.5px] text-[#5c606c] dark:text-[#969ba8]">
            Min
          </span>
          <input
            type="range"
            className="fs-slider flex-1"
            min={0}
            max={254}
            value={adjustments.minVal}
            onChange={(e) => {
              const v = Math.min(Number(e.target.value), adjustments.maxVal - 1)
              onChange({ minVal: Math.max(0, v) })
            }}
          />
          <span className="w-[26px] text-right text-[10.5px] tabular-nums">{adjustments.minVal}</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="w-[26px] shrink-0 text-[10.5px] text-[#5c606c] dark:text-[#969ba8]">
            Max
          </span>
          <input
            type="range"
            className="fs-slider flex-1"
            min={1}
            max={255}
            value={adjustments.maxVal}
            onChange={(e) => {
              const v = Math.max(Number(e.target.value), adjustments.minVal + 1)
              onChange({ maxVal: Math.min(255, v) })
            }}
          />
          <span className="w-[26px] text-right text-[10.5px] tabular-nums">{adjustments.maxVal}</span>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          className="fs-btn h-[22px] flex-1 px-1.5 text-[10.5px]"
          title="ImageJ 0.2%–99.8% 自动无损线性拉伸"
          onClick={() => onChange({ minVal: stats.autoMin, maxVal: stats.autoMax, gamma: 1 })}
        >
          自动 0.2%
        </button>
        <button
          type="button"
          className="fs-btn h-[22px] px-2 text-[10.5px]"
          onClick={() => onChange({ minVal: 0, maxVal: 255, gamma: 1 })}
        >
          复位 0–255
        </button>
      </div>
    </div>
  )
}
