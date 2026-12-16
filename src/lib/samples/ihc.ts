import { createCanvas, ctx2d } from '../canvas'
import { addGrain, mulberry32, wobblyEllipse } from './common'

const NUCLEUS_BLUE = '#4b4a9c'
const NUCLEUS_BLUE_LIGHT = '#7d7cc4'
const DAB_BROWN = '#6b3d17'
const DAB_BROWN_LIGHT = '#9a6634'

interface TissueOptions {
  positive: boolean
  seed: number
}

/** 半张切片的模拟组织：嗜酸性背景 + 苏木素蓝核，阳性组叠加 DAB 棕染 */
function drawTissue(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  w: number,
  h: number,
  options: TissueOptions,
): void {
  const rng = mulberry32(options.seed)

  ctx.save()
  ctx.beginPath()
  ctx.rect(ox, oy, w, h)
  ctx.clip()

  ctx.fillStyle = options.positive ? '#eeddd2' : '#e9dcd2'
  ctx.fillRect(ox, oy, w, h)

  // 组织纹理底色
  for (let i = 0; i < 900; i++) {
    const x = ox + rng() * w
    const y = oy + rng() * h
    const r = 4 + rng() * 34
    const a = 0.03 + rng() * 0.07
    const warm = rng() > 0.4
    ctx.fillStyle = warm ? `rgba(206,166,150,${a})` : `rgba(150,152,190,${a})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // 腺体 / 导管结构
  const ductCount = 8
  for (let d = 0; d < ductCount; d++) {
    const cx = ox + (0.12 + (d % 3) * 0.3 + rng() * 0.16) * w
    const cy = oy + (0.1 + Math.floor(d / 3) * 0.28 + rng() * 0.16) * h
    const rx = 42 + rng() * 46
    const ry = rx * (0.68 + rng() * 0.34)
    const rot = rng() * Math.PI

    // 上皮层底色
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.fillStyle = options.positive ? '#e3c6b0' : '#e6d3c8'
    wobblyEllipse(ctx, 0, 0, rx, ry, rng, 0.12, 9)
    ctx.fill()

    // 管腔
    ctx.fillStyle = '#fbf6f1'
    wobblyEllipse(ctx, 0, 0, rx * 0.52, ry * 0.5, rng, 0.14, 8)
    ctx.fill()

    // 上皮细胞核
    const cellCount = Math.round(rx * 0.72)
    const proliferative = options.positive && rng() > 0.25
    for (let i = 0; i < cellCount; i++) {
      const a = (i / cellCount) * Math.PI * 2 + rng() * 0.12
      const rr = 0.7 + rng() * 0.28
      const nx = Math.cos(a) * rx * rr
      const ny = Math.sin(a) * ry * rr
      const nr = 5.5 + rng() * 4.6
      const brown = proliferative && rng() < 0.42

      ctx.beginPath()
      ctx.ellipse(nx, ny, nr, nr * 0.78, a, 0, Math.PI * 2)
      ctx.fillStyle = brown ? DAB_BROWN : NUCLEUS_BLUE
      ctx.fill()
      ctx.strokeStyle = brown ? 'rgba(58,30,10,0.7)' : 'rgba(40,38,92,0.65)'
      ctx.lineWidth = 1
      ctx.stroke()

      // 核仁 / DAB 颗粒
      ctx.beginPath()
      ctx.arc(nx + (rng() - 0.5) * nr * 0.6, ny - nr * 0.15, Math.max(1, nr * 0.24), 0, Math.PI * 2)
      ctx.fillStyle = brown ? DAB_BROWN_LIGHT : NUCLEUS_BLUE_LIGHT
      ctx.globalAlpha = 0.9
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.restore()
  }

  // 间质内散在炎细胞 / 阳性弥散沉积
  const scattered = options.positive ? 1500 : 900
  for (let i = 0; i < scattered; i++) {
    const x = ox + rng() * w
    const y = oy + rng() * h
    const r = 1.6 + rng() * 4.2
    const brown = options.positive && rng() < 0.3
    ctx.globalAlpha = 0.35 + rng() * 0.5
    ctx.fillStyle = brown ? DAB_BROWN : NUCLEUS_BLUE
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // 组织边缘剪影
  ctx.beginPath()
  const pad = Math.min(w, h) * 0.03
  ctx.moveTo(ox + pad, oy + pad)
  ctx.lineTo(ox + w - pad * 1.4, oy + pad * 0.8)
  ctx.lineTo(ox + w - pad, oy + h - pad)
  ctx.lineTo(ox + pad * 1.2, oy + h - pad * 0.9)
  ctx.closePath()
  ctx.strokeStyle = 'rgba(120,90,80,0.35)'
  ctx.lineWidth = 3
  ctx.stroke()

  ctx.restore()
}

/**
 * 样本 ④：IHC 病理组织染色对比图
 * 左半为阴性对照（仅苏木素蓝核），右半为 anti-Ki-67 阳性（DAB 棕染），
 * 中间以白色分隔线切开，方便直接对比判读。
 */
export function drawIhcCompare(): HTMLCanvasElement {
  const W = 1200
  const H = 900
  const canvas = createCanvas(W, H)
  const ctx = ctx2d(canvas)
  const half = W / 2

  drawTissue(ctx, 0, 0, half, H, { positive: false, seed: 0x9121 })
  drawTissue(ctx, half, 0, half, H, { positive: true, seed: 0x4c19 })

  // 分隔线
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(half - 2.5, 0, 5, H)

  // 说明标签
  const labels: Array<{ text: string; x: number }> = [
    { text: 'Negative Control', x: 26 },
    { text: 'anti-Ki-67 (DAB)', x: half + 26 },
  ]
  ctx.save()
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif'
  ctx.textBaseline = 'alphabetic'
  for (const label of labels) {
    const metrics = ctx.measureText(label.text)
    const boxY = H - 62
    ctx.fillStyle = 'rgba(24,20,18,0.72)'
    ctx.beginPath()
    ctx.roundRect(label.x - 12, boxY - 30, metrics.width + 24, 42, 6)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label.text, label.x, boxY)
  }
  ctx.restore()

  addGrain(ctx, W, H, mulberry32(0x777), 6)

  return canvas
}
