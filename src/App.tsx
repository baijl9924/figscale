import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { CanvasStage } from './components/CanvasStage'
import { LeftPanel } from './components/LeftPanel'
import { RightPanel } from './components/RightPanel'
import { TopBar } from './components/TopBar'
import { useTheme } from './hooks/useTheme'
import { downloadFigurePng, exportPixelSize, renderFigureToCanvas } from './lib/export'
import { clamp, computeLayout } from './lib/geometry'
import { importImageFiles } from './lib/imageImport'
import { suggestBarLength } from './lib/scalebar'
import { SAMPLE_SPECS, buildSampleFigure } from './lib/samples'
import { nextFrame, panelLabel, uid } from './lib/utils'
import type {
  FigureItem,
  InsetBox,
  LabelConfig,
  LayoutState,
  PanelScaleBar,
  PanelSlot,
  PanelViewport,
  ScaleBarConfig,
} from './types'
import {
  defaultLabelConfig,
  defaultPanelScaleBar,
  defaultScaleBarConfig,
  defaultViewport,
} from './types'

const DEFAULT_LAYOUT: LayoutState = {
  journalId: 'nature-2col',
  widthMM: 183,
  grid: { rows: 2, cols: 2, gapMM: 2, marginMM: 0 },
  panelAspect: 4 / 3,
}

/** 新建空面板槽位 */
function newPanel(index: number): PanelSlot {
  return {
    id: uid('panel'),
    label: panelLabel(index),
    figureId: null,
    fit: 'contain',
    viewport: defaultViewport(),
    syncSelected: false,
    scaleBar: defaultPanelScaleBar(),
  }
}

function makePanels(count: number): PanelSlot[] {
  return Array.from({ length: count }, (_, i) => newPanel(i))
}

/** 按位置顺序重排 a / b / c … 标号 */
function relabel(panels: PanelSlot[]): PanelSlot[] {
  return panels.map((panel, i) =>
    panel.label === panelLabel(i) ? panel : { ...panel, label: panelLabel(i) },
  )
}

/** 增删面板到目标数量，并重排标号 */
function resizePanels(panels: PanelSlot[], count: number): PanelSlot[] {
  const target = Math.max(1, count)
  const next = panels.slice(0, target)
  while (next.length < target) next.push(newPanel(next.length))
  return relabel(next)
}

/** 把图片按顺序放进空面板 */
function placeFigures(panels: PanelSlot[], figureIds: string[]): PanelSlot[] {
  const next = panels.map((panel) => ({ ...panel }))
  let cursor = 0
  for (const figureId of figureIds) {
    while (cursor < next.length && next[cursor].figureId) cursor++
    if (cursor >= next.length) break
    next[cursor] = { ...next[cursor], figureId, viewport: defaultViewport() }
    cursor++
  }
  return next
}

