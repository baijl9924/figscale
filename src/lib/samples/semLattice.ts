import { createCanvas, ctx2d } from '../canvas'
import {
  addGrain,
  addVignette,
  drawInstrumentStrip,
  makeNoiseGrid,
  mulberry32,
  sampleNoise,
} from './common'

/**
 * 样本 ②：STEM 高倍原子晶格电镜图
 * 用三重余弦构成六方晶格强度场，并按晶粒边界改变取向，叠加位错与探测器噪声；
 * 底部带仪器黑色信息栏（仅元数据，标尺由应用统一绘制）。
 */
export function drawSemLattice(): HTMLCanvasElement {
  const W = 1200
  const H = 900
  const canvas = createCanvas(W, H)
  const ctx = ctx2d(canvas)
  const rng = mulberry32(0x1a7713)

  const spacing = 25.5
  const k = (2 * Math.PI) / spacing
  const cos60 = Math.cos(2.0944)
  const sin60 = Math.sin(2.0944)
  const cos120 = Math.cos(4.1888)
  const sin120 = Math.sin(4.1888)

  const illumination = makeNoiseGrid(rng, 18, 14)
  const detector = makeNoiseGrid(rng, 260, 195)

  // 位错核心（相位涡旋）
  const dislocations = [
    { x: 392, y: 318, s: 46, amp: 1.4 },
    { x: 848, y: 612, s: 52, amp: -1.25 },
    { x: 604, y: 764, s: 38, amp: 1.1 },
  ]

  const img = ctx.createImageData(W, H)
  const data = img.data

  for (let y = 0; y < H; y++) {
    const row = y * W
    const vy = y / H
    // 两条弯曲晶界
    const b1 = W * 0.4 + 58 * Math.sin(vy * 3.1) + 14 * Math.sin(vy * 8.7 + 1.1)
    const b2 = W * 0.74 + 46 * Math.sin(vy * 2.4 + 2.2) + 11 * Math.sin(vy * 9.3)

    for (let x = 0; x < W; x++) {
      const grain = x < b1 ? 0 : x < b2 ? 1 : 2
      const ang = grain === 0 ? 0 : grain === 1 ? 0.42 : -0.31
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      const ux = x - W * 0.5
      const uy = y - H * 0.5
      const rx = ux * ca - uy * sa
      const ry = ux * sa + uy * ca

      let phase = 0
      for (const d of dislocations) {
        const ddx = x - d.x
        const ddy = y - d.y
        const dd = Math.hypot(ddx, ddy)
        phase += d.amp * Math.exp(-(dd * dd) / (2 * d.s * d.s)) * 2.6
      }

      const arg1 = k * (rx + phase)
      const arg2 = k * (rx * cos60 + ry * sin60)
      const arg3 = k * (rx * cos120 + ry * sin120)
      const lat = (Math.cos(arg1) + Math.cos(arg2) + Math.cos(arg3)) / 3

      let intensity = (lat + 1) / 2
      intensity = Math.pow(Math.max(0, (intensity - 0.24) / 0.76), 1.35)

      // 条纹调制，模拟晶面干涉
      const fringe = 0.86 + 0.14 * Math.cos(arg1 * 0.5 + ry * 0.012)

      const illum =
        0.82 +
        0.3 * sampleNoise(illumination, x / W, y / H) +
        0.08 * Math.cos((x / W) * Math.PI) * -1

      let v = 18 + 214 * intensity * fringe * illum
      v += (sampleNoise(detector, x / W, y / H) - 0.5) * 26
      v += (rng() - 0.5) * 12

      if (v < 0) v = 0
      if (v > 255) v = 255

      const o = (row + x) * 4
      data[o] = v * 0.94
      data[o + 1] = v * 0.985
      data[o + 2] = Math.min(255, v * 1.03)
      data[o + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)

  // 轻微整幅模糊，模拟高倍成像的有限分辨率
  const blurred = createCanvas(W, H)
  const bctx = ctx2d(blurred)
  bctx.filter = 'blur(0.7px)'
  bctx.drawImage(canvas, 0, 0)
  bctx.filter = 'none'
  ctx.clearRect(0, 0, W, H)
  ctx.drawImage(blurred, 0, 0)

  addVignette(ctx, W, H, 0.4)
  addGrain(ctx, W, H, rng, 7)

  drawInstrumentStrip(ctx, W, H, {
    lines: [
      'HT = 200 kV    WD = 4.2 mm    Signal A = HAADF-STEM    Mag = 250.00 K X',
      'Date : 15 Dec 2026    Operator = FigScale Demo    FEI Talos F200X',
    ],
    bakedScaleBar: { px: 96, label: '2 nm' },
  })

  return canvas
}
