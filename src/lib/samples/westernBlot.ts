import { createCanvas, ctx2d } from '../canvas'
import { addGrain, mulberry32 } from './common'

/**
 * 样本 ⑤：宽幅 Western Blot 蛋白免疫印迹条带（2160 × 744，满足通栏 ≥300 DPI）
 * 专门用于演示跨栏通栏排版（上 1 宽 + 下 3 联）与线性反色/对比度调节。
 */
export function drawWesternBlot(): HTMLCanvasElement {
  const W = 1800
  const H = 620
  const SCALE = 1.2
  const canvas = createCanvas(Math.round(W * SCALE), Math.round(H * SCALE))
  const ctx = ctx2d(canvas)
  const rng = mulberry32(0xb10742)

  ctx.save()
  ctx.scale(SCALE, SCALE)

  // PVDF 膜浅灰微噪底色
  ctx.fillStyle = '#e7e8eb'
  ctx.fillRect(0, 0, W, H)

  // 轻微非均匀背景照明梯度
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, 'rgba(255,255,255,0.22)')
  bg.addColorStop(0.55, 'rgba(215,218,224,0.12)')
  bg.addColorStop(1, 'rgba(180,186,196,0.2)')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  const rows = [
    { name: 'p-AKT', kda: '60 kDa', y: 155, intensities: [0.22, 0.45, 0.78, 0.94, 0.88, 0.32, 0.56, 0.91] },
    { name: 'Total AKT', kda: '60 kDa', y: 315, intensities: [0.84, 0.86, 0.82, 0.85, 0.83, 0.87, 0.85, 0.84] },
    { name: 'β-Actin', kda: '42 kDa', y: 475, intensities: [0.92, 0.9, 0.93, 0.91, 0.92, 0.9, 0.94, 0.91] },
  ]
  const lanes = ['Ctrl', '0.5h', '1h', '2h', '4h', 'Inh', 'Inh+1h', 'Inh+2h']
  const leftMargin = 260
  const rightMargin = 220
  const laneSpan = (W - leftMargin - rightMargin) / lanes.length

  // 分隔膜边界细线
  ctx.strokeStyle = 'rgba(120,126,136,0.35)'
  ctx.lineWidth = 2
  ctx.strokeRect(leftMargin - 16, 86, W - leftMargin - rightMargin + 32, 134)
  ctx.strokeRect(leftMargin - 16, 246, W - leftMargin - rightMargin + 32, 134)
  ctx.strokeRect(leftMargin - 16, 406, W - leftMargin - rightMargin + 32, 134)

  // 泳道标题
  ctx.fillStyle = '#181a1f'
  ctx.font = '700 28px Arial, Helvetica, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  lanes.forEach((lane, i) => {
    const cx = leftMargin + (i + 0.5) * laneSpan
    ctx.fillText(lane, cx, 62)
  })

  // 绘制蛋白条带（多层高斯柔和叠加模拟化学发光曝光）
  for (const row of rows) {
    ctx.fillStyle = '#181a1f'
    ctx.font = '700 30px Arial, Helvetica, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillText(row.name, leftMargin - 36, row.y + 10)

    ctx.fillStyle = '#474c57'
    ctx.font = '600 25px Arial, Helvetica, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(row.kda, W - rightMargin + 34, row.y + 8)

    row.intensities.forEach((inten, i) => {
      const cx = leftMargin + (i + 0.5) * laneSpan + (rng() - 0.5) * 6
      const cy = row.y + (rng() - 0.5) * 8
      const bw = laneSpan * (0.48 + rng() * 0.12)
      const bh = 18 + inten * 16 + rng() * 5

      ctx.save()
      ctx.filter = `blur(${3 + rng() * 2.5}px)`
      ctx.fillStyle = `rgba(22,24,28,${0.18 + inten * 0.72})`
      ctx.beginPath()
      ctx.ellipse(cx, cy, bw / 2, bh / 2, (rng() - 0.5) * 0.06, 0, Math.PI * 2)
      ctx.fill()

      // 核心致密黑带
      ctx.filter = 'blur(1.4px)'
      ctx.fillStyle = `rgba(14,15,18,${inten * 0.85})`
      ctx.beginPath()
      ctx.ellipse(cx, cy, bw * 0.4, bh * 0.34, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    })
  }

  ctx.restore()
  addGrain(ctx, canvas.width, canvas.height, rng, 14)
  return canvas
}
