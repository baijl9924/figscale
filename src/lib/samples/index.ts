import type {
  FigureAnnotation,
  FigureItem,
  FigureSheet,
  InsetBox,
  LayoutState,
  PanelSlot,
} from '../../types'
import {
  defaultAdjustments,
  defaultIntegrityChecklist,
  defaultLabelConfig,
  defaultPanelScaleBar,
  defaultScaleBarConfig,
  defaultViewport,
} from '../../types'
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
  enName: string
  note: string
  umPerPx: number | null
  nonMicroscopy?: boolean
  calibrationSource?: string
  draw: () => HTMLCanvasElement
}

export const SAMPLE_SPECS: SampleSpec[] = [
  {
    key: 'sem-nano',
    name: 'SEM 纳米微球',
    enName: 'SEM nanospheres',
    note: 'Zeiss Sigma 300 · 10 µm',
    umPerPx: 10 / 264,
    calibrationSource: 'Zeiss 标尺校准 (10 µm = 264 px)',
    draw: drawSemNanospheres,
  },
  {
    key: 'sem-lattice',
    name: 'STEM 高倍晶格',
    enName: 'STEM atomic lattice',
    note: 'FEI Talos F200X · 2 nm',
    umPerPx: 0.002 / 96,
    calibrationSource: 'FEI 标尺校准 (2 nm = 96 px)',
    draw: drawSemLattice,
  },
  {
    key: 'fluorescence',
    name: '荧光双通道细胞',
    enName: 'Dual-channel fluorescence cells',
    note: '红核 + 绿骨架（可测色盲/拆通道）',
    umPerPx: 20 / 160,
    calibrationSource: '40× 物镜标定 (0.125 µm/px)',
    draw: drawFluorescence,
  },
  {
    key: 'ihc',
    name: 'IHC 组织染色对比',
    enName: 'IHC tissue staining comparison',
    note: '阴性对照 / Ki-67 阳性',
    umPerPx: 50 / 150,
    calibrationSource: '20× 病理扫描 (0.333 µm/px)',
    draw: drawIhcCompare,
  },
  {
    key: 'western-blot',
    name: 'Western Blot 条带',
    enName: 'Western blot bands',
    note: 'p-AKT / AKT / β-Actin',
    umPerPx: null,
    nonMicroscopy: true,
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
    enName: spec.enName,
    width: canvas.width,
    height: canvas.height,
    canvas,
    previewUrl: makeThumbnail(canvas),
    origin: 'sample',
    note: spec.note,
    umPerPx: spec.umPerPx,
    nonMicroscopy: spec.nonMicroscopy,
    calibrationSource: spec.calibrationSource,
    detectedStripPx,
  }
}

export type DemoSceneId = 'nature-hero' | 'split-channel' | 'cell-blot-span' | 'integrity-audit'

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
    id: 'split-channel',
    title: 'PLOS 荧光拆通道范式（1×3）',
    desc: '单通道灰度对照 + 品红/青 Merge + 同步 ROI',
  },
  {
    id: 'cell-blot-span',
    title: 'Cell 通栏混合（1+3）',
    desc: '顶部通栏 Western Blot + 下排三联显微表征',
  },
  {
    id: 'integrity-audit',
    title: '学术诚信排雷演练（查重+过曝）',
    desc: '内置 90° 旋转误贴冲突 + 高光截断 + 未裁黑条',
  },
]

function makeSlot(
  index: number,
  fig: FigureItem,
  opts: Partial<
    Pick<
      PanelSlot,
      'colSpan' | 'rowSpan' | 'fit' | 'adjustments' | 'headerTag' | 'syncSelected' | 'scaleBarExempt'
    >
  > = {},
): PanelSlot {
  return {
    id: uid('panel'),
    label: panelLabel(index),
    figureId: fig.id,
    headerTag: opts.headerTag,
    scaleBarExempt: opts.scaleBarExempt ?? Boolean(fig.nonMicroscopy),
    fit: opts.fit ?? 'cover',
    viewport: defaultViewport(),
    syncSelected: opts.syncSelected ?? false,
    colSpan: opts.colSpan ?? 1,
    rowSpan: opts.rowSpan ?? 1,
    scaleBar: defaultPanelScaleBar(suggestBarLength(fig)),
    adjustments: opts.adjustments ?? defaultAdjustments(),
  }
}

