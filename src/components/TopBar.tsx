import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  Columns2,
  Download,
  Eye,
  FileJson,
  FolderOpen,
  Moon,
  MousePointer2,
  Redo2,
  Ruler,
  Save,
  ScanSearch,
  Square,
  Sun,
  Type,
  Undo2,
} from 'lucide-react'
import type { ThemeMode } from '../hooks/useTheme'
import { EXPORT_DPI_OPTIONS, exportPixelSize } from '../lib/export'
import { CUSTOM_JOURNAL_ID, JOURNAL_PRESETS, findJournal } from '../lib/journals'
import { VISION_MODE_OPTIONS } from '../lib/vision'
import type { AnnotationKind, EditorTool, ExportFormat, LayoutState, VisionMode } from '../types'

interface TopBarProps {
  theme: ThemeMode
  onToggleTheme: () => void
  layout: LayoutState
  onLayoutChange: (patch: Partial<LayoutState>) => void
  tool: EditorTool
  onToolChange: (tool: EditorTool) => void
  annotateKind: AnnotationKind
  onAnnotateKindChange: (kind: AnnotationKind) => void
  visionMode: VisionMode
  onVisionModeChange: (mode: VisionMode) => void
  splitCurtain: boolean
  onToggleSplitCurtain: () => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onExport: (format: ExportFormat, dpi: number, withProvenance: boolean) => void
  onExportSinglePanel: (dpi: number) => void
  hasSelectedPanelFigure: boolean
  onSaveProject: () => void
  onLoadProject: (file: File) => void
  canvasW: number
  canvasH: number
  busy: boolean
}

