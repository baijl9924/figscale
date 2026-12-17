import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { AlertTriangle, Loader2, PanelLeft, PanelRight, Plus, X } from 'lucide-react'
import { CanvasStage } from './components/CanvasStage'
import { LeftPanel } from './components/LeftPanel'
import { RightPanel } from './components/RightPanel'
import { TopBar } from './components/TopBar'
import { useTheme } from './hooks/useTheme'
import {
  downloadFigurePdf,
  downloadFigurePng,
  downloadFigureSvg,
  downloadFigureTiff,
  downloadProjectFile,
  downloadProvenanceJson,
  downloadReviewerHtml,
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
import {
  generateFigureLegend,
  generateMethodsDisclosure,
  runQualityAudit,
  type QualityAction,
} from './lib/quality'
import {
  SAMPLE_SPECS,
  buildDemoSheet,
  buildInitialProject,
  buildSampleFigure,
  type DemoSceneId,
  type SampleKey,
} from './lib/samples'
import { suggestBarLength } from './lib/scalebar'
import { detectBakedScaleBar } from './lib/scalebarDetect'
import { nextFrame, panelLabel, uid } from './lib/utils'
import { isMonochromeCanvas } from './lib/vision'
import type {
  AnnotationKind,
  EditorSnapshot,
  EditorTool,
  ExportFormat,
  FigureAnnotation,
  FigureItem,
  FigureSheet,
  InsetBox,
  InsetRoi,
  LayoutState,
  PanelAdjustments,
  PanelScaleBar,
  PanelSlot,
  PanelViewport,
  VisionMode,
} from './types'
import {
  defaultAdjustments,
  defaultIntegrityChecklist,
  defaultLabelConfig,
  defaultPanelScaleBar,
  defaultScaleBarConfig,
  defaultViewport,
} from './types'

const MAX_HISTORY = 40

const LEFT_DEFAULT_W = 256
const LEFT_MIN_W = 210
const LEFT_MAX_W = 400
const RIGHT_DEFAULT_W = 304
const RIGHT_MIN_W = 268
const RIGHT_MAX_W = 460
const SIDEBAR_STORAGE_KEY = 'figscale.sidebar.widths.v1'

interface SidebarPrefs {
  leftW: number
  rightW: number
  leftOpen: boolean
  rightOpen: boolean
}

const COMPACT_BREAKPOINT = 960

function readSidebarPrefs(): SidebarPrefs {
  const isCompactNow = typeof window !== 'undefined' && window.innerWidth < COMPACT_BREAKPOINT
  const fallback: SidebarPrefs = {
    leftW: LEFT_DEFAULT_W,
    rightW: RIGHT_DEFAULT_W,
    leftOpen: !isCompactNow,
    rightOpen: !isCompactNow,
  }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<SidebarPrefs>
    return {
      leftW: clamp(Number(parsed.leftW) || LEFT_DEFAULT_W, LEFT_MIN_W, LEFT_MAX_W),
      rightW: clamp(Number(parsed.rightW) || RIGHT_DEFAULT_W, RIGHT_MIN_W, RIGHT_MAX_W),
      // 窄屏/移动端启动时始终默认收起侧栏，避免压扁主画布为 0px
      leftOpen: isCompactNow ? false : parsed.leftOpen !== false,
      rightOpen: isCompactNow ? false : parsed.rightOpen !== false,
    }
  } catch {
    return fallback
  }
}

/** 精工侧栏可拖拽调整分割条（支持拖拽改宽、双击恢复默认宽度、悬停蓝线指示） */
function SidebarResizer({
  side,
  onResize,
  onReset,
}: {
  side: 'left' | 'right'
  onResize: (deltaX: number) => void
  onReset: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const lastXRef = useRef<number | null>(null)

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    lastXRef.current = e.clientX
    setDragging(true)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (lastXRef.current === null) return
    const dx = e.clientX - lastXRef.current
    lastXRef.current = e.clientX
    if (dx !== 0) onResize(side === 'left' ? dx : -dx)
  }

  const stopDrag = () => {
    lastXRef.current = null
    setDragging(false)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? '拖动调整左侧栏宽度' : '拖动调整右侧栏宽度'}
      title="左右拖动调整面板宽度（双击恢复默认宽度）"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      onDoubleClick={onReset}
      className="group relative z-30 -mx-[4px] w-[8px] shrink-0 cursor-col-resize select-none"
      style={{ touchAction: 'none' }}
    >
      <div
        className={`mx-auto h-full w-[2px] transition-opacity duration-150 ${
          dragging
            ? 'bg-[#3b82f6] opacity-100'
            : 'bg-[#3b82f6]/80 opacity-0 group-hover:opacity-100'
        }`}
      />
    </div>
  )
}

const LUT_SYNC_KEYS: Array<keyof PanelAdjustments> = [
  'minVal',
  'maxVal',
  'gamma',
  'invert',
  'lut',
  'showColorbar',
]

const DISCRETE_ADJ_KEYS: Array<keyof PanelAdjustments> = [
  'invert',
  'rotation',
  'cropBottomPx',
  'channelMode',
  'lut',
  'showColorbar',
  'lutLocked',
]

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

function createEmptySheet(index: number): FigureSheet {
  return {
    id: uid('sheet'),
    title: `Fig ${index}`,
    layout: {
      journalId: 'nature-2col',
      widthMM: 183,
      grid: { cols: 2, gapMM: 2.5, marginMM: 2 },
      aspectMode: 'uniform',
      panelAspect: 4 / 3,
    },
    panels: [newPanel(0), newPanel(1), newPanel(2), newPanel(3)],
    labelConfig: defaultLabelConfig(),
    scaleBarConfig: defaultScaleBarConfig(),
    insets: [],
    annotations: [],
    legendText: '',
    checklist: defaultIntegrityChecklist(),
  }
}

function relabel(panels: PanelSlot[]): PanelSlot[] {
  return panels.map((panel, i) =>
    panel.label === panelLabel(i) ? panel : { ...panel, label: panelLabel(i) },
  )
}

function cloneSnapshot(s: EditorSnapshot): EditorSnapshot {
  return {
    sheets: structuredClone(s.sheets),
    activeSheetId: s.activeSheetId,
    // 浅拷贝素材元数据（保留离屏 canvas 引用），避免清空/删除/校准后撤销丢失图片或标尺
    figures: s.figures ? s.figures.map((f) => ({ ...f })) : undefined,
  }
}

interface AutoSnappedCalib {
  panelId: string
  figureId: string
  x1: number
  y: number
  x2: number
  pxLength: number
}

