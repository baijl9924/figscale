import type {
  FigureAnnotation,
  FigureItem,
  InsetBox,
  LayoutState,
  PanelSlot,
} from '../../types'
import { defaultAdjustments, defaultPanelScaleBar, defaultViewport } from '../../types'
import { makeThumbnail } from '../canvas'
import { computeLayout } from '../geometry'
import { detectInstrumentStrip } from '../imageProcessing'
import { suggestBarLength } from '../scalebar'
import { panelLabel, uid } from '../utils'
import { drawFluorescence } from './fluorescence'
import { drawIhcCompare } from './ihc'
import { drawSemLattice } from './semLattice'
import { drawSemNanospheres } from './semNanospheres'
import { drawWesternBlot } from './westernBlot'

export type SampleKey = 'sem-nano' | 'sem-lattice' | 'fluorescence' | 'ihc' | 'western-blot'

export interface SampleSpec {
  key: SampleKey
  name: string
  note: string
  umPerPx: number | null
  calibrationSource?: string
  draw: () => HTMLCanvasElement
}

export const SAMPLE_SPECS: SampleSpec[] = [
  {
    key: 'sem-nano',
    name: 'SEM 纳米微球',
    note: 'Zeiss Sigma 300 · 10 µm',
    umPerPx: 10 / 176,
    calibrationSource: 'Zeiss 标尺校准 (10 µm = 176 px)',
    draw: drawSemNanospheres,
  },
  {
    key: 'sem-lattice',
    name: 'STEM 高倍晶格',
    note: 'FEI Talos · 2 µm',
    umPerPx: 2 / 96,
    calibrationSource: 'FEI 标尺校准 (2 µm = 96 px)',
    draw: drawSemLattice,
  },
  {
    key: 'fluorescence',
    name: '荧光双通道细胞',
    note: '红核 + 绿骨架（可测色盲）',
    umPerPx: 20 / 160,
    calibrationSource: '40× 物镜标定 (0.125 µm/px)',
    draw: drawFluorescence,
  },
  {
    key: 'ihc',
    name: 'IHC 组织染色对比',
    note: '阴性对照 / Ki-67 阳性',
    umPerPx: 50 / 150,
    calibrationSource: '20× 病理扫描 (0.333 µm/px)',
    draw: drawIhcCompare,
  },
  {
    key: 'western-blot',
    name: 'Western Blot 条带',
    note: 'p-AKT / AKT / β-Actin',
    umPerPx: null,
    draw: drawWesternBlot,
  },
]

const cachedRaw = new Map<SampleKey, HTMLCanvasElement>()

function getSampleCanvas(spec: SampleSpec): HTMLCanvasElement {
  let c = cachedRaw.get(spec.key)
  if (!c) {
    c = spec.draw()
    cachedRaw.set(spec.key, c)
  }
  return c
}

export function buildSampleFigure(spec: SampleSpec): FigureItem {
  const canvas = getSampleCanvas(spec)
  const detectedStripPx = detectInstrumentStrip(canvas)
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
    calibrationSource: spec.calibrationSource,
    detectedStripPx,
  }
}

export type DemoSceneId = 'nature-hero' | 'grid-2x2' | 'cell-blot-span'

export interface DemoSceneMeta {
  id: DemoSceneId
  title: string
  desc: string
}

export const DEMO_SCENES: DemoSceneMeta[] = [
  {
    id: 'nature-hero',
    title: 'Nature 跨栏焦点（1+2）',
    desc: '左跨2行电镜放大连线 + 右双通道荧光与晶格',
  },
  {
    id: 'grid-2x2',
    title: 'Nature 四联标准（2×2）',
    desc: 'SEM / 晶格 / 红绿荧光 / IHC 组织四联对照',
  },
  {
    id: 'cell-blot-span',
    title: 'Cell 通栏混合（1+3）',
    desc: '顶部通栏 Western Blot + 下排三联显微表征',
  },
]

function makeSlot(
  index: number,
  fig: FigureItem,
  opts: Partial<Pick<PanelSlot, 'colSpan' | 'rowSpan' | 'fit' | 'adjustments'>> = {},
): PanelSlot {
  return {
    id: uid('panel'),
    label: panelLabel(index),
    figureId: fig.id,
    fit: opts.fit ?? 'cover',
    viewport: defaultViewport(),
    syncSelected: false,
    colSpan: opts.colSpan ?? 1,
    rowSpan: opts.rowSpan ?? 1,
    scaleBar: defaultPanelScaleBar(suggestBarLength(fig)),
    adjustments: opts.adjustments ?? defaultAdjustments(),
  }
}