export function TopBar({
  theme,
  onToggleTheme,
  layout,
  onLayoutChange,
  tool,
  onToolChange,
  annotateKind,
  onAnnotateKindChange,
  visionMode,
  onVisionModeChange,
  splitCurtain,
  onToggleSplitCurtain,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExport,
  onExportSinglePanel,
  hasSelectedPanelFigure,
  onSaveProject,
  onLoadProject,
  canvasW,
  canvasH,
  busy,
}: TopBarProps) {
  const [exportOpen, setExportOpen] = useState(false)
  const [exportDpi, setExportDpi] = useState<number>(300)
  const [withProvenance, setWithProvenance] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const loadInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!exportOpen) return
    const onDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setExportOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [exportOpen])

  const exportSize = exportPixelSize(canvasW, canvasH, exportDpi)

  const tools: Array<{ id: EditorTool; label: string; key: string; icon: typeof MousePointer2 }> = [
    { id: 'select', label: '选择', key: 'V', icon: MousePointer2 },
    { id: 'calibrate', label: '校标尺', key: 'R', icon: Ruler },
    { id: 'inset', label: '放大框', key: 'Z', icon: ScanSearch },
    { id: 'annotate', label: '标注', key: 'A', icon: ArrowUpRight },
  ]

  return (
    <header className="studio-surface flex h-[44px] shrink-0 items-center gap-2 overflow-visible border-b px-3 whitespace-nowrap">
      {/* 品牌字标 + 期刊规格 */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex shrink-0 items-baseline gap-1.5 select-none">
          <span className="text-[14px] font-semibold tracking-tight text-[#18191d] dark:text-[#f2f4f8]">
            图尺
          </span>
          <span className="hidden text-[12px] font-medium text-[#787d8a] xl:inline">FigScale</span>
        </div>

        <div className="mx-0.5 h-4 w-px shrink-0 bg-[#d4d6dc] dark:bg-[#2e313a]" />

        <select
          aria-label="目标期刊规格"
          className="fs-select h-[26px] w-[132px] shrink-0 text-[11.5px]"
          value={layout.journalId}
          onChange={(e) => {
            const value = e.target.value
            const preset = findJournal(value)
            onLayoutChange({
              journalId: value,
              widthMM: value === CUSTOM_JOURNAL_ID ? layout.widthMM : preset.widthMM,
            })
          }}
        >
          {JOURNAL_PRESETS.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label} · {j.widthMM}mm
            </option>
          ))}
        </select>
      </div>

      {/* 中央画布工具条 */}
      <div className="mx-auto flex shrink-0 items-center gap-1">
        <div className="fs-seg shrink-0">
          {tools.map((t) => {
            const Icon = t.icon
            const active = tool === t.id
            return (
              <button
                key={t.id}
                type="button"
                data-active={active}
                className="fs-seg-item shrink-0 gap-1 whitespace-nowrap px-2"
                title={`${t.label} (${t.key})`}
                onClick={() => onToolChange(t.id)}
              >
                <Icon size={13} className="shrink-0" />
                <span className="hidden xl:inline">{t.label}</span>
                <span className="text-[10px] opacity-55">{t.key}</span>
              </button>
            )
          })}
        </div>

        {tool === 'annotate' ? (
          <div className="fs-seg ml-1 shrink-0">
            <button
              type="button"
              data-active={annotateKind === 'arrow'}
              className="fs-seg-item shrink-0 gap-1 whitespace-nowrap px-1.5"
              onClick={() => onAnnotateKindChange('arrow')}
            >
              <ArrowUpRight size={12} />
              箭头
            </button>
            <button
              type="button"
              data-active={annotateKind === 'rect'}
              className="fs-seg-item shrink-0 gap-1 whitespace-nowrap px-1.5"
              onClick={() => onAnnotateKindChange('rect')}
            >
              <Square size={11} />
              方框
            </button>
            <button
              type="button"
              data-active={annotateKind === 'text'}
              className="fs-seg-item shrink-0 gap-1 whitespace-nowrap px-1.5"
              onClick={() => onAnnotateKindChange('text')}
            >
              <Type size={12} />
              文字
            </button>
          </div>
        ) : null}

        <div className="mx-0.5 h-4 w-px shrink-0 bg-[#d4d6dc] dark:bg-[#2e313a]" />

        <button
          type="button"
          className="fs-btn-ghost w-[26px] shrink-0 px-0"
          disabled={!canUndo}
          onClick={onUndo}
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="fs-btn-ghost w-[26px] shrink-0 px-0"
          disabled={!canRedo}
          onClick={onRedo}
          title="重做 (Ctrl+Y)"
          aria-label="重做"
        >
          <Redo2 size={14} />
        </button>
      </div>

      {/* 右侧：色盲/盲审/HiLo 核验 + 工程存取 + 5 格式出版导出 + 主题 */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div
          className="hidden shrink-0 items-center gap-1 lg:flex"
          title="Machado (2009) 色盲模拟 · BT.709 黑白盲审 · ImageJ HiLo 过曝体检"
        >
          <Eye size={13} className="shrink-0 text-[#6b707d]" />
          <div className="fs-seg shrink-0">
            {VISION_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-active={visionMode === opt.value}
                className="fs-seg-item shrink-0 whitespace-nowrap px-1.5"
                title={opt.label}
                onClick={() => onVisionModeChange(opt.value)}
              >
                {opt.short}
              </button>
            ))}
          </div>
          {visionMode !== 'normal' ? (
            <button
              type="button"
              data-active={splitCurtain}
              className="fs-btn-ghost h-[26px] shrink-0 whitespace-nowrap px-1.5 text-[11px]"
              onClick={onToggleSplitCurtain}
              title="切换左右可拖动分屏对比帘（左原图 / 右核验）"
            >
              <Columns2 size={13} className="shrink-0" />
              分屏
            </button>
          ) : null}
        </div>

        <div className="mx-0.5 hidden h-4 w-px shrink-0 bg-[#d4d6dc] dark:bg-[#2e313a] lg:block" />

        <button
          type="button"
          className="fs-btn-ghost w-[26px] shrink-0 px-0"
          onClick={onSaveProject}
          disabled={busy}
          title="保存多图工程 (.figscale.json)"
          aria-label="保存工程"
        >
          <Save size={13} />
        </button>
        <button
          type="button"
          className="fs-btn-ghost w-[26px] shrink-0 px-0"
          onClick={() => loadInputRef.current?.click()}
          disabled={busy}
          title="载入工程 (.figscale.json)"
          aria-label="载入工程"
        >
          <FolderOpen size={13} />
        </button>
        <input
          ref={loadInputRef}
          type="file"
          accept=".json,.figscale.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) onLoadProject(file)
            e.target.value = ''
          }}
        />

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            className="fs-btn fs-btn-primary shrink-0 whitespace-nowrap px-2.5"
            onClick={() => setExportOpen((v) => !v)}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={exportOpen}
          >
            <Download size={13} className="shrink-0" />
            导出
            <ChevronDown
              size={12}
              className={`shrink-0 transition-transform ${exportOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {exportOpen ? (
            <div
              role="menu"
              className="studio-elevated absolute right-0 top-[calc(100%+6px)] z-50 w-[284px] rounded-[5px] border p-2.5 whitespace-normal shadow-popover"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#5c606c] dark:text-[#969ba8]">
                  印刷分辨率
                </span>
                <div className="fs-seg">
                  {EXPORT_DPI_OPTIONS.map((dpi) => (
                    <button
                      key={dpi}
                      type="button"
                      data-active={exportDpi === dpi}
                      className="fs-seg-item px-2"
                      onClick={() => setExportDpi(dpi)}
                    >
                      {dpi} DPI
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-[#6b707d]">
                <span>输出像素</span>
                <span>
                  {exportSize.width} × {exportSize.height} px
                </span>
              </div>

              <div className="my-2 h-px bg-[#e2e4ea] dark:bg-[#2e313a]" />

              <div className="space-y-1">
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left hover:bg-[#f0f1f4] dark:hover:bg-[#2f333c]"
                  onClick={() => {
                    setExportOpen(false)
                    onExport('tiff', exportDpi, withProvenance)
                  }}
                >
                  <div>
                    <div className="text-[12px] font-medium text-[#18191d] dark:text-[#f2f4f8]">
                      Baseline TIFF 6.0 (.tif)
                    </div>
                    <div className="text-[10.5px] text-[#6b707d]">
                      24-bit 无压缩 · 含 {exportDpi} DPI 物理标签
                    </div>
                  </div>
                  <span className="text-[10.5px] font-medium text-[#2563eb]">SCI 首选</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left hover:bg-[#f0f1f4] dark:hover:bg-[#2f333c]"
                  onClick={() => {
                    setExportOpen(false)
                    onExport('pdf', exportDpi, withProvenance)
                  }}
                >
                  <div>
                    <div className="text-[12px] font-medium text-[#18191d] dark:text-[#f2f4f8]">
                      印刷级矢量 PDF (.pdf)
                    </div>
                    <div className="text-[10.5px] text-[#6b707d]">
                      标号 / 标尺 / 箭头全矢量，800% 锐利
                    </div>
                  </div>
                  <span className="text-[10.5px] text-[#6b707d]">矢量</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left hover:bg-[#f0f1f4] dark:hover:bg-[#2f333c]"
                  onClick={() => {
                    setExportOpen(false)
                    onExport('svg', exportDpi, withProvenance)
                  }}
                >
                  <div>
                    <div className="text-[12px] font-medium text-[#18191d] dark:text-[#f2f4f8]">
                      可编辑分层 SVG (.svg)
                    </div>
                    <div className="text-[10.5px] text-[#6b707d]">
                      直连 Illustrator / Inkscape / PPT 二次精修
                    </div>
                  </div>
                  <span className="text-[10.5px] text-[#6b707d]">分层</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left hover:bg-[#f0f1f4] dark:hover:bg-[#2f333c]"
                  onClick={() => {
                    setExportOpen(false)
                    onExport('html', exportDpi, withProvenance)
                  }}
                >
                  <div>
                    <div className="text-[12px] font-medium text-[#18191d] dark:text-[#f2f4f8]">
                      交互审稿自证包 (.html)
                    </div>
                    <div className="text-[10.5px] text-[#6b707d]">
                      单文件离线含原图/成图对比滑杆与 SHA-256
                    </div>
                  </div>
                  <span className="text-[10.5px] text-[#15803d] dark:text-[#4ade80]">审稿</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center justify-between rounded-[4px] px-2 py-1.5 text-left hover:bg-[#f0f1f4] dark:hover:bg-[#2f333c]"
                  onClick={() => {
                    setExportOpen(false)
                    onExport('png', exportDpi, withProvenance)
                  }}
                >
                  <div>
                    <div className="text-[12px] font-medium text-[#18191d] dark:text-[#f2f4f8]">
                      高分无损 PNG (.png)
                    </div>
                    <div className="text-[10.5px] text-[#6b707d]">已注入 pHYs 物理分辨率块</div>
                  </div>
                </button>
              </div>

              <div className="my-2 h-px bg-[#e2e4ea] dark:bg-[#2e313a]" />

              <label className="flex cursor-pointer items-center gap-2 px-1 py-1 text-[11px] text-[#4b4f5a] dark:text-[#b4b9c5]">
                <input
                  type="checkbox"
                  checked={withProvenance}
                  onChange={(e) => setWithProvenance(e.target.checked)}
                  className="rounded accent-[#2563eb]"
                />
                <FileJson size={12} className="shrink-0 text-[#6b707d]" />
                <span>同步下载 QUAREP-LiMi provenance.json</span>
              </label>

              {hasSelectedPanelFigure ? (
                <button
                  type="button"
                  className="fs-btn mt-1.5 w-full"
                  onClick={() => {
                    setExportOpen(false)
                    onExportSinglePanel(exportDpi)
                  }}
                >
                  仅导出当前选中面板 ({exportDpi} DPI PNG)
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="fs-btn-ghost w-[26px] shrink-0 px-0"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换浅色工作台' : '切换深色暗房'}
          aria-label="切换主题"
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      </div>
    </header>
  )
}
