import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { GripVertical, Maximize2, Minus, Plus, ShieldCheck } from 'lucide-react'
import type {
  AnnotationKind,
  ComputedLayout,
  EditorTool,
  FigureAnnotation,
  FigureItem,
  InsetBox,
  InsetRoi,
  LabelConfig,
  MmRect,
  PanelSlot,
  PanelViewport,
  PhysicalUnit,
  ScaleBarConfig,
  VisionMode,
} from '../types'
import { MAX_VIEWPORT_ZOOM, MIN_VIEWPORT_ZOOM } from '../types'
import { clampViewport, drawViewport, fitScale, viewportRect } from '../lib/canvas'
import { computeColorbarBoxMM, drawColorbar, SCIENTIFIC_LUTS } from '../lib/colormaps'
import { PT_TO_PX } from '../lib/labels'
import { drawPanelHeaderTag, renderFigureWithVision } from '../lib/export'
import type { DuplicationMatch } from '../lib/forensics'
import { clamp, mmToPx, MM_TO_PX, round1 } from '../lib/geometry'
import { getProcessedCanvas } from '../lib/imageProcessing'
import {
  clampRoi,
  insetHeightMM,
  magnificationOf,
  normToPaperMM,
  paperMMToNorm,
  roiPaperMM,
  type InsetMapContext,
} from '../lib/inset'
import { formatLabel } from '../lib/labels'
import { VISION_MODE_OPTIONS } from '../lib/vision'
import { AnnotationLayer } from './AnnotationLayer'
import { CanvasRulers, RULER_SIZE } from './CanvasRulers'
import { InsetLayer } from './InsetLayer'
import { LabelLayer } from './LabelLayer'
import { ScaleBarLayer } from './ScaleBarLayer'

const MIN_ZOOM = 0.1
const MAX_ZOOM = 8

const PANEL_MIME = 'application/x-figscale-panel'
const FIGURE_MIME = 'application/x-figscale-figure'

interface CanvasStageProps {
  computed: ComputedLayout
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  selectedPanelId: string | null
  selectedInsetId: string | null
  selectedAnnotationId: string | null
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  annotations: FigureAnnotation[]
  armedFigureId: string | null
  syncEnabled: boolean
  tool: EditorTool
  annotateKind: AnnotationKind
  visionMode: VisionMode
  splitCurtain: boolean
  dark: boolean
  duplications: DuplicationMatch[]
  highlightDuplications: boolean
  autoSnappedCalib: {
    panelId: string
    figureId: string
    x1: number
    y: number
    x2: number
    pxLength: number
  } | null
  onClearAutoSnap: () => void
  onSelectPanel: (id: string | null) => void
  onSelectInset: (id: string | null) => void
  onSelectAnnotation: (id: string | null) => void
  onAssign: (panelId: string, figureId: string) => void
  onViewportChange: (panelId: string, viewport: PanelViewport) => void
  onSwapPanels: (aId: string, bId: string) => void
  onInsetChange: (id: string, patch: Partial<InsetBox>) => void
  onCreateInsetFromRoi: (panelId: string, roi: InsetRoi) => void
  onApplyCalibration: (
    figureId: string,
    panelId: string,
    umPerPx: number,
    sourceLabel: string,
    autoCropStrip: boolean,
  ) => void
  onCreateAnnotation: (ann: Omit<FigureAnnotation, 'id'>) => void
  onAnnotationChange: (id: string, patch: Partial<FigureAnnotation>) => void
  onExitTempTool: () => void
}

interface ViewState {
  zoom: number
  x: number
  y: number
}

interface CalibLine {
  panelId: string
  figureId: string
  x1MM: number
  y1MM: number
  x2MM: number
  y2MM: number
  srcX1: number
  srcY1: number
  srcX2: number
  srcY2: number
  pxDist: number
  clientX: number
  clientY: number
}

function PanelView({
  rect,
  panel,
  figure,
  selected,
  armed,
  viewZoom,
  interactive,
  onSelect,
  onAssign,
  onViewportChange,
  onSwap,
}: {
  rect: MmRect
  panel: PanelSlot
  figure: FigureItem | undefined
  selected: boolean
  armed: boolean
  viewZoom: number
  interactive: boolean
  onSelect: () => void
  onAssign: (figureId: string) => void
  onViewportChange: (viewport: PanelViewport) => void
  onSwap: (otherPanelId: string) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [panning, setPanning] = useState(false)
  const panRef = useRef<{
    pointerId: number
    sx: number
    sy: number
    cx: number
    cy: number
    moved: boolean
  } | null>(null)

  const widthPx = mmToPx(rect.w)
  const heightPx = mmToPx(rect.h)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const wpx = mmToPx(rect.w)
    const hpx = mmToPx(rect.h)
    const scale = clamp(2000 / Math.max(1, wpx), 1, 2.5)
    const bw = Math.max(2, Math.round(wpx * scale))
    const bh = Math.max(2, Math.round(hpx * scale))
    if (canvas.width !== bw) canvas.width = bw
    if (canvas.height !== bh) canvas.height = bh
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, bw, bh)
    if (figure) {
      const processed = getProcessedCanvas(figure, panel.adjustments)
      drawViewport(ctx, processed, bw, bh, panel.fit, panel.viewport)

      if (panel.adjustments.showColorbar && SCIENTIFIC_LUTS[panel.adjustments.lut]?.table) {
        const cb = computeColorbarBoxMM({ x: 0, y: 0, w: rect.w, h: rect.h })
        drawColorbar(
          ctx,
          panel.adjustments.lut,
          mmToPx(cb.x) * scale,
          mmToPx(cb.y) * scale,
          mmToPx(cb.w) * scale,
          mmToPx(cb.h) * scale,
          cb.fontPt * PT_TO_PX * scale,
        )
      }
      if (panel.headerTag?.trim()) {
        drawPanelHeaderTag(ctx, panel.headerTag.trim(), { x: 0, y: 0, w: rect.w, h: rect.h }, scale)
      }
    }
  }, [rect.w, rect.h, panel.fit, panel.viewport, panel.adjustments, panel.headerTag, figure])

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    panRef.current = {
      pointerId: event.pointerId,
      sx: event.clientX,
      sy: event.clientY,
      cx: panel.viewport.cx,
      cy: panel.viewport.cy,
      moved: false,
    }
  }

  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (!pan || pan.pointerId !== event.pointerId || !figure) return
    const view = Math.max(0.0001, viewZoom)
    const dx = (event.clientX - pan.sx) / view
    const dy = (event.clientY - pan.sy) / view
    if (!pan.moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return
    pan.moved = true
    setPanning(true)
    const processed = getProcessedCanvas(figure, panel.adjustments)
    const sw = processed.width
    const sh = processed.height
    const base = fitScale(widthPx, heightPx, sw, sh, panel.fit)
    const drawW = sw * base * panel.viewport.zoom
    const drawH = sh * base * panel.viewport.zoom
    onViewportChange(
      clampViewport(
        {
          zoom: panel.viewport.zoom,
          cx: pan.cx - dx / drawW,
          cy: pan.cy - dy / drawH,
        },
        widthPx,
        heightPx,
        sw,
        sh,
        panel.fit,
      ),
    )
  }

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (pan && pan.pointerId === event.pointerId) {
      panRef.current = null
      setPanning(false)
    }
  }

  const cursor = !interactive
    ? 'cursor-crosshair'
    : panning
      ? 'cursor-grabbing'
      : selected && figure
        ? 'cursor-grab'
        : armed && !figure
          ? 'cursor-copy'
          : 'cursor-pointer'

  return (
    <div
      data-panel-root
      data-panel-id={panel.id}
      className={`group absolute overflow-hidden bg-white ${cursor} ${
        selected
          ? 'z-20 ring-[1.5px] ring-[#2563eb]'
          : dragOver
            ? 'z-20 ring-[1.5px] ring-[#2563eb]'
            : 'z-10 ring-1 ring-black/10'
      }`}
      style={{
        left: mmToPx(rect.x),
        top: mmToPx(rect.y),
        width: widthPx,
        height: heightPx,
        touchAction: 'none',
      }}
      onPointerDown={(event) => {
        if (!interactive || event.button !== 0) return
        event.stopPropagation()
        onSelect()
        if (figure) startPan(event)
      }}
      onPointerMove={interactive ? movePan : undefined}
      onPointerUp={interactive ? endPan : undefined}
      onPointerCancel={interactive ? endPan : undefined}
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragOver(false)
        const figId = event.dataTransfer.getData(FIGURE_MIME)
        if (figId) {
          onAssign(figId)
          return
        }
        const otherId = event.dataTransfer.getData(PANEL_MIME)
        if (otherId && otherId !== panel.id) onSwap(otherId)
      }}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ width: '100%', height: '100%' }}
      />

      {!figure ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#fafafa]">
          <span className="text-[11px] text-[#9da2ae]">
            {dragOver ? '松开置入' : `槽位 ${panel.label}`}
          </span>
        </div>
      ) : null}

      {dragOver ? <div className="pointer-events-none absolute inset-0 bg-[#2563eb]/10" /> : null}

      {interactive ? (
        <div
          draggable
          title="拖动到另一面板交换位置"
          onPointerDown={(event) => event.stopPropagation()}
          onDragStart={(event) => {
            event.stopPropagation()
            event.dataTransfer.setData(PANEL_MIME, panel.id)
            event.dataTransfer.effectAllowed = 'move'
          }}
          className="absolute left-1/2 top-1.5 z-30 grid h-4 w-6 -translate-x-1/2 cursor-grab place-items-center rounded-[4px] bg-black/50 text-white/90 opacity-0 transition-opacity hover:bg-[#2563eb] group-hover:opacity-95"
        >
          <GripVertical size={10} />
        </div>
      ) : null}
    </div>
  )
}