export default function App() {
  const { theme, toggleTheme } = useTheme()

  // 启动直接载入多图工作簿：Fig 1 (Nature 跨栏焦点) + Fig 2 · Split (PLOS 单通道灰度+品红青 Merge)
  const initialProject = useMemo(() => buildInitialProject(), [])

  const [figures, setFigures] = useState<FigureItem[]>(initialProject.figures)
  const [sheets, setSheets] = useState<FigureSheet[]>(initialProject.sheets)
  const [activeSheetId, setActiveSheetId] = useState<string>(initialProject.activeSheetId)
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState<string>('')

  const [activeSceneId, setActiveSceneId] = useState<DemoSceneId | null>('nature-hero')
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(
    initialProject.sheets[0]?.panels[0]?.id ?? null,
  )
  const [selectedInsetId, setSelectedInsetId] = useState<string | null>(null)
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null)
  const [armedFigureId, setArmedFigureId] = useState<string | null>(null)
  const [syncEnabled, setSyncEnabled] = useState(false)

  const [tool, setTool] = useState<EditorTool>('select')
  const [annotateKind, setAnnotateKind] = useState<AnnotationKind>('arrow')
  const [visionMode, setVisionMode] = useState<VisionMode>('normal')
  const [splitCurtain, setSplitCurtain] = useState(true)
  const [highlightDuplications, setHighlightDuplications] = useState(false)
  const [autoSnappedCalib, setAutoSnappedCalib] = useState<AutoSnappedCalib | null>(null)

  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [fileDragOver, setFileDragOver] = useState(false)

  // 左右侧栏宽度与展开状态（支持拖拽改宽、双击复位、一键折叠并持久化；窄屏自动转浮层抽屉）
  const [sidebar, setSidebar] = useState<SidebarPrefs>(readSidebarPrefs)
  const [viewportW, setViewportW] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  )
  const isCompact = viewportW < COMPACT_BREAKPOINT
  const wasCompactRef = useRef(isCompact)

  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth
      setViewportW(w)
      const nowCompact = w < COMPACT_BREAKPOINT
      if (nowCompact && !wasCompactRef.current) {
        setSidebar((prev) => ({ ...prev, leftOpen: false, rightOpen: false }))
      }
      wasCompactRef.current = nowCompact
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 中等桌面宽度（960–1240px）自动压缩展示侧栏宽度，保证主画布始终至少保留 360px
  const effectiveLeftW = isCompact
    ? Math.min(288, Math.max(240, viewportW - 48))
    : Math.min(
        sidebar.leftW,
        Math.max(LEFT_MIN_W, viewportW - (sidebar.rightOpen ? RIGHT_MIN_W : 0) - 360),
      )
  const effectiveRightW = isCompact
    ? Math.min(320, Math.max(268, viewportW - 36))
    : Math.min(
        sidebar.rightW,
        Math.max(RIGHT_MIN_W, viewportW - (sidebar.leftOpen ? effectiveLeftW : 0) - 360),
      )

  useEffect(() => {
    if (isCompact) return
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sidebar))
    } catch {
      // ignore storage quota errors
    }
  }, [sidebar, isCompact])

  const resizeLeft = useCallback((delta: number) => {
    setSidebar((prev) => {
      const maxAllowed = Math.min(
        LEFT_MAX_W,
        Math.max(LEFT_MIN_W, window.innerWidth - (prev.rightOpen ? prev.rightW : 0) - 360),
      )
      return { ...prev, leftW: clamp(prev.leftW + delta, LEFT_MIN_W, maxAllowed) }
    })
  }, [])

  const resizeRight = useCallback((delta: number) => {
    setSidebar((prev) => {
      const maxAllowed = Math.min(
        RIGHT_MAX_W,
        Math.max(RIGHT_MIN_W, window.innerWidth - (prev.leftOpen ? prev.leftW : 0) - 360),
      )
      return { ...prev, rightW: clamp(prev.rightW + delta, RIGHT_MIN_W, maxAllowed) }
    })
  }, [])

  // 当前激活图版
  const activeSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) ?? sheets[0],
    [sheets, activeSheetId],
  )
  const {
    layout,
    panels,
    labelConfig,
    scaleBarConfig,
    insets,
    annotations,
    legendText,
    checklist,
  } = activeSheet

  // 多图工作簿撤销 / 重做历史栈
  const pastRef = useRef<EditorSnapshot[]>([])
  const futureRef = useRef<EditorSnapshot[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0)
    setCanRedo(futureRef.current.length > 0)
  }, [])

  const currentSnapshot = useCallback(
    (): EditorSnapshot => ({
      sheets,
      activeSheetId: activeSheet.id,
      figures,
    }),
    [sheets, activeSheet.id, figures],
  )

  const pushHistory = useCallback(() => {
    pastRef.current.push(cloneSnapshot(currentSnapshot()))
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift()
    futureRef.current = []
    syncHistoryFlags()
  }, [currentSnapshot, syncHistoryFlags])

  const applySnapshot = useCallback((snap: EditorSnapshot) => {
    if (snap.figures) {
      setFigures(snap.figures)
    }
    if (snap.sheets.length > 0) {
      setSheets(snap.sheets)
      setActiveSheetId(snap.activeSheetId || snap.sheets[0].id)
    }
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

  const updateActiveSheet = useCallback(
    (updater: (sheet: FigureSheet) => FigureSheet) => {
      const targetId = activeSheet.id
      setSheets((prev) => prev.map((s) => (s.id === targetId ? updater(s) : s)))
    },
    [activeSheet.id],
  )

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

  const selectedPanelIndex = panels.findIndex((p) => p.id === selectedPanelId)
  const selectedPanel = selectedPanelIndex >= 0 ? panels[selectedPanelIndex] : null
  const selectedFigure = selectedPanel?.figureId
    ? (figureMap.get(selectedPanel.figureId) ?? null)
    : null
  const selectedInset = insets.find((i) => i.id === selectedInsetId) ?? null
  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnotationId) ?? null

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 5000)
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
        setAutoSnappedCalib(null)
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
          updateActiveSheet((s) => ({
            ...s,
            annotations: s.annotations.filter((a) => a.id !== selectedAnnotationId),
          }))
          setSelectedAnnotationId(null)
        } else if (selectedInsetId) {
          pushHistory()
          updateActiveSheet((s) => ({
            ...s,
            insets: s.insets.filter((i) => i.id !== selectedInsetId),
          }))
          setSelectedInsetId(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleUndo, handleRedo, selectedAnnotationId, selectedInsetId, pushHistory, updateActiveSheet])

  /* ---------------- 多图版 Tab 管理（Fig 1 / Fig 2 / Fig S1） ---------------- */
  const handleSelectSheet = useCallback(
    (sheetId: string) => {
      const target = sheets.find((s) => s.id === sheetId)
      if (!target) return
      setActiveSheetId(sheetId)
      setSelectedPanelId(target.panels[0]?.id ?? null)
      setSelectedInsetId(null)
      setSelectedAnnotationId(null)
      setAutoSnappedCalib(null)
      setHighlightDuplications(false)
      setSyncEnabled(target.panels.some((p) => p.syncSelected))
    },
    [sheets],
  )

  const handleAddSheet = useCallback(() => {
    pushHistory()
    const created = createEmptySheet(sheets.length + 1)
    setSheets((prev) => [...prev, created])
    setActiveSheetId(created.id)
    setSelectedPanelId(created.panels[0]?.id ?? null)
    setSelectedInsetId(null)
    setSelectedAnnotationId(null)
    setAutoSnappedCalib(null)
    setHighlightDuplications(false)
    setActiveSceneId(null)
    setNotice(`已新建空白图版「${created.title}」`)
  }, [pushHistory, sheets.length])

  const handleRemoveSheet = useCallback(
    (sheetId: string) => {
      if (sheets.length <= 1) return
      pushHistory()
      const nextSheets = sheets.filter((s) => s.id !== sheetId)
      setSheets(nextSheets)
      if (activeSheetId === sheetId) {
        const fallback = nextSheets[0]
        setActiveSheetId(fallback.id)
        setSelectedPanelId(fallback.panels[0]?.id ?? null)
        setSelectedInsetId(null)
        setSelectedAnnotationId(null)
      }
    },
    [sheets, activeSheetId, pushHistory],
  )

  const commitRenameSheet = useCallback(() => {
    if (!editingSheetId) return
    const nextTitle = editingTitle.trim()
    if (nextTitle) {
      setSheets((prev) =>
        prev.map((s) => (s.id === editingSheetId ? { ...s, title: nextTitle } : s)),
      )
    }
    setEditingSheetId(null)
  }, [editingSheetId, editingTitle])

  /* ---------------- 场景加载 / 本地导入 / 清空 ---------------- */
  const handleVisionModeChange = useCallback(
    (mode: VisionMode) => {
      setVisionMode(mode)
      // 仅当作者真实切换到色盲或灰度核验视图时，自动标记已执行色觉/灰度可读性核验
      if (
        mode === 'grayscale' ||
        mode === 'deuteranopia' ||
        mode === 'protanopia' ||
        mode === 'tritanopia'
      ) {
        updateActiveSheet((s) =>
          s.checklist.cvdChecked ? s : { ...s, checklist: { ...s.checklist, cvdChecked: true } },
        )
      }
    },
    [updateActiveSheet],
  )

  const handleLoadScene = useCallback(
    async (sceneId: DemoSceneId) => {
      pushHistory()
      setBusy('正在本地生成科研演示场景…')
      try {
        await nextFrame()
        // 复用已有的内置示例 FigureItem，确保其它多图 Tab 的图片引用不会断开
        const byKey = new Map<SampleKey, FigureItem>()
        const newlyAdded: FigureItem[] = []
        for (const spec of SAMPLE_SPECS) {
          const existing = figures.find((f) => f.origin === 'sample' && f.name === spec.name)
          if (existing) {
            byKey.set(spec.key, existing)
          } else {
            const built = buildSampleFigure(spec)
            byKey.set(spec.key, built)
            newlyAdded.push(built)
          }
        }
        if (newlyAdded.length > 0) {
          setFigures((prev) => [...prev, ...newlyAdded])
        }

        const built = buildDemoSheet(sceneId, byKey)
        const targetId = activeSheet.id
        const replacedBase: FigureSheet = { ...built.sheet, id: targetId }
        setSheets((prev) => {
          const otherTitles = new Set(prev.filter((s) => s.id !== targetId).map((s) => s.title))
          let uniqueTitle = built.sheet.title
          if (otherTitles.has(uniqueTitle)) {
            let n = 2
            while (otherTitles.has(`${built.sheet.title} (${n})`)) n++
            uniqueTitle = `${built.sheet.title} (${n})`
          }
          return prev.map((s) => (s.id === targetId ? { ...replacedBase, title: uniqueTitle } : s))
        })
        setActiveSceneId(sceneId)
        setVisionMode('normal')
        setHighlightDuplications(sceneId === 'integrity-audit')
        setSyncEnabled(sceneId === 'split-channel')
        setSelectedPanelId(replacedBase.panels[0]?.id ?? null)
        setSelectedInsetId(null)
        setSelectedAnnotationId(null)
        setAutoSnappedCalib(null)
        setNotice(
          sceneId === 'integrity-audit'
            ? '已载入学术诚信排雷场景：请查看右侧「质检」面板中的 90° 误贴查重与高光过曝预警'
            : '已切换本地科研演示场景（零网络请求）',
        )
      } finally {
        setBusy(null)
      }
    },
    [pushHistory, figures, activeSheet.id],
  )

  const handleClearAll = useCallback(() => {
    pushHistory()
    const fresh = createEmptySheet(1)
    setFigures([])
    setSheets([fresh])
    setActiveSheetId(fresh.id)
    setActiveSceneId(null)
    setSelectedPanelId(null)
    setSelectedInsetId(null)
    setSelectedAnnotationId(null)
    setAutoSnappedCalib(null)
    setHighlightDuplications(false)
    setSyncEnabled(false)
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
          updateActiveSheet((sheet) => {
            const next = sheet.panels.map((p) => ({ ...p }))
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
                adjustments: defaultAdjustments(),
                scaleBar: defaultPanelScaleBar(suggestBarLength(fig)),
              }
              cursor++
            }
            return { ...sheet, panels: relabel(next) }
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
    [pushHistory, updateActiveSheet],
  )

  /* ---------------- 布局与跨栏模板 / Smart Layout ---------------- */
  const handleLayoutChange = useCallback(
    (patch: Partial<LayoutState>) => {
      pushHistory()
      updateActiveSheet((s) => ({ ...s, layout: { ...s.layout, ...patch } }))
    },
    [pushHistory, updateActiveSheet],
  )

  const handleGridChange = useCallback(
    (patch: Partial<LayoutState['grid']>) => {
      pushHistory()
      updateActiveSheet((s) => ({
        ...s,
        layout: { ...s.layout, grid: { ...s.layout.grid, ...patch } },
      }))
    },
    [pushHistory, updateActiveSheet],
  )

  const handleApplyTemplate = useCallback(
    (tpl: SpanningLayoutTemplate) => {
      pushHistory()
      updateActiveSheet((s) => {
        const next: PanelSlot[] = tpl.slots.map((slot, idx) => {
          const existing = s.panels[idx]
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
        const keptIds = new Set(next.map((p) => p.id))
        return {
          ...s,
          layout: { ...s.layout, grid: { ...s.layout.grid, cols: tpl.cols } },
          panels: relabel(next),
          insets: s.insets.filter((i) => keptIds.has(i.sourcePanelId)),
        }
      })
      setNotice(`已应用「${tpl.label}」跨栏版式`)
    },
    [pushHistory, updateActiveSheet],
  )

  const handleSmartLayout = useCallback(() => {
    pushHistory()
    const suggestion = computeSmartLayout(layout, panels, figureMap)
    updateActiveSheet((s) => ({
      ...s,
      layout: {
        ...s.layout,
        aspectMode: suggestion.aspectMode,
        grid: { ...s.layout.grid, cols: suggestion.cols },
      },
      panels: s.panels.map((p, i) => ({
        ...p,
        colSpan: suggestion.spans[i]?.colSpan ?? 1,
        rowSpan: suggestion.spans[i]?.rowSpan ?? 1,
      })),
    }))
    setNotice(`Smart Layout 已寻优：${suggestion.summary}`)
  }, [pushHistory, layout, panels, figureMap, updateActiveSheet])

  /* ---------------- 面板 / 视口 / 标尺 / QUAREP 线性显示窗与公平锁 ---------------- */
  const handleRemoveFigure = useCallback(
    (id: string) => {
      pushHistory()
      setFigures((prev) => prev.filter((f) => f.id !== id))
      setSheets((prev) =>
        prev.map((s) => ({
          ...s,
          panels: s.panels.map((p) =>
            p.figureId === id
              ? { ...p, figureId: null, viewport: defaultViewport(), syncSelected: false }
              : p,
          ),
        })),
      )
      setArmedFigureId((prev) => (prev === id ? null : prev))
    },
    [pushHistory],
  )

  const handleAssign = useCallback(
    (panelId: string, figureId: string) => {
      pushHistory()
      const fig = figureMap.get(figureId)
      updateActiveSheet((s) => ({
        ...s,
        panels: s.panels.map((p) =>
          p.id === panelId
            ? {
                ...p,
                figureId,
                scaleBarExempt: Boolean(fig?.nonMicroscopy),
                viewport: defaultViewport(),
                adjustments: defaultAdjustments(),
                scaleBar: fig
                  ? { enabled: !fig.nonMicroscopy, lengthUM: suggestBarLength(fig) }
                  : p.scaleBar,
              }
            : p,
        ),
      }))
      setSelectedPanelId(panelId)
      setSelectedInsetId(null)
      setSelectedAnnotationId(null)
      setArmedFigureId(null)
    },
    [figureMap, pushHistory, updateActiveSheet],
  )

  const handleViewportChange = useCallback(
    (panelId: string, viewport: PanelViewport) => {
      updateActiveSheet((s) => {
        const source = s.panels.find((p) => p.id === panelId)
        if (!source) return s
        const srcFig = source.figureId ? figureMap.get(source.figureId) : undefined
        const syncTargets = new Set<string>()
        if (syncEnabled && source.syncSelected && srcFig) {
          for (const p of s.panels) {
            if (p.id === panelId || !p.syncSelected) continue
            const fig = p.figureId ? figureMap.get(p.figureId) : undefined
            if (fig && fig.width === srcFig.width && fig.height === srcFig.height) {
              syncTargets.add(p.id)
            }
          }
        }
        return {
          ...s,
          panels: s.panels.map((p) =>
            p.id === panelId || syncTargets.has(p.id) ? { ...p, viewport } : p,
          ),
        }
      })
    },
    [figureMap, syncEnabled, updateActiveSheet],
  )

  const handleSwapPanels = useCallback(
    (aId: string, bId: string) => {
      pushHistory()
      updateActiveSheet((s) => {
        const ai = s.panels.findIndex((p) => p.id === aId)
        const bi = s.panels.findIndex((p) => p.id === bId)
        if (ai < 0 || bi < 0 || ai === bi) return s
        const next = s.panels.map((p) => ({ ...p }))
        const a = next[ai]
        const b = next[bi]
        next[ai] = {
          ...a,
          figureId: b.figureId,
          headerTag: b.headerTag,
          scaleBarExempt: b.scaleBarExempt,
          fit: b.fit,
          viewport: b.viewport,
          syncSelected: b.syncSelected,
          scaleBar: b.scaleBar,
          adjustments: b.adjustments,
        }
        next[bi] = {
          ...b,
          figureId: a.figureId,
          headerTag: a.headerTag,
          scaleBarExempt: a.scaleBarExempt,
          fit: a.fit,
          viewport: a.viewport,
          syncSelected: a.syncSelected,
          scaleBar: a.scaleBar,
          adjustments: a.adjustments,
        }
        return { ...s, panels: next }
      })
    },
    [pushHistory, updateActiveSheet],
  )

  const handlePanelChange = useCallback(
    (panelId: string, patch: Partial<PanelSlot>) => {
      pushHistory()
      updateActiveSheet((s) => ({
        ...s,
        panels: s.panels.map((p) => (p.id === panelId ? { ...p, ...patch } : p)),
      }))
    },
    [pushHistory, updateActiveSheet],
  )

  const handlePanelScaleBarChange = useCallback(
    (panelId: string, patch: Partial<PanelScaleBar>) => {
      pushHistory()
      updateActiveSheet((s) => ({
        ...s,
        panels: s.panels.map((p) =>
          p.id === panelId ? { ...p, scaleBar: { ...p.scaleBar, ...patch } } : p,
        ),
      }))
    },
    [pushHistory, updateActiveSheet],
  )

  // QUAREP-LiMi 对照组公平锁（Matched LUT Lock）：同锁组面板严格共享 Min/Max/Gamma/LUT 参数
  const handlePanelAdjustmentsChange = useCallback(
    (panelId: string, patch: Partial<PanelAdjustments>) => {
      if (DISCRETE_ADJ_KEYS.some((k) => k in patch)) {
        pushHistory()
      }
      updateActiveSheet((s) => {
        const target = s.panels.find((p) => p.id === panelId)
        if (!target) return s

        // 当用户把当前面板加入公平锁时，若画布里已有其它公平锁面板，直接对齐到该锁组的窗口参数
        if (patch.lutLocked === true && !target.adjustments.lutLocked) {
          const peer = s.panels.find((p) => p.id !== panelId && p.adjustments.lutLocked)
          if (peer) {
            return {
              ...s,
              panels: s.panels.map((p) =>
                p.id === panelId
                  ? {
                      ...p,
                      adjustments: {
                        ...p.adjustments,
                        minVal: peer.adjustments.minVal,
                        maxVal: peer.adjustments.maxVal,
                        gamma: peer.adjustments.gamma,
                        invert: peer.adjustments.invert,
                        lut: peer.adjustments.lut,
                        showColorbar: peer.adjustments.showColorbar,
                        lutLocked: true,
                      },
                    }
                  : p,
              ),
            }
          }
        }

        const isLocked = patch.lutLocked ?? target.adjustments.lutLocked
        const lutPatch: Partial<PanelAdjustments> = {}
        let hasLutDelta = false
        for (const k of LUT_SYNC_KEYS) {
          if (k in patch) {
            ;(lutPatch as Record<string, unknown>)[k] = patch[k]
            hasLutDelta = true
          }
        }

        return {
          ...s,
          panels: s.panels.map((p) => {
            if (p.id === panelId) {
              return { ...p, adjustments: { ...p.adjustments, ...patch } }
            }
            if (isLocked && hasLutDelta && p.adjustments.lutLocked) {
              return { ...p, adjustments: { ...p.adjustments, ...lutPatch } }
            }
            return p
          }),
        }
      })
    },
    [pushHistory, updateActiveSheet],
  )

  const handleAddPanel = useCallback(() => {
    pushHistory()
    updateActiveSheet((s) => ({ ...s, panels: relabel([...s.panels, newPanel(s.panels.length)]) }))
  }, [pushHistory, updateActiveSheet])

  const handleClearPanel = useCallback(
    (panelId: string) => {
      pushHistory()
      updateActiveSheet((s) => ({
        ...s,
        panels: s.panels.map((p) =>
          p.id === panelId
            ? {
                ...p,
                figureId: null,
                headerTag: undefined,
                viewport: defaultViewport(),
                syncSelected: false,
                adjustments: defaultAdjustments(),
              }
            : p,
        ),
      }))
    },
    [pushHistory, updateActiveSheet],
  )

  const handleRemovePanel = useCallback(
    (panelId: string) => {
      if (panels.length <= 1) return
      pushHistory()
      updateActiveSheet((s) => ({
        ...s,
        panels: relabel(s.panels.filter((p) => p.id !== panelId)),
        insets: s.insets.filter((i) => i.sourcePanelId !== panelId),
      }))
      setSelectedPanelId((prev) => (prev === panelId ? null : prev))
    },
    [panels.length, pushHistory, updateActiveSheet],
  )

  /* ---------------- 一键拆荧光单通道组图（PLOS Biology 2021 × OMERO.figure） ---------------- */
  const handleSplitChannels = useCallback(
    (panelId: string) => {
      const srcPanel = panels.find((p) => p.id === panelId)
      const fig = srcPanel?.figureId ? figureMap.get(srcPanel.figureId) : undefined
      if (!srcPanel || !fig) return

      if (isMonochromeCanvas(fig.canvas)) {
        setNotice(`「${fig.name}」为灰度/单色图像，无需拆分荧光通道；请选择双/多通道荧光图后再试`)
        return
      }

      pushHistory()
      const suggestedBar = suggestBarLength(fig)
      const baseAdj = {
        ...srcPanel.adjustments,
        lutLocked: false,
      }
      const mkChannelSlot = (
        idx: number,
        headerTag: string,
        channelMode: PanelAdjustments['channelMode'],
        lut: PanelAdjustments['lut'],
      ): PanelSlot => ({
        id: uid('panel'),
        label: panelLabel(idx),
        figureId: fig.id,
        headerTag,
        fit: srcPanel.fit,
        viewport: { ...srcPanel.viewport },
        syncSelected: true,
        colSpan: 1,
        rowSpan: 1,
        scaleBar: { enabled: Boolean(fig.umPerPx), lengthUM: suggestedBar },
        adjustments: { ...baseAdj, channelMode, lut },
      })

      const splitSheet: FigureSheet = {
        id: uid('sheet'),
        title: `Fig ${sheets.length + 1} · Split`,
        layout: {
          ...layout,
          grid: { ...layout.grid, cols: 3 },
          aspectMode: 'uniform',
          panelAspect: 4 / 3,
        },
        panels: [
          mkChannelSlot(0, 'Ch1 (Red→Gray)', 'red', 'grays'),
          mkChannelSlot(1, 'Ch2 (Green→Gray)', 'green', 'grays'),
          mkChannelSlot(2, 'Merge (M/C)', 'rgb', 'magenta-cyan'),
        ],
        labelConfig: { ...labelConfig },
        scaleBarConfig: { ...scaleBarConfig },
        insets: [],
        annotations: [],
        legendText: '',
        checklist: defaultIntegrityChecklist(),
      }

      setSheets((prev) => [...prev, splitSheet])
      setActiveSheetId(splitSheet.id)
      setSelectedPanelId(splitSheet.panels[0].id)
      setSelectedInsetId(null)
      setSelectedAnnotationId(null)
      setSyncEnabled(true)
      setNotice(`已新建「${splitSheet.title}」：Ch1 灰度 | Ch2 灰度 | 品红青 Merge（已开启同步裁剪 ROI）`)
    },
    [panels, figureMap, pushHistory, sheets.length, layout, labelConfig, scaleBarConfig],
  )

  /* ---------------- 自动视觉吸附底部旧标尺（SEM Scale-Bar Metrology） ---------------- */
  const handleAutoSnapScaleBar = useCallback(
    (panelId: string) => {
      const panel = panels.find((p) => p.id === panelId)
      const fig = panel?.figureId ? figureMap.get(panel.figureId) : undefined
      if (!panel || !fig) return

      const seg = detectBakedScaleBar(fig.canvas)
      if (!seg) {
        setTool('calibrate')
        setNotice('未在底部检测到明显纯白水平旧标尺，已切换到手动拉线校准模式 (R)')
        return
      }

      // 若之前已裁切黑条、旋转图像或使用裁切填满/缩放导致底部旧标尺不可见，先临时恢复完整原图视图以便精准对齐
      if (
        panel.adjustments.cropBottomPx > 0 ||
        panel.adjustments.rotation !== 0 ||
        panel.fit === 'cover' ||
        panel.viewport.zoom > 1.01
      ) {
        pushHistory()
        updateActiveSheet((s) => ({
          ...s,
          panels: s.panels.map((p) =>
            p.id === panelId
              ? {
                  ...p,
                  fit: 'contain',
                  viewport: defaultViewport(),
                  adjustments: { ...p.adjustments, cropBottomPx: 0, rotation: 0 },
                }
              : p,
          ),
        }))
      }

      setSelectedPanelId(panelId)
      setTool('calibrate')
      setAutoSnappedCalib({
        panelId,
        figureId: fig.id,
        x1: seg.x1,
        y: seg.y,
        x2: seg.x2,
        pxLength: seg.pxLength,
      })
      setNotice(`已自动视觉吸附底部旧标尺（${seg.pxLength} px），输入物理数值并应用即可替换为矢量标尺`)
    },
    [panels, figureMap, pushHistory, updateActiveSheet],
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
        updateActiveSheet((s) => ({
          ...s,
          panels: s.panels.map((p) =>
            p.id === panelId
              ? {
                  ...p,
                  scaleBar: { enabled: true, lengthUM: suggested },
                  adjustments:
                    stripPx > 0 ? { ...p.adjustments, cropBottomPx: stripPx } : p.adjustments,
                }
              : p,
          ),
        }))
      }
      setAutoSnappedCalib(null)
      setNotice(`校准完成：${(umPerPx * 1000).toFixed(1)} nm/px（${sourceLabel}）`)
    },
    [figureMap, pushHistory, updateActiveSheet],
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

      updateActiveSheet((s) => ({ ...s, insets: [...s.insets, temp] }))
      setSelectedInsetId(temp.id)
      setSelectedPanelId(panel.id)
      setSelectedAnnotationId(null)
    },
    [panels, computed, figureMap, pushHistory, updateActiveSheet],
  )

  const handleCreateAnnotation = useCallback(
    (ann: Omit<FigureAnnotation, 'id'>) => {
      pushHistory()
      const created: FigureAnnotation = { ...ann, id: uid('ann') }
      updateActiveSheet((s) => ({ ...s, annotations: [...s.annotations, created] }))
      setSelectedAnnotationId(created.id)
      setSelectedInsetId(null)
    },
    [pushHistory, updateActiveSheet],
  )

  /* ---------------- 8 维质检一键修复动作 ---------------- */
  const handleQualityAction = useCallback(
    (action: QualityAction) => {
      if (action.type === 'fix-cvd') {
        pushHistory()
        handlePanelAdjustmentsChange(action.panelId, { lut: 'magenta-cyan' })
        handleVisionModeChange('deuteranopia')
        setSplitCurtain(true)
        setSelectedPanelId(action.panelId)
        setNotice('已转为品红 / 青色盲安全通道，并开启绿盲分屏对比帘供核验')
      } else if (action.type === 'crop-strip') {
        const panel = panels.find((p) => p.id === action.panelId)
        const fig = panel?.figureId ? figureMap.get(panel.figureId) : undefined
        if (fig) {
          pushHistory()
          const px = fig.detectedStripPx ?? detectInstrumentStrip(fig.canvas)
          handlePanelAdjustmentsChange(action.panelId, { cropBottomPx: px })
          setNotice(`已无损裁切底部 ${px}px 仪器黑条`)
        }
      } else if (action.type === 'highlight-dup') {
        setHighlightDuplications(true)
        setSelectedPanelId(action.panelId)
        setNotice('已在画布用红色虚线框高亮疑似误贴/旋转重复面板，请逐一核对原始数据')
      } else if (action.type === 'open-hilo') {
        setVisionMode('hilo')
        setSplitCurtain(true)
        setSelectedPanelId(action.panelId)
        setNotice('已开启 ImageJ HiLo 红蓝过曝核验帘：红色 = 255 饱和截断像素，蓝色 = 0 死黑像素')
      } else if (action.type === 'split-channels') {
        handleSplitChannels(action.panelId)
      }
    },
    [
      pushHistory,
      handlePanelAdjustmentsChange,
      handleVisionModeChange,
      panels,
      figureMap,
      handleSplitChannels,
    ],
  )

  /* ---------------- 全格式出版级导出（TIFF / PDF / SVG / 审稿 HTML / PNG） ---------------- */
  const handleExport = useCallback(
    async (format: ExportFormat, dpi: number, withProvenance: boolean) => {
      if (panels.every((p) => !p.figureId)) {
        setNotice('画布中暂无图片，请先载入素材或科研场景')
        return
      }
      const size = exportPixelSize(computed.canvasW, computed.canvasH, dpi)
      const fmtLabelMap: Record<ExportFormat, string> = {
        tiff: 'TIFF 6.0',
        pdf: '矢量 PDF',
        svg: '可编辑分层 SVG',
        html: '交互审稿自证包 HTML',
        png: 'PNG',
      }
      const fmtLabel = fmtLabelMap[format]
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
        const legend =
          legendText.trim() ||
          generateFigureLegend({
            lang: 'en',
            sheetTitle: activeSheet.title,
            panels,
            figureMap,
            computed,
            labelConfig,
            scaleBarConfig,
            insets,
          })
        const methodsDisclosure =
          activeSheet.methodsText?.trim() ||
          generateMethodsDisclosure({
            lang: 'en',
            layout,
            panels,
            figureMap,
            quality,
            checklist,
          })

        if (format === 'pdf') {
          await downloadFigurePdf(input, dpi)
        } else if (format === 'svg') {
          downloadFigureSvg(input, dpi)
        } else if (format === 'html') {
          downloadReviewerHtml({
            sheetTitle: activeSheet.title,
            input,
            dpi,
            legendText: legend,
            methodsDisclosure,
            quality,
            checklist,
          })
        } else {
          const canvas = renderFigureToCanvas(input, dpi)
          if (format === 'tiff') {
            downloadFigureTiff(canvas, dpi, computed.canvasW, computed.canvasH)
          } else {
            await downloadFigurePng(canvas, dpi, computed.canvasW, computed.canvasH)
          }
        }

        if (withProvenance) {
          downloadProvenanceJson({
            sheetTitle: activeSheet.title,
            layout,
            canvasW: computed.canvasW,
            canvasH: computed.canvasH,
            dpi,
            panels,
            figureMap,
            insets,
            annotations,
            legendText: legend,
            methodsDisclosure,
            quality,
            checklist,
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
    [
      panels,
      computed,
      figureMap,
      labelConfig,
      scaleBarConfig,
      insets,
      annotations,
      legendText,
      layout,
      activeSheet.title,
      activeSheet.methodsText,
      quality,
      checklist,
    ],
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
      sheets,
      activeSheetId: activeSheet.id,
      figures,
    })
    setNotice(`已保存多图本地工程文件（共 ${sheets.length} 张图版 · .figscale.json）`)
  }, [sheets, activeSheet.id, figures])

  const handleLoadProject = useCallback(
    async (file: File) => {
      setBusy('正在本地恢复多图工程文件…')
      try {
        await nextFrame()
        const loaded = await loadProjectFile(file)
        pushHistory()
        setFigures(loaded.figures)
        setSheets(loaded.sheets)
        const targetSheet =
          loaded.sheets.find((s) => s.id === loaded.activeSheetId) ?? loaded.sheets[0]
        setActiveSheetId(targetSheet?.id ?? '')
        setActiveSceneId(null)
        setSelectedPanelId(targetSheet?.panels[0]?.id ?? null)
        setSelectedInsetId(null)
        setSelectedAnnotationId(null)
        setHighlightDuplications(false)
        setNotice(`已恢复多图工程：${file.name}（${loaded.sheets.length} 张图版）`)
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
    <div className="flex h-full flex-col bg-[#e8eaef] dark:bg-[#0c0d10]">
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
        onVisionModeChange={handleVisionModeChange}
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

      <div className="relative flex min-h-0 flex-1">
        {isCompact && (sidebar.leftOpen || sidebar.rightOpen) ? (
          <div
            className="fixed inset-0 top-[48px] z-30 bg-black/45"
            onClick={() => setSidebar((prev) => ({ ...prev, leftOpen: false, rightOpen: false }))}
            aria-hidden="true"
          />
        ) : null}

        {sidebar.leftOpen ? (
          <>
            <LeftPanel
              width={effectiveLeftW}
              isDrawer={isCompact}
              onCloseDrawer={() => setSidebar((prev) => ({ ...prev, leftOpen: false }))}
              figures={figures}
              armedFigureId={armedFigureId}
              layout={layout}
              panelCount={panels.length}
              busy={busy !== null}
              activeSceneId={activeSceneId}
              onLoadScene={(id) => {
                if (isCompact) setSidebar((prev) => ({ ...prev, leftOpen: false }))
                void handleLoadScene(id)
              }}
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
            {!isCompact ? (
              <SidebarResizer
                side="left"
                onResize={resizeLeft}
                onReset={() => setSidebar((prev) => ({ ...prev, leftW: LEFT_DEFAULT_W }))}
              />
            ) : null}
          </>
        ) : null}

        <main className="flex min-w-0 flex-1 flex-col">
          {/* 32px 精工多图版工作簿 Tab 条（两侧附一键收起/展开左右侧栏按钮） */}
          <div className="studio-surface flex h-[32px] shrink-0 items-center justify-between gap-2 border-b px-2">
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
              <button
                type="button"
                onClick={() =>
                  setSidebar((prev) => ({
                    ...prev,
                    leftOpen: !prev.leftOpen,
                    rightOpen: isCompact ? false : prev.rightOpen,
                  }))
                }
                title={sidebar.leftOpen ? '收起左侧素材与版式栏' : '展开左侧素材与版式栏'}
                aria-label={sidebar.leftOpen ? '收起左侧栏' : '展开左侧栏'}
                className={`mr-0.5 inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[5px] transition-colors ${
                  sidebar.leftOpen
                    ? 'text-[#6c7486] hover:bg-black/[0.05] hover:text-[#14171f] dark:text-[#848da1] dark:hover:bg-white/[0.06] dark:hover:text-white'
                    : 'bg-[#1d5fe0]/14 text-[#1d5fe0] dark:bg-[#3b82f6]/20 dark:text-[#93c5fd]'
                }`}
              >
                <PanelLeft size={13} />
              </button>
              {sheets.map((s) => {
                const isActive = s.id === activeSheet.id
                const isEditing = editingSheetId === s.id
                return (
                  <div
                    key={s.id}
                    onClick={() => handleSelectSheet(s.id)}
                    onDoubleClick={() => {
                      setEditingSheetId(s.id)
                      setEditingTitle(s.title)
                    }}
                    title="单击切换图版，双击重命名"
                    className={`group flex h-[25px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors ${
                      isActive
                        ? 'bg-gradient-to-b from-[#ffffff] to-[#f4f5f9] text-[#14171f] shadow-[0_1px_2px_rgba(15,18,28,0.09),0_0_0_1px_rgba(15,18,28,0.08)] dark:from-[#2c313e] dark:to-[#222631] dark:text-[#f2f4f8] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_1px_3px_rgba(0,0,0,0.45),0_0_0_1px_rgba(255,255,255,0.08)]'
                        : 'text-[#6c7486] hover:bg-black/[0.04] hover:text-[#14171f] dark:text-[#848da1] dark:hover:bg-white/[0.05] dark:hover:text-[#e6eaf2]'
                    }`}
                  >
                    {isEditing ? (
                      <input
                        type="text"
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onBlur={commitRenameSheet}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRenameSheet()
                          if (e.key === 'Escape') setEditingSheetId(null)
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-[88px] rounded-[4px] border border-[#3b82f6] bg-white px-1.5 py-0 text-[11px] text-[#14161c] outline-none dark:bg-[#111318] dark:text-white"
                      />
                    ) : (
                      <span className="max-w-[116px] truncate">{s.title}</span>
                    )}
                    {sheets.length > 1 && !isEditing ? (
                      <button
                        type="button"
                        title="关闭此图版"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRemoveSheet(s.id)
                        }}
                        className={`rounded-[3px] p-0.5 transition-colors hover:bg-[#dc2626]/15 hover:text-[#dc2626] ${
                          isActive ? 'opacity-60 hover:opacity-100' : 'opacity-0 group-hover:opacity-65'
                        }`}
                      >
                        <X size={10} />
                      </button>
                    ) : null}
                  </div>
                )
              })}
              <button
                type="button"
                onClick={handleAddSheet}
                className="ml-0.5 inline-flex h-[24px] shrink-0 items-center gap-1 rounded-[6px] px-2 text-[10.5px] font-medium text-[#707584] transition-colors hover:bg-[#f1f2f5] hover:text-[#14161c] dark:text-[#848b9c] dark:hover:bg-white/[0.06] dark:hover:text-white"
                title="新建独立图版（如 Fig 3 / Fig S1）"
              >
                <Plus size={11} />
                新建图版
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {quality.duplications.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setHighlightDuplications((v) => !v)}
                  className={`inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[10.5px] font-semibold transition-colors ${
                    highlightDuplications
                      ? 'bg-[#dc2626] text-white'
                      : 'bg-[#dc2626]/15 text-[#dc2626] hover:bg-[#dc2626]/25 dark:bg-[#ef4444]/15 dark:text-[#fca5a5]'
                  }`}
                >
                  <AlertTriangle size={11} />
                  {highlightDuplications
                    ? `已标出 ${quality.duplications.length} 处重复冲突（点击隐藏）`
                    : `发现 ${quality.duplications.length} 处疑似重复`}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() =>
                  setSidebar((prev) => ({
                    ...prev,
                    rightOpen: !prev.rightOpen,
                    leftOpen: isCompact ? false : prev.leftOpen,
                  }))
                }
                title={sidebar.rightOpen ? '收起右侧属性与质检栏' : '展开右侧属性与质检栏'}
                aria-label={sidebar.rightOpen ? '收起右侧栏' : '展开右侧栏'}
                className={`inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[5px] transition-colors ${
                  sidebar.rightOpen
                    ? 'text-[#6c7486] hover:bg-black/[0.05] hover:text-[#14171f] dark:text-[#848da1] dark:hover:bg-white/[0.06] dark:hover:text-white'
                    : 'bg-[#1d5fe0]/14 text-[#1d5fe0] dark:bg-[#3b82f6]/20 dark:text-[#93c5fd]'
                }`}
              >
                <PanelRight size={13} />
              </button>
            </div>
          </div>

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
            duplications={quality.duplications}
            highlightDuplications={highlightDuplications}
            autoSnappedCalib={autoSnappedCalib}
            onClearAutoSnap={() => setAutoSnappedCalib(null)}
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
              updateActiveSheet((s) => ({
                ...s,
                insets: s.insets.map((i) => (i.id === id ? { ...i, ...patch } : i)),
              }))
            }
            onCreateInsetFromRoi={handleCreateInsetFromRoi}
            onApplyCalibration={handleApplyCalibration}
            onCreateAnnotation={handleCreateAnnotation}
            onAnnotationChange={(id, patch) =>
              updateActiveSheet((s) => ({
                ...s,
                annotations: s.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
              }))
            }
            onExitTempTool={() => setTool('select')}
          />
        </main>

        {sidebar.rightOpen ? (
          <>
            {!isCompact ? (
              <SidebarResizer
                side="right"
                onResize={resizeRight}
                onReset={() => setSidebar((prev) => ({ ...prev, rightW: RIGHT_DEFAULT_W }))}
              />
            ) : null}
            <RightPanel
              width={effectiveRightW}
              isDrawer={isCompact}
              onCloseDrawer={() => setSidebar((prev) => ({ ...prev, rightOpen: false }))}
              sheetId={activeSheet.id}
              sheetTitle={activeSheet.title}
          dark={theme === 'dark'}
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
          checklist={checklist}
          onChecklistChange={(patch) =>
            updateActiveSheet((s) => ({ ...s, checklist: { ...s.checklist, ...patch } }))
          }
          legendText={legendText}
          onLegendChange={(text) => updateActiveSheet((s) => ({ ...s, legendText: text }))}
          methodsText={activeSheet.methodsText ?? ''}
          onMethodsChange={(text) => updateActiveSheet((s) => ({ ...s, methodsText: text }))}
          onStartCalibrate={() => setTool('calibrate')}
          onAutoSnapScaleBar={handleAutoSnapScaleBar}
          onStartInset={() => setTool('inset')}
          onSplitChannels={handleSplitChannels}
          onLabelConfigChange={(patch) => {
            pushHistory()
            updateActiveSheet((s) => {
              const nextLabel = { ...s.labelConfig, ...patch }
              // 切换至「外左上」标号时，若页边距或面板间距小于 5mm 则自动留足外部字号空间，避免裁切/碰撞
              const needSpace =
                patch.anchor === 'outside' &&
                (s.layout.grid.marginMM < 5 || s.layout.grid.gapMM < 5)
              const nextLayout = needSpace
                ? {
                    ...s.layout,
                    grid: {
                      ...s.layout.grid,
                      marginMM: Math.max(s.layout.grid.marginMM, 5),
                      gapMM: Math.max(s.layout.grid.gapMM, 5),
                    },
                  }
                : s.layout
              return { ...s, labelConfig: nextLabel, layout: nextLayout }
            })
            if (patch.anchor === 'outside' && (layout.grid.marginMM < 5 || layout.grid.gapMM < 5)) {
              setNotice('已自动将页边距与间距扩至 5 mm，确保外左上标号清晰不裁切')
            }
          }}
          onScaleBarConfigChange={(patch) => {
            pushHistory()
            updateActiveSheet((s) => ({ ...s, scaleBarConfig: { ...s.scaleBarConfig, ...patch } }))
          }}
          onPanelScaleBarChange={handlePanelScaleBarChange}
          onPanelAdjustmentsChange={handlePanelAdjustmentsChange}
          onPanelChange={handlePanelChange}
          onViewportChange={handleViewportChange}
          onToggleSync={setSyncEnabled}
          onTogglePanelSync={(id) =>
            updateActiveSheet((s) => ({
              ...s,
              panels: s.panels.map((p) =>
                p.id === id ? { ...p, syncSelected: !p.syncSelected } : p,
              ),
            }))
          }
          onClearPanel={handleClearPanel}
          onRemovePanel={handleRemovePanel}
          onInsetChange={(id, patch) =>
            updateActiveSheet((s) => ({
              ...s,
              insets: s.insets.map((i) => (i.id === id ? { ...i, ...patch } : i)),
            }))
          }
          onRemoveInset={(id) => {
            pushHistory()
            updateActiveSheet((s) => ({ ...s, insets: s.insets.filter((i) => i.id !== id) }))
            setSelectedInsetId((prev) => (prev === id ? null : prev))
          }}
          onAnnotationChange={(id, patch) =>
            updateActiveSheet((s) => ({
              ...s,
              annotations: s.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
            }))
          }
          onRemoveAnnotation={(id) => {
            pushHistory()
            updateActiveSheet((s) => ({
              ...s,
              annotations: s.annotations.filter((a) => a.id !== id),
            }))
            setSelectedAnnotationId((prev) => (prev === id ? null : prev))
          }}
          onQualityAction={handleQualityAction}
        />
          </>
        ) : null}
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
        <div className="studio-elevated pointer-events-none fixed bottom-10 left-1/2 z-50 max-w-[480px] -translate-x-1/2 animate-toast-in rounded-[8px] border px-3.5 py-2 text-[11.5px] font-medium text-[#181a22] shadow-popover dark:text-[#eef0f4]">
          {notice}
        </div>
      ) : null}
    </div>
  )
}
