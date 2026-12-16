import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { GripVertical, Maximize2, Minus, Move, Plus, Scan } from 'lucide-react'
import type {
  FigureItem,
  InsetBox,
  InsetRoi,
  LabelConfig,
  LayoutState,
  MmRect,
  PanelSlot,
  PanelViewport,
  ScaleBarConfig,
} from '../types'
import { MAX_VIEWPORT_ZOOM, MIN_VIEWPORT_ZOOM } from '../types'
import { clamp, computeLayout, mmToPx, MM_TO_PX, round1 } from '../lib/geometry'
import { clampViewport, drawViewport, fitScale, viewportRect } from '../lib/canvas'
import {
  clampRoi,
  insetHeightMM,
  magnificationOf,
  roiPaperMM,
  type InsetMapContext,
} from '../lib/inset'
import { formatLabel } from '../lib/labels'
import { LabelLayer } from './LabelLayer'
import { InsetLayer } from './InsetLayer'
import { ScaleBarLayer } from './ScaleBarLayer'

const MIN_ZOOM = 0.08
const MAX_ZOOM = 8

const PANEL_MIME = 'application/x-figscale-panel'
const FIGURE_MIME = 'application/x-figscale-figure'

interface CanvasStageProps {
  layout: LayoutState
  panels: PanelSlot[]
  figures: FigureItem[]
  figureMap: Map<string, FigureItem>
  selectedPanelId: string | null
  labelConfig: LabelConfig
  armedFigureId: string | null
  syncEnabled: boolean
  insets: InsetBox[]
  scaleBarConfig: ScaleBarConfig
  selectedInsetId: string | null
  onSelectPanel: (id: string | null) => void
  onAssign: (panelId: string, figureId: string) => void
  onViewportChange: (panelId: string, viewport: PanelViewport) => void
  onSwapPanels: (aId: string, bId: string) => void
  onSelectInset: (id: string | null) => void
  onInsetChange: (id: string, patch: Partial<InsetBox>) => void
}

interface ViewState {
  zoom: number
  x: number
  y: number
}

