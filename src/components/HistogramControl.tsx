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
 * 光学暗房示波器级 256 级实时像素直方图 + Min/Max 线性显示窗（OMERO.figure / ImageJ / QUAREP-LiMi）：
 * - 始终使用校准深色示波视窗，清晰呈现暗部/亮部截断区与线性/Gamma 曲线；
 * - 蓝区提示欠曝（0 截断）、红区提示过曝（255 饱和），一键自动 0.2% 无损拉伸。
 */
export function HistogramControl({
  figure,
  adjustments,
  onChange,
}: HistogramControlProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stats = useMemo(
    () => computePanelHistogram(figure, adjustments),
    [figure, adjustments],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const W = 264
    const H = 64
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(W * dpr)
    canvas.height = Math.round(H * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    // 深色校准光学示波底板（明暗主题下均具极佳可读性）
    ctx.fillStyle = '#0e1015'
    ctx.fillRect(0, 0, W, H)

    // 极细 1/4 网格参考线
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
    ctx.lineWidth = 1
    for (const frac of [0.25, 0.5, 0.75]) {
      const gx = Math.round(W * frac) + 0.5
      ctx.beginPath()
      ctx.moveTo(gx, 0)
      ctx.lineTo(gx, H)
      ctx.stroke()
    }
    const gy = Math.round(H * 0.5) + 0.5
    ctx.beginPath()
    ctx.moveTo(0, gy)
    ctx.lineTo(W, gy)
    ctx.stroke()

    const minX = (adjustments.minVal / 255) * W
    const maxX = (adjustments.maxVal / 255) * W

    // 欠曝 / 过曝截断高亮带
    if (minX > 0.5) {
      ctx.fillStyle = 'rgba(59, 130, 246, 0.22)'
      ctx.fillRect(0, 0, minX, H)
    }
    if (maxX < W - 0.5) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.22)'
      ctx.fillRect(maxX, 0, W - maxX, H)
    }

    // 256 级分布直方图（显示窗内亮银灰，窗外暗灰）
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * W
      const bh = stats.bins[i] * (H - 8)
      if (bh > 0.4) {
        const inside = i >= adjustments.minVal && i <= adjustments.maxVal
        ctx.fillStyle = inside ? 'rgba(216, 224, 240, 0.72)' : 'rgba(120, 130, 150, 0.34)'
        ctx.fillRect(x, H - bh, Math.max(1, W / 256 + 0.25), bh)
      }
    }

    // 线性 / Gamma 映射曲线
    ctx.strokeStyle = '#60a5fa'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    const invG = 1 / Math.max(0.2, adjustments.gamma)
    for (let px = 0; px <= W; px += 2) {
      const v = (px / W) * 255
      let t = (v - adjustments.minVal) / Math.max(1, adjustments.maxVal - adjustments.minVal)
      t = t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(t, invG)
      const py = H - 3 - t * (H - 6)
      if (px === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.stroke()

    // Min / Max 标尺游标线
    ctx.strokeStyle = '#3b82f6'
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(minX + 0.5, 0)
    ctx.lineTo(minX + 0.5, H)
    ctx.stroke()

    ctx.strokeStyle = '#ef4444'
    ctx.beginPath()
    ctx.moveTo(maxX - 0.5, 0)
    ctx.lineTo(maxX - 0.5, H)
    ctx.stroke()
  }, [stats, adjustments.minVal, adjustments.maxVal, adjustments.gamma])

  const overPct = (stats.overClippedRatio * 100).toFixed(1)
  const underPct = (stats.underClippedRatio * 100).toFixed(1)

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-[7px] ring-1 ring-inset ring-black/15 dark:ring-white/[0.08]">
        <canvas ref={canvasRef} className="block h-[64px] w-full" />
        <div className="flex items-center justify-between bg-[#14171f] px-2.5 py-1 text-[10px] font-medium tabular-nums text-[#8d96aa]">
          <span>欠曝 0：{underPct}%</span>
          <span className={stats.overClippedRatio > 0.025 ? 'font-semibold text-[#f87171]' : ''}>
            过曝 255：{overPct}%
          </span>
        </div>
      </div>

      <div className="space-y-1.5 pt-0.5">
        <div className="flex items-center gap-2.5">
          <span className="w-[26px] shrink-0 text-[10.5px] font-medium text-[#646975] dark:text-[#8c93a3]">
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
          <span className="w-[28px] text-right text-[11px] font-semibold tabular-nums text-[#14161c] dark:text-[#eef0f4]">
            {adjustments.minVal}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="w-[26px] shrink-0 text-[10.5px] font-medium text-[#646975] dark:text-[#8c93a3]">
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
          <span className="w-[28px] text-right text-[11px] font-semibold tabular-nums text-[#14161c] dark:text-[#eef0f4]">
            {adjustments.maxVal}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          className="fs-btn h-[26px] flex-1 text-[11px]"
          title="ImageJ 0.2%–99.8% 自动无损线性拉伸"
          onClick={() => onChange({ minVal: stats.autoMin, maxVal: stats.autoMax, gamma: 1 })}
        >
          自动 0.2%
        </button>
        <button
          type="button"
          className="fs-btn h-[26px] px-2.5 text-[11px]"
          onClick={() => onChange({ minVal: 0, maxVal: 255, gamma: 1 })}
        >
          复位 0–255
        </button>
      </div>
    </div>
  )
}
