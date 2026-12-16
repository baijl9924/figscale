import { createCanvas, ctx2d } from '../canvas'
import { addGrain, addVignette, drawNucleus, mulberry32, wobblyEllipse } from './common'

const RED_CORE = 'rgba(255,214,214,0.98)'
const RED_EDGE = 'rgba(226,42,74,0.86)'
const RED_RIM = 'rgba(255,138,152,0.9)'

const GREEN = 'rgba(96,255,152,'

/**
 * 样本 ③：荧光双通道显微图
 * 刻意使用 红（细胞核）+ 绿（细胞骨架）双通道，便于后续演示红绿色盲可读性隐患。
 */
export function drawFluorescence(): HTMLCanvasElement {
  const W = 1200
  const H = 900
  const canvas = createCanvas(W, H)
  const ctx = ctx2d(canvas)
  const rng = mulberry32(0xc0ffee)

  ctx.fillStyle = '#05070a'
  ctx.fillRect(0, 0, W, H)

  // 自发荧光雾
  for (let i = 0; i < 30; i++) {
    const x = rng() * W
    const y = rng() * H
    const r = 90 + rng() * 260
    const tint = rng() > 0.45 ? '70,140,95' : '120,60,80'
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(${tint},${0.05 + rng() * 0.07})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // ---------- 绿色通道：细胞骨架（肌动蛋白应力纤维） ----------
  ctx.save()
  ctx.lineCap = 'round'
  ctx.shadowColor = 'rgba(80,255,140,0.55)'

  const cellCols = 5
  const cellRows = 4
  for (let cr = 0; cr < cellRows; cr++) {
    for (let cc = 0; cc < cellCols; cc++) {
      const cx = ((cc + 0.5) / cellCols) * W + (rng() - 0.5) * 90
      const cy = ((cr + 0.5) / cellRows) * H + (rng() - 0.5) * 90
      const reach = 95 + rng() * 105
      const bundles = 7 + Math.floor(rng() * 9)

      for (let b = 0; b < bundles; b++) {
        const base = rng() * Math.PI * 2
        const strands = 1 + Math.floor(rng() * 4)
        for (let s = 0; s < strands; s++) {
          const offset = (s - (strands - 1) / 2) * (3 + rng() * 5)
          const ang = base + (rng() - 0.5) * 0.5
          const len = reach * (0.5 + rng() * 0.6)
          const ex = cx + Math.cos(ang) * len
          const ey = cy + Math.sin(ang) * len
          const mx = cx + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 46 + Math.cos(ang + 1.57) * offset
          const my = cy + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 46 + Math.sin(ang + 1.57) * offset

          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(ang + 1.57) * offset, cy + Math.sin(ang + 1.57) * offset)
          ctx.quadraticCurveTo(mx, my, ex, ey)
          ctx.lineWidth = 1.1 + rng() * 2.6
          ctx.shadowBlur = 7 + rng() * 12
          ctx.strokeStyle = `${GREEN}${0.32 + rng() * 0.45})`
          ctx.stroke()
        }
      }

      // 细丝伪足
      for (let f = 0; f < 7; f++) {
        const ang = rng() * Math.PI * 2
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.quadraticCurveTo(
          cx + Math.cos(ang) * reach * 0.7 + (rng() - 0.5) * 60,
          cy + Math.sin(ang) * reach * 0.7 + (rng() - 0.5) * 60,
          cx + Math.cos(ang) * reach * 1.35,
          cy + Math.sin(ang) * reach * 1.35,
        )
        ctx.lineWidth = 0.9 + rng() * 1.1
        ctx.shadowBlur = 5
        ctx.strokeStyle = `${GREEN}${0.22 + rng() * 0.3})`
        ctx.stroke()
      }
    }
  }

  // 绿色囊泡 / 点状分布
  ctx.shadowBlur = 9
  for (let i = 0; i < 320; i++) {
    const x = rng() * W
    const y = rng() * H
    const r = 1.4 + rng() * 4.6
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = `${GREEN}${0.25 + rng() * 0.6})`
    ctx.fill()
  }
  ctx.restore()

  // ---------- 红色通道：细胞核 ----------
  ctx.save()
  const cols = 8
  const rows = 6
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (rng() > 0.82) continue
      const cx = ((c + 0.5) / cols) * W + (rng() - 0.5) * 78
      const cy = ((r + 0.5) / rows) * H + (rng() - 0.5) * 68
      const base = 20 + rng() * 20
      ctx.globalAlpha = 0.9
      drawNucleus(ctx, cx, cy, base * 1.12, base, rng, {
        core: RED_CORE,
        edge: RED_EDGE,
        rim: RED_RIM,
      })
      ctx.globalAlpha = 1
    }
  }
  ctx.restore()

  // 少量红绿叠加的弥散信号，制造通道串扰观感
  ctx.save()
  ctx.globalAlpha = 0.42
  for (let i = 0; i < 16; i++) {
    const x = rng() * W
    const y = rng() * H
    const rx = 30 + rng() * 70
    const ry = rx * (0.5 + rng() * 0.6)
    wobblyEllipse(ctx, x, y, rx, ry, rng, 0.24)
    ctx.strokeStyle = `${GREEN}0.4)`
    ctx.lineWidth = 2 + rng() * 5
    ctx.shadowColor = 'rgba(90,255,150,0.5)'
    ctx.shadowBlur = 14
    ctx.stroke()
  }
  ctx.restore()

  addVignette(ctx, W, H, 0.5)
  addGrain(ctx, W, H, rng, 11)

  return canvas
}