function PanelView({
  rect,
  panel,
  figure,
  selected,
  armed,
  viewZoom,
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

  // 无损绘制：源图完整保留，仅按视口绘制显示窗口
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const wpx = mmToPx(rect.w)
    const hpx = mmToPx(rect.h)
    const scale = clamp(2200 / Math.max(1, wpx), 1, 3)
    const bw = Math.max(2, Math.round(wpx * scale))
    const bh = Math.max(2, Math.round(hpx * scale))
    if (canvas.width !== bw) canvas.width = bw
    if (canvas.height !== bh) canvas.height = bh
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, bw, bh)
    if (figure) drawViewport(ctx, figure.canvas, bw, bh, panel.fit, panel.viewport)
  }, [rect.w, rect.h, panel.fit, panel.viewport, figure])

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
    const sw = figure.width
    const sh = figure.height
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

  const cursor = panning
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
      className={`group absolute overflow-hidden border bg-white transition-shadow ${cursor} ${
        selected
          ? 'z-20 border-cyan-500 shadow-[0_0_0_2px_rgba(6,182,212,0.45)]'
          : dragOver
            ? 'z-20 border-cyan-500 shadow-[0_0_0_2px_rgba(6,182,212,0.3)]'
            : 'z-10 border-slate-300/70 dark:border-slate-600/50'
      }`}
      style={{
        left: mmToPx(rect.x),
        top: mmToPx(rect.y),
        width: widthPx,
        height: heightPx,
        touchAction: 'none',
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        onSelect()
        if (figure) startPan(event)
      }}
      onPointerMove={movePan}
      onPointerUp={endPan}
      onPointerCancel={endPan}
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
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-white">
          <span className="text-2xs text-slate-300">
            {dragOver ? '松开以置入' : '空面板'}
          </span>
        </div>
      ) : null}

      {dragOver ? (
        <div className="pointer-events-none absolute inset-0 bg-cyan-500/10" />
      ) : null}

      {/* 拖动抓手：把本面板内容与另一面板交换位置 */}
      <div
        draggable
        title="拖动到另一面板以交换位置"
        onPointerDown={(event) => event.stopPropagation()}
        onDragStart={(event) => {
          event.stopPropagation()
          event.dataTransfer.setData(PANEL_MIME, panel.id)
          event.dataTransfer.effectAllowed = 'move'
        }}
        className={`absolute right-0.5 top-0.5 z-30 grid h-4 w-4 cursor-grab place-items-center rounded bg-black/45 text-white transition-opacity hover:bg-cyan-600 ${
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <GripVertical size={11} />
      </div>
    </div>
  )
}

export function CanvasStage({
  layout,
  panels,
  figures,
  figureMap,
  selectedPanelId,
  labelConfig,
  armedFigureId,
  syncEnabled,
  insets,
  scaleBarConfig,
  selectedInsetId,
  onSelectPanel,
  onAssign,
  onViewportChange,
  onSwapPanels,
  onSelectInset,
  onInsetChange,
}: CanvasStageProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<ViewState>({ zoom: 1, x: 0, y: 0 })
  const [view, setView] = useState<ViewState>({ zoom: 1, x: 0, y: 0 })
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [panning, setPanning] = useState(false)
  const panRef = useRef<{
    pointerId: number
    sx: number
    sy: number
    ox: number
    oy: number
    moved: boolean
  } | null>(null)

  const computed = useMemo(() => computeLayout(layout, panels.length), [layout, panels.length])
  const paperW = mmToPx(computed.canvasW)
  const paperH = mmToPx(computed.canvasH)

  // 供 wheel 原生监听器读取最新值
  const panelsRef = useRef(panels)
  panelsRef.current = panels
  const computedRef = useRef(computed)
  computedRef.current = computed
  const figureMapRef = useRef(figureMap)
  figureMapRef.current = figureMap
  const selectedRef = useRef(selectedPanelId)
  selectedRef.current = selectedPanelId
  const onViewportChangeRef = useRef(onViewportChange)
  onViewportChangeRef.current = onViewportChange

  const commitView = useCallback((next: ViewState) => {
    viewRef.current = next
    setView(next)
  }, [])

  // ---------------- 局部放大框（Inset）拖拽：移动 / 缩放 / ROI 拖拽 ----------------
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
      if (event.button !== 0) return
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
        origHMM: insetHeightMM(inset, map.figure),
        origRoi: { ...inset.roi },
        roiPaper: roiPaperMM(map, inset.roi),
      }
    },
    [onSelectInset],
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
        const x = clamp(drag.origXMM + dxMM, 0, Math.max(0, canvasW - drag.origWMM))
        const y = clamp(drag.origYMM + dyMM, 0, Math.max(0, canvasH - drag.origHMM))
        onInsetChange(drag.id, { xMM: x, yMM: y })
        return
      }

      if (drag.mode === 'resize') {
        const maxW = Math.max(6, canvasW - drag.origXMM)
        const wMM = clamp(drag.origWMM + dxMM, 6, maxW)
        onInsetChange(drag.id, { wMM })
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
        return
      }

      onInsetChange(drag.id, {
        roi: clampRoi({
          x: drag.origRoi.x,
          y: drag.origRoi.y,
          w: drag.origRoi.w + du,
          h: drag.origRoi.h + dv,
        }),
      })
    },
    [onInsetChange],
  )

  const endInsetDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const drag = insetDragRef.current
    if (drag && drag.pointerId === event.pointerId) {
      insetDragRef.current = null
      event.stopPropagation()
    }
  }, [])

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
    const pad = 96
    const zoom = clamp(
      Math.min((size.w - pad) / paperW, (size.h - pad) / paperH),
      MIN_ZOOM,
      MAX_ZOOM,
    )
    commitView({ zoom, x: 0, y: 0 })
  }, [size.w, size.h, paperW, paperH, commitView])

  useEffect(() => {
    fitToView()
  }, [fitToView])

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

  // 在选中面板内以指针为锚点缩放其视口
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

    const dw = mmToPx(rect.w)
    const dh = mmToPx(rect.h)
    const sw = figure.width
    const sh = figure.height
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

  // 滚轮：Ctrl/⌘ 缩放画布；选中面板内滚轮缩放该面板视口；其余平移画布
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.011))
        return
      }
      const target = event.target as HTMLElement | null
      const panelEl = target?.closest?.('[data-panel-id]') as HTMLElement | null
      const panelId = panelEl?.dataset.panelId
      if (panelId && panelId === selectedRef.current) {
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
  }, [zoomAt, commitView, zoomViewportAt])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const onPanel = Boolean(target.closest('[data-panel-root]'))
    // 左键点在面板上时交给面板自己处理；中键可在任意位置平移
    if (onPanel && event.button === 0) return
    if (event.button !== 0 && event.button !== 1) return
    event.currentTarget.setPointerCapture(event.pointerId)
    panRef.current = {
      pointerId: event.pointerId,
      sx: event.clientX,
      sy: event.clientY,
      ox: viewRef.current.x,
      oy: viewRef.current.y,
      moved: false,
    }
    setPanning(true)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (!pan || pan.pointerId !== event.pointerId) return
    const dx = event.clientX - pan.sx
    const dy = event.clientY - pan.sy
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) pan.moved = true
    commitView({
      zoom: viewRef.current.zoom,
      x: pan.ox + dx,
      y: pan.oy + dy,
    })
  }

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current
    if (pan && pan.pointerId === event.pointerId) {
      panRef.current = null
      setPanning(false)
      // 在空白处单击（未拖动）时取消选中
      if (!pan.moved) onSelectPanel(null)
    }
  }

  const zoomPercent = Math.round(view.zoom * 100)
  const isEmpty = figures.length === 0 && panels.every((p) => !p.figureId)

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={viewportRef}
        className={`stage-grid relative min-h-0 flex-1 overflow-hidden bg-slate-200/70 select-none dark:bg-[#0c0e12] ${
          panning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
      >
        <div
          className="absolute left-1/2 top-1/2 bg-white shadow-paper ring-1 ring-black/10"
          style={{
            width: paperW,
            height: paperH,
            marginLeft: -paperW / 2,
            marginTop: -paperH / 2,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            transformOrigin: '50% 50%',
          }}
        >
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
                onSelect={() => {
                  onSelectPanel(panel.id)
                  if (armedFigureId && !panel.figureId) onAssign(panel.id, armedFigureId)
                }}
                onAssign={(figureId) => onAssign(panel.id, figureId)}
                onViewportChange={(viewport) => onViewportChange(panel.id, viewport)}
                onSwap={(otherId) => onSwapPanels(otherId, panel.id)}
              />
            )
          })}

          {/* 面板标号叠加层：严格按物理 mm / pt 渲染，锁定印刷磅值 */}
          <LabelLayer
            rects={computed.rects}
            panels={panels}
            config={labelConfig}
            paperW={paperW}
            paperH={paperH}
            canvasW={computed.canvasW}
            canvasH={computed.canvasH}
          />

          {/* 物理标尺叠加层：印刷长度按「物理长度 / 校准 × 显示缩放」换算 */}
          <ScaleBarLayer
            rects={computed.rects}
            panels={panels}
            figureMap={figureMap}
            config={scaleBarConfig}
            paperW={paperW}
            paperH={paperH}
          />

          {/* 局部放大连线框：连接折线 + 放大框内容（高度锁定 ROI 源图比例） */}
          <InsetLayer
            rects={computed.rects}
            panels={panels}
            figureMap={figureMap}
            insets={insets}
            paperW={paperW}
            paperH={paperH}
            selectedInsetId={selectedInsetId}
          />

          {/* 放大框交互层：移动 / 缩放放大框，以及选中时拖动源图 ROI */}
          {insets.map((inset) => {
            const index = panels.findIndex((p) => p.id === inset.sourcePanelId)
            if (index < 0) return null
            const rect = computed.rects[index]
            const panel = panels[index]
            const figure = panel?.figureId ? figureMap.get(panel.figureId) : undefined
            if (!rect || !panel || !figure) return null
            const map: InsetMapContext = {
              rect,
              figure,
              fit: panel.fit,
              viewport: panel.viewport,
            }
            const roi = roiPaperMM(map, inset.roi)
            const hMM = insetHeightMM(inset, figure)
            const selected = selectedInsetId === inset.id
            const mag = magnificationOf(inset.wMM, roi.w)
            return (
              <Fragment key={inset.id}>
                {selected ? (
                  <div
                    className="absolute z-[27] cursor-move border border-dashed"
                    style={{
                      left: mmToPx(roi.x),
                      top: mmToPx(roi.y),
                      width: mmToPx(roi.w),
                      height: mmToPx(roi.h),
                      borderColor: inset.color,
                      touchAction: 'none',
                    }}
                    onPointerDown={(event) => beginInsetDrag(event, inset, map, 'roi')}
                    onPointerMove={moveInsetDrag}
                    onPointerUp={endInsetDrag}
                    onPointerCancel={endInsetDrag}
                  >
                    <div
                      className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-[2px] border bg-white/95 shadow-chip"
                      style={{ borderColor: inset.color }}
                      title="拖动调整 ROI 大小"
                      onPointerDown={(event) => beginInsetDrag(event, inset, map, 'roiResize')}
                      onPointerMove={moveInsetDrag}
                      onPointerUp={endInsetDrag}
                      onPointerCancel={endInsetDrag}
                    />
                  </div>
                ) : null}

                <div
                  className="absolute z-[28] cursor-move"
                  style={{
                    left: mmToPx(inset.xMM),
                    top: mmToPx(inset.yMM),
                    width: mmToPx(inset.wMM),
                    height: mmToPx(hMM),
                    touchAction: 'none',
                  }}
                  title="拖动移动放大框"
                  onPointerDown={(event) => beginInsetDrag(event, inset, map, 'move')}
                  onPointerMove={moveInsetDrag}
                  onPointerUp={endInsetDrag}
                  onPointerCancel={endInsetDrag}
                >
                  <span
                    className="pointer-events-none absolute left-0 top-0 -translate-y-full rounded-t px-1 py-[1px] font-mono text-[9px] font-semibold leading-none text-white"
                    style={{ background: inset.color }}
                  >
                    {formatLabel(panel.label, labelConfig.style)} ×{mag.toFixed(1)}
                  </span>
                  {selected ? (
                    <div
                      className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-[2px] border bg-white/95 shadow-chip"
                      style={{ borderColor: inset.color }}
                      title="拖动调整放大框宽度"
                      onPointerDown={(event) => beginInsetDrag(event, inset, map, 'resize')}
                      onPointerMove={moveInsetDrag}
                      onPointerUp={endInsetDrag}
                      onPointerCancel={endInsetDrag}
                    />
                  ) : null}
                </div>
              </Fragment>
            )
          })}
        </div>

        {/* 画布信息 */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-1">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white/95 px-2.5 py-1.5 shadow-chip backdrop-blur dark:border-slate-700 dark:bg-[#15181e]/95">
            <Scan size={13} className="text-cyan-600 dark:text-cyan-400" />
            <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
              {round1(computed.canvasW)} × {round1(computed.canvasH)} mm
            </span>
            <span className="text-2xs text-slate-400">
              {panels.length} 面板 · 面板 {round1(computed.panelW)}×{round1(computed.panelH)}mm
            </span>
          </div>
          <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white/95 px-2.5 py-1 shadow-chip backdrop-blur dark:border-slate-700 dark:bg-[#15181e]/95">
            <Move size={11} className="text-slate-400" />
            <span className="text-2xs text-slate-500 dark:text-slate-400">
              空白处拖动平移 · Ctrl/⌘ + 滚轮缩放
              {syncEnabled ? ' · 同步裁剪组已开启' : ''}
            </span>
          </div>
        </div>

        {/* 缩放工具条 */}
        <div className="pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-md border border-slate-300 bg-white/95 p-1 shadow-paper backdrop-blur dark:border-slate-700 dark:bg-[#15181e]/95">
          <button type="button" className="fs-btn h-6 px-2" onClick={fitToView} title="适应窗口">
            <Maximize2 size={12} />
            适应
          </button>
          <button
            type="button"
            className="fs-btn h-6 px-2"
            onClick={() => commitView({ zoom: 1, x: 0, y: 0 })}
            title="96dpi 实际尺寸"
          >
            100%
          </button>
          <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-700" />
          <button
            type="button"
            className="fs-btn h-6 w-6 px-0"
            onClick={() => zoomBy(1 / 1.25)}
            title="缩小"
          >
            <Minus size={12} />
          </button>
          <span className="w-[52px] text-center font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
            {zoomPercent}%
          </span>
          <button
            type="button"
            className="fs-btn h-6 w-6 px-0"
            onClick={() => zoomBy(1.25)}
            title="放大"
          >
            <Plus size={12} />
          </button>
        </div>

        {isEmpty ? (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center">
            <p className="inline-block rounded-md border border-dashed border-slate-400 bg-white/80 px-4 py-2 text-[12px] text-slate-500 dark:border-slate-600 dark:bg-[#15181e]/80 dark:text-slate-400">
              点击顶部「一键加载科研演示样本」，或把本地图片拖到画布 / 图库
            </p>
          </div>
        ) : null}
      </div>
    </div>
  )
}
