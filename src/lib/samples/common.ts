import { createCanvas, ctx2d } from '../canvas'

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function rand(): number {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface NoiseGrid {
  g: Float32Array
  gw: number
  gh: number
}

export function makeNoiseGrid(rng: () => number, gw: number, gh: number): NoiseGrid {
  const g = new Float32Array(gw * gh)
  for (let i = 0; i < g.length; i++) g[i] = rng()
  return { g, gw, gh }
}

export function sampleNoise(grid: NoiseGrid, u: number, v: number): number {
  const x = Math.min(Math.max(u, 0), 1) * (grid.gw - 1)
  const y = Math.min(Math.max(v, 0), 1) * (grid.gh - 1)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(grid.gw - 1, x0 + 1)
  const y1 = Math.min(grid.gh - 1, y0 + 1)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = grid.g[y0 * grid.gw + x0]
  const b = grid.g[y0 * grid.gw + x1]
  const c = grid.g[y1 * grid.gw + x0]
  const d = grid.g[y1 * grid.gw + x1]
  const top = a + (b - a) * sx
  const bottom = c + (d - c) * sx
  return top + (bottom - top) * sy
}

export interface Surface {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

export function createSurface(w: number, h: number, fill?: string): Surface {
  const canvas = createCanvas(w, h)
  const ctx = ctx2d(canvas)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
  }
  return { canvas, ctx }
}

export function addGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rng: () => number,
  amount: number,
): void {
  const img = ctx.getImageData(0, 0, w, h)
  const data = img.data
  for (let i = 0; i < data.length; i += 4) {
    const n = (rng() - 0.5) * amount
    data[i] = data[i] + n
    data[i + 1] = data[i + 1] + n
    data[i + 2] = data[i + 2] + n
  }
  ctx.putImageData(img, 0, 0)
}

export function addVignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
): void {
  const g = ctx.createRadialGradient(
    w / 2,
    h / 2,
    Math.min(w, h) * 0.2,
    w / 2,
    h / 2,
    Math.max(w, h) * 0.72,
  )
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, `rgba(0,0,0,${strength})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
}

export interface InstrumentStripOptions {
  lines: string[]
  /** 仪器原始自带参考标尺（位于底部黑条右侧，既可用于工具 R 拉线校准体验，也可一键裁切底部黑条移除） */
  bakedScaleBar?: { px: number; label: string }
}

export function drawInstrumentStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: InstrumentStripOptions,
): void {
  const barH = Math.max(46, Math.round(h * 0.084))
  const top = h - barH

  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, top, w, barH)

  const padX = Math.round(w * 0.022)
  const fs = Math.round(h * 0.019)
  const lineH = Math.round(fs * 1.48)
  const startY = top + (barH - (options.lines.length - 1) * lineH) / 2 + fs * 0.35
  ctx.font = `${fs}px ui-monospace, Consolas, "Courier New", monospace`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  options.lines.forEach((line, i) => {
    ctx.fillText(line, padX, Math.round(startY + i * lineH))
  })

  if (options.bakedScaleBar) {
    const bw = options.bakedScaleBar.px
    const rx = w - padX - bw
    const ry = top + Math.round(barH * 0.62)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(rx, ry, bw, 5)
    ctx.fillRect(rx, ry - 4, 2, 13)
    ctx.fillRect(rx + bw - 2, ry - 4, 2, 13)
    ctx.textAlign = 'center'
    ctx.font = `600 ${Math.round(fs * 1.05)}px ui-monospace, Consolas, monospace`
    ctx.fillText(options.bakedScaleBar.label, rx + bw / 2, ry - 9)
  }

  ctx.restore()
}

export function wobblyEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: () => number,
  wobble = 0.14,
  anchors = 11,
): void {
  const radii: number[] = []
  for (let i = 0; i < anchors; i++) radii.push(1 + (rng() * 2 - 1) * wobble)
  const steps = anchors * 8
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * anchors
    const i0 = Math.floor(t) % anchors
    const i1 = (i0 + 1) % anchors
    const f = t - Math.floor(t)
    const ff = (1 - Math.cos(f * Math.PI)) / 2
    const r = radii[i0] * (1 - ff) + radii[i1] * ff
    const a = (i / steps) * Math.PI * 2
    const x = cx + Math.cos(a) * rx * r
    const y = cy + Math.sin(a) * ry * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

export function drawNucleus(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: () => number,
  colors: { core: string; edge: string; rim: string },
): void {
  ctx.save()
  ctx.shadowColor = colors.edge
  ctx.shadowBlur = rx * 0.85

  const grad = ctx.createRadialGradient(cx - rx * 0.18, cy - ry * 0.2, rx * 0.08, cx, cy, rx * 1.12)
  grad.addColorStop(0, colors.core)
  grad.addColorStop(0.55, colors.edge)
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  wobblyEllipse(ctx, cx, cy, rx, ry, rng, 0.17)
  ctx.fillStyle = grad
  ctx.fill()

  ctx.shadowBlur = 0
  ctx.save()
  wobblyEllipse(ctx, cx, cy, rx, ry, rng, 0.17)
  ctx.clip()
  const speckles = Math.round(rx * 2.4)
  for (let i = 0; i < speckles; i++) {
    const a = rng() * Math.PI * 2
    const d = Math.pow(rng(), 0.65)
    const px = cx + Math.cos(a) * rx * d
    const py = cy + Math.sin(a) * ry * d
    const s = 0.8 + rng() * (rx * 0.16)
    ctx.globalAlpha = 0.1 + rng() * 0.4
    ctx.fillStyle = rng() > 0.5 ? 'rgba(0,0,0,0.55)' : colors.core
    ctx.beginPath()
    ctx.arc(px, py, s, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.restore()

  wobblyEllipse(ctx, cx, cy, rx * 0.98, ry * 0.98, rng, 0.17)
  ctx.strokeStyle = colors.rim
  ctx.lineWidth = Math.max(1, rx * 0.06)
  ctx.globalAlpha = 0.75
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.restore()
}