export default function App() {
  const { theme, toggleTheme } = useTheme()
  const [figures, setFigures] = useState<FigureItem[]>([])
  const [layout, setLayout] = useState<LayoutState>(DEFAULT_LAYOUT)
  const [panels, setPanels] = useState<PanelSlot[]>(() =>
    makePanels(DEFAULT_LAYOUT.grid.rows * DEFAULT_LAYOUT.grid.cols),
  )
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(null)
  const [armedFigureId, setArmedFigureId] = useState<string | null>(null)
  const [labelConfig, setLabelConfig] = useState<LabelConfig>(() => defaultLabelConfig())
  const [scaleBarConfig, setScaleBarConfig] = useState<ScaleBarConfig>(() => defaultScaleBarConfig())
  const [insets, setInsets] = useState<InsetBox[]>([])
  const [selectedInsetId, setSelectedInsetId] = useState<string | null>(null)
  const [syncEnabled, setSyncEnabled] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [fileDragOver, setFileDragOver] = useState(false)

  const computed = useMemo(() => computeLayout(layout, panels.length), [layout, panels.length])
  const figureMap = useMemo(() => new Map(figures.map((f) => [f.id, f])), [figures])
  const selectedPanel = panels.find((p) => p.id === selectedPanelId) ?? null
  const selectedFigure = selectedPanel?.figureId
    ? (figureMap.get(selectedPanel.figureId) ?? null)
    : null

  // 行数由面板数量与列数推导，保持「自定义行列」显示与实际布局一致
  const syncRows = useCallback((count: number) => {
    setLayout((prev) => {
      const cols = Math.max(1, Math.floor(prev.grid.cols))
      const rows = Math.max(1, Math.ceil(count / cols))
      return prev.grid.rows === rows ? prev : { ...prev, grid: { ...prev.grid, rows } }
    })
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 5200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const handleLayoutChange = useCallback((patch: Partial<LayoutState>) => {
    setLayout((prev) => ({ ...prev, ...patch }))
  }, [])

  const handleGridChange = useCallback(
    (patch: Partial<LayoutState['grid']>) => {
      setLayout((prev) => ({ ...prev, grid: { ...prev.grid, ...patch } }))
      // 切换行列数（预设或手动）时，把面板数量对齐到网格槽位
      if (patch.rows !== undefined || patch.cols !== undefined) {
        const cols = Math.max(1, Math.floor(patch.cols ?? layout.grid.cols))
        const rows = Math.max(1, Math.floor(patch.rows ?? layout.grid.rows))
        setPanels((prev) => resizePanels(prev, cols * rows))
      }
    },
    [layout.grid.cols, layout.grid.rows],
  )

  const handleImportFiles = useCallback(async (files: File[]) => {
    setBusy('正在浏览器本地解码图片…')
    try {
      await nextFrame()
      const { figures: added, errors } = await importImageFiles(files)
      if (added.length) {
        setFigures((prev) => [...prev, ...added])
        setPanels((prev) => placeFigures(prev, added.map((f) => f.id)))
        setNotice(`已本地解码 ${added.length} 张图片并自动置入空面板（未上传任何数据）`)
      }
      if (errors.length) setNotice(errors.join('；'))
    } finally {
      setBusy(null)
    }
  }, [])

  const handleLoadSamples = useCallback(async () => {
    setBusy('正在用 Canvas 离屏生成 4 张仿真科研图…')
    try {
      await nextFrame()
      const generated: FigureItem[] = []
      for (const spec of SAMPLE_SPECS) {
        await nextFrame()
        generated.push(buildSampleFigure(spec))
      }
      setFigures((prev) => [...prev, ...generated])
      setLayout({ ...DEFAULT_LAYOUT, grid: { ...DEFAULT_LAYOUT.grid } })
      setPanels(
        generated.map((figure, index) => ({
          ...newPanel(index),
          figureId: figure.id,
          scaleBar: defaultPanelScaleBar(suggestBarLength(figure)),
        })),
      )
      setInsets([])
      setSelectedInsetId(null)
      setSelectedPanelId(null)
      setLabelConfig((prev) => ({ ...prev, enabled: true }))
      setNotice('已生成 4 张仿真科研图，并自动排入 2×2 Nature 双栏 183mm 画布')
    } finally {
      setBusy(null)
    }
  }, [])

  const handleRemoveFigure = useCallback((id: string) => {
    setFigures((prev) => prev.filter((f) => f.id !== id))
    setPanels((prev) =>
      prev.map((panel) =>
        panel.figureId === id
          ? { ...panel, figureId: null, viewport: defaultViewport(), syncSelected: false }
          : panel,
      ),
    )
    setArmedFigureId((prev) => (prev === id ? null : prev))
  }, [])

  const handleAssign = useCallback(
    (panelId: string, figureId: string) => {
      const figure = figureMap.get(figureId)
      setPanels((prev) =>
        prev.map((p) =>
          p.id === panelId
            ? {
                ...p,
                figureId,
                viewport: defaultViewport(),
                scaleBar: figure ? defaultPanelScaleBar(suggestBarLength(figure)) : p.scaleBar,
              }
            : p,
        ),
      )
      setSelectedPanelId(panelId)
      setArmedFigureId(null)
    },
    [figureMap],
  )

  const handleClearPanel = useCallback((panelId: string) => {
    setPanels((prev) =>
      prev.map((p) =>
        p.id === panelId
          ? { ...p, figureId: null, viewport: defaultViewport(), syncSelected: false }
          : p,
      ),
    )
  }, [])

  const handlePanelChange = useCallback((panelId: string, patch: Partial<PanelSlot>) => {
    setPanels((prev) => prev.map((p) => (p.id === panelId ? { ...p, ...patch } : p)))
  }, [])

  // 视口变更：同步裁剪组（Sync ROI）下按完全一致的相对像素坐标传播到同尺寸勾选面板
  const handleViewportChange = useCallback(
    (panelId: string, viewport: PanelViewport) => {
      setPanels((prev) => {
        const source = prev.find((p) => p.id === panelId)
        if (!source) return prev
        const sourceFigure = source.figureId ? figureMap.get(source.figureId) : undefined
        const syncTargets = new Set<string>()
        if (syncEnabled && source.syncSelected && sourceFigure) {
          for (const panel of prev) {
            if (panel.id === panelId || !panel.syncSelected) continue
            const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
            if (
              figure &&
              figure.width === sourceFigure.width &&
              figure.height === sourceFigure.height
            ) {
              syncTargets.add(panel.id)
            }
          }
        }
        return prev.map((panel) => {
          if (panel.id === panelId || syncTargets.has(panel.id)) {
            return { ...panel, viewport }
          }
          return panel
        })
      })
    },
    [figureMap, syncEnabled],
  )

  // 拖拽交换两个面板的内容（图片 / 填充方式 / 视口 / 同步勾选），标号随位置不变
  const handleSwapPanels = useCallback((aId: string, bId: string) => {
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
      }
      next[bi] = {
        ...b,
        figureId: a.figureId,
        fit: a.fit,
        viewport: a.viewport,
        syncSelected: a.syncSelected,
        scaleBar: a.scaleBar,
      }
      return next
    })
  }, [])

  const handleAddPanel = useCallback(() => {
    setPanels((prev) => relabel([...prev, newPanel(prev.length)]))
    syncRows(panels.length + 1)
  }, [panels.length, syncRows])

  const handleRemovePanel = useCallback(
    (panelId: string) => {
      if (panels.length <= 1) return
      setPanels((prev) => relabel(prev.filter((p) => p.id !== panelId)))
      setInsets((prev) => prev.filter((i) => i.sourcePanelId !== panelId))
      setSelectedPanelId((prev) => (prev === panelId ? null : prev))
      syncRows(panels.length - 1)
    },
    [panels.length, syncRows],
  )

  const handleToggleSync = useCallback((enabled: boolean) => {
    setSyncEnabled(enabled)
    if (!enabled) {
      setPanels((prev) =>
        prev.some((p) => p.syncSelected)
          ? prev.map((p) => (p.syncSelected ? { ...p, syncSelected: false } : p))
          : prev,
      )
    }
  }, [])

  const handleTogglePanelSync = useCallback((panelId: string) => {
    setPanels((prev) =>
      prev.map((p) => (p.id === panelId ? { ...p, syncSelected: !p.syncSelected } : p)),
    )
  }, [])

  const handleLabelConfigChange = useCallback((patch: Partial<LabelConfig>) => {
    setLabelConfig((prev) => ({ ...prev, ...patch }))
  }, [])

  // ---------------- 物理标尺 ----------------
  const handleScaleBarConfigChange = useCallback((patch: Partial<ScaleBarConfig>) => {
    setScaleBarConfig((prev) => ({ ...prev, ...patch }))
  }, [])

  const handlePanelScaleBarChange = useCallback(
    (panelId: string, patch: Partial<PanelScaleBar>) => {
      setPanels((prev) =>
        prev.map((p) => (p.id === panelId ? { ...p, scaleBar: { ...p.scaleBar, ...patch } } : p)),
      )
    },
    [],
  )

  // 物理校准：设置每源像素代表的物理长度（µm/px）
  const handleFigureChange = useCallback((figureId: string, patch: Partial<FigureItem>) => {
    setFigures((prev) => prev.map((f) => (f.id === figureId ? { ...f, ...patch } : f)))
  }, [])

  // ---------------- 局部放大连线框（Inset Zoom） ----------------
  const handleAddInset = useCallback(() => {
    const source =
      panels.find((p) => p.id === selectedPanelId && p.figureId) ??
      panels.find((p) => p.figureId) ??
      null
    if (!source || !source.figureId) return
    const figure = figureMap.get(source.figureId)
    const index = panels.findIndex((p) => p.id === source.id)
    const rect = computed.rects[index]
    if (!figure || !rect) return

    const roi = { x: 0.34, y: 0.32, w: 0.3, h: 0.3 }
    const wMM = Math.max(6, rect.w * 0.45)
    const hMM = wMM * ((roi.h * figure.height) / (roi.w * figure.width))
    const inset: InsetBox = {
      id: uid('inset'),
      sourcePanelId: source.id,
      roi,
      xMM: clamp(rect.x + rect.w - wMM - 1.5, 0, Math.max(0, computed.canvasW - wMM)),
      yMM: clamp(rect.y + rect.h - hMM - 1.5, 0, Math.max(0, computed.canvasH - hMM)),
      wMM,
      connect: true,
      color: '#e11d48',
      borderMM: 0.35,
    }
    setInsets((prev) => [...prev, inset])
    setSelectedInsetId(inset.id)
    setSelectedPanelId(source.id)
  }, [panels, selectedPanelId, figureMap, computed.rects, computed.canvasW, computed.canvasH])

  const handleInsetChange = useCallback((id: string, patch: Partial<InsetBox>) => {
    setInsets((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  }, [])

  const handleRemoveInset = useCallback((id: string) => {
    setInsets((prev) => prev.filter((i) => i.id !== id))
    setSelectedInsetId((prev) => (prev === id ? null : prev))
  }, [])

  const selectedInset = insets.find((i) => i.id === selectedInsetId) ?? null

  // ---------------- 印刷级导出（300 / 600 DPI PNG） ----------------
  const handleExport = useCallback(
    async (dpi: number) => {
      if (panels.every((p) => !p.figureId)) {
        setNotice('画布中还没有图片，请先加载演示样本或导入图片再导出')
        return
      }
      const size = exportPixelSize(computed.canvasW, computed.canvasH, dpi)
      setBusy(`正在渲染 ${dpi} DPI（${size.width} × ${size.height} px）印刷级 PNG…`)
      try {
        await nextFrame()
        const canvas = renderFigureToCanvas(
          {
            canvasW: computed.canvasW,
            canvasH: computed.canvasH,
            rects: computed.rects,
            panels,
            figureMap,
            labelConfig,
            scaleBarConfig,
            insets,
          },
          dpi,
        )
        await downloadFigurePng(canvas, dpi, computed.canvasW, computed.canvasH)
        setNotice(
          `已导出 ${dpi} DPI PNG（${size.width} × ${size.height} px，文件内已写入 ${dpi} DPI 物理分辨率），全部在本地生成，未上传任何数据`,
        )
      } catch (error) {
        setNotice(error instanceof Error ? error.message : '导出失败，请重试')
      } finally {
        setBusy(null)
      }
    },
    [panels, computed, figureMap, labelConfig, scaleBarConfig, insets],
  )

  // 整窗拖入文件（任意位置）
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setFileDragOver(true)
    }
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setFileDragOver(false)
    }
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setFileDragOver(false)
      const files = Array.from(event.dataTransfer?.files ?? [])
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
    <div className="flex h-full flex-col bg-slate-200 dark:bg-[#0c0e12]">
      <TopBar
        theme={theme}
        themeLabel={theme === 'dark' ? '切换到浅色工作台' : '切换到深色工作台'}
        onToggleTheme={toggleTheme}
        onLoadSamples={() => void handleLoadSamples()}
        onExport={(dpi) => void handleExport(dpi)}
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
          onLoadSamples={() => void handleLoadSamples()}
          onImportFiles={(files) => void handleImportFiles(files)}
          onArmFigure={setArmedFigureId}
          onRemoveFigure={handleRemoveFigure}
          onAddPanel={handleAddPanel}
          onLayoutChange={handleLayoutChange}
          onGridChange={handleGridChange}
        />

        <main className="flex min-w-0 flex-1 flex-col">
          <CanvasStage
            layout={layout}
            panels={panels}
            figures={figures}
            figureMap={figureMap}
            selectedPanelId={selectedPanelId}
            labelConfig={labelConfig}
            armedFigureId={armedFigureId}
            syncEnabled={syncEnabled}
            insets={insets}
            scaleBarConfig={scaleBarConfig}
            selectedInsetId={selectedInsetId}
            onSelectPanel={setSelectedPanelId}
            onAssign={handleAssign}
            onViewportChange={handleViewportChange}
            onSwapPanels={handleSwapPanels}
            onSelectInset={setSelectedInsetId}
            onInsetChange={handleInsetChange}
          />
        </main>

        <RightPanel
          layout={layout}
          computed={computed}
          panels={panels}
          figureMap={figureMap}
          selectedPanel={selectedPanel}
          selectedFigure={selectedFigure}
          labelConfig={labelConfig}
          onLabelConfigChange={handleLabelConfigChange}
          scaleBarConfig={scaleBarConfig}
          onScaleBarConfigChange={handleScaleBarConfigChange}
          onPanelScaleBarChange={handlePanelScaleBarChange}
          onFigureChange={handleFigureChange}
          onExport={(dpi) => void handleExport(dpi)}
          insets={insets}
          selectedInset={selectedInset}
          onSelectInset={setSelectedInsetId}
          onAddInset={handleAddInset}
          onInsetChange={handleInsetChange}
          onRemoveInset={handleRemoveInset}
          syncEnabled={syncEnabled}
          onToggleSync={handleToggleSync}
          onTogglePanelSync={handleTogglePanelSync}
          onViewportChange={handleViewportChange}
          onLayoutChange={handleLayoutChange}
          onGridChange={handleGridChange}
          onPanelChange={handlePanelChange}
          onClearPanel={handleClearPanel}
          onRemovePanel={handleRemovePanel}
        />
      </div>

      {fileDragOver ? (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-cyan-950/40 backdrop-blur-[2px]">
          <div className="animate-fade-in rounded-lg border-2 border-dashed border-cyan-300 bg-white/95 px-8 py-6 text-center shadow-paper dark:bg-[#15181e]/95">
            <p className="text-[14px] font-semibold text-slate-800 dark:text-slate-100">
              松开鼠标即可导入
            </p>
            <p className="mt-1 text-2xs text-slate-500 dark:text-slate-400">
              PNG / JPG / WebP / TIF，全部在本地浏览器解码，不会上传
            </p>
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-[1px]">
          <div className="flex items-center gap-3 rounded-md border border-slate-300 bg-white px-4 py-3 shadow-paper dark:border-slate-700 dark:bg-[#15181e]">
            <Loader2 size={16} className="animate-spin text-cyan-600 dark:text-cyan-400" />
            <span className="text-[12px] text-slate-700 dark:text-slate-200">{busy}</span>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 max-w-[420px] animate-fade-in rounded-md border border-slate-300 bg-white px-3 py-2 text-2xs leading-relaxed text-slate-600 shadow-paper dark:border-slate-700 dark:bg-[#15181e] dark:text-slate-300">
          {notice}
        </div>
      ) : null}
    </div>
  )
}
