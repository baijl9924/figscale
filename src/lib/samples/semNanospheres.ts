import { createCanvas, ctx2d } from '../canvas'
import {
  addGrain,
  addVignette,
  drawInstrumentStrip,
  makeNoiseGrid,
  mulberry32,
  sampleNoise,
} from './common'

interface Sphere {
  x: number
  y: number
  r: number
  flatten: number
}

/**
 * 样本 ①：SEM 纳米微球电镜图
 * 用高度场 + 法线光照逐像素合成，模拟真实二次电子成像的球体明暗与表面粗糙度；
 * 底部带仪器黑色信息栏（仅元数据，标尺由应用统一绘制）。
 */
export function drawSemNanospheres(): HTMLCanvasElement {
  const W = 2400
  const H = 1800
  const S = 1.5
  const canvas = createCanvas(W, H)
  const ctx = ctx2d(canvas)
  const rng = mulberry32(0x5eed11)

  const coarse = makeNoiseGrid(rng, 34, 26)
  const fine = makeNoiseGrid(rng, 180, 135)

  const height = new Float32Array(W * H)
  const mask = new Uint8Array(W * H)

  // 基底：缓慢起伏的粗糙衬底
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = sampleNoise(coarse, x / W, y / H) * 7 + sampleNoise(fine, x / W, y / H) * 2.2
      height[y * W + x] = v
    }
  }

  // 堆积成簇的微球
  const spheres: Sphere[] = []
  const clusterCount = 20
  for (let ci = 0; ci < clusterCount; ci++) {
    const cx = rng() * W
    const cy = rng() * H * 0.97
    const spread = (55 + rng() * 165) * 1.33 * S
    const count = 16 + Math.floor(rng() * 42)
    for (let i = 0; i < count; i++) {
      const ang = rng() * Math.PI * 2
      const dist = Math.pow(rng(), 0.55) * spread
      spheres.push({
        x: cx + Math.cos(ang) * dist,
        y: cy + Math.sin(ang) * dist * 0.88,
        r: (6.5 + rng() * (10 + rng() * 24)) * 1.33 * S,
        flatten: 0.68 + rng() * 0.22,
      })
    }
  }
  // 零散颗粒
  for (let i = 0; i < 46; i++) {
    spheres.push({
      x: rng() * W,
      y: rng() * H,
      r: (5 + rng() * 13) * 1.33 * S,
      flatten: 0.66 + rng() * 0.22,
    })
  }

  // 用最大高度做 z-buffer 光栅化
  for (const s of spheres) {
    const r = s.r
    const x0 = Math.max(0, Math.floor(s.x - r))
    const x1 = Math.min(W - 1, Math.ceil(s.x + r))
    const y0 = Math.max(0, Math.floor(s.y - r))
    const y1 = Math.min(H - 1, Math.ceil(s.y + r))
    const r2 = r * r
    for (let y = y0; y <= y1; y++) {
      const dy = y - s.y
      const dy2 = dy * dy
      const row = y * W
      for (let x = x0; x <= x1; x++) {
        const dx = x - s.x
        const d2 = dx * dx + dy2
        if (d2 > r2) continue
        const z = s.flatten * Math.sqrt(r2 - d2) + 8.5
        const idx = row + x
        if (z > height[idx]) {
          height[idx] = z
          mask[idx] = 1
        }
      }
    }
  }

  // 法线光照着色
  const img = ctx.createImageData(W, H)
  const data = img.data
  const rough = new Float32Array(W * H)
  for (let i = 0; i < rough.length; i++) rough[i] = (rng() * 2 - 1)

  const lxRaw = -0.52
  const lyRaw = -0.6
  const lzRaw = 0.61
  const ln = Math.hypot(lxRaw, lyRaw, lzRaw)
  const lx = lxRaw / ln
  const ly = lyRaw / ln
  const lz = lzRaw / ln
  const nz = 1.55

  for (let y = 0; y < H; y++) {
    const row = y * W
    for (let x = 0; x < W; x++) {
      const i = row + x
      const onParticle = mask[i] === 1
      let dot = 0

      if (x > 0 && x < W - 1 && y > 0 && y < H - 1) {
        let nx = (height[i - 1] - height[i + 1]) * 0.5
        let ny = (height[i - W] - height[i + W]) * 0.5
        const r1 = rough[i] * (onParticle ? 0.5 : 0.28)
        const r2 = rough[(i + 7919) % rough.length] * (onParticle ? 0.5 : 0.28)
        nx += r1
        ny += r2
        const len = Math.hypot(nx, ny, nz)
        dot = (nx * lx + ny * ly + nz * lz) / len
      }

      let v: number
      if (onParticle) {
        const diff = Math.max(0, dot)
        const shade = 0.1 + 1.0 * Math.pow(diff, 1.12)
        // 颗粒边缘因二次电子溢出而偏亮
        const edgeBoost = Math.abs(rough[i]) > 0.72 ? 34 : 0
        v = 244 * Math.min(1.08, shade) + edgeBoost
      } else {
        v = 42 + 52 * Math.max(0, dot) + sampleNoise(coarse, x / W, y / H) * 18
      }

      v += (rng() - 0.5) * 20
      if (v < 0) v = 0
      if (v > 255) v = 255

      const o = i * 4
      data[o] = v * 0.975
      data[o + 1] = v * 0.995
      data[o + 2] = Math.min(255, v * 1.02)
      data[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  addVignette(ctx, W, H, 0.42)
  addGrain(ctx, W, H, rng, 9)

  // 聚焦较差的角落，模拟景深
  ctx.save()
  const defocus = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.3, W * 0.12, H * 0.9, H * 0.7)
  defocus.addColorStop(0, 'rgba(0,0,0,0)')
  defocus.addColorStop(1, 'rgba(10,12,14,0.35)')
  ctx.fillStyle = defocus
  ctx.fillRect(0, 0, W, H)
  ctx.restore()

  drawInstrumentStrip(ctx, W, H, {
    lines: [
      'EHT = 5.00 kV    WD = 8.6 mm    Signal A = InLens    Mag = 25.00 K X',
      'Date : 15 Dec 2026    Operator = FigScale Demo    ZEISS Sigma 300',
    ],
    bakedScaleBar: { px: 264, label: '10 µm' },
  })

  return canvas
}