/** 构造即开即惊艳的示范组图场景（全部纯本地离屏合成，零外部请求） */
export function buildDemoScene(sceneId: DemoSceneId): {
  figures: FigureItem[]
  layout: LayoutState
  panels: PanelSlot[]
  insets: InsetBox[]
  annotations: FigureAnnotation[]
} {
  const byKey = new Map<SampleKey, FigureItem>()
  for (const spec of SAMPLE_SPECS) {
    byKey.set(spec.key, buildSampleFigure(spec))
  }
  const figures = Array.from(byKey.values())
  const fNano = byKey.get('sem-nano')!
  const fLattice = byKey.get('sem-lattice')!
  const fFluor = byKey.get('fluorescence')!
  const fIhc = byKey.get('ihc')!
  const fBlot = byKey.get('western-blot')!

  if (sceneId === 'nature-hero') {
    const layout: LayoutState = {
      journalId: 'nature-2col',
      widthMM: 183,
      grid: { cols: 3, gapMM: 2.5, marginMM: 2 },
      aspectMode: 'uniform',
      panelAspect: 4 / 3,
    }
    const p0 = makeSlot(0, fNano, {
      colSpan: 2,
      rowSpan: 2,
      fit: 'cover',
      adjustments: { ...defaultAdjustments(), cropBottomPx: fNano.detectedStripPx ?? 76 },
    })
    const p1 = makeSlot(1, fFluor, { colSpan: 1, rowSpan: 1, fit: 'cover' })
    const p2 = makeSlot(2, fLattice, {
      colSpan: 1,
      rowSpan: 1,
      fit: 'cover',
      adjustments: { ...defaultAdjustments(), cropBottomPx: fLattice.detectedStripPx ?? 76 },
    })
    const panels = [p0, p1, p2]
    const figureMap = new Map(figures.map((f) => [f.id, f]))
    const computed = computeLayout(layout, panels, figureMap)
    const r0 = computed.rects[0]

    const insets: InsetBox[] = [
      {
        id: uid('inset'),
        sourcePanelId: p0.id,
        roi: { x: 0.32, y: 0.24, w: 0.28, h: 0.28 },
        xMM: r0.x + 3.5,
        yMM: r0.y + r0.h - 28,
        wMM: 28,
        connect: true,
        color: '#f59e0b',
        borderMM: 0.42,
        showScaleBar: true,
      },
    ]

    const r2 = computed.rects[2]
    const annotations: FigureAnnotation[] = [
      {
        id: uid('ann'),
        kind: 'arrow',
        x1MM: r2.x + r2.w * 0.26,
        y1MM: r2.y + r2.h * 0.24,
        x2MM: r2.x + r2.w * 0.38,
        y2MM: r2.y + r2.h * 0.4,
        color: '#f59e0b',
        strokeMM: 0.42,
        outline: true,
      },
      {
        id: uid('ann'),
        kind: 'text',
        x1MM: r2.x + r2.w * 0.16,
        y1MM: r2.y + r2.h * 0.14,
        x2MM: r2.x + r2.w * 0.4,
        y2MM: r2.y + r2.h * 0.22,
        color: '#ffffff',
        strokeMM: 0.3,
        outline: true,
        text: 'GB',
        fontPt: 7.5,
        bold: true,
      },
    ]

    return { figures, layout, panels, insets, annotations }
  }

  if (sceneId === 'cell-blot-span') {
    const layout: LayoutState = {
      journalId: 'cell-2col',
      widthMM: 174,
      grid: { cols: 3, gapMM: 2.5, marginMM: 2 },
      aspectMode: 'natural',
      panelAspect: 4 / 3,
    }
    const p0 = makeSlot(0, fBlot, { colSpan: 3, rowSpan: 1, fit: 'contain' })
    p0.scaleBar.enabled = false
    const p1 = makeSlot(1, fNano, {
      colSpan: 1,
      rowSpan: 1,
      fit: 'cover',
      adjustments: { ...defaultAdjustments(), cropBottomPx: fNano.detectedStripPx ?? 76 },
    })
    const p2 = makeSlot(2, fFluor, { colSpan: 1, rowSpan: 1, fit: 'cover' })
    const p3 = makeSlot(3, fIhc, { colSpan: 1, rowSpan: 1, fit: 'cover' })
    return { figures, layout, panels: [p0, p1, p2, p3], insets: [], annotations: [] }
  }

  // grid-2x2（保留一个未裁黑条的 SEM 样本，方便直接演示质检自动检测到仪器黑条！）
  const layout: LayoutState = {
    journalId: 'nature-2col',
    widthMM: 183,
    grid: { cols: 2, gapMM: 2.5, marginMM: 2 },
    aspectMode: 'uniform',
    panelAspect: 4 / 3,
  }
  const p0 = makeSlot(0, fNano, { colSpan: 1, rowSpan: 1, fit: 'cover' })
  const p1 = makeSlot(1, fLattice, {
    colSpan: 1,
    rowSpan: 1,
    fit: 'cover',
    adjustments: { ...defaultAdjustments(), cropBottomPx: fLattice.detectedStripPx ?? 76 },
  })
  const p2 = makeSlot(2, fFluor, { colSpan: 1, rowSpan: 1, fit: 'cover' })
  const p3 = makeSlot(3, fIhc, { colSpan: 1, rowSpan: 1, fit: 'cover' })
  return { figures, layout, panels: [p0, p1, p2, p3], insets: [], annotations: [] }
}
