import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { CanvasStage } from './components/CanvasStage'
import { LeftPanel } from './components/LeftPanel'
import { RightPanel } from './components/RightPanel'
import { TopBar } from './components/TopBar'
import { useTheme } from './hooks/useTheme'
import {
  downloadFigurePdf,
  downloadFigurePng,
  downloadFigureTiff,
  downloadProjectFile,
  downloadProvenanceJson,
  downloadSinglePanel,
  exportPixelSize,
  loadProjectFile,
  renderFigureToCanvas,
} from './lib/export'
import { clamp, computeLayout, computeSmartLayout } from './lib/geometry'
import { importImageFiles } from './lib/imageImport'
import { detectInstrumentStrip } from './lib/imageProcessing'
import { insetHeightMM } from './lib/inset'
import type { SpanningLayoutTemplate } from './lib/journals'
import { generateFigureLegend, runQualityAudit, type QualityAction } from './lib/quality'
import { buildDemoScene, type DemoSceneId } from './lib/samples'
import { suggestBarLength } from './lib/scalebar'
import { nextFrame, panelLabel, uid } from './lib/utils'
import type {
  AnnotationKind,
  EditorSnapshot,
  EditorTool,
  ExportFormat,
  FigureAnnotation,
  FigureItem,
  InsetBox,
  InsetRoi,
  LabelConfig,
  LayoutState,
  PanelAdjustments,
  PanelScaleBar,
  PanelSlot,
  PanelViewport,
  ScaleBarConfig,
  VisionMode,
} from './types'
import {
  defaultAdjustments,
  defaultLabelConfig,
  defaultPanelScaleBar,
  defaultScaleBarConfig,
  defaultViewport,
} from './types'

const MAX_HISTORY = 40

function newPanel(index: number, colSpan = 1, rowSpan = 1): PanelSlot {
  return {
    id: uid('panel'),
    label: panelLabel(index),
    figureId: null,
    fit: 'cover',
    viewport: defaultViewport(),
    syncSelected: false,
    colSpan,
    rowSpan,
    scaleBar: defaultPanelScaleBar(),
    adjustments: defaultAdjustments(),
  }
}

function relabel(panels: PanelSlot[]): PanelSlot[] {
  return panels.map((panel, i) =>
    panel.label === panelLabel(i) ? panel : { ...panel, label: panelLabel(i) },
  )
}

function cloneSnapshot(s: EditorSnapshot): EditorSnapshot {
  return structuredClone(s)
}