/** 4× 像素放大镜（用于工具 R 画布拉线校准旧标尺边缘） */
function CalibrationLoupe({
  figure,
  adjustments,
  srcX,
  srcY,
  clientX,
  clientY,
  pxDist,
}: {
  figure: FigureItem
  adjustments: PanelSlot['adjustments']
  srcX: number
  srcY: number
  clientX: number
  clientY: number
  pxDist: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const SIZE = 118

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const processed = getProcessedCanvas(figure, adjustments)
    const sampleSpan = 28 // ~4.2× 像素放大
    const sx = srcX - sampleSpan / 2
    const sy = srcY - sampleSpan / 2

    ctx.fillStyle = '#111216'
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(processed, sx, sy, sampleSpan, sampleSpan, 0, 0, SIZE, SIZE)

    // 精密红色十字准星
    const mid = SIZE / 2
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.9)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, mid + 0.5)
    ctx.lineTo(mid - 6, mid + 0.5)
    ctx.moveTo(mid + 6, mid + 0.5)
    ctx.lineTo(SIZE, mid + 0.5)
    ctx.moveTo(mid + 0.5, 0)
    ctx.lineTo(mid + 0.5, mid - 6)
    ctx.moveTo(mid + 0.5, mid + 6)
    ctx.lineTo(mid + 0.5, SIZE)
    ctx.stroke()

    ctx.strokeStyle = 'rgba(255,255,255,0.8)'
    ctx.strokeRect(mid - 3.5, mid - 3.5, 7, 7)
  }, [figure, adjustments, srcX, srcY])

  const left = Math.min(window.innerWidth - SIZE - 20, clientX + 24)
  const top = Math.max(56, clientY - SIZE - 24)

  return (
    <div
      className="pointer-events-none fixed z-50 overflow-hidden rounded-full border-2 border-[#2563eb] bg-[#111216] shadow-popover"
      style={{ left, top, width: SIZE, height: SIZE }}
    >
      <canvas ref={ref} width={SIZE} height={SIZE} className="block h-full w-full" />
      <div className="absolute bottom-1 left-1/2 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums text-white">
        {pxDist.toFixed(1)} px
      </div>
    </div>
  )
}