export function buildDemoSheet(
  sceneId: DemoSceneId,
  existingByKey?: Map<SampleKey, FigureItem>,
): { figures: FigureItem[]; sheet: FigureSheet } {
  const byKey = existingByKey ?? new Map<SampleKey, FigureItem>()
  if (!existingByKey) {
    for (const spec of SAMPLE_SPECS) {
      byKey.set(spec.key, buildSampleFigure(spec))
    }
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
      adjustments: { ...defaultAdjustments(), cropBottomPx: fNano.detectedStripPx ?? 151 },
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
    const r2 = computed.rects[2]

    const insets: InsetBox[] = [
      {
        id: uid('inset'),
        sourcePanelId: p0.id,
        roi: { x: 0.36, y: 0.27, w: 0.16, h: 0.16 },
        xMM: r0.x + 3.5,
        yMM: r0.y + r0.h - 25.5,
        wMM: 32,
        connect: true,
        color: '#f59e0b',
        borderMM: 0.42,
        showScaleBar: true,
      },
    ]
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

    return {
      figures,
      sheet: {
        id: uid('sheet'),
        title: 'Fig 1',
        layout,
        panels,
        labelConfig: defaultLabelConfig(),
        scaleBarConfig: defaultScaleBarConfig(),
        insets,
        annotations,
        legendText: '',
        checklist: defaultIntegrityChecklist(),
      },
    }
  }

  if (sceneId === 'split-channel') {
    const layout: LayoutState = {
      journalId: 'nature-2col',
      widthMM: 183,
      grid: { cols: 3, gapMM: 2.5, marginMM: 2 },
      aspectMode: 'uniform',
      panelAspect: 4 / 3,
    }
    const p0 = makeSlot(0, fFluor, {
      headerTag: 'Nuclei (Ch1)',
      syncSelected: true,
      adjustments: { ...defaultAdjustments(), channelMode: 'red', lut: 'grays' },
    })
    const p1 = makeSlot(1, fFluor, {
      headerTag: 'F-actin (Ch2)',
      syncSelected: true,
      adjustments: { ...defaultAdjustments(), channelMode: 'green', lut: 'grays' },
    })
    const p2 = makeSlot(2, fFluor, {
      headerTag: 'Merge (M/C)',
      syncSelected: true,
      adjustments: { ...defaultAdjustments(), channelMode: 'rgb', lut: 'magenta-cyan' },
    })
    return {
      figures,
      sheet: {
        id: uid('sheet'),
        title: 'Fig 2 · Split',
        layout,
        panels: [p0, p1, p2],
        labelConfig: defaultLabelConfig(),
        scaleBarConfig: defaultScaleBarConfig(),
        insets: [],
        annotations: [],
        legendText: '',
        checklist: defaultIntegrityChecklist(),
      },
    }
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
      adjustments: { ...defaultAdjustments(), cropBottomPx: fNano.detectedStripPx ?? 151 },
    })
    const p2 = makeSlot(2, fFluor, {
      adjustments: { ...defaultAdjustments(), lut: 'magenta-cyan' },
    })
    const p3 = makeSlot(3, fIhc)
    return {
      figures,
      sheet: {
        id: uid('sheet'),
        title: 'Fig 2 · Blot',
        layout,
        panels: [p0, p1, p2, p3],
        labelConfig: defaultLabelConfig(),
        scaleBarConfig: defaultScaleBarConfig(),
        insets: [],
        annotations: [],
        legendText: '',
        checklist: defaultIntegrityChecklist(),
      },
    }
  }

  // integrity-audit: 专门演示 Proofig 式 90° 旋转误贴查重 + HiLo 过曝截断 + 未裁黑条 + 红绿冲突
  const layout: LayoutState = {
    journalId: 'nature-2col',
    widthMM: 183,
    grid: { cols: 2, gapMM: 2.5, marginMM: 2 },
    aspectMode: 'uniform',
    panelAspect: 4 / 3,
  }
  const p0 = makeSlot(0, fNano, {
    headerTag: 'Control',
    adjustments: { ...defaultAdjustments(), cropBottomPx: fNano.detectedStripPx ?? 151 },
  })
  const p1 = makeSlot(1, fFluor, {
    headerTag: 'Treated (Over-sat)',
    adjustments: { ...defaultAdjustments(), maxVal: 135 },
  })
  const p2 = makeSlot(2, fNano, {
    headerTag: 'Sample B (90° Dup!)',
    adjustments: {
      ...defaultAdjustments(),
      cropBottomPx: fNano.detectedStripPx ?? 151,
      rotation: 90,
    },
  })
  const p3 = makeSlot(3, fLattice, {
    headerTag: 'Raw Strip',
  })
  return {
    figures,
    sheet: {
      id: uid('sheet'),
      title: 'Fig S1 · Audit',
      layout,
      panels: [p0, p1, p2, p3],
      labelConfig: defaultLabelConfig(),
      scaleBarConfig: defaultScaleBarConfig(),
      insets: [],
      annotations: [],
      legendText: '',
      checklist: defaultIntegrityChecklist(),
    },
  }
}

/** 启动默认多图工程：预置 Fig 1 (Nature 1+2 焦点) + Fig 2 (PLOS 拆通道)，零外链秒开 */
export function buildInitialProject(): {
  figures: FigureItem[]
  sheets: FigureSheet[]
  activeSheetId: string
} {
  const byKey = new Map<SampleKey, FigureItem>()
  for (const spec of SAMPLE_SPECS) {
    byKey.set(spec.key, buildSampleFigure(spec))
  }
  const figures = Array.from(byKey.values())
  const s1 = buildDemoSheet('nature-hero', byKey).sheet
  const s2 = buildDemoSheet('split-channel', byKey).sheet
  s1.title = 'Fig 1'
  s2.title = 'Fig 2 · Split'
  return {
    figures,
    sheets: [s1, s2],
    activeSheetId: s1.id,
  }
}
