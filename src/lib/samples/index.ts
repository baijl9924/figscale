import type { FigureItem } from '../../types'
import { makeThumbnail } from '../canvas'
import { uid } from '../utils'
import { drawFluorescence } from './fluorescence'
import { drawIhcCompare } from './ihc'
import { drawSemLattice } from './semLattice'
import { drawSemNanospheres } from './semNanospheres'

interface SampleSpec {
  name: string
  note: string
  /** 物理校准：每源像素代表的物理长度（µm/px）；null 表示无物理尺度 */
  umPerPx: number | null
  draw: () => HTMLCanvasElement
}

/** 全部由代码 Canvas 离屏生成，不依赖任何外部图片 URL */
export const SAMPLE_SPECS: SampleSpec[] = [
  // 物理校准源自原始仪器 10 µm 标尺（对应 132 px）→ 0.0758 µm/px
  { name: 'SEM 纳米微球', note: 'SEM · 按 10 µm 校准', umPerPx: 10 / 132, draw: drawSemNanospheres },
  // 物理校准源自原始仪器 2 µm 标尺（对应 96 px）→ 0.0208 µm/px
  { name: 'SEM 高倍晶格', note: 'SEM · 按 2 µm 校准', umPerPx: 2 / 96, draw: drawSemLattice },
  { name: '荧光双通道', note: '红通道 + 绿通道', umPerPx: null, draw: drawFluorescence },
  { name: 'IHC 染色对比', note: '阴性对照 / Ki-67 阳性', umPerPx: null, draw: drawIhcCompare },
]

export function buildSampleFigure(spec: SampleSpec): FigureItem {
  const canvas = spec.draw()
  return {
    id: uid('fig'),
    name: spec.name,
    width: canvas.width,
    height: canvas.height,
    canvas,
    previewUrl: makeThumbnail(canvas),
    origin: 'sample',
    note: spec.note,
    umPerPx: spec.umPerPx,
  }
}