export function CanvasStage({
  computed,
  panels,
  figureMap,
  selectedPanelId,
  selectedInsetId,
  selectedAnnotationId,
  labelConfig,
  scaleBarConfig,
  insets,
  annotations,
  armedFigureId,
  syncEnabled,
  tool,
  annotateKind,
  visionMode,
  splitCurtain,
  dark,
  duplications,
  highlightDuplications,
  autoSnappedCalib,
  onClearAutoSnap,
  onSelectPanel,
  onSelectInset,
  onSelectAnnotation,
  onAssign,
  onViewportChange,
  onSwapPanels,
  onInsetChange,
  onCreateInsetFromRoi,
  onApplyCalibration,
  onCreateAnnotation,
  onAnnotationChange,
  onExitTempTool,
}: CanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const visionCanvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<ViewState>({ zoom: 1, x: 0, y: 0 })
  const [view, setView] = useState<ViewState>({ zoom: 1, x: 0, y: 0 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [panning, setPanning] = useState(false)
  const [cursorMM, setCursorMM] = useState<{ x: number; y: number } | null>(null)
  const [splitPct, setSplitPct] = useState(80)

  // 工具 R：拉线校准态 + 完成后内联输入弹窗
  const [calibDragging, setCalibDragging] = useState<CalibLine | null>(null)
  const [calibPending, setCalibPending] = useState<CalibLine | null>(null)
  const [calibValue, setCalibValue] = useState('10')
  const [calibUnit, setCalibUnit] = useState<PhysicalUnit>('µm')
  const [calibAutoCrop, setCalibAutoCrop] = useState(true)

  // 工具 Z：画布框选 Inset 预览
  const [insetCreate, setInsetCreate] = useState<{
    panelId: string
    x1MM: number
    y1MM: number
    x2MM: number
    y2MM: number
    u1: number
    v1: number
    u2: number
    v2: number
  } | null>(null)

  // 工具 A：画布绘制矢量标注预览
  const [annCreate, setAnnCreate] = useState<{
    x1MM: number
    y1MM: number
    x2MM: number
    y2MM: number
  } | null>(null)

  const paperW = mmToPx(computed.canvasW)
  const paperH = mmToPx(computed.canvasH)

  const panelsRef = useRef(panels)
  const computedRef = useRef(computed)
  const figureMapRef = useRef(figureMap)
  const selectedRef = useRef(selectedPanelId)
  const onViewportChangeRef = useRef(onViewportChange)

  useEffect(() => {
    panelsRef.current = panels
    computedRef.current = computed
    figureMapRef.current = figureMap
    selectedRef.current = selectedPanelId
    onViewportChangeRef.current = onViewportChange
  })

  const commitView = useCallback((next: ViewState) => {
    viewRef.current = next
    setView(next)
  }, [])

  // 测量画布视口尺寸（扣除 20px 刻度尺）
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fitToView = useCallback(() => {
    if (!size.w || !size.h) return
    const pad = 64
    const zoom = clamp(
      Math.min((size.w - pad) / paperW, (size.h - pad) / paperH),
      MIN_ZOOM,
      MAX_ZOOM,
    )
    commitView({ zoom, x: 0, y: 0 })
  }, [size.w, size.h, paperW, paperH, commitView])

  useEffect(() => {
    if (!size.w || !size.h) return
    const id = window.requestAnimationFrame(() => {
      fitToView()
    })
    return () => window.cancelAnimationFrame(id)
  }, [size.w, size.h, fitToView])

  // 分档 DPI，避免开启光学核验时连续滚轮缩放逐帧全图重绘造成卡顿
  const visionDpi = view.zoom > 1.35 ? 160 : 120

  // Machado 2009 / BT.709 / ImageJ HiLo 视觉核验实时离屏渲染（同时支撑全图与可拖动分屏对比帘）
  useEffect(() => {
    if (visionMode === 'normal') return
    const canvas = visionCanvasRef.current
    if (!canvas) return
    const rendered = renderFigureWithVision(
      {
        canvasW: computed.canvasW,
        canvasH: computed.canvasH,
        rects: computed.rects,
        panels,
        figureMap,
        labelConfig,
        scaleBarConfig,
        insets,
        annotations,
      },
      visionDpi,
      visionMode,
    )
    canvas.width = rendered.width
    canvas.height = rendered.height
    const dst = canvas.getContext('2d')
    if (dst) {
      dst.clearRect(0, 0, canvas.width, canvas.height)
      dst.drawImage(rendered, 0, 0)
    }
  }, [
    visionMode,
    computed,
    panels,
    figureMap,
    labelConfig,
    scaleBarConfig,
    insets,
    annotations,
    visionDpi,
  ])

  /** 屏幕坐标 -> 印刷纸张物理毫米坐标 */
  const clientToPaperMM = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const el = viewportRef.current
      if (!el) return { x: 0, y: 0 }
      const rect = el.getBoundingClientRect()
      const vx = clientX - rect.left
      const vy = clientY - rect.top
      const cur = viewRef.current
      const originX = rect.width / 2 + cur.x - (paperW * cur.zoom) / 2
      const originY = rect.height / 2 + cur.y - (paperH * cur.zoom) / 2
      return {
        x: (vx - originX) / (cur.zoom * MM_TO_PX),
        y: (vy - originY) / (cur.zoom * MM_TO_PX),
      }
    },
    [paperW, paperH],
  )

  const findPanelAtMM = useCallback(
    (xMM: number, yMM: number) => {
      for (let i = 0; i < panels.length; i++) {
        const r = computed.rects[i]
        const p = panels[i]
        if (!r || !p) continue
        if (xMM >= r.x && xMM <= r.x + r.w && yMM >= r.y && yMM <= r.y + r.h) {
          const fig = p.figureId ? figureMap.get(p.figureId) : undefined
          if (!fig) return null
          const map: InsetMapContext = {
            rect: r,
            figure: fig,
            fit: p.fit,
            viewport: p.viewport,
            adjustments: p.adjustments,
          }
          return { panel: p, index: i, rect: r, figure: fig, map }
        }
      }
      return null
    },
    [panels, computed.rects, figureMap],
  )

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const el = viewportRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const cx = rect.width / 2
      const cy = rect.height / 2
      const px = clientX - rect.left
      const py = clientY - rect.top
      const current = viewRef.current
      const zoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM)
      const k = zoom / current.zoom
      commitView({
        zoom,
        x: (px - cx) * (1 - k) + current.x * k,
        y: (py - cy) * (1 - k) + current.y * k,
      })
    },
    [commitView],
  )

  const zoomBy = useCallback(
    (factor: number) => {
      const el = viewportRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
    },
    [zoomAt],
  )

  const zoomViewportAt = useCallback((event: WheelEvent, panelEl: HTMLElement, panelId: string) => {
    const idx = panelsRef.current.findIndex((p) => p.id === panelId)
    const panel = idx >= 0 ? panelsRef.current[idx] : undefined
    const rect = idx >= 0 ? computedRef.current.rects[idx] : undefined
    const figure = panel?.figureId ? figureMapRef.current.get(panel.figureId) : undefined
    if (!panel || !rect || !figure) return false

    const domRect = panelEl.getBoundingClientRect()
    const dz = Math.max(0.0001, viewRef.current.zoom)
    const px = (event.clientX - domRect.left) / dz
    const py = (event.clientY - domRect.top) / dz

    const processed = getProcessedCanvas(figure, panel.adjustments)
    const dw = mmToPx(rect.w)
    const dh = mmToPx(rect.h)
    const sw = processed.width
    const sh = processed.height
    const base = fitScale(dw, dh, sw, sh, panel.fit)
    const r = viewportRect(panel.viewport, dw, dh, sw, sh, panel.fit)
    const imgX = (px - r.x) / r.scale
    const imgY = (py - r.y) / r.scale

    const factor = Math.exp(-event.deltaY * 0.0018)
    const zoom = clamp(panel.viewport.zoom * factor, MIN_VIEWPORT_ZOOM, MAX_VIEWPORT_ZOOM)
    const scale = base * zoom
    const newX = px - imgX * scale
    const newY = py - imgY * scale
    onViewportChangeRef.current(
      panelId,
      clampViewport(
        {
          zoom,
          cx: (dw / 2 - newX) / (sw * scale),
          cy: (dh / 2 - newY) / (sh * scale),
        },
        dw,
        dh,
        sw,
        sh,
        panel.fit,
      ),
    )
    return true
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.01))
        return
      }
      const target = event.target as HTMLElement | null
      const panelEl = target?.closest?.('[data-panel-id]') as HTMLElement | null
      const panelId = panelEl?.dataset.panelId
      if (tool === 'select' && panelId && panelId === selectedRef.current) {
        if (zoomViewportAt(event, panelEl, panelId)) {
          event.preventDefault()
          return
        }
      }
      if (event.shiftKey) {
        event.preventDefault()
        const current = viewRef.current
        commitView({ ...current, x: current.x - event.deltaY })
        return
      }
      event.preventDefault()
      const current = viewRef.current
      commitView({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt, commitView, zoomViewportAt, tool])

  /* ---------------- Inset 框与 ROI 拖拽 ---------------- */
  const insetDragRef = useRef<{
    pointerId: number
    mode: 'move' | 'resize' | 'roi' | 'roiResize'
    id: string
    startClientX: number
    startClientY: number
    origXMM: number
    origYMM: number
    origWMM: number
    origHMM: number
    origRoi: InsetRoi
    roiPaper: MmRect
  } | null>(null)

  const beginInsetDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      inset: InsetBox,
      map: InsetMapContext,
      mode: 'move' | 'resize' | 'roi' | 'roiResize',
    ) => {
      if (tool !== 'select' || event.button !== 0) return
      event.stopPropagation()
      event.preventDefault()
      onSelectInset(inset.id)
      const el = event.currentTarget as HTMLElement
      el.setPointerCapture(event.pointerId)
      insetDragRef.current = {
        pointerId: event.pointerId,
        mode,
        id: inset.id,
        startClientX: event.clientX,
        startClientY: event.clientY,
        origXMM: inset.xMM,
        origYMM: inset.yMM,
        origWMM: inset.wMM,
        origHMM: insetHeightMM(inset, map.figure, map.adjustments),
        origRoi: { ...inset.roi },
        roiPaper: roiPaperMM(map, inset.roi),
      }
    },
    [tool, onSelectInset],
  )

  const moveInsetDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = insetDragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      event.stopPropagation()
      const z = Math.max(0.0001, viewRef.current.zoom)
      const dxMM = (event.clientX - drag.startClientX) / (z * MM_TO_PX)
      const dyMM = (event.clientY - drag.startClientY) / (z * MM_TO_PX)
      const { canvasW, canvasH } = computedRef.current

      if (drag.mode === 'move') {
        onInsetChange(drag.id, {
          xMM: clamp(drag.origXMM + dxMM, 0, Math.max(0, canvasW - drag.origWMM)),
          yMM: clamp(drag.origYMM + dyMM, 0, Math.max(0, canvasH - drag.origHMM)),
        })
        return
      }
      if (drag.mode === 'resize') {
        const maxW = Math.max(8, canvasW - drag.origXMM)
        onInsetChange(drag.id, { wMM: clamp(drag.origWMM + dxMM, 8, maxW) })
        return
      }
      if (drag.roiPaper.w <= 0 || drag.roiPaper.h <= 0) return
      const du = (dxMM * drag.origRoi.w) / drag.roiPaper.w
      const dv = (dyMM * drag.origRoi.h) / drag.roiPaper.h
      if (drag.mode === 'roi') {
        onInsetChange(drag.id, {
          roi: clampRoi({
            x: drag.origRoi.x + du,
            y: drag.origRoi.y + dv,
            w: drag.origRoi.w,
            h: drag.origRoi.h,
          }),
        })
      } else {
        onInsetChange(drag.id, {
          roi: clampRoi({
            x: drag.origRoi.x,
            y: drag.origRoi.y,
            w: drag.origRoi.w + du,
            h: drag.origRoi.h + dv,
          }),
        })
      }
    },
    [onInsetChange],
  )

  const endInsetDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (insetDragRef.current && insetDragRef.current.pointerId === event.pointerId) {
      insetDragRef.current = null
      event.stopPropagation()
    }
  }, [])

  /* ---------------- 矢量标注拖拽 ---------------- */
  const annDragRef = useRef<{
    pointerId: number
    id: string
    startClientX: number
    startClientY: number
    x1: number
    y1: number
    x2: number
    y2: number
  } | null>(null)

  const beginAnnDrag = (event: ReactPointerEvent<HTMLElement>, ann: FigureAnnotation) => {
    if (tool !== 'select' || event.button !== 0) return
    event.stopPropagation()
    onSelectAnnotation(ann.id)
    event.currentTarget.setPointerCapture(event.pointerId)
    annDragRef.current = {
      pointerId: event.pointerId,
      id: ann.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      x1: ann.x1MM,
      y1: ann.y1MM,
      x2: ann.x2MM,
      y2: ann.y2MM,
    }
  }

  const moveAnnDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = annDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    event.stopPropagation()
    const z = Math.max(0.0001, viewRef.current.zoom)
    const dxMM = (event.clientX - drag.startClientX) / (z * MM_TO_PX)
    const dyMM = (event.clientY - drag.startClientY) / (z * MM_TO_PX)
    onAnnotationChange(drag.id, {
      x1MM: drag.x1 + dxMM,
      y1MM: drag.y1 + dyMM,
      x2MM: drag.x2 + dxMM,
      y2MM: drag.y2 + dyMM,
    })
  }

  const endAnnDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (annDragRef.current && annDragRef.current.pointerId === event.pointerId) {
      annDragRef.current = null
      event.stopPropagation()
    }
  }

  /* ---------------- 舞台主指针事件（平移 / 工具 R 校准 / 工具 Z 框选放大 / 工具 A 标注） ---------------- */
  const stagePanRef = useRef<{
    pointerId: number
    sx: number
    sy: number
    ox: number
    oy: number
    moved: boolean
  } | null>(null)

  const toolDragRef = useRef<{
    pointerId: number
    kind: 'calibrate' | 'inset' | 'annotate'
    panelId?: string
    figureId?: string
    map?: InsetMapContext
    startMM: { x: number; y: number }
    startNorm?: { u: number; v: number }
  } | null>(null)

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const ptMM = clientToPaperMM(event.clientX, event.clientY)

    // 中键随时平移画布
    if (event.button === 1) {
      event.currentTarget.setPointerCapture(event.pointerId)
      stagePanRef.current = {
        pointerId: event.pointerId,
        sx: event.clientX,
        sy: event.clientY,
        ox: viewRef.current.x,
        oy: viewRef.current.y,
        moved: false,
      }
      setPanning(true)
      return
    }
    if (event.button !== 0) return

    // 工具 R：在图片上拉线测量真实像素长度
    if (tool === 'calibrate') {
      const hit = findPanelAtMM(ptMM.x, ptMM.y)
      if (!hit) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setCalibPending(null)
      const norm = paperMMToNorm(ptMM.x, ptMM.y, hit.map)
      const processed = getProcessedCanvas(hit.figure, hit.panel.adjustments)
      const srcX = clamp(norm.u, 0, 1) * processed.width
      const srcY = clamp(norm.v, 0, 1) * processed.height
      toolDragRef.current = {
        pointerId: event.pointerId,
        kind: 'calibrate',
        panelId: hit.panel.id,
        figureId: hit.figure.id,
        map: hit.map,
        startMM: ptMM,
        startNorm: { u: clamp(norm.u, 0, 1), v: clamp(norm.v, 0, 1) },
      }
      setCalibDragging({
        panelId: hit.panel.id,
        figureId: hit.figure.id,
        x1MM: ptMM.x,
        y1MM: ptMM.y,
        x2MM: ptMM.x,
        y2MM: ptMM.y,
        srcX1: srcX,
        srcY1: srcY,
        srcX2: srcX,
        srcY2: srcY,
        pxDist: 0,
        clientX: event.clientX,
        clientY: event.clientY,
      })
      return
    }

    // 工具 Z：直接在面板上拉框新建局部放大图
    if (tool === 'inset') {
      const hit = findPanelAtMM(ptMM.x, ptMM.y)
      if (!hit) return
      event.currentTarget.setPointerCapture(event.pointerId)
      const norm = paperMMToNorm(ptMM.x, ptMM.y, hit.map)
      const u1 = clamp(norm.u, 0, 1)
      const v1 = clamp(norm.v, 0, 1)
      toolDragRef.current = {
        pointerId: event.pointerId,
        kind: 'inset',
        panelId: hit.panel.id,
        figureId: hit.figure.id,
        map: hit.map,
        startMM: ptMM,
        startNorm: { u: u1, v: v1 },
      }
      setInsetCreate({
        panelId: hit.panel.id,
        x1MM: ptMM.x,
        y1MM: ptMM.y,
        x2MM: ptMM.x,
        y2MM: ptMM.y,
        u1,
        v1,
        u2: u1,
        v2: v1,
      })
      return
    }

    // 工具 A：绘制矢量箭头 / 框 / 文字
    if (tool === 'annotate') {
      if (annotateKind === 'text') {
        onCreateAnnotation({
          kind: 'text',
          x1MM: clamp(ptMM.x, 1, computed.canvasW - 4),
          y1MM: clamp(ptMM.y, 1, computed.canvasH - 4),
          x2MM: clamp(ptMM.x + 12, 1, computed.canvasW),
          y2MM: clamp(ptMM.y + 6, 1, computed.canvasH),
          color: '#ffffff',
          strokeMM: 0.35,
          outline: true,
          text: '**',
          fontPt: 8.5,
          bold: true,
        })
        onExitTempTool()
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      toolDragRef.current = {
        pointerId: event.pointerId,
        kind: 'annotate',
        startMM: ptMM,
      }
      setAnnCreate({ x1MM: ptMM.x, y1MM: ptMM.y, x2MM: ptMM.x, y2MM: ptMM.y })
      return
    }

    // 工具 V 空白处平移画布
    const target = event.target as HTMLElement
    if (target.closest('[data-panel-root]') || target.closest('[data-curtain-handle]')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    stagePanRef.current = {
      pointerId: event.pointerId,
      sx: event.clientX,
      sy: event.clientY,
      ox: viewRef.current.x,
      oy: viewRef.current.y,
      moved: false,
    }
    setPanning(true)
  }

  const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const ptMM = clientToPaperMM(event.clientX, event.clientY)
    setCursorMM(ptMM)

    const tdrag = toolDragRef.current
    if (tdrag && tdrag.pointerId === event.pointerId) {
      if (tdrag.kind === 'calibrate' && tdrag.map && tdrag.startNorm && tdrag.panelId && tdrag.figureId) {
        let exMM = ptMM.x
        let eyMM = ptMM.y
        if (event.shiftKey) {
          if (Math.abs(exMM - tdrag.startMM.x) >= Math.abs(eyMM - tdrag.startMM.y)) {
            eyMM = tdrag.startMM.y
          } else {
            exMM = tdrag.startMM.x
          }
        }
        const endNorm = paperMMToNorm(exMM, eyMM, tdrag.map)
        const processed = getProcessedCanvas(tdrag.map.figure, tdrag.map.adjustments)
        const srcX1 = tdrag.startNorm.u * processed.width
        const srcY1 = tdrag.startNorm.v * processed.height
        const srcX2 = clamp(endNorm.u, 0, 1) * processed.width
        const srcY2 = clamp(endNorm.v, 0, 1) * processed.height
        const pxDist = Math.hypot(srcX2 - srcX1, srcY2 - srcY1)
        setCalibDragging({
          panelId: tdrag.panelId,
          figureId: tdrag.figureId,
          x1MM: tdrag.startMM.x,
          y1MM: tdrag.startMM.y,
          x2MM: exMM,
          y2MM: eyMM,
          srcX1,
          srcY1,
          srcX2,
          srcY2,
          pxDist,
          clientX: event.clientX,
          clientY: event.clientY,
        })
        return
      }

      if (tdrag.kind === 'inset' && tdrag.map && tdrag.startNorm && tdrag.panelId) {
        const endNorm = paperMMToNorm(ptMM.x, ptMM.y, tdrag.map)
        setInsetCreate({
          panelId: tdrag.panelId,
          x1MM: tdrag.startMM.x,
          y1MM: tdrag.startMM.y,
          x2MM: ptMM.x,
          y2MM: ptMM.y,
          u1: tdrag.startNorm.u,
          v1: tdrag.startNorm.v,
          u2: clamp(endNorm.u, 0, 1),
          v2: clamp(endNorm.v, 0, 1),
        })
        return
      }

      if (tdrag.kind === 'annotate') {
        setAnnCreate({
          x1MM: tdrag.startMM.x,
          y1MM: tdrag.startMM.y,
          x2MM: ptMM.x,
          y2MM: ptMM.y,
        })
        return
      }
    }

    const pan = stagePanRef.current
    if (!pan || pan.pointerId !== event.pointerId) return
    const dx = event.clientX - pan.sx
    const dy = event.clientY - pan.sy
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) pan.moved = true
    commitView({ zoom: viewRef.current.zoom, x: pan.ox + dx, y: pan.oy + dy })
  }

  const handleStagePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const tdrag = toolDragRef.current
    if (tdrag && tdrag.pointerId === event.pointerId) {
      toolDragRef.current = null
      if (tdrag.kind === 'calibrate') {
        if (calibDragging && calibDragging.pxDist >= 4) {
          setCalibPending(calibDragging)
        }
        setCalibDragging(null)
      } else if (tdrag.kind === 'inset' && insetCreate) {
        const x = Math.min(insetCreate.u1, insetCreate.u2)
        const y = Math.min(insetCreate.v1, insetCreate.v2)
        const w = Math.abs(insetCreate.u2 - insetCreate.u1)
        const h = Math.abs(insetCreate.v2 - insetCreate.v1)
        if (w >= 0.04 && h >= 0.04) {
          onCreateInsetFromRoi(insetCreate.panelId, clampRoi({ x, y, w, h }))
          onExitTempTool()
        }
        setInsetCreate(null)
      } else if (tdrag.kind === 'annotate' && annCreate) {
        const dist = Math.hypot(annCreate.x2MM - annCreate.x1MM, annCreate.y2MM - annCreate.y1MM)
        if (dist >= 2) {
          onCreateAnnotation({
            kind: annotateKind,
            x1MM: annCreate.x1MM,
            y1MM: annCreate.y1MM,
            x2MM: annCreate.x2MM,
            y2MM: annCreate.y2MM,
            color: '#f59e0b',
            strokeMM: 0.42,
            outline: true,
          })
          onExitTempTool()
        }
        setAnnCreate(null)
      }
      return
    }

    const pan = stagePanRef.current
    if (pan && pan.pointerId === event.pointerId) {
      stagePanRef.current = null
      setPanning(false)
      if (!pan.moved) {
        onSelectPanel(null)
        onSelectInset(null)
        onSelectAnnotation(null)
      }
    }
  }

  /* ---------------- 分屏对比帘拖拽 ---------------- */
  const curtainDragRef = useRef<{ pointerId: number } | null>(null)
  const paperElRef = useRef<HTMLDivElement>(null)

  const handleCurtainMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!curtainDragRef.current || curtainDragRef.current.pointerId !== event.pointerId) return
    event.stopPropagation()
    const box = paperElRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0) return
    const pct = clamp(((event.clientX - box.left) / box.width) * 100, 4, 96)
    setSplitPct(pct)
  }

  // 当外部触发「自动吸附旧标尺」时，自动推导出画布 mm 线段并展示内联输入框
  const derivedSnapLine = useMemo<CalibLine | null>(() => {
    if (!autoSnappedCalib) return null
    const idx = panels.findIndex((p) => p.id === autoSnappedCalib.panelId)
    const panel = idx >= 0 ? panels[idx] : undefined
    const rect = idx >= 0 ? computed.rects[idx] : undefined
    const fig = figureMap.get(autoSnappedCalib.figureId)
    if (!panel || !rect || !fig) return null
    const processed = getProcessedCanvas(fig, panel.adjustments)
    const map: InsetMapContext = {
      rect,
      figure: fig,
      fit: panel.fit,
      viewport: panel.viewport,
      adjustments: panel.adjustments,
    }
    const u1 = autoSnappedCalib.x1 / Math.max(1, processed.width)
    const u2 = autoSnappedCalib.x2 / Math.max(1, processed.width)
    const v = autoSnappedCalib.y / Math.max(1, processed.height)
    const p1 = normToPaperMM(u1, v, map)
    const p2 = normToPaperMM(u2, v, map)
    return {
      panelId: panel.id,
      figureId: fig.id,
      x1MM: p1.x,
      y1MM: p1.y,
      x2MM: p2.x,
      y2MM: p2.y,
      srcX1: autoSnappedCalib.x1,
      srcY1: autoSnappedCalib.y,
      srcX2: autoSnappedCalib.x2,
      srcY2: autoSnappedCalib.y,
      pxDist: autoSnappedCalib.pxLength,
      clientX: Math.round(window.innerWidth * 0.5),
      clientY: Math.round(window.innerHeight * 0.52),
    }
  }, [autoSnappedCalib, panels, computed.rects, figureMap])

  const effectiveCalibPending = calibPending ?? derivedSnapLine

  const commitCalibration = () => {
    if (!effectiveCalibPending) return
    const num = Number(calibValue)
    if (!Number.isFinite(num) || num <= 0 || effectiveCalibPending.pxDist <= 0) return
    const factor = calibUnit === 'nm' ? 0.001 : calibUnit === 'mm' ? 1000 : 1
    const umTotal = num * factor
    const umPerPx = umTotal / effectiveCalibPending.pxDist
    onApplyCalibration(
      effectiveCalibPending.figureId,
      effectiveCalibPending.panelId,
      umPerPx,
      autoSnappedCalib
        ? `自动吸附旧标尺 (${num} ${calibUnit} = ${effectiveCalibPending.pxDist.toFixed(1)} px)`
        : `画布拉线校准 (${num} ${calibUnit} = ${effectiveCalibPending.pxDist.toFixed(1)} px)`,
      calibAutoCrop,
    )
    setCalibPending(null)
    onClearAutoSnap()
    onExitTempTool()
  }

  const activeCalibLine = tool === 'calibrate' ? (calibDragging ?? effectiveCalibPending) : derivedSnapLine
  const activeInsetCreate = tool === 'inset' ? insetCreate : null
  const activeAnnCreate = tool === 'annotate' ? annCreate : null
  const activeCalibPanel = activeCalibLine
    ? panels.find((p) => p.id === activeCalibLine.panelId)
    : undefined
  const activeCalibFig = activeCalibLine ? figureMap.get(activeCalibLine.figureId) : undefined

  const visionLabel = useMemo(
    () => VISION_MODE_OPTIONS.find((v) => v.value === visionMode)?.short ?? '核验',
    [visionMode],
  )

  const stageCursor =
    tool !== 'select' ? 'cursor-crosshair' : panning ? 'cursor-grabbing' : 'cursor-default'

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* 顶部 + 左侧真实毫米刻度尺 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <CanvasRulers
          viewportW={size.w}
          viewportH={size.h}
          paperW={paperW}
          paperH={paperH}
          canvasWMM={computed.canvasW}
          canvasHMM={computed.canvasH}
          zoom={view.zoom}
          panX={view.x}
          panY={view.y}
          cursorMM={cursorMM}
          dark={dark}
        />

        {/* 精密光学微点阵画布视口 */}
        <div
          ref={viewportRef}
          className={`canvas-drafting-desk absolute bottom-0 right-0 overflow-hidden select-none ${stageCursor}`}
          style={{ left: RULER_SIZE, top: RULER_SIZE }}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onPointerLeave={() => setCursorMM(null)}
        >
          {/* 物理印刷纸幅 */}
          <div
            ref={paperElRef}
            className="absolute left-1/2 top-1/2 bg-white shadow-paper"
            style={{
              width: paperW,
              height: paperH,
              marginLeft: -paperW / 2,
              marginTop: -paperH / 2,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
              transformOrigin: '50% 50%',
            }}
          >
            {/* 纸幅外物理规格浮标（不进入任何导出，类似 Figma Artboard 标题） */}
            <div
              className="pointer-events-none absolute left-0 flex items-center gap-2 whitespace-nowrap text-[#646b7a] dark:text-[#7c8599]"
              style={{
                top: -22 / Math.max(0.35, view.zoom),
                fontSize: `${11 / Math.max(0.35, view.zoom)}px`,
                lineHeight: 1.2,
              }}
            >
              <span className="font-mono font-medium tabular-nums">
                {round1(computed.canvasW)} × {round1(computed.canvasH)} mm
              </span>
              <span className="opacity-50">·</span>
              <span className="opacity-85">印刷实幅画板</span>
            </div>
            {panels.map((panel, index) => {
              const rect = computed.rects[index]
              if (!rect) return null
              return (
                <PanelView
                  key={panel.id}
                  rect={rect}
                  panel={panel}
                  figure={panel.figureId ? figureMap.get(panel.figureId) : undefined}
                  selected={selectedPanelId === panel.id}
                  armed={Boolean(armedFigureId)}
                  viewZoom={view.zoom}
                  interactive={tool === 'select'}
                  onSelect={() => {
                    onSelectPanel(panel.id)
                    if (armedFigureId && !panel.figureId) onAssign(panel.id, armedFigureId)
                  }}
                  onAssign={(figureId) => onAssign(panel.id, figureId)}
                  onViewportChange={(vp) => onViewportChange(panel.id, vp)}
                  onSwap={(otherId) => onSwapPanels(otherId, panel.id)}
                />
              )
            })}

            <ScaleBarLayer
              rects={computed.rects}
              panels={panels}
              figureMap={figureMap}
              config={scaleBarConfig}
              paperW={paperW}
              paperH={paperH}
            />

            <InsetLayer
              rects={computed.rects}
              panels={panels}
              figureMap={figureMap}
              insets={insets}
              scaleBarConfig={scaleBarConfig}
              paperW={paperW}
              paperH={paperH}
              selectedInsetId={selectedInsetId}
            />

            <AnnotationLayer annotations={annotations} paperW={paperW} paperH={paperH} />

            <LabelLayer
              rects={computed.rects}
              panels={panels}
              config={labelConfig}
              paperW={paperW}
              paperH={paperH}
              canvasW={computed.canvasW}
              canvasH={computed.canvasH}
            />

            {/* Inset 交互层（仅在 V 选择模式下响应拖拽） */}
            {tool === 'select'
              ? insets.map((inset) => {
                  const idx = panels.findIndex((p) => p.id === inset.sourcePanelId)
                  if (idx < 0) return null
                  const rect = computed.rects[idx]
                  const panel = panels[idx]
                  const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
                  if (!rect || !figure) return null
                  const map: InsetMapContext = {
                    rect,
                    figure,
                    fit: panel.fit,
                    viewport: panel.viewport,
                    adjustments: panel.adjustments,
                  }
                  const roi = roiPaperMM(map, inset.roi)
                  const hMM = insetHeightMM(inset, figure, panel.adjustments)
                  const selected = selectedInsetId === inset.id
                  const mag = magnificationOf(inset.wMM, roi.w)
                  return (
                    <Fragment key={inset.id}>
                      <div
                        className="absolute z-[28] cursor-move"
                        style={{
                          left: mmToPx(roi.x),
                          top: mmToPx(roi.y),
                          width: mmToPx(roi.w),
                          height: mmToPx(roi.h),
                          touchAction: 'none',
                        }}
                        title="拖动调整局部放大 ROI 选区"
                        onPointerDown={(e) => beginInsetDrag(e, inset, map, 'roi')}
                        onPointerMove={moveInsetDrag}
                        onPointerUp={endInsetDrag}
                        onPointerCancel={endInsetDrag}
                      >
                        {selected ? (
                          <div
                            className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-[2px] border bg-white"
                            style={{ borderColor: inset.color }}
                            onPointerDown={(e) => beginInsetDrag(e, inset, map, 'roiResize')}
                            onPointerMove={moveInsetDrag}
                            onPointerUp={endInsetDrag}
                            onPointerCancel={endInsetDrag}
                          />
                        ) : null}
                      </div>

                      <div
                        className="absolute z-[29] cursor-move"
                        style={{
                          left: mmToPx(inset.xMM),
                          top: mmToPx(inset.yMM),
                          width: mmToPx(inset.wMM),
                          height: mmToPx(hMM),
                          touchAction: 'none',
                        }}
                        title="拖动移动局部放大框"
                        onPointerDown={(e) => beginInsetDrag(e, inset, map, 'move')}
                        onPointerMove={moveInsetDrag}
                        onPointerUp={endInsetDrag}
                        onPointerCancel={endInsetDrag}
                      >
                        {selected ? (
                          <>
                            <span
                              className="pointer-events-none absolute left-0 top-0 -translate-y-full rounded-t-[2px] px-1 py-[1px] text-[9px] font-semibold leading-none tabular-nums text-white"
                              style={{ background: inset.color }}
                            >
                              {formatLabel(panel.label, labelConfig.style)} ×{mag.toFixed(1)}
                            </span>
                            <div
                              className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-[2px] border bg-white"
                              style={{ borderColor: inset.color }}
                              onPointerDown={(e) => beginInsetDrag(e, inset, map, 'resize')}
                              onPointerMove={moveInsetDrag}
                              onPointerUp={endInsetDrag}
                              onPointerCancel={endInsetDrag}
                            />
                          </>
                        ) : null}
                      </div>
                    </Fragment>
                  )
                })
              : null}

            {/* 矢量标注点击/拖拽命中层 */}
            {tool === 'select'
              ? annotations.map((ann) => {
                  const minX = ann.kind === 'text' ? ann.x1MM - 1 : Math.min(ann.x1MM, ann.x2MM) - 1.5
                  const minY = ann.kind === 'text' ? ann.y1MM - 1 : Math.min(ann.y1MM, ann.y2MM) - 1.5
                  const wMM =
                    ann.kind === 'text'
                      ? Math.max(10, (ann.text?.length ?? 2) * 3.2)
                      : Math.max(5, Math.abs(ann.x2MM - ann.x1MM) + 3)
                  const hMM =
                    ann.kind === 'text'
                      ? Math.max(6, (ann.fontPt ?? 8) * 0.55)
                      : Math.max(5, Math.abs(ann.y2MM - ann.y1MM) + 3)
                  const selected = selectedAnnotationId === ann.id
                  return (
                    <div
                      key={ann.id}
                      className={`absolute z-[30] cursor-move ${
                        selected ? 'ring-1 ring-[#2563eb] ring-offset-1' : 'hover:ring-1 hover:ring-[#2563eb]/50'
                      }`}
                      style={{
                        left: mmToPx(minX),
                        top: mmToPx(minY),
                        width: mmToPx(wMM),
                        height: mmToPx(hMM),
                        touchAction: 'none',
                      }}
                      onPointerDown={(e) => beginAnnDrag(e, ann)}
                      onPointerMove={moveAnnDrag}
                      onPointerUp={endAnnDrag}
                      onPointerCancel={endAnnDrag}
                    />
                  )
                })
              : null}

            {/* 工具 R / Z / A 实时绘制矢量引导叠加层 */}
            <svg
              className="pointer-events-none absolute inset-0 z-[32] h-full w-full overflow-visible"
              viewBox={`0 0 ${paperW} ${paperH}`}
            >
              {activeCalibLine ? (
                <g>
                  <line
                    x1={mmToPx(activeCalibLine.x1MM)}
                    y1={mmToPx(activeCalibLine.y1MM)}
                    x2={mmToPx(activeCalibLine.x2MM)}
                    y2={mmToPx(activeCalibLine.y2MM)}
                    stroke="#000000"
                    strokeWidth={3 / Math.max(0.4, view.zoom)}
                    strokeLinecap="round"
                  />
                  <line
                    x1={mmToPx(activeCalibLine.x1MM)}
                    y1={mmToPx(activeCalibLine.y1MM)}
                    x2={mmToPx(activeCalibLine.x2MM)}
                    y2={mmToPx(activeCalibLine.y2MM)}
                    stroke="#f59e0b"
                    strokeWidth={1.6 / Math.max(0.4, view.zoom)}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={mmToPx(activeCalibLine.x1MM)}
                    cy={mmToPx(activeCalibLine.y1MM)}
                    r={3 / Math.max(0.4, view.zoom)}
                    fill="#f59e0b"
                    stroke="#111"
                    strokeWidth={1 / Math.max(0.4, view.zoom)}
                  />
                  <circle
                    cx={mmToPx(activeCalibLine.x2MM)}
                    cy={mmToPx(activeCalibLine.y2MM)}
                    r={3 / Math.max(0.4, view.zoom)}
                    fill="#f59e0b"
                    stroke="#111"
                    strokeWidth={1 / Math.max(0.4, view.zoom)}
                  />
                </g>
              ) : null}

              {activeInsetCreate ? (
                <rect
                  x={mmToPx(Math.min(activeInsetCreate.x1MM, activeInsetCreate.x2MM))}
                  y={mmToPx(Math.min(activeInsetCreate.y1MM, activeInsetCreate.y2MM))}
                  width={mmToPx(Math.abs(activeInsetCreate.x2MM - activeInsetCreate.x1MM))}
                  height={mmToPx(Math.abs(activeInsetCreate.y2MM - activeInsetCreate.y1MM))}
                  fill="rgba(245, 158, 11, 0.14)"
                  stroke="#f59e0b"
                  strokeWidth={1.6 / Math.max(0.4, view.zoom)}
                  strokeDasharray={`${4 / Math.max(0.4, view.zoom)} ${2 / Math.max(0.4, view.zoom)}`}
                />
              ) : null}

              {activeAnnCreate && annotateKind === 'arrow' ? (
                <line
                  x1={mmToPx(activeAnnCreate.x1MM)}
                  y1={mmToPx(activeAnnCreate.y1MM)}
                  x2={mmToPx(activeAnnCreate.x2MM)}
                  y2={mmToPx(activeAnnCreate.y2MM)}
                  stroke="#f59e0b"
                  strokeWidth={2 / Math.max(0.4, view.zoom)}
                />
              ) : null}

              {activeAnnCreate && annotateKind === 'rect' ? (
                <rect
                  x={mmToPx(Math.min(activeAnnCreate.x1MM, activeAnnCreate.x2MM))}
                  y={mmToPx(Math.min(activeAnnCreate.y1MM, activeAnnCreate.y2MM))}
                  width={mmToPx(Math.abs(activeAnnCreate.x2MM - activeAnnCreate.x1MM))}
                  height={mmToPx(Math.abs(activeAnnCreate.y2MM - activeAnnCreate.y1MM))}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={1.6 / Math.max(0.4, view.zoom)}
                />
              ) : null}
            </svg>

            {/* 防误贴重复 / 重叠冲突警示框叠加层（Proofig / Imagetwin 范式：红色虚线 + 局部重叠子框） */}
            {highlightDuplications && duplications.length > 0
              ? duplications.map((dup) => {
                  const idxA = panels.findIndex((p) => p.id === dup.panelAId)
                  const idxB = panels.findIndex((p) => p.id === dup.panelBId)
                  const rA = idxA >= 0 ? computed.rects[idxA] : undefined
                  const rB = idxB >= 0 ? computed.rects[idxB] : undefined
                  const pct = Math.round(dup.similarity * 100)
                  const formattedB = formatLabel(dup.panelBLabel, labelConfig.style)
                  return (
                    <Fragment key={dup.id}>
                      {rA ? (
                        <div
                          className="pointer-events-none absolute z-[33] border-2 border-dashed border-[#dc2626] bg-[#dc2626]/10"
                          style={{
                            left: mmToPx(rA.x),
                            top: mmToPx(rA.y),
                            width: mmToPx(rA.w),
                            height: mmToPx(rA.h),
                          }}
                        >
                          {dup.overlapA ? (
                            <div
                              className="absolute border-2 border-dashed border-[#f59e0b] bg-[#f59e0b]/15"
                              style={{
                                left: `${dup.overlapA.x * 100}%`,
                                top: `${dup.overlapA.y * 100}%`,
                                width: `${dup.overlapA.w * 100}%`,
                                height: `${dup.overlapA.h * 100}%`,
                              }}
                            />
                          ) : null}
                          <span className="absolute bottom-1.5 left-1.5 whitespace-nowrap rounded-[3px] bg-[#dc2626] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            重复冲突 / {formattedB} ({pct}%)
                          </span>
                        </div>
                      ) : null}
                      {rB ? (
                        <div
                          className="pointer-events-none absolute z-[33] border-2 border-dashed border-[#dc2626] bg-[#dc2626]/10"
                          style={{
                            left: mmToPx(rB.x),
                            top: mmToPx(rB.y),
                            width: mmToPx(rB.w),
                            height: mmToPx(rB.h),
                          }}
                        >
                          {dup.overlapB ? (
                            <div
                              className="absolute border-2 border-dashed border-[#f59e0b] bg-[#f59e0b]/15"
                              style={{
                                left: `${dup.overlapB.x * 100}%`,
                                top: `${dup.overlapB.y * 100}%`,
                                width: `${dup.overlapB.w * 100}%`,
                                height: `${dup.overlapB.h * 100}%`,
                              }}
                            />
                          ) : null}
                          <span className="absolute bottom-1.5 left-1.5 whitespace-nowrap rounded-[3px] bg-[#dc2626] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            {dup.transform} ({pct}%)
                          </span>
                        </div>
                      ) : null}
                    </Fragment>
                  )
                })
              : null}

            {/* Machado 2009 / 灰度盲审 / HiLo 视觉核验覆盖层（支持整图与分屏对比帘） */}
            {visionMode !== 'normal' ? (
              <>
                <canvas
                  ref={visionCanvasRef}
                  className="pointer-events-none absolute inset-0 z-[35] h-full w-full"
                  style={{
                    clipPath: splitCurtain ? `inset(0 0 0 ${splitPct}%)` : 'none',
                  }}
                />
                {splitCurtain ? (
                  <div
                    data-curtain-handle
                    className="absolute inset-y-0 z-[36] w-5 -translate-x-1/2 cursor-ew-resize"
                    style={{ left: `${splitPct}%`, touchAction: 'none' }}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      e.currentTarget.setPointerCapture(e.pointerId)
                      curtainDragRef.current = { pointerId: e.pointerId }
                    }}
                    onPointerMove={handleCurtainMove}
                    onPointerUp={(e) => {
                      curtainDragRef.current = null
                      e.stopPropagation()
                    }}
                    onPointerCancel={() => {
                      curtainDragRef.current = null
                    }}
                  >
                    <div className="mx-auto h-full w-[1.5px] bg-[#14171f] shadow-[0_0_0_1px_rgba(255,255,255,0.88)]" />
                    <div
                      className="pointer-events-none absolute right-4 top-2 whitespace-nowrap rounded-[5px] bg-[#11131a]/90 px-2 py-0.5 text-[10px] font-semibold text-white ring-1 ring-inset ring-white/15 shadow-sm"
                      style={{ transform: `scale(${1 / Math.max(0.45, view.zoom)})`, transformOrigin: 'right top' }}
                    >
                      原图
                    </div>
                    <div
                      className="pointer-events-none absolute left-4 top-2 whitespace-nowrap rounded-[5px] bg-[#1d5fe0] px-2 py-0.5 text-[10px] font-semibold text-white ring-1 ring-inset ring-white/20 shadow-sm"
                      style={{ transform: `scale(${1 / Math.max(0.45, view.zoom)})`, transformOrigin: 'left top' }}
                    >
                      {visionLabel}
                    </div>
                    <div
                      className="absolute left-1/2 top-1/2 flex h-[30px] w-[18px] items-center justify-center gap-[2.5px] rounded-[6px] border border-white/35 bg-gradient-to-b from-[#2b3140] to-[#171a23] shadow-[0_3px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)]"
                      style={{ transform: `translate(-50%, -50%) scale(${1 / Math.max(0.5, view.zoom)})` }}
                    >
                      <span className="h-[11px] w-[1.5px] rounded-full bg-white/85" />
                      <span className="h-[11px] w-[1.5px] rounded-full bg-white/85" />
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>

          {/* 顶部工具模式轻提示胶囊（带 Esc 键帽与顶锚轻盈入场） */}
          {tool !== 'select' ? (
            <div className="studio-elevated pointer-events-none absolute left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-2 rounded-[8px] border px-3 py-1.5 text-[11.5px] font-medium text-[#181b24] shadow-popover dark:text-[#eef1f6]">
              <span>
                {tool === 'calibrate'
                  ? '拉线校标尺：沿旧标尺拖动测距（按住 Shift 锁定水平/垂直）'
                  : tool === 'inset'
                    ? '框选局部放大：在任意实验图面板上拖出 ROI 区域'
                    : annotateKind === 'text'
                      ? '矢量文字标注：在画布任意位置单击放置标签'
                      : '矢量标注：在画布上按下并拖动绘制箭头或高亮框'}
              </span>
              <kbd className="fs-well rounded-[4px] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#646b7a] dark:text-[#9ea7ba]">
                Esc
              </kbd>
            </div>
          ) : null}

          {/* 4× 实时像素放大镜 */}
          {tool === 'calibrate' && calibDragging && activeCalibFig && activeCalibPanel ? (
            <CalibrationLoupe
              figure={activeCalibFig}
              adjustments={activeCalibPanel.adjustments}
              srcX={calibDragging.srcX2}
              srcY={calibDragging.srcY2}
              clientX={calibDragging.clientX}
              clientY={calibDragging.clientY}
              pxDist={calibDragging.pxDist}
            />
          ) : null}

          {/* 拉线或自动吸附完成后弹出的内联标尺物理长度校准气泡 */}
          {effectiveCalibPending && activeCalibFig && activeCalibPanel ? (
            <div
              className="studio-elevated fixed z-50 w-[264px] origin-top-left animate-popover-in rounded-[10px] border p-3 shadow-popover"
              style={{
                left: clamp(effectiveCalibPending.clientX + 12, 12, Math.max(12, window.innerWidth - 276)),
                top: clamp(effectiveCalibPending.clientY - 24, 56, Math.max(56, window.innerHeight - 210)),
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#181b24] dark:text-[#f2f4f8]">
                  {autoSnappedCalib ? '已自动吸附旧标尺' : '输入旧标尺真实长度'}
                </span>
                <span className="font-mono text-[11px] font-medium tabular-nums text-[#70788a]">
                  {effectiveCalibPending.pxDist.toFixed(1)} px
                </span>
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  type="number"
                  autoFocus
                  value={calibValue}
                  min={0.001}
                  step="any"
                  onChange={(e) => setCalibValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitCalibration()
                    if (e.key === 'Escape') {
                      setCalibPending(null)
                      onClearAutoSnap()
                    }
                  }}
                  className="fs-input flex-1 text-left"
                />
                <select
                  value={calibUnit}
                  onChange={(e) => setCalibUnit(e.target.value as PhysicalUnit)}
                  className="fs-select w-[66px]"
                >
                  <option value="nm">nm</option>
                  <option value="µm">µm</option>
                  <option value="mm">mm</option>
                </select>
              </div>
              {(activeCalibFig.detectedStripPx ?? 0) >= 24 &&
              activeCalibPanel.adjustments.cropBottomPx === 0 ? (
                <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-[11px] text-[#4b4f5a] dark:text-[#a2a7b4]">
                  <input
                    type="checkbox"
                    checked={calibAutoCrop}
                    onChange={(e) => setCalibAutoCrop(e.target.checked)}
                    className="rounded accent-[#2563eb]"
                  />
                  <span>同时无损裁掉底部 {activeCalibFig.detectedStripPx}px 仪器黑条</span>
                </label>
              ) : null}
              <div className="mt-2.5 flex justify-end gap-1.5">
                <button
                  type="button"
                  className="fs-btn"
                  onClick={() => {
                    setCalibPending(null)
                    onClearAutoSnap()
                  }}
                >
                  取消
                </button>
                <button type="button" className="fs-btn fs-btn-primary" onClick={commitCalibration}>
                  应用校准
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 极细底部状态栏（30px）：离线状态 | 精加工缩放胶囊 | 实时物理毫米坐标 */}
      <footer className="studio-surface flex h-[30px] shrink-0 items-center justify-between gap-2 overflow-hidden border-t px-3.5 text-[11.5px] text-[#646b7a] dark:text-[#8c94a8]">
        <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium text-[#15803d] dark:text-[#4ade80]">
            <ShieldCheck size={13} className="shrink-0" />
            本地离线 · 0 上传
          </span>
          <span className="hidden shrink-0 whitespace-nowrap font-mono text-[11px] tabular-nums text-[#7c8496] md:inline">
            {round1(computed.canvasW)} × {round1(computed.canvasH)} mm
          </span>
          {syncEnabled ? (
            <span className="hidden shrink-0 whitespace-nowrap rounded-[5px] bg-[#1d5fe0]/12 px-2 py-[1px] text-[11px] font-medium text-[#1d5fe0] sm:inline dark:bg-[#3b82f6]/18 dark:text-[#93c5fd]">
              同步 ROI 已开启
            </span>
          ) : null}
        </div>

        <div className="fs-well flex shrink-0 items-center gap-0.5 rounded-[7px] px-1 py-0.5">
          <button
            type="button"
            className="rounded-[4px] px-1.5 py-0.5 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            onClick={fitToView}
            title="适应窗口"
          >
            <Maximize2 size={11} className="inline" />
          </button>
          <button
            type="button"
            className="hidden rounded-[4px] px-1.5 py-0.5 font-mono text-[11px] font-medium transition-colors hover:bg-black/[0.06] sm:inline dark:hover:bg-white/[0.08]"
            onClick={() => commitView({ zoom: 1, x: 0, y: 0 })}
          >
            100%
          </button>
          <button
            type="button"
            className="rounded-[4px] px-1 py-0.5 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            onClick={() => zoomBy(1 / 1.25)}
            aria-label="缩小"
          >
            <Minus size={11} />
          </button>
          <span className="w-[42px] text-center font-mono text-[11px] font-semibold tabular-nums text-[#14171f] dark:text-[#eef1f6]">
            {Math.round(view.zoom * 100)}%
          </span>
          <button
            type="button"
            className="rounded-[4px] px-1 py-0.5 transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            onClick={() => zoomBy(1.25)}
            aria-label="放大"
          >
            <Plus size={11} />
          </button>
        </div>

        <div className="hidden min-w-[116px] shrink-0 whitespace-nowrap text-right font-mono text-[11px] font-medium tabular-nums text-[#7c8496] sm:block">
          {cursorMM
            ? `X ${round1(cursorMM.x).toFixed(1)} · Y ${round1(cursorMM.y).toFixed(1)} mm`
            : '—'}
        </div>
      </footer>
    </div>
  )
}
