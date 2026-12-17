import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Columns2,
  Download,
  ExternalLink,
  Eye,
  FileJson,
  FolderOpen,
  HelpCircle,
  Moon,
  MousePointer2,
  Redo2,
  Ruler,
  Save,
  ScanSearch,
  ShieldCheck,
  Square,
  Sun,
  Type,
  Undo2,
  X,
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

/** 定制精密光学分划尺品牌标志（无通用库图标） */
function FigScaleMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      className="shrink-0 text-[#14161c] dark:text-[#f2f4f8]"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="1.5"
        width="17"
        height="17"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.88"
      />
      <path
        d="M5 6.5H15M5 13.5H15M5 5V8M10 5.5V7.5M15 5V8M5 12V15M15 12V15"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <rect x="7.5" y="9.25" width="5" height="1.5" rx="0.75" fill="#3b82f6" />
    </svg>
  )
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
  const [openMenu, setOpenMenu] = useState<'none' | 'journal' | 'vision' | 'export' | 'help'>('none')
  const [dpi, setDpi] = useState<number>(300)
  const [withProvenance, setWithProvenance] = useState<boolean>(false)

  const headerRef = useRef<HTMLElement>(null)
  const loadInputRef = useRef<HTMLInputElement>(null)

  const currentJournal = findJournal(layout.journalId)
  const currentVision =
    VISION_MODE_OPTIONS.find((v) => v.value === visionMode) ?? VISION_MODE_OPTIONS[0]
  const pixelSize = exportPixelSize(canvasW, canvasH, dpi)

  useEffect(() => {
    if (openMenu === 'none') return
    const onDown = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenMenu('none')
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu('none')
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [openMenu])

  const tools: Array<{
    id: EditorTool
    label: string
    keyCap: string
    title: string
    icon: typeof MousePointer2
  }> = [
    { id: 'select', label: '选择', keyCap: 'V', title: '选择与视口平移缩放 (V)', icon: MousePointer2 },
    { id: 'calibrate', label: '标尺', keyCap: 'R', title: '画布拉线校准旧标尺 (R)', icon: Ruler },
    { id: 'inset', label: '放大', keyCap: 'Z', title: '框选生成局部放大连线图 (Z)', icon: ScanSearch },
    { id: 'annotate', label: '标注', keyCap: 'A', title: '矢量箭头、方框与显著性文字 (A)', icon: ArrowUpRight },
  ]

  const toggleMenu = (target: 'journal' | 'vision' | 'export' | 'help') => {
    setOpenMenu((prev) => (prev === target ? 'none' : target))
  }

  return (
    <header
      ref={headerRef}
      className="studio-surface relative z-40 flex h-[48px] shrink-0 items-center justify-between gap-1 border-b px-2 sm:gap-2 sm:px-3.5"
    >
      {/* 左侧：定制品牌标志 + 期刊物理规格选择器（自适应窄屏不裁断） */}
      <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2.5">
        <div className="flex shrink-0 select-none items-center gap-1.5 sm:gap-2">
          <FigScaleMark />
          <div className="hidden items-baseline gap-1.5 sm:flex">
            <span className="text-[13.5px] font-semibold tracking-[-0.02em] text-[#14171f] dark:text-[#f2f4f8]">
              图尺
            </span>
            <span className="hidden text-[11px] font-medium tracking-[0.01em] text-[#7c8496] xl:inline dark:text-[#737c90]">
              FigScale
            </span>
          </div>
        </div>

        <div className="hidden h-4 w-px shrink-0 bg-[#e2e4ea] sm:block dark:bg-white/[0.08]" />

        {/* 定制期刊物理尺寸菜单（替代会被裁断的原生 select） */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => toggleMenu('journal')}
            className="fs-btn h-[32px] gap-1 whitespace-nowrap px-1.5 sm:gap-2 sm:px-3"
          >
            <span className="max-w-[62px] truncate sm:max-w-none">{currentJournal.label}</span>
            <span className="fs-well hidden rounded-[4px] px-1.5 py-[1px] font-mono text-[11px] font-medium tabular-nums text-[#525763] lg:inline dark:text-[#a6b0c4]">
              {Math.round(layout.widthMM)} mm
            </span>
            <ChevronDown size={12} className="shrink-0 text-[#7c8496]" />
          </button>

          {openMenu === 'journal' ? (
            <div className="studio-elevated absolute left-0 top-[36px] z-50 w-[264px] origin-top-left animate-popover-in rounded-[10px] border p-1.5 shadow-popover">
              <div className="px-2.5 py-1.5 text-[10.5px] font-medium text-[#7c8290]">
                期刊物理栏宽与最大页高红线
              </div>
              <div className="max-h-[320px] space-y-0.5 overflow-y-auto">
                {JOURNAL_PRESETS.filter((j) => j.id !== CUSTOM_JOURNAL_ID).map((j) => {
                  const active = layout.journalId === j.id
                  return (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => {
                        onLayoutChange({ journalId: j.id, widthMM: j.widthMM })
                        setOpenMenu('none')
                      }}
                      className={`flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left transition-colors ${
                        active
                          ? 'bg-[#1d5fe0]/10 text-[#1d5fe0] dark:bg-[#3b82f6]/15 dark:text-[#93c5fd]'
                          : 'text-[#22252e] hover:bg-[#f1f2f5] dark:text-[#dce0e8] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-[11.5px] font-medium">{j.label}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10.5px] tabular-nums text-[#7c8290] dark:text-[#8c93a3]">
                        <span>
                          {j.widthMM} × ≤{j.maxHeightMM} mm
                        </span>
                        {active ? <Check size={12} className="text-[#2563eb] dark:text-[#60a5fa]" /> : null}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 中区：精密工具胶囊 + 撤销/重做 */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        <div className="fs-seg gap-0.5">
          {tools.map((item) => {
            const Icon = item.icon
            const active = tool === item.id
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                data-active={active}
                onClick={() => onToolChange(item.id)}
                className="fs-seg-item h-[26px] gap-1 whitespace-nowrap px-1.5 sm:gap-1.5 sm:px-2 lg:px-2.5"
              >
                <Icon size={13} />
                <span className="hidden xl:inline">{item.label}</span>
                <kbd
                  className={`hidden rounded-[4px] px-1.5 font-mono text-[10px] font-semibold leading-[15px] lg:inline ${
                    active
                      ? 'bg-[#eceef2] text-[#22252e] dark:bg-black/35 dark:text-[#93c5fd]'
                      : 'bg-black/[0.05] text-[#7c8496] dark:bg-white/[0.05] dark:text-[#737c90]'
                  }`}
                >
                  {item.keyCap}
                </kbd>
              </button>
            )
          })}
        </div>

        {tool === 'annotate' ? (
          <div className="fs-seg hidden sm:inline-flex">
            {(
              [
                { id: 'arrow', icon: ArrowUpRight, title: '箭头标注' },
                { id: 'rect', icon: Square, title: '方框高亮' },
                { id: 'text', icon: Type, title: '文字 / 显著性星号' },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.title}
                  data-active={annotateKind === opt.id}
                  onClick={() => onAnnotateKindChange(opt.id)}
                  className="fs-seg-item h-[26px] px-2"
                >
                  <Icon size={13} />
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="ml-0.5 hidden shrink-0 items-center gap-0.5 md:flex">
          <button
            type="button"
            className="fs-btn-ghost h-[28px] w-[28px] p-0"
            disabled={!canUndo}
            onClick={onUndo}
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="fs-btn-ghost h-[28px] w-[28px] p-0"
            disabled={!canRedo}
            onClick={onRedo}
            title="重做 (Ctrl+Y)"
          >
            <Redo2 size={14} />
          </button>
        </div>
      </div>

      {/* 右侧：光学核验浮层胶囊 + 工程存取 + 明暗切换 + 使用指南 + 高反差出版导出 CTA */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {/* 光学核验（色盲 / 灰度盲审 / HiLo 过曝）收口为精致下拉触发胶囊 */}
        <div className="relative flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => toggleMenu('vision')}
            className={
              visionMode === 'normal'
                ? 'fs-btn h-[32px] gap-1.5 whitespace-nowrap px-2 sm:px-3'
                : `flex h-[32px] items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2 text-[12px] font-medium transition-colors sm:px-3 ${
                    visionMode === 'hilo'
                      ? 'bg-[#dc2626]/15 text-[#dc2626] ring-1 ring-inset ring-[#dc2626]/35 dark:bg-[#ef4444]/20 dark:text-[#fca5a5]'
                      : 'bg-[#1d5fe0]/14 text-[#1d5fe0] ring-1 ring-inset ring-[#1d5fe0]/30 dark:bg-[#3b82f6]/20 dark:text-[#93c5fd]'
                  }`
            }
            title="色觉障碍模拟 / 灰度盲审 / HiLo 过曝核验"
          >
            <Eye size={13} />
            <span className="hidden sm:inline">
              {visionMode === 'normal' ? '光学核验' : currentVision.short}
            </span>
            <ChevronDown size={11} className="hidden opacity-70 sm:inline" />
          </button>

          {visionMode !== 'normal' ? (
            <>
              <button
                type="button"
                onClick={onToggleSplitCurtain}
                data-active={splitCurtain}
                className="fs-btn-ghost hidden h-[30px] whitespace-nowrap px-2 text-[11px] sm:inline-flex"
                title="开启/关闭画布分屏对比帘"
              >
                <Columns2 size={13} />
                <span className="hidden xl:inline">{splitCurtain ? '分屏' : '整图'}</span>
              </button>
              <button
                type="button"
                onClick={() => onVisionModeChange('normal')}
                className="fs-btn-ghost hidden h-[28px] w-[26px] p-0 sm:inline-flex"
                title="退出光学核验，恢复原图"
              >
                <X size={13} />
              </button>
            </>
          ) : null}

          {openMenu === 'vision' ? (
            <div className="studio-elevated absolute right-0 top-[36px] z-50 w-[264px] origin-top-right animate-popover-in rounded-[10px] border p-2 shadow-popover">
              <div className="mb-1.5 flex items-center justify-between px-1.5">
                <span className="text-[11px] font-semibold text-[#14161c] dark:text-[#f2f4f8]">
                  光学与视觉核验模式
                </span>
                {visionMode !== 'normal' ? (
                  <button
                    type="button"
                    onClick={onToggleSplitCurtain}
                    className={`rounded-[5px] px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                      splitCurtain
                        ? 'bg-[#1d5fe0]/12 text-[#1d5fe0] dark:bg-[#3b82f6]/20 dark:text-[#93c5fd]'
                        : 'bg-[#f1f2f5] text-[#646975] dark:bg-white/[0.06] dark:text-[#969dad]'
                    }`}
                  >
                    {splitCurtain ? '分屏对比帘：开' : '整图预览'}
                  </button>
                ) : null}
              </div>

              <div className="space-y-0.5">
                {VISION_MODE_OPTIONS.map((opt) => {
                  const active = visionMode === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        onVisionModeChange(opt.value)
                        setOpenMenu('none')
                      }}
                      className={`flex w-full items-center justify-between rounded-[6px] px-2 py-1.5 text-left transition-colors ${
                        active
                          ? 'bg-[#14161c] text-white dark:bg-white/[0.12] dark:text-white'
                          : 'text-[#22252e] hover:bg-[#f1f2f5] dark:text-[#dce0e8] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
                          <span>{opt.label}</span>
                          {opt.value === 'hilo' ? (
                            <span className="rounded-[3px] bg-[#dc2626]/20 px-1 text-[9.5px] text-[#ef4444]">
                              红蓝截断
                            </span>
                          ) : null}
                        </div>
                        <div
                          className={`truncate text-[10px] ${
                            active ? 'text-white/70' : 'text-[#7c8290] dark:text-[#808798]'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </div>
                      {active ? <Check size={13} className="shrink-0" /> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>

        <div className="hidden h-4 w-px shrink-0 bg-[#e2e4ea] lg:block dark:bg-white/[0.08]" />

        {/* 工程保存与载入（大屏直接显示，窄屏收拢至导出菜单底部） */}
        <button
          type="button"
          className="fs-btn-ghost hidden h-[28px] w-[28px] p-0 lg:inline-flex"
          onClick={onSaveProject}
          title="保存本地多图工程 (.figscale.json)"
        >
          <Save size={14} />
        </button>
        <button
          type="button"
          className="fs-btn-ghost hidden h-[28px] w-[28px] p-0 lg:inline-flex"
          onClick={() => loadInputRef.current?.click()}
          title="打开本地多图工程 (.figscale.json)"
        >
          <FolderOpen size={14} />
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

        {/* 明暗主题切换 */}
        <button
          type="button"
          className="fs-btn-ghost h-[28px] w-[28px] p-0"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换浅色制图台' : '切换深色光学暗房'}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>

        {/* 快速指南 / 快捷键 / 学术规范与开源仓库 */}
        <div className="relative hidden shrink-0 sm:block">
          <button
            type="button"
            className="fs-btn-ghost h-[28px] w-[28px] p-0"
            data-active={openMenu === 'help'}
            onClick={() => toggleMenu('help')}
            title="快速上手指南、快捷键与学术规范"
            aria-label="使用指南与关于"
          >
            <HelpCircle size={14} />
          </button>

          {openMenu === 'help' ? (
            <div className="studio-elevated absolute right-0 top-[36px] z-50 w-[336px] max-w-[92vw] origin-top-right animate-popover-in rounded-[10px] border p-3.5 shadow-popover">
              <div className="flex items-center justify-between border-b border-[#eceef2] pb-2 dark:border-white/[0.07]">
                <div className="flex items-center gap-1.5">
                  <FigScaleMark />
                  <span className="text-[12.5px] font-semibold text-[#14171f] dark:text-[#f2f4f8]">
                    图尺 FigScale v3 · 速览指南
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenMenu('none')}
                  className="fs-btn-ghost h-[22px] w-[22px] p-0"
                  aria-label="关闭指南"
                >
                  <X size={12} />
                </button>
              </div>

              <div className="mt-2.5 space-y-2.5 text-[11px] leading-relaxed text-[#4f5666] dark:text-[#a6afc2]">
                <div>
                  <div className="mb-1 text-[11px] font-semibold text-[#14171f] dark:text-[#eef1f6]">
                    60 秒核心体验路线
                  </div>
                  <ol className="list-decimal space-y-1 pl-4">
                    <li>默认 <strong>Nature 1+2</strong>：拖动橙色放大框 / ROI，微缩标尺与放大倍数实时联动。</li>
                    <li>点右侧 <strong>质检</strong>：一键将红绿荧光转 <strong>品红/青</strong>，拖动绿盲分屏对比帘核验。</li>
                    <li>切左侧 <strong>诚信排雷</strong>：自动揪出 <strong>90° 旋转误贴</strong> 与高光截断，切 <strong>HiLo</strong> 视图查看红蓝截断。</li>
                    <li>点右上 <strong>导出出版图</strong>：离线生成真实 DPI <strong>TIFF 6.0</strong>、矢量 PDF、分层 SVG 或 <strong>审稿自证 HTML</strong>。</li>
                  </ol>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-semibold text-[#14171f] dark:text-[#eef1f6]">
                    高频快捷键
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-[10.5px]">
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>选择 / 拖拽</span><strong>V</strong></div>
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>拉线校标尺</span><strong>R</strong></div>
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>框选放大</span><strong>Z</strong></div>
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>矢量标注</span><strong>A</strong></div>
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>撤销 / 重做</span><strong>Ctrl+Z/Y</strong></div>
                    <div className="fs-well flex justify-between rounded-[5px] px-2 py-1"><span>画布缩放</span><strong>Ctrl+滚轮</strong></div>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[#eceef2] pt-2 dark:border-white/[0.07]">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#15803d] dark:text-[#4ade80]">
                    <ShieldCheck size={12} />
                    纯本地计算 · 0 上传防泄密
                  </span>
                  <a
                    href="https://github.com/baijl9924/figscale"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1d5fe0] hover:underline dark:text-[#60a5fa]"
                  >
                    GitHub 源码
                    <ExternalLink size={11} />
                  </a>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* 主出版导出按钮 */}
        <div className="relative ml-0.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => toggleMenu('export')}
            className="fs-btn fs-btn-primary h-[32px] whitespace-nowrap rounded-[7px] px-2.5 font-semibold sm:px-3.5"
          >
            <Download size={13} />
            <span className="lg:hidden">导出</span>
            <span className="hidden lg:inline">导出出版图</span>
            <ChevronDown size={11} className="hidden opacity-70 lg:inline" />
          </button>

          {openMenu === 'export' ? (
            <div className="studio-elevated absolute right-0 top-[36px] z-50 w-[296px] origin-top-right animate-popover-in rounded-[10px] border p-3 shadow-popover">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#14161c] dark:text-[#f2f4f8]">
                  本地离线出版导出
                </span>
                <span className="rounded-[4px] bg-[#f1f2f5] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[#525763] dark:bg-white/[0.07] dark:text-[#9ea5b5]">
                  {pixelSize.width} × {pixelSize.height} px
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#646975] dark:text-[#8c93a3]">
                  物理输出 DPI
                </span>
                <div className="fs-seg">
                  {EXPORT_DPI_OPTIONS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      data-active={dpi === v}
                      onClick={() => setDpi(v)}
                      className="fs-seg-item h-[22px] px-2.5 text-[11px] tabular-nums"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <label className="mt-2.5 flex cursor-pointer items-center gap-2 rounded-[6px] bg-[#f1f2f5] px-2.5 py-1.5 text-[11px] text-[#3a3e49] dark:bg-white/[0.04] dark:text-[#b4bac8]">
                <input
                  type="checkbox"
                  checked={withProvenance}
                  onChange={(e) => setWithProvenance(e.target.checked)}
                  className="rounded accent-[#2563eb]"
                />
                <FileJson size={12} className="shrink-0 text-[#7c8290]" />
                <span>附带学术诚信溯源清单 (provenance.json)</span>
              </label>

              <div className="mt-3 space-y-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpenMenu('none')
                    onExport('tiff', dpi, withProvenance)
                  }}
                  className="fs-btn fs-btn-primary h-[34px] w-full justify-between px-3"
                >
                  <span>Baseline TIFF 6.0 (.tif)</span>
                  <span className="text-[10px] opacity-75">期刊标准 · 真实 DPI</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpenMenu('none')
                    onExport('pdf', dpi, withProvenance)
                  }}
                  className="fs-btn h-[32px] w-full justify-between px-3"
                >
                  <span>印刷级矢量 PDF (.pdf)</span>
                  <span className="text-[10px] text-[#7c8290]">矢量文字与标尺</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpenMenu('none')
                    onExport('svg', dpi, withProvenance)
                  }}
                  className="fs-btn h-[32px] w-full justify-between px-3"
                >
                  <span>可编辑分层 SVG (.svg)</span>
                  <span className="text-[10px] text-[#7c8290]">Illustrator / Inkscape</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpenMenu('none')
                    onExport('html', dpi, withProvenance)
                  }}
                  className="fs-btn h-[32px] w-full justify-between px-3"
                >
                  <span>交互审稿自证包 (.html)</span>
                  <span className="text-[10px] text-[#7c8290]">原图滑块 + SHA-256</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setOpenMenu('none')
                    onExport('png', dpi, withProvenance)
                  }}
                  className="fs-btn h-[30px] w-full justify-between px-3"
                >
                  <span>高分无损 PNG (.png)</span>
                  <span className="text-[10px] text-[#7c8290]">注入 pHYs 分辨率</span>
                </button>
              </div>

              {hasSelectedPanelFigure ? (
                <div className="mt-2.5 border-t border-[#eceef2] pt-2.5 dark:border-white/[0.07]">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setOpenMenu('none')
                      onExportSinglePanel(dpi)
                    }}
                    className="fs-btn h-[28px] w-full text-[11px]"
                  >
                    仅导出当前选中单面板 ({dpi} DPI PNG)
                  </button>
                </div>
              ) : null}

              <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#eceef2] pt-2.5 lg:hidden dark:border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none')
                    onSaveProject()
                  }}
                  className="fs-btn h-[28px] flex-1 text-[11px]"
                >
                  <Save size={12} />
                  保存工程
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none')
                    loadInputRef.current?.click()
                  }}
                  className="fs-btn h-[28px] flex-1 text-[11px]"
                >
                  <FolderOpen size={12} />
                  打开工程
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
}