export default function App() {
  const { theme, toggleTheme } = useTheme()

  // 首屏直接预载 Nature 跨栏焦点示范组图（0.5 秒呈现出版级工作台，不显示惨白空屏）
  const initialScene = useMemo(() => buildDemoScene('nature-hero'), [])

  const [figures, setFigures] = useState<FigureItem[]>(initialScene.figures)
  const [layout, setLayout] = useState<LayoutState>(initialScene.layout)
  const [panels, setPanels] = useState<PanelSlot[]>(initialScene.panels)
  const [labelConfig, setLabelConfig] = useState<LabelConfig>(() => defaultLabelConfig())
  const [scaleBarConfig, setScaleBarConfig] = useState<ScaleBarConfig>(() => defaultScaleBarConfig())
  const [insets, setInsets] = useState<InsetBox[]>(initialScene.insets)
  const [annotations, setAnnotations] = useState<FigureAnnotation[]>(initialScene.annotations)
  const [legendText, setLegendText] = useState<string>('')

  const [activeSceneId, setActiveSceneId] = useState<DemoSceneId | null>('nature-hero')
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(
    initialScene.panels[0]?.id ?? null,
  )
  const [selectedInsetId, setSelectedInsetId] = useState<string | null>(null)
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null)
  const [armedFigureId, setArmedFigureId] = useState<string | null>(null)
  const [syncEnabled, setSyncEnabled] = useState(false)

  const [tool, setTool] = useState<EditorTool>('select')
  const [annotateKind, setAnnotateKind] = useState<AnnotationKind>('arrow')
  const [visionMode, setVisionMode] = useState<VisionMode>('normal')
  const [splitCurtain, setSplitCurtain] = useState(true)

  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [fileDragOver, setFileDragOver] = useState(false)

  // 撤销 / 重做历史栈
  const pastRef = useRef<EditorSnapshot[]>([])
  const futureRef = useRef<EditorSnapshot[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0)
    setCanRedo(futureRef.current.length > 0)
  }, [])

  const figureMap = useMemo(() => new Map(figures.map((f) => [f.id, f])), [figures])
  const computed = useMemo(
    () => computeLayout(layout, panels, figureMap),
    [layout, panels, figureMap],
  )

  const quality = useMemo(
    () =>
      runQualityAudit({
        layout,
        computed,
        panels,
        figureMap,
        labelConfig,
        scaleBarConfig,
        insets,
      }),
    [layout, computed, panels, figureMap, labelConfig, scaleBarConfig, insets],
  )

  const currentSnapshot = useCallback(
    (): EditorSnapshot => ({
      layout,
      panels,
      labelConfig,
      scaleBarConfig,
      insets,
      annotations,
      legendText,
    }),
    [layout, panels, labelConfig, scaleBarConfig, insets, annotations, legendText],
  )

  const pushHistory = useCallback(() => {
    pastRef.current.push(cloneSnapshot(currentSnapshot()))
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift()
    futureRef.current = []
    syncHistoryFlags()
  }, [currentSnapshot, syncHistoryFlags])

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    setLayout(snap.layout)
    setPanels(snap.panels)
    setLabelConfig(snap.labelConfig)
    setScaleBarConfig(snap.scaleBarConfig)
    setInsets(snap.insets)
    setAnnotations(snap.annotations)
    setLegendText(snap.legendText)
  }, [])

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop()
    if (!prev) return
    futureRef.current.push(cloneSnapshot(currentSnapshot()))
    applySnapshot(prev)
    syncHistoryFlags()
  }, [applySnapshot, currentSnapshot, syncHistoryFlags])

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop()
    if (!next) return
    pastRef.current.push(cloneSnapshot(currentSnapshot()))
    applySnapshot(next)
    syncHistoryFlags()
  }, [applySnapshot, currentSnapshot, syncHistoryFlags])

  const selectedPanelIndex = panels.findIndex((p) => p.id === selectedPanelId)
  const selectedPanel = selectedPanelIndex >= 0 ? panels[selectedPanelIndex] : null
  const selectedFigure = selectedPanel?.figureId
    ? (figureMap.get(selectedPanel.figureId) ?? null)
    : null
  const selectedInset = insets.find((i) => i.id === selectedInsetId) ?? null
  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnotationId) ?? null

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 4800)
    return () => window.clearTimeout(timer)
  }, [notice])

  // 全局快捷键：V/R/Z/A 切工具、Ctrl+Z/Y 撤销重做、Delete 删除选中放大框或标注、Esc 回到选择模式
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !typing) {
        event.preventDefault()
        if (event.shiftKey) handleRedo()
        else handleUndo()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y' && !typing) {
        event.preventDefault()
        handleRedo()
        return
      }
      if (typing) return

      const key = event.key.toLowerCase()
      if (key === 'escape') {
        setTool('select')
        setArmedFigureId(null)
      } else if (key === 'v') {
        setTool('select')
      } else if (key === 'r') {
        setTool('calibrate')
      } else if (key === 'z') {
        setTool('inset')
      } else if (key === 'a') {
        setTool('annotate')
      } else if (key === 'delete' || key === 'backspace') {
        if (selectedAnnotationId) {
          pushHistory()
          setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnotationId))
          setSelectedAnnotationId(null)
        } else if (selectedInsetId) {
          pushHistory()
          setInsets((prev) => prev.filter((i) => i.id !== selectedInsetId))
          setSelectedInsetId(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleUndo, handleRedo, selectedAnnotationId, selectedInsetId, pushHistory])

  /* ---------------- 场景加载 / 本地导入 / 清空 ---------------- */
  const handleLoadScene = useCallback(
    async (sceneId: DemoSceneId) => {
      pushHistory()
      setBusy('正在本地生成科研演示场景…')
      try {
        await nextFrame()
        const scene = buildDemoScene(sceneId)
        setFigures(scene.figures)
        setLayout(scene.layout)
        setPanels(scene.panels)
        setInsets(scene.insets)
        setAnnotations(scene.annotations)
        setActiveSceneId(sceneId)
        setVisionMode('normal')
        setSelectedPanelId(scene.panels[0]?.id ?? null)
        setSelectedInsetId(null)
        setSelectedAnnotationId(null)
        setLegendText('')
        setNotice('已切换本地科研演示场景（零网络请求）')
      } finally {
        setBusy(null)
      }
    },
    [pushHistory],
  )

  const handleClearAll = useCallback(() => {
    pushHistory()
    setFigures([])
    setPanels([newPanel(0), newPanel(1), newPanel(2), newPanel(3)])
    setLayout((prev) => ({ ...prev, grid: { ...prev.grid, cols: 2 } }))
    setInsets([])
    setAnnotations([])
    setActiveSceneId(null)
    setSelectedPanelId(null)
    setSelectedInsetId(null)
    setSelectedAnnotationId(null)
    setLegendText('')
  }, [pushHistory])

  const handleImportFiles = useCallback(
    async (files: File[]) => {
      setBusy('正在本地解码图片并读取 TIFF 标尺头…')
      try {
        await nextFrame()
        const { figures: added, errors, calibratedNotes } = await importImageFiles(files)
        if (added.length) {
          pushHistory()
          setActiveSceneId(null)
          setFigures((prev) => [...prev, ...added])
          setPanels((prev) => {
            const next = prev.map((p) => ({ ...p }))
            let cursor = 0
            for (const fig of added) {
              while (cursor < next.length && next[cursor].figureId) cursor++
              if (cursor >= next.length) {
                next.push(newPanel(next.length))
              }
              next[cursor] = {
                ...next[cursor],
                figureId: fig.id,
                viewport: defaultViewport(),
                scaleBar: defaultPanelScaleBar(suggestBarLength(fig)),
              }
              cursor++
            }
            return relabel(next)
          })
          if (calibratedNotes.length > 0) {
            setNotice(calibratedNotes.join('；'))
          } else {
            setNotice(`已在本地解码 ${added.length} 张素材并置入面板（SHA-256 溯源已生成）`)
          }
        }
        if (errors.length) setNotice(errors.join('；'))
      } finally {
        setBusy(null)
      }
    },
    [pushHistory],
  )

  /* ---------------- 布局与跨栏模板 / Smart Layout ---------------- */
  const handleLayoutChange = useCallback(
    (patch: Partial<LayoutState>) => {
      pushHistory()
      setLayout((prev) => ({ ...prev, ...patch }))
    },
    [pushHistory],
  )

  const handleGridChange = useCallback(
    (patch: Partial<LayoutState['grid']>) => {
      pushHistory()
      setLayout((prev) => ({ ...prev, grid: { ...prev.grid, ...patch } }))
    },
    [pushHistory],
  )

  const handleApplyTemplate = useCallback(
    (tpl: SpanningLayoutTemplate) => {
      pushHistory()
      setLayout((prev) => ({ ...prev, grid: { ...prev.grid, cols: tpl.cols } }))
      setPanels((prev) => {
        const next: PanelSlot[] = tpl.slots.map((slot, idx) => {
          const existing = prev[idx]
          if (existing) {
            return {
              ...existing,
              label: panelLabel(idx),
              colSpan: slot.colSpan,
              rowSpan: slot.rowSpan,
            }
          }
          return newPanel(idx, slot.colSpan, slot.rowSpan)
        })
        return relabel(next)
      })
      setNotice(`已应用「${tpl.label}」跨栏版式`)
    },
    [pushHistory],
  )

  const handleSmartLayout = useCallback(() => {
    pushHistory()
    const suggestion = computeSmartLayout(layout, panels, figureMap)
    setLayout((prev) => ({
      ...prev,
      aspectMode: suggestion.aspectMode,
      grid: { ...prev.grid, cols: suggestion.cols },
    }))
    setPanels((prev) =>
      prev.map((p, i) => ({
        ...p,
        colSpan: suggestion.spans[i]?.colSpan ?? 1,
        rowSpan: suggestion.spans[i]?.rowSpan ?? 1,
      })),
    )
    setNotice(`Smart Layout 已寻优：${suggestion.summary}`)
  }, [pushHistory, layout, panels, figureMap])

  /* ---------------- 面板 / 视口 / 标尺 / 线性调节 ---------------- */
  const handleRemoveFigure = useCallback(
    (id: string) => {
      pushHistory()
      setFigures((prev) => prev.filter((f) => f.id !== id))
      setPanels((prev) =>
        prev.map((p) =>
          p.figureId === id ? { ...p, figureId: null, viewport: defaultViewport(), syncSelected: false } : p,
        ),
      )
      setArmedFigureId((prev) => (prev === id ? null : prev))
    },
    [pushHistory],
  )

  const handleAssign = useCallback(
    (panelId: string, figureId: string) => {
      pushHistory()
      const fig = figureMap.get(figureId)
      setPanels((prev) =>
        prev.map((p) =>
          p.id === panelId
            ? {
                ...p,
                figureId,
                viewport: defaultViewport(),
                adjustments: defaultAdjustments(),
                scaleBar: fig ? defaultPanelScaleBar(suggestBarLength(fig)) : p.scaleBar,
              }
            : p,
        ),
      )
      setSelectedPanelId(panelId)
      setSelectedInsetId(null)
      setSelectedAnnotationId(null)
      setArmedFigureId(null)
    },
    [figureMap, pushHistory],
  )

  const handleViewportChange = useCallback(
    (panelId: string, viewport: PanelViewport) => {
      setPanels((prev) => {
        const source = prev.find((p) => p.id === panelId)
        if (!source) return prev
        const srcFig = source.figureId ? figureMap.get(source.figureId) : undefined
        const syncTargets = new Set<string>()
        if (syncEnabled && source.syncSelected && srcFig) {
          for (const p of prev) {
            if (p.id === panelId || !p.syncSelected) continue
            const fig = p.figureId ? figureMap.get(p.figureId) : undefined
            if (fig && fig.width === srcFig.width && fig.height === srcFig.height) {
              syncTargets.add(p.id)
            }
          }
        }
        return prev.map((p) => (p.id === panelId || syncTargets.has(p.id) ? { ...p, viewport } : p))
      })
    },
    [figureMap, syncEnabled],
  )

  const handleSwapPanels = useCallback(
    (aId: string, bId: string) => {
      pushHistory()
      setPanels((prev) => {
        const ai = prev.findIndex((p) => p.id === aId)
        const bi = prev.findIndex((p) => p.id === bId)
        if (ai < 0 || bi < 0 || ai === bi) return prev
        const next = prev.map((p) => ({ ...p }))
        const a = next[ai]
        const b = next[bi]
        next[ai] = {
          ...a,
          figureId: b.figureId,
          fit: b.fit,
          viewport: b.viewport,
          syncSelected: b.syncSelected,
          scaleBar: b.scaleBar,
          adjustments: b.adjustments,
        }
        next[bi] = {
          ...b,
          figureId: a.figureId,
          fit: a.fit,
          viewport: a.viewport,
          syncSelected: a.syncSelected,
          scaleBar: a.scaleBar,
          adjustments: a.adjustments,
        }
        return next
      })
    },
    [pushHistory],
  )

  const handlePanelChange = useCallback(
    (panelId: string, patch: Partial<PanelSlot>) => {
      pushHistory()
      setPanels((prev) => prev.map((p) => (p.id === panelId ? { ...p, ...patch } : p)))
    },
    [pushHistory],
  )

  const handlePanelScaleBarChange = useCallback((panelId: string, patch: Partial<PanelScaleBar>) => {
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId ? { ...p, scaleBar: { ...p.scaleBar, ...patch } } : p)),
    )
  }, [])

  const handlePanelAdjustmentsChange = useCallback(
    (panelId: string, patch: Partial<PanelAdjustments>) => {
      setPanels((prev) =>
        prev.map((p) =>
          p.id === panelId ? { ...p, adjustments: { ...p.adjustments, ...patch } } : p,
        ),
      )
    },
    [],
  )

  const handleAddPanel = useCallback(() => {
    pushHistory()
    setPanels((prev) => relabel([...prev, newPanel(prev.length)]))
  }, [pushHistory])

  const handleClearPanel = useCallback(
    (panelId: string) => {
      pushHistory()
      setPanels((prev) =>
        prev.map((p) =>
          p.id === panelId
            ? {
                ...p,
                figureId: null,
                viewport: defaultViewport(),
                syncSelected: false,
                adjustments: defaultAdjustments(),
              }
            : p,
        ),
      )
    },
    [pushHistory],
  )

  const handleRemovePanel = useCallback(
    (panelId: string) => {
      if (panels.length <= 1) return
      pushHistory()
      setPanels((prev) => relabel(prev.filter((p) => p.id !== panelId)))
      setInsets((prev) => prev.filter((i) => i.sourcePanelId !== panelId))
      setSelectedPanelId((prev) => (prev === panelId ? null : prev))
    },
    [panels.length, pushHistory],
  )

  /* ---------------- 画布拉线校准 / 框选 Inset / 矢量标注 ---------------- */
  const handleApplyCalibration = useCallback(
    (
      figureId: string,
      panelId: string,
      umPerPx: number,
      sourceLabel: string,
      autoCropStrip: boolean,
    ) => {
      pushHistory()
      const fig = figureMap.get(figureId)
      setFigures((prev) =>
        prev.map((f) =>
          f.id === figureId ? { ...f, umPerPx, calibrationSource: sourceLabel } : f,
        ),
      )
      if (fig) {
        const suggested = suggestBarLength({ width: fig.width, umPerPx })
        const stripPx = autoCropStrip
          ? (fig.detectedStripPx ?? detectInstrumentStrip(fig.canvas))
          : 0
        setPanels((prev) =>
          prev.map((p) =>
            p.id === panelId
              ? {
                  ...p,
                  scaleBar: { enabled: true, lengthUM: suggested },
                  adjustments:
                    stripPx > 0 ? { ...p.adjustments, cropBottomPx: stripPx } : p.adjustments,
                }
              : p,
          ),
        )
      }
      setNotice(`校准完成：${(umPerPx * 1000).toFixed(1)} nm/px（${sourceLabel}）`)
    },
    [figureMap, pushHistory],
  )

  const handleCreateInsetFromRoi = useCallback(
    (panelId: string, roi: InsetRoi) => {
      const idx = panels.findIndex((p) => p.id === panelId)
      const panel = idx >= 0 ? panels[idx] : undefined
      const rect = idx >= 0 ? computed.rects[idx] : undefined
      const fig = panel?.figureId ? figureMap.get(panel.figureId) : undefined
      if (!panel || !rect || !fig) return

      pushHistory()
      const wMM = clamp(rect.w * 0.42, 16, 48)
      const temp: InsetBox = {
        id: uid('inset'),
        sourcePanelId: panel.id,
        roi,
        xMM: 0,
        yMM: 0,
        wMM,
        connect: true,
        color: '#f59e0b',
        borderMM: 0.4,
        showScaleBar: true,
      }
      const hMM = insetHeightMM(temp, fig, panel.adjustments)
      temp.xMM = clamp(rect.x + rect.w - wMM - 2, 1, Math.max(1, computed.canvasW - wMM - 1))
      temp.yMM = clamp(rect.y + rect.h - hMM - 2, 1, Math.max(1, computed.canvasH - hMM - 1))

      setInsets((prev) => [...prev, temp])
      setSelectedInsetId(temp.id)
      setSelectedPanelId(panel.id)
      setSelectedAnnotationId(null)
    },
    [panels, computed, figureMap, pushHistory],
  )

  const handleCreateAnnotation = useCallback(
    (ann: Omit<FigureAnnotation, 'id'>) => {
      pushHistory()
      const created: FigureAnnotation = { ...ann, id: uid('ann') }
      setAnnotations((prev) => [...prev, created])
      setSelectedAnnotationId(created.id)
      setSelectedInsetId(null)
    },
    [pushHistory],
  )

  const handleQualityAction = useCallback(
    (action: QualityAction) => {
      pushHistory()
      if (action.type === 'fix-cvd') {
        handlePanelAdjustmentsChange(action.panelId, { cvdRemap: 'magenta-cyan' })
        setVisionMode('deuteranopia')
        setSplitCurtain(true)
        setNotice('已转为品红 / 青色盲安全通道，并开启绿盲分屏对比帘供核验')
      } else if (action.type === 'crop-strip') {
        const panel = panels.find((p) => p.id === action.panelId)
        const fig = panel?.figureId ? figureMap.get(panel.figureId) : undefined
        if (fig) {
          const px = fig.detectedStripPx ?? detectInstrumentStrip(fig.canvas)
          handlePanelAdjustmentsChange(action.panelId, { cropBottomPx: px })
          setNotice(`已无损裁切底部 ${px}px 仪器黑条`)
        }
      }
    },
    [pushHistory, handlePanelAdjustmentsChange, panels, figureMap],
  )

  /* ---------------- 全格式出版级导出 / 工程存取 ---------------- */
  const handleExport = useCallback(
    async (format: ExportFormat, dpi: number, withProvenance: boolean) => {
      if (panels.every((p) => !p.figureId)) {
        setNotice('画布中暂无图片，请先载入素材或科研场景')
        return
      }
      const size = exportPixelSize(computed.canvasW, computed.canvasH, dpi)
      const fmtLabel = format === 'tiff' ? 'TIFF 6.0' : format === 'pdf' ? '矢量 PDF' : 'PNG'
      setBusy(`正在本地生成 ${dpi} DPI ${fmtLabel}（${size.width} × ${size.height} px）…`)
      try {
        await nextFrame()
        const input = {
          canvasW: computed.canvasW,
          canvasH: computed.canvasH,
          rects: computed.rects,
          panels,
          figureMap,
          labelConfig,
          scaleBarConfig,
          insets,
          annotations,
        }
        if (format === 'pdf') {
          await downloadFigurePdf(input, dpi)
        } else {
          const canvas = renderFigureToCanvas(input, dpi)
          if (format === 'tiff') {
            downloadFigureTiff(canvas, dpi, computed.canvasW, computed.canvasH)
          } else {
            await downloadFigurePng(canvas, dpi, computed.canvasW, computed.canvasH)
          }
        }
        if (withProvenance) {
          const legend =
            legendText.trim() ||
            generateFigureLegend({
              lang: 'en',
              panels,
              figureMap,
              computed,
              labelConfig,
              scaleBarConfig,
              insets,
            })
          downloadProvenanceJson({
            layout,
            canvasW: computed.canvasW,
            canvasH: computed.canvasH,
            dpi,
            panels,
            figureMap,
            insets,
            annotations,
            legendText: legend,
          })
        }
        setNotice(
          `已本地导出 ${dpi} DPI ${fmtLabel}${withProvenance ? ' + provenance.json' : ''}（0 上传）`,
        )
      } catch (err) {
        setNotice(err instanceof Error ? err.message : '导出失败')
      } finally {
        setBusy(null)
      }
    },
    [panels, computed, figureMap, labelConfig, scaleBarConfig, insets, annotations, legendText, layout],
  )

  const handleExportSinglePanel = useCallback(
    async (dpi: number) => {
      if (!selectedPanel || !selectedFigure || selectedPanelIndex < 0) return
      const rect = computed.rects[selectedPanelIndex]
      if (!rect) return
      setBusy(`正在导出面板 ${selectedPanel.label} (${dpi} DPI PNG)…`)
      try {
        await nextFrame()
        await downloadSinglePanel(selectedPanel, selectedFigure, rect, scaleBarConfig, dpi)
        setNotice(`已导出单面板 ${selectedPanel.label} (${dpi} DPI PNG)`)
      } finally {
        setBusy(null)
      }
    },
    [selectedPanel, selectedFigure, selectedPanelIndex, computed.rects, scaleBarConfig],
  )

  const handleSaveProject = useCallback(() => {
    downloadProjectFile({
      layout,
      panels,
      figures,
      labelConfig,
      scaleBarConfig,
      insets,
      annotations,
      legendText,
    })
    setNotice('已保存本地工程文件 (.figscale.json)')
  }, [layout, panels, figures, labelConfig, scaleBarConfig, insets, annotations, legendText])

  const handleLoadProject = useCallback(
    async (file: File) => {
      setBusy('正在本地恢复工程文件…')
      try {
        await nextFrame()
        const loaded = await loadProjectFile(file)
        pushHistory()
        setFigures(loaded.figures)
        setLayout(loaded.layout)
        setPanels(loaded.panels)
        setLabelConfig(loaded.labelConfig)
        setScaleBarConfig(loaded.scaleBarConfig)
        setInsets(loaded.insets)
        setAnnotations(loaded.annotations)
        setLegendText(loaded.legendText)
        setActiveSceneId(null)
        setSelectedPanelId(loaded.panels[0]?.id ?? null)
        setNotice(`已恢复工程：${file.name}`)
      } catch (err) {
        setNotice(err instanceof Error ? err.message : '读取工程失败')
      } finally {
        setBusy(null)
      }
    },
    [pushHistory],
  )

  // 整窗文件拖入
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setFileDragOver(true)
    }
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setFileDragOver(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setFileDragOver(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length) void handleImportFiles(files)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [handleImportFiles])

  return (
    <div className="flex h-full flex-col bg-[#e5e6ea] dark:bg-[#16171a]">
      <TopBar
        theme={theme}
        onToggleTheme={toggleTheme}
        layout={layout}
        onLayoutChange={handleLayoutChange}
        tool={tool}
        onToolChange={setTool}
        annotateKind={annotateKind}
        onAnnotateKindChange={setAnnotateKind}
        visionMode={visionMode}
        onVisionModeChange={setVisionMode}
        splitCurtain={splitCurtain}
        onToggleSplitCurtain={() => setSplitCurtain((v) => !v)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExport={(fmt, dpi, prov) => void handleExport(fmt, dpi, prov)}
        onExportSinglePanel={(dpi) => void handleExportSinglePanel(dpi)}
        hasSelectedPanelFigure={Boolean(selectedFigure)}
        onSaveProject={handleSaveProject}
        onLoadProject={(file) => void handleLoadProject(file)}
        canvasW={computed.canvasW}
        canvasH={computed.canvasH}
        busy={busy !== null}
      />

      <div className="flex min-h-0 flex-1">
        <LeftPanel
          figures={figures}
          armedFigureId={armedFigureId}
          layout={layout}
          panelCount={panels.length}
          busy={busy !== null}
          activeSceneId={activeSceneId}
          onLoadScene={(id) => void handleLoadScene(id)}
          onImportFiles={(files) => void handleImportFiles(files)}
          onArmFigure={setArmedFigureId}
          onRemoveFigure={handleRemoveFigure}
          onClearAll={handleClearAll}
          onApplyTemplate={handleApplyTemplate}
          onSmartLayout={handleSmartLayout}
          onAddPanel={handleAddPanel}
          onLayoutChange={handleLayoutChange}
          onGridChange={handleGridChange}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <CanvasStage
            computed={computed}
            panels={panels}
            figureMap={figureMap}
            selectedPanelId={selectedPanelId}
            selectedInsetId={selectedInsetId}
            selectedAnnotationId={selectedAnnotationId}
            labelConfig={labelConfig}
            scaleBarConfig={scaleBarConfig}
            insets={insets}
            annotations={annotations}
            armedFigureId={armedFigureId}
            syncEnabled={syncEnabled}
            tool={tool}
            annotateKind={annotateKind}
            visionMode={visionMode}
            splitCurtain={splitCurtain}
            dark={theme === 'dark'}
            onSelectPanel={(id) => {
              setSelectedPanelId(id)
              if (id !== null) {
                setSelectedInsetId(null)
                setSelectedAnnotationId(null)
              }
            }}
            onSelectInset={(id) => {
              setSelectedInsetId(id)
              if (id !== null) setSelectedAnnotationId(null)
            }}
            onSelectAnnotation={(id) => {
              setSelectedAnnotationId(id)
              if (id !== null) setSelectedInsetId(null)
            }}
            onAssign={handleAssign}
            onViewportChange={handleViewportChange}
            onSwapPanels={handleSwapPanels}
            onInsetChange={(id, patch) =>
              setInsets((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
            }
            onCreateInsetFromRoi={handleCreateInsetFromRoi}
            onApplyCalibration={handleApplyCalibration}
            onCreateAnnotation={handleCreateAnnotation}
            onAnnotationChange={(id, patch) =>
              setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
            }
            onExitTempTool={() => setTool('select')}
          />
        </main>

        <RightPanel
          layout={layout}
          computed={computed}
          panels={panels}
          figureMap={figureMap}
          selectedPanel={selectedPanel}
          selectedPanelIndex={selectedPanelIndex}
          selectedFigure={selectedFigure}
          selectedInset={selectedInset}
          selectedAnnotation={selectedAnnotation}
          labelConfig={labelConfig}
          scaleBarConfig={scaleBarConfig}
          insets={insets}
          syncEnabled={syncEnabled}
          quality={quality}
          legendText={legendText}
          onLegendChange={setLegendText}
          onStartCalibrate={() => setTool('calibrate')}
          onStartInset={() => setTool('inset')}
          onLabelConfigChange={(patch) => setLabelConfig((prev) => ({ ...prev, ...patch }))}
          onScaleBarConfigChange={(patch) => setScaleBarConfig((prev) => ({ ...prev, ...patch }))}
          onPanelScaleBarChange={handlePanelScaleBarChange}
          onPanelAdjustmentsChange={handlePanelAdjustmentsChange}
          onPanelChange={handlePanelChange}
          onViewportChange={handleViewportChange}
          onToggleSync={setSyncEnabled}
          onTogglePanelSync={(id) =>
            setPanels((prev) =>
              prev.map((p) => (p.id === id ? { ...p, syncSelected: !p.syncSelected } : p)),
            )
          }
          onClearPanel={handleClearPanel}
          onRemovePanel={handleRemovePanel}
          onInsetChange={(id, patch) =>
            setInsets((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
          }
          onRemoveInset={(id) => {
            pushHistory()
            setInsets((prev) => prev.filter((i) => i.id !== id))
            setSelectedInsetId((prev) => (prev === id ? null : prev))
          }}
          onAnnotationChange={(id, patch) =>
            setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
          }
          onRemoveAnnotation={(id) => {
            pushHistory()
            setAnnotations((prev) => prev.filter((a) => a.id !== id))
            setSelectedAnnotationId((prev) => (prev === id ? null : prev))
          }}
          onQualityAction={handleQualityAction}
        />
      </div>

      {fileDragOver ? (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/35">
          <div className="studio-elevated rounded-[6px] border-2 border-dashed border-[#2563eb] px-8 py-5 text-center shadow-popover">
            <div className="text-[14px] font-semibold text-[#18191d] dark:text-[#f2f4f8]">
              松开即可本地解码导入
            </div>
            <div className="mt-1 text-[11.5px] text-[#6b707d]">
              支持 TIF（自动读蔡司/FEI/ImageJ 标尺）、PNG、JPG、SVG，全程零上传
            </div>
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25">
          <div className="studio-elevated flex items-center gap-2.5 rounded-[5px] border px-4 py-2.5 shadow-popover">
            <Loader2 size={15} className="animate-spin text-[#2563eb]" />
            <span className="text-[12px] text-[#18191d] dark:text-[#eceef2]">{busy}</span>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div className="studio-elevated pointer-events-none fixed bottom-9 left-1/2 z-50 max-w-[440px] -translate-x-1/2 animate-fade-in rounded-[4px] border px-3 py-1.5 text-[11.5px] text-[#22242a] shadow-popover dark:text-[#eceef2]">
          {notice}
        </div>
      ) : null}
    </div>
  )
}
