import { useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Link2,
  Lock,
  RotateCcw,
  RotateCw,
  Ruler,
  Scissors,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react'
import { LUT_LIST, SCIENTIFIC_LUTS } from '../lib/colormaps'
import { insetEffectiveDpi, panelEffectiveDpi, round1 } from '../lib/geometry'
import { detectInstrumentStrip } from '../lib/imageProcessing'
import { LABEL_FONT_OPTIONS, formatLabel } from '../lib/labels'
import {
  generateFigureLegend,
  generateMethodsDisclosure,
  type CheckSeverity,
  type QualityAction,
  type QualityReport,
} from '../lib/quality'
import {
  formatPhysicalLength,
  niceScaleLength,
  scaleBarLengthMM,
  suggestBarLength,
} from '../lib/scalebar'
import type {
  ChannelExtractMode,
  ComputedLayout,
  FigureAnnotation,
  FigureItem,
  InsetBox,
  IntegrityChecklist,
  LabelConfig,
  LayoutState,
  PanelAdjustments,
  PanelScaleBar,
  PanelSlot,
  PanelViewport,
  ScaleBarConfig,
  ScientificLutId,
} from '../types'
import {
  MAX_VIEWPORT_ZOOM,
  MIN_VIEWPORT_ZOOM,
  defaultViewport,
} from '../types'
import { HistogramControl } from './HistogramControl'
import {
  Field,
  MetricTile,
  NumberInput,
  Readout,
  SectionBlock,
  Segmented,
  Select,
  Stepper,
  Switch,
} from './ui'

interface RightPanelProps {
  width: number
  isDrawer?: boolean
  onCloseDrawer?: () => void
  sheetId: string
  sheetTitle: string
  dark: boolean
  layout: LayoutState
  computed: ComputedLayout
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  selectedPanel: PanelSlot | null
  selectedPanelIndex: number
  selectedFigure: FigureItem | null
  selectedInset: InsetBox | null
  selectedAnnotation: FigureAnnotation | null
  labelConfig: LabelConfig
  scaleBarConfig: ScaleBarConfig
  insets: InsetBox[]
  syncEnabled: boolean
  quality: QualityReport
  checklist: IntegrityChecklist
  onChecklistChange: (patch: Partial<IntegrityChecklist>) => void
  legendText: string
  onLegendChange: (text: string) => void
  methodsText: string
  onMethodsChange: (text: string) => void
  onStartCalibrate: () => void
  onAutoSnapScaleBar: (panelId: string) => void
  onStartInset: () => void
  onSplitChannels: (panelId: string) => void
  onLabelConfigChange: (patch: Partial<LabelConfig>) => void
  onScaleBarConfigChange: (patch: Partial<ScaleBarConfig>) => void
  onPanelScaleBarChange: (panelId: string, patch: Partial<PanelScaleBar>) => void
  onPanelAdjustmentsChange: (panelId: string, patch: Partial<PanelAdjustments>) => void
  onPanelChange: (panelId: string, patch: Partial<PanelSlot>) => void
  onViewportChange: (panelId: string, viewport: PanelViewport) => void
  onToggleSync: (enabled: boolean) => void
  onTogglePanelSync: (panelId: string) => void
  onClearPanel: (panelId: string) => void
  onRemovePanel: (panelId: string) => void
  onInsetChange: (id: string, patch: Partial<InsetBox>) => void
  onRemoveInset: (id: string) => void
  onAnnotationChange: (id: string, patch: Partial<FigureAnnotation>) => void
  onRemoveAnnotation: (id: string) => void
  onQualityAction: (action: QualityAction) => void
}

function severityIcon(severity: CheckSeverity) {
  if (severity === 'ok')
    return <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
  if (severity === 'warn')
    return <AlertTriangle size={13} className="mt-0.5 shrink-0 text-[#b45309] dark:text-[#fbbf24]" />
  return <XCircle size={13} className="mt-0.5 shrink-0 text-[#dc2626] dark:text-[#f87171]" />
}

const SHORT_LUT_NAME: Record<ScientificLutId, string> = {
  none: '原色',
  'magenta-cyan': '品红青',
  grays: '灰度',
  batlow: 'Batlow',
  viridis: 'Viridis',
  cividis: 'Cividis',
  inferno: 'Inferno',
}

export function RightPanel({
  width,
  isDrawer = false,
  onCloseDrawer,
  sheetTitle,
  dark,
  layout,
  computed,
  panels,
  figureMap,
  selectedPanel,
  selectedPanelIndex,
  selectedFigure,
  selectedInset,
  selectedAnnotation,
  labelConfig,
  scaleBarConfig,
  insets,
  syncEnabled,
  quality,
  checklist,
  onChecklistChange,
  legendText,
  onLegendChange,
  methodsText,
  onMethodsChange,
  onStartCalibrate,
  onAutoSnapScaleBar,
  onStartInset,
  onSplitChannels,
  onLabelConfigChange,
  onScaleBarConfigChange,
  onPanelScaleBarChange,
  onPanelAdjustmentsChange,
  onPanelChange,
  onViewportChange,
  onToggleSync,
  onTogglePanelSync,
  onClearPanel,
  onRemovePanel,
  onInsetChange,
  onRemoveInset,
  onAnnotationChange,
  onRemoveAnnotation,
  onQualityAction,
}: RightPanelProps) {
  const [tab, setTab] = useState<'inspect' | 'style' | 'quality'>('inspect')
  const [docMode, setDocMode] = useState<'legend' | 'methods'>('legend')
  const [copied, setCopied] = useState(false)

  const issueCount = quality.errorCount + quality.warnCount

  const selectedRect = selectedPanelIndex >= 0 ? computed.rects[selectedPanelIndex] : undefined
  const selectedDpi =
    selectedPanel && selectedFigure && selectedRect
      ? Math.round(panelEffectiveDpi(selectedPanel, selectedFigure, selectedRect).dpi)
      : null

  const barMM =
    selectedPanel && selectedFigure && selectedRect && selectedFigure.umPerPx
      ? scaleBarLengthMM(
          selectedPanel.scaleBar,
          selectedFigure,
          selectedRect,
          selectedPanel.fit,
          selectedPanel.viewport,
          selectedPanel.adjustments,
        )
      : 0

  const detectedStrip = selectedFigure
    ? (selectedFigure.detectedStripPx ?? detectInstrumentStrip(selectedFigure.canvas))
    : 0

  const insetSrcPanel = selectedInset
    ? (panels.find((p) => p.id === selectedInset.sourcePanelId) ?? null)
    : null
  const insetSrcFig = insetSrcPanel?.figureId ? (figureMap.get(insetSrcPanel.figureId) ?? null) : null
  const insetDpi =
    selectedInset && insetSrcFig
      ? Math.round(insetEffectiveDpi(selectedInset, insetSrcFig, insetSrcPanel?.adjustments))
      : null

  const activeDocText = docMode === 'legend' ? legendText : methodsText

  const handleCopyDoc = async () => {
    if (!activeDocText.trim()) return
    await navigator.clipboard.writeText(activeDocText)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const handleGenerateDoc = (lang: 'en' | 'zh') => {
    if (docMode === 'legend') {
      onLegendChange(
        generateFigureLegend({
          lang,
          sheetTitle,
          panels,
          figureMap,
          computed,
          labelConfig,
          scaleBarConfig,
          insets,
        }),
      )
    } else {
      onMethodsChange(
        generateMethodsDisclosure({
          lang,
          layout,
          panels,
          figureMap,
          quality,
          checklist,
        }),
      )
    }
  }

  const checklistItems: Array<{
    key: keyof IntegrityChecklist
    label: string
    sub: string
  }> = [
    {
      key: 'cvdChecked',
      label: '已完成色盲与黑白灰度可读性核验',
      sub: '请分别切至顶栏色盲模拟与黑白灰度视图复核后手动勾选，系统不会自动代勾',
    },
    {
      key: 'rawArchived',
      label: '已本地归档未裁切原图与元数据',
      sub: '仅勾选后 Methods 与 provenance 才会声明原图已归档',
    },
    {
      key: 'ethicsVerified',
      label: '已人工复核面板来源、标尺与对照一致性',
      sub: '自动检测不替代作者最终学术诚信把关',
    },
  ]

  const allAuthorConfirmed =
    checklist.cvdChecked && checklist.rawArchived && checklist.ethicsVerified
  const automatedClean = quality.errorCount === 0 && quality.warnCount === 0

  const renderChecklistBox = () => (
    <div className="fs-well space-y-2 rounded-[8px] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#181b24] dark:text-[#eef1f6]">
          作者人工核验确认清单
        </span>
        <span
          className={`rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-semibold ${
            !automatedClean
              ? 'bg-[#dc2626]/15 text-[#dc2626] dark:text-[#fca5a5]'
              : allAuthorConfirmed
                ? 'bg-[#15803d]/15 text-[#15803d] dark:text-[#4ade80]'
                : 'bg-[#d97706]/15 text-[#b45309] dark:text-[#fbbf24]'
          }`}
        >
          {!automatedClean ? '存在自动预警' : allAuthorConfirmed ? '已核验就绪' : '待作者勾选'}
        </span>
      </div>
      <div className="space-y-1.5">
        {checklistItems.map((item) => (
          <label
            key={item.key}
            className="flex cursor-pointer items-start gap-2 rounded-[6px] px-1.5 py-1 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.04]"
          >
            <input
              type="checkbox"
              checked={checklist[item.key]}
              onChange={(e) => onChecklistChange({ [item.key]: e.target.checked })}
              className="mt-0.5 shrink-0 rounded accent-[#2563eb]"
            />
            <span className="min-w-0">
              <span className="block text-[11px] font-medium leading-snug text-[#181b24] dark:text-[#e6eaf2]">
                {item.label}
              </span>
              <span className="block text-[10px] leading-snug text-[#70788a] dark:text-[#848da1]">
                {item.sub}
              </span>
            </span>
          </label>
        ))}
      </div>
    </div>
  )

  const selectedLutDef = selectedPanel ? SCIENTIFIC_LUTS[selectedPanel.adjustments.lut] : null
  const isSelectedExempt =
    selectedPanel && selectedFigure
      ? selectedPanel.scaleBarExempt !== undefined
        ? selectedPanel.scaleBarExempt
        : Boolean(selectedFigure.nonMicroscopy)
      : false

  return (
    <aside
      className={`studio-surface flex shrink-0 flex-col border-l ${
        isDrawer ? 'fixed bottom-0 right-0 top-[48px] z-40 max-w-[90vw] shadow-popover' : ''
      }`}
      style={{ width }}
    >
      {/* 顶部分段胶囊切换（告别旧版生硬下划线标签） */}
      <div className="flex items-center gap-1.5 border-b border-[#eceef2] p-2.5 dark:border-white/[0.06]">
        <div className="fs-seg flex-1">
          <button
            type="button"
            data-active={tab === 'inspect'}
            onClick={() => setTab('inspect')}
            className="fs-seg-item flex-1"
          >
            选中对象
          </button>
          <button
            type="button"
            data-active={tab === 'style'}
            onClick={() => setTab('style')}
            className="fs-seg-item flex-1"
          >
            标号与图注
          </button>
          <button
            type="button"
            data-active={tab === 'quality'}
            onClick={() => setTab('quality')}
            className="fs-seg-item flex-1 gap-1.5"
          >
            <span>质检</span>
            {issueCount > 0 ? (
              <span
                className={`rounded-[4px] px-1.5 py-[0.5px] text-[10px] font-semibold tabular-nums text-white ${
                  quality.errorCount > 0 ? 'bg-[#dc2626]' : 'bg-[#d97706]'
                }`}
              >
                {issueCount}
              </span>
            ) : (
              <CheckCircle2 size={11} className="text-[#15803d] dark:text-[#4ade80]" />
            )}
          </button>
        </div>
        {isDrawer && onCloseDrawer ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="关闭右侧栏"
            className="fs-btn-ghost h-[28px] w-[28px] shrink-0 p-0"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'inspect' ? (
          selectedAnnotation ? (
            <SectionBlock
              title={`矢量标注 · ${selectedAnnotation.kind === 'arrow' ? '箭头' : selectedAnnotation.kind === 'rect' ? '高亮框' : '文字'}`}
              action={
                <button
                  type="button"
                  className="fs-btn h-[24px] px-2 text-[#dc2626] dark:text-[#f87171]"
                  onClick={() => onRemoveAnnotation(selectedAnnotation.id)}
                >
                  <Trash2 size={11} />
                  删除
                </button>
              }
            >
              {selectedAnnotation.kind === 'text' ? (
                <>
                  <Field label="标注内容">
                    <input
                      type="text"
                      className="fs-input text-left"
                      value={selectedAnnotation.text ?? ''}
                      placeholder="如 *** / p < 0.001 / GB"
                      onChange={(e) =>
                        onAnnotationChange(selectedAnnotation.id, { text: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="字号 / 粗体">
                    <NumberInput
                      value={selectedAnnotation.fontPt ?? 8}
                      min={5}
                      max={28}
                      step={0.5}
                      suffix="pt"
                      className="w-[78px]"
                      onChange={(v) => onAnnotationChange(selectedAnnotation.id, { fontPt: v })}
                    />
                    <button
                      type="button"
                      data-active={Boolean(selectedAnnotation.bold)}
                      className="fs-btn h-[30px] px-3 text-[11.5px] font-bold"
                      onClick={() =>
                        onAnnotationChange(selectedAnnotation.id, { bold: !selectedAnnotation.bold })
                      }
                    >
                      B
                    </button>
                  </Field>
                </>
              ) : (
                <Field label="线宽">
                  <NumberInput
                    value={selectedAnnotation.strokeMM}
                    min={0.15}
                    max={2}
                    step={0.05}
                    suffix="mm"
                    onChange={(v) => onAnnotationChange(selectedAnnotation.id, { strokeMM: v })}
                  />
                </Field>
              )}
              <Field label="颜色">
                <div className="flex items-center gap-1.5">
                  {['#f59e0b', '#ffffff', '#ef4444', '#06b6d4', '#111111'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onAnnotationChange(selectedAnnotation.id, { color: c })}
                      className={`h-[20px] w-[20px] rounded-[5px] ring-1 ring-inset ${
                        selectedAnnotation.color.toLowerCase() === c
                          ? 'ring-2 ring-[#2563eb] ring-offset-1 dark:ring-[#3b82f6] dark:ring-offset-[#131519]'
                          : 'ring-black/15 dark:ring-white/20'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </Field>
              <Field label="反色描边">
                <Segmented
                  value={selectedAnnotation.outline ? 'on' : 'off'}
                  onChange={(v) => onAnnotationChange(selectedAnnotation.id, { outline: v === 'on' })}
                  options={[
                    { value: 'on', label: '开启' },
                    { value: 'off', label: '关闭' },
                  ]}
                />
              </Field>
            </SectionBlock>
          ) : selectedInset ? (
            <SectionBlock
              title={`局部放大框 · 源面板 ${insetSrcPanel ? formatLabel(insetSrcPanel.label, labelConfig.style) : ''}`}
              action={
                <button
                  type="button"
                  className="fs-btn h-[24px] px-2 text-[#dc2626] dark:text-[#f87171]"
                  onClick={() => onRemoveInset(selectedInset.id)}
                >
                  <Trash2 size={11} />
                  删除
                </button>
              }
            >
              {insetDpi !== null ? (
                <div className="mb-1 grid grid-cols-2 gap-2">
                  <MetricTile
                    label="放大框有效 DPI"
                    value={`${insetDpi} dpi`}
                    tone={insetDpi >= 300 ? 'ok' : insetDpi >= 200 ? 'warn' : 'error'}
                  />
                  <MetricTile label="框宽" value={`${round1(selectedInset.wMM)} mm`} />
                </div>
              ) : null}
              <Field label="放大框宽">
                <NumberInput
                  value={round1(selectedInset.wMM)}
                  min={10}
                  max={120}
                  step={1}
                  suffix="mm"
                  onChange={(v) => onInsetChange(selectedInset.id, { wMM: v })}
                />
              </Field>
              <Field label="框线粗细">
                <NumberInput
                  value={selectedInset.borderMM}
                  min={0.15}
                  max={1.5}
                  step={0.05}
                  suffix="mm"
                  onChange={(v) => onInsetChange(selectedInset.id, { borderMM: v })}
                />
              </Field>
              <Field label="边框颜色">
                <div className="flex items-center gap-1.5">
                  {['#f59e0b', '#06b6d4', '#ef4444', '#ffffff', '#111111'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onInsetChange(selectedInset.id, { color: c })}
                      className={`h-[20px] w-[20px] rounded-[5px] ring-1 ring-inset ${
                        selectedInset.color.toLowerCase() === c
                          ? 'ring-2 ring-[#2563eb] ring-offset-1 dark:ring-[#3b82f6] dark:ring-offset-[#131519]'
                          : 'ring-black/15 dark:ring-white/20'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </Field>
              <Field label="指向连线">
                <Segmented
                  value={selectedInset.connect ? 'on' : 'off'}
                  onChange={(v) => onInsetChange(selectedInset.id, { connect: v === 'on' })}
                  options={[
                    { value: 'on', label: '显示' },
                    { value: 'off', label: '隐藏' },
                  ]}
                />
              </Field>
              <Field label="微缩标尺">
                <Segmented
                  value={selectedInset.showScaleBar ? 'on' : 'off'}
                  onChange={(v) => onInsetChange(selectedInset.id, { showScaleBar: v === 'on' })}
                  options={[
                    { value: 'on', label: '自动换算' },
                    { value: 'off', label: '隐藏' },
                  ]}
                />
              </Field>
            </SectionBlock>
          ) : selectedPanel ? (
            <>
              {/* 面板头 + 双列遥测摘要卡片 */}
              <div className="border-b border-[#eceef2] px-3.5 py-3 dark:border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid h-5 min-w-[22px] shrink-0 place-items-center rounded-[5px] bg-[#14161c] px-1.5 text-[11px] font-semibold text-white dark:bg-white/[0.12] dark:text-white">
                      {formatLabel(selectedPanel.label, labelConfig.style)}
                    </span>
                    <span className="truncate text-[12px] font-semibold text-[#14161c] dark:text-[#f2f4f8]">
                      {selectedFigure ? selectedFigure.name : '空白面板槽位'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {selectedFigure ? (
                      <button
                        type="button"
                        className="fs-btn h-[24px] px-2 text-[10.5px]"
                        onClick={() => onClearPanel(selectedPanel.id)}
                      >
                        清空
                      </button>
                    ) : null}
                    {panels.length > 1 ? (
                      <button
                        type="button"
                        className="fs-btn h-[24px] w-[24px] p-0 text-[#dc2626] dark:text-[#f87171]"
                        title="移除此面板槽位"
                        onClick={() => onRemovePanel(selectedPanel.id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    ) : null}
                  </div>
                </div>

                {selectedFigure ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <MetricTile
                      label="真实有效 DPI"
                      value={selectedDpi !== null ? `${selectedDpi} dpi` : '—'}
                      tone={
                        selectedDpi === null
                          ? 'default'
                          : selectedDpi >= 300
                            ? 'ok'
                            : selectedDpi >= 200
                              ? 'warn'
                              : 'error'
                      }
                    />
                    <MetricTile
                      label="像素物理比例"
                      value={
                        selectedFigure.umPerPx
                          ? selectedFigure.umPerPx * 1000 >= 1
                            ? `${(selectedFigure.umPerPx * 1000).toFixed(1)} nm/px`
                            : `${(selectedFigure.umPerPx * 1000).toFixed(3)} nm/px`
                          : isSelectedExempt
                            ? '免物理标尺'
                            : '未校准'
                      }
                      tone={selectedFigure.umPerPx || isSelectedExempt ? 'default' : 'warn'}
                    />
                  </div>
                ) : null}
              </div>

              {/* 可折叠分组 1：版位与视口 */}
              <SectionBlock title="版位与无损视口" collapsible defaultOpen>
                <Field label="角标短签">
                  <input
                    type="text"
                    className="fs-input text-left"
                    placeholder="如 Control / Nuclei"
                    value={selectedPanel.headerTag ?? ''}
                    onChange={(e) =>
                      onPanelChange(selectedPanel.id, { headerTag: e.target.value })
                    }
                  />
                </Field>
                <Field label="跨列 × 跨行">
                  <Stepper
                    value={selectedPanel.colSpan}
                    min={1}
                    max={layout.grid.cols}
                    onChange={(v) => onPanelChange(selectedPanel.id, { colSpan: v })}
                  />
                  <span className="text-[10px] text-[#808694]">×</span>
                  <Stepper
                    value={selectedPanel.rowSpan}
                    min={1}
                    max={4}
                    onChange={(v) => onPanelChange(selectedPanel.id, { rowSpan: v })}
                  />
                </Field>
                <Field label="填充适配">
                  <Segmented
                    value={selectedPanel.fit}
                    onChange={(v) => onPanelChange(selectedPanel.id, { fit: v })}
                    options={[
                      { value: 'cover', label: '裁切填满' },
                      { value: 'contain', label: '完整留白' },
                    ]}
                  />
                </Field>

                {selectedFigure ? (
                  <div className="space-y-2 pt-1">
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <span className="fs-label">视口缩放</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold tabular-nums text-[#14161c] dark:text-[#eef0f4]">
                            {Math.round(selectedPanel.viewport.zoom * 100)}%
                          </span>
                          {selectedPanel.viewport.zoom > 1.01 ? (
                            <button
                              type="button"
                              className="text-[10.5px] font-medium text-[#1d5fe0] hover:underline dark:text-[#60a5fa]"
                              onClick={() => onViewportChange(selectedPanel.id, defaultViewport())}
                            >
                              复位
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <input
                        type="range"
                        className="fs-slider"
                        min={MIN_VIEWPORT_ZOOM}
                        max={MAX_VIEWPORT_ZOOM}
                        step={0.05}
                        value={selectedPanel.viewport.zoom}
                        onChange={(e) =>
                          onViewportChange(selectedPanel.id, {
                            ...selectedPanel.viewport,
                            zoom: Number(e.target.value),
                          })
                        }
                      />
                    </div>

                    <div className="fs-btn-group">
                      <button
                        type="button"
                        className={`flex-1 ${
                          syncEnabled && selectedPanel.syncSelected
                            ? '!bg-[#1d5fe0]/18 !text-[#60a5fa]'
                            : ''
                        }`}
                        onClick={() => {
                          if (!syncEnabled) onToggleSync(true)
                          onTogglePanelSync(selectedPanel.id)
                        }}
                      >
                        <Link2 size={12} />
                        同步 ROI
                      </button>
                      <button
                        type="button"
                        className="flex-1"
                        onClick={onStartInset}
                      >
                        + 局部放大 (Z)
                      </button>
                    </div>

                    <button
                      type="button"
                      className="fs-btn h-[30px] w-full text-[11.5px]"
                      title="按 PLOS Biology 2021 规范自动生成：单通道灰度 Ch1 | Ch2 | 品红青 Merge（同步 ROI）"
                      onClick={() => onSplitChannels(selectedPanel.id)}
                    >
                      <Layers size={13} className="text-[#60a5fa]" />
                      一键拆荧光单通道组图
                    </button>
                  </div>
                ) : null}
              </SectionBlock>

              {selectedFigure ? (
                <>
                  {/* 可折叠分组 2：物理标尺 */}
                  <SectionBlock
                    title="物理标尺"
                    collapsible
                    defaultOpen
                    action={
                      <div className="fs-btn-group !w-auto">
                        <button
                          type="button"
                          className="!h-[24px] !px-2 text-[11px]"
                          title="自动视觉检测并吸附原图底部自带白色标尺"
                          onClick={() => onAutoSnapScaleBar(selectedPanel.id)}
                        >
                          <Zap size={11} className="text-[#f59e0b]" />
                          吸附
                        </button>
                        <button
                          type="button"
                          className="!h-[24px] !px-2 text-[11px]"
                          onClick={onStartCalibrate}
                        >
                          <Ruler size={11} />
                          拉线
                        </button>
                      </div>
                    }
                  >
                    <Field label="显示物理标尺">
                      <Switch
                        checked={selectedPanel.scaleBar.enabled}
                        onChange={(enabled) => onPanelScaleBarChange(selectedPanel.id, { enabled })}
                        ariaLabel="显示物理标尺"
                      />
                    </Field>
                    {!selectedFigure.umPerPx ? (
                      <Field label="非显微图免标尺">
                        <Switch
                          checked={isSelectedExempt}
                          onChange={(exempt) => {
                            onPanelChange(selectedPanel.id, { scaleBarExempt: exempt })
                            if (exempt) onPanelScaleBarChange(selectedPanel.id, { enabled: false })
                          }}
                          ariaLabel="非显微图免物理标尺"
                        />
                      </Field>
                    ) : null}
                    <Field label="标尺长度">
                      {selectedPanel.scaleBar.lengthUM < 1 ? (
                        <NumberInput
                          value={round1(selectedPanel.scaleBar.lengthUM * 1000)}
                          min={0.1}
                          max={999}
                          step={1}
                          suffix="nm"
                          onChange={(v) =>
                            onPanelScaleBarChange(selectedPanel.id, { lengthUM: v / 1000 })
                          }
                        />
                      ) : (
                        <NumberInput
                          value={selectedPanel.scaleBar.lengthUM}
                          min={0.001}
                          max={100000}
                          step={0.5}
                          suffix="µm"
                          onChange={(v) => onPanelScaleBarChange(selectedPanel.id, { lengthUM: v })}
                        />
                      )}
                    </Field>
                    <div className="fs-btn-group">
                      <button
                        type="button"
                        className="flex-1 font-mono text-[11px]"
                        onClick={() =>
                          onPanelScaleBarChange(selectedPanel.id, {
                            lengthUM: suggestBarLength(selectedFigure),
                          })
                        }
                      >
                        推荐 {formatPhysicalLength(suggestBarLength(selectedFigure))}
                      </button>
                      <button
                        type="button"
                        className="px-3 font-mono text-[11px]"
                        onClick={() =>
                          onPanelScaleBarChange(selectedPanel.id, {
                            lengthUM: niceScaleLength(selectedPanel.scaleBar.lengthUM / 2),
                          })
                        }
                      >
                        ÷2
                      </button>
                      <button
                        type="button"
                        className="px-3 font-mono text-[11px]"
                        onClick={() =>
                          onPanelScaleBarChange(selectedPanel.id, {
                            lengthUM: niceScaleLength(selectedPanel.scaleBar.lengthUM * 2),
                          })
                        }
                      >
                        ×2
                      </button>
                    </div>
                    <Readout
                      label="纸面实际印刷长"
                      value={barMM > 0 ? `${round1(barMM)} mm` : '—'}
                    />
                  </SectionBlock>

                  {/* 可折叠分组 3：QUAREP-LiMi 直方图 + 科学色表色板 */}
                  <SectionBlock
                    title="直方图与科学色表"
                    collapsible
                    defaultOpen
                    action={
                      <button
                        type="button"
                        className="text-[10.5px] font-medium text-[#7c8290] transition-colors hover:text-[#14161c] dark:hover:text-white"
                        title="复位 Min/Max、Gamma、反色与科学色表（保留黑条裁切与旋转）"
                        onClick={() =>
                          onPanelAdjustmentsChange(selectedPanel.id, {
                            minVal: 0,
                            maxVal: 255,
                            gamma: 1,
                            invert: false,
                            lut: 'none',
                            showColorbar: false,
                          })
                        }
                      >
                        重置
                      </button>
                    }
                  >
                    <HistogramControl
                      figure={selectedFigure}
                      adjustments={selectedPanel.adjustments}
                      dark={dark}
                      onChange={(patch) => onPanelAdjustmentsChange(selectedPanel.id, patch)}
                    />

                    {/* 对照组公平锁（精工拨动开关） */}
                    <div className="fs-well flex items-center justify-between gap-2 rounded-[8px] px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Lock
                          size={13}
                          className={
                            selectedPanel.adjustments.lutLocked
                              ? 'shrink-0 text-[#22c55e]'
                              : 'shrink-0 text-[#7c8496]'
                          }
                        />
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-semibold text-[#181b24] dark:text-[#eef1f6]">
                            对照组公平锁
                          </div>
                          <div className="truncate text-[10.5px] text-[#70788a] dark:text-[#848da1]">
                            同锁面板共享 Min/Max/LUT
                          </div>
                        </div>
                      </div>
                      <Switch
                        checked={selectedPanel.adjustments.lutLocked}
                        accent="emerald"
                        ariaLabel="开启对照组公平锁"
                        onChange={(lutLocked) =>
                          onPanelAdjustmentsChange(selectedPanel.id, { lutLocked })
                        }
                      />
                    </div>

                    {/* 单通道提取 */}
                    <Field label="通道提取">
                      <Segmented<ChannelExtractMode>
                        value={selectedPanel.adjustments.channelMode}
                        onChange={(v) =>
                          onPanelAdjustmentsChange(selectedPanel.id, { channelMode: v })
                        }
                        options={[
                          { value: 'rgb', label: 'RGB' },
                          { value: 'red', label: 'R' },
                          { value: 'green', label: 'G' },
                          { value: 'blue', label: 'B' },
                        ]}
                      />
                    </Field>

                    {/* 光学滤镜盒风格 Crameri 科学色表色板 */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="fs-label">科学色表 LUT</span>
                        {selectedLutDef?.table ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[#70788a] dark:text-[#8c95a8]">
                              色标条
                            </span>
                            <Switch
                              checked={selectedPanel.adjustments.showColorbar}
                              ariaLabel="显示色标条"
                              onChange={(showColorbar) =>
                                onPanelAdjustmentsChange(selectedPanel.id, { showColorbar })
                              }
                            />
                          </div>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        {LUT_LIST.map((lut) => {
                          const active = selectedPanel.adjustments.lut === lut.id
                          return (
                            <button
                              key={lut.id}
                              type="button"
                              title={lut.label}
                              onClick={() =>
                                onPanelAdjustmentsChange(selectedPanel.id, {
                                  lut: lut.id,
                                  showColorbar: lut.table
                                    ? selectedPanel.adjustments.showColorbar
                                    : false,
                                })
                              }
                              className={`overflow-hidden rounded-[7px] text-center transition-colors ${
                                active
                                  ? 'bg-[#262d3d] text-white ring-1 ring-[#3b82f6] shadow-[0_2px_6px_rgba(0,0,0,0.45)]'
                                  : 'fs-btn h-auto flex-col items-stretch gap-0 !p-0'
                              }`}
                            >
                              <span
                                className="block h-[9px] w-full"
                                style={{
                                  background:
                                    lut.id === 'none'
                                      ? 'linear-gradient(90deg, #ef4444, #22c55e, #3b82f6)'
                                      : lut.cssGradient,
                                }}
                              />
                              <span className="block truncate px-1 py-1 text-[10.5px] font-medium leading-none">
                                {SHORT_LUT_NAME[lut.id]}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Gamma 精密微调 */}
                    <div className="pt-1">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="fs-label">Gamma（非线性需披露）</span>
                        <span
                          className={`font-mono text-[11.5px] font-semibold tabular-nums ${
                            Math.abs(selectedPanel.adjustments.gamma - 1) > 0.01
                              ? 'text-[#d97706] dark:text-[#fbbf24]'
                              : 'text-[#14171f] dark:text-[#eef1f6]'
                          }`}
                        >
                          {selectedPanel.adjustments.gamma.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        className="fs-slider"
                        min={0.4}
                        max={2.2}
                        step={0.05}
                        value={selectedPanel.adjustments.gamma}
                        onChange={(e) =>
                          onPanelAdjustmentsChange(selectedPanel.id, {
                            gamma: Number(e.target.value),
                          })
                        }
                      />
                    </div>

                    {/* 底部仪器黑条裁切 */}
                    {detectedStrip >= 24 || selectedPanel.adjustments.cropBottomPx > 0 ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="fs-label">仪器黑条裁切</span>
                        <div className="flex items-center gap-1.5">
                          <NumberInput
                            value={selectedPanel.adjustments.cropBottomPx}
                            min={0}
                            max={Math.floor(selectedFigure.height * 0.35)}
                            step={2}
                            suffix="px"
                            className="w-[82px]"
                            onChange={(v) =>
                              onPanelAdjustmentsChange(selectedPanel.id, {
                                cropBottomPx: Math.round(v),
                              })
                            }
                          />
                          {detectedStrip >= 24 && selectedPanel.adjustments.cropBottomPx === 0 ? (
                            <button
                              type="button"
                              className="fs-btn h-[30px] px-2 font-mono text-[11px]"
                              onClick={() =>
                                onPanelAdjustmentsChange(selectedPanel.id, {
                                  cropBottomPx: detectedStrip,
                                })
                              }
                            >
                              <Scissors size={11} />
                              -{detectedStrip}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {/* 旋转与反色（一体化分割排） */}
                    <Field label="旋转与反色">
                      <div className="fs-btn-group !w-auto">
                        <button
                          type="button"
                          title="逆时针旋转 90°"
                          onClick={() =>
                            onPanelAdjustmentsChange(selectedPanel.id, {
                              rotation: (((selectedPanel.adjustments.rotation + 270) % 360) as
                                | 0
                                | 90
                                | 180
                                | 270),
                            })
                          }
                        >
                          <RotateCcw size={12} />
                        </button>
                        <button
                          type="button"
                          title="顺时针旋转 90°"
                          onClick={() =>
                            onPanelAdjustmentsChange(selectedPanel.id, {
                              rotation: (((selectedPanel.adjustments.rotation + 90) % 360) as
                                | 0
                                | 90
                                | 180
                                | 270),
                            })
                          }
                        >
                          <RotateCw size={12} />
                        </button>
                        <button
                          type="button"
                          className={
                            selectedPanel.adjustments.invert
                              ? '!bg-[#1d5fe0]/20 !text-[#60a5fa]'
                              : ''
                          }
                          onClick={() =>
                            onPanelAdjustmentsChange(selectedPanel.id, {
                              invert: !selectedPanel.adjustments.invert,
                            })
                          }
                        >
                          反色
                        </button>
                      </div>
                    </Field>
                  </SectionBlock>
                </>
              ) : null}
            </>
          ) : (
            <div className="p-6 text-center text-[11.5px] leading-relaxed text-[#7c8290]">
              点击画布中的任意面板、放大框或矢量标注，即可在此精确调节物理标尺、直方图与色表。
            </div>
          )
        ) : tab === 'style' ? (
          <>
            <SectionBlock
              title="面板标号样式"
              action={
                <Switch
                  checked={labelConfig.enabled}
                  onChange={(enabled) => onLabelConfigChange({ enabled })}
                  ariaLabel="显示面板标号"
                />
              }
            >
              <Field label="编号格式">
                <Segmented
                  value={labelConfig.style}
                  onChange={(v) => onLabelConfigChange({ style: v })}
                  options={[
                    { value: 'lower', label: 'a' },
                    { value: 'upper', label: 'A' },
                    { value: 'paren', label: '(a)' },
                    { value: 'upper-paren', label: '(A)' },
                  ]}
                />
              </Field>
              <Field label="标号位置">
                <Segmented
                  value={labelConfig.anchor}
                  onChange={(v) => onLabelConfigChange({ anchor: v })}
                  options={[
                    { value: 'inside-tl', label: '内左上' },
                    { value: 'outside', label: '外左上' },
                    { value: 'inside-bl', label: '内左下' },
                  ]}
                />
              </Field>
              <Field label="字体">
                <Select
                  value={labelConfig.font}
                  onChange={(v) => onLabelConfigChange({ font: v })}
                  className="w-[144px]"
                  options={LABEL_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                />
              </Field>
              <Field label="字号 / 粗体">
                <NumberInput
                  value={labelConfig.sizePt}
                  min={5}
                  max={24}
                  step={0.5}
                  suffix="pt"
                  className="w-[78px]"
                  onChange={(v) => onLabelConfigChange({ sizePt: v })}
                />
                <button
                  type="button"
                  data-active={labelConfig.bold}
                  className="fs-btn h-[30px] px-3 text-[11.5px] font-bold"
                  onClick={() => onLabelConfigChange({ bold: !labelConfig.bold })}
                >
                  B
                </button>
              </Field>
              <Field label="底衬">
                <Segmented
                  value={labelConfig.backdrop}
                  onChange={(v) => onLabelConfigChange({ backdrop: v })}
                  options={[
                    { value: 'white', label: '白底' },
                    { value: 'black', label: '黑底' },
                    { value: 'none', label: '透明' },
                  ]}
                />
              </Field>
              <Field label="文字色">
                <div className="flex items-center gap-1.5">
                  {['#111111', '#ffffff', '#1d4ed8'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onLabelConfigChange({ color: c })}
                      className={`h-[20px] w-[20px] rounded-[5px] ring-1 ring-inset ${
                        labelConfig.color.toLowerCase() === c
                          ? 'ring-2 ring-[#2563eb] ring-offset-1 dark:ring-[#3b82f6] dark:ring-offset-[#131519]'
                          : 'ring-black/15 dark:ring-white/20'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </Field>
            </SectionBlock>

            <SectionBlock
              title="全局标尺外观"
              action={
                <Switch
                  checked={scaleBarConfig.enabled}
                  onChange={(enabled) => onScaleBarConfigChange({ enabled })}
                  ariaLabel="显示全局标尺"
                />
              }
            >
              <Field label="角位">
                <Segmented
                  value={scaleBarConfig.position}
                  onChange={(v) => onScaleBarConfigChange({ position: v })}
                  options={[
                    { value: 'tl', label: '左上' },
                    { value: 'tr', label: '右上' },
                    { value: 'bl', label: '左下' },
                    { value: 'br', label: '右下' },
                  ]}
                />
              </Field>
              <Field label="字体">
                <Select
                  value={scaleBarConfig.font}
                  onChange={(v) => onScaleBarConfigChange({ font: v })}
                  className="w-[144px]"
                  options={LABEL_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                />
              </Field>
              <Field label="线宽 / 描边">
                <NumberInput
                  value={scaleBarConfig.thicknessMM}
                  min={0.15}
                  max={1.5}
                  step={0.05}
                  suffix="mm"
                  className="w-[78px]"
                  onChange={(v) => onScaleBarConfigChange({ thicknessMM: v })}
                />
                <button
                  type="button"
                  data-active={scaleBarConfig.outline}
                  className="fs-btn h-[30px] px-2.5 text-[11.5px]"
                  onClick={() => onScaleBarConfigChange({ outline: !scaleBarConfig.outline })}
                >
                  描边
                </button>
              </Field>
              <Field label="字号 / 数值">
                <NumberInput
                  value={scaleBarConfig.fontPt}
                  min={5}
                  max={16}
                  step={0.5}
                  suffix="pt"
                  className="w-[78px]"
                  onChange={(v) => onScaleBarConfigChange({ fontPt: v })}
                />
                <button
                  type="button"
                  data-active={scaleBarConfig.showLabel}
                  className="fs-btn h-[30px] px-2.5 text-[11.5px]"
                  onClick={() => onScaleBarConfigChange({ showLabel: !scaleBarConfig.showLabel })}
                >
                  文字
                </button>
              </Field>
              <Field label="颜色">
                <div className="flex items-center gap-1.5">
                  {['#ffffff', '#111111', '#f59e0b', '#06b6d4'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onScaleBarConfigChange({ color: c })}
                      className={`h-[20px] w-[20px] rounded-[5px] ring-1 ring-inset ${
                        scaleBarConfig.color.toLowerCase() === c
                          ? 'ring-2 ring-[#2563eb] ring-offset-1 dark:ring-[#3b82f6] dark:ring-offset-[#131519]'
                          : 'ring-black/15 dark:ring-white/20'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </Field>
            </SectionBlock>

            <SectionBlock
              title="论文文稿自动生成"
              action={
                <Segmented
                  value={docMode}
                  onChange={setDocMode}
                  options={[
                    { value: 'legend', label: '图注' },
                    { value: 'methods', label: 'Methods 披露' },
                  ]}
                />
              }
            >
              {docMode === 'methods' ? renderChecklistBox() : null}
              <div className="fs-btn-group">
                <button
                  type="button"
                  className="flex-1 text-[11px]"
                  onClick={() => handleGenerateDoc('en')}
                >
                  {`生成英文 (${docMode === 'legend' ? 'Legend' : 'Methods'})`}
                </button>
                <button
                  type="button"
                  className="flex-1 text-[11px]"
                  onClick={() => handleGenerateDoc('zh')}
                >
                  生成中文
                </button>
              </div>
              <textarea
                rows={5}
                value={activeDocText}
                onChange={(e) =>
                  docMode === 'legend' ? onLegendChange(e.target.value) : onMethodsChange(e.target.value)
                }
                placeholder={
                  docMode === 'legend'
                    ? '点击上方按钮，依据当前面板、标尺与放大倍数自动生成期刊规范 Figure Legend…'
                    : '请先按实际情况勾选上方核验清单，再生成如实反映当前状态的 Methods 图像处理与伦理披露声明…'
                }
                className="fs-well w-full resize-none rounded-[7px] p-2.5 text-[11.5px] leading-relaxed text-[#1c1f28] outline-none focus:border-[#3b82f6] dark:text-[#dce0e8]"
              />
              <button
                type="button"
                disabled={!activeDocText.trim()}
                onClick={() => void handleCopyDoc()}
                className="fs-btn h-[26px] w-full text-[11px]"
              >
                {copied ? <Check size={12} className="text-[#15803d] dark:text-[#4ade80]" /> : <Copy size={12} />}
                {copied ? '已复制到剪贴板' : docMode === 'legend' ? '复制图注' : '复制 Methods 披露'}
              </button>
            </SectionBlock>
          </>
        ) : (
          <>
            <SectionBlock
              title="8 维投稿与学术诚信体检"
              action={
                <span className="rounded-[4px] bg-[#f1f2f5] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#525763] dark:bg-white/[0.06] dark:text-[#969dad]">
                  {quality.errorCount} 错 · {quality.warnCount} 警 · {quality.passCount} 过
                </span>
              }
            >
              <div className="space-y-2">
                {quality.items.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-[8px] p-2.5 ${
                      item.severity === 'error'
                        ? 'bg-[#dc2626]/[0.07] ring-1 ring-inset ring-[#dc2626]/25 dark:bg-[#ef4444]/[0.1] dark:ring-[#ef4444]/30'
                        : item.severity === 'warn'
                          ? 'bg-[#d97706]/[0.07] ring-1 ring-inset ring-[#d97706]/20 dark:bg-[#f59e0b]/[0.08] dark:ring-[#f59e0b]/25'
                          : 'bg-[#f1f2f5] dark:bg-[#1a1d24] dark:ring-1 dark:ring-inset dark:ring-white/[0.05]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {severityIcon(item.severity)}
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-semibold leading-snug text-[#14161c] dark:text-[#eef0f4]">
                          {item.title}
                        </div>
                        <div className="mt-1 text-[10.5px] leading-relaxed text-[#5e6472] dark:text-[#8e95a6]">
                          {item.detail}
                        </div>
                        {item.action ? (
                          <button
                            type="button"
                            onClick={() => onQualityAction(item.action!)}
                            className="fs-btn fs-btn-accent mt-2 h-[25px] rounded-[5px] px-2.5 text-[10.5px]"
                          >
                            {item.action.label}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </SectionBlock>

            <SectionBlock title="投稿前人工核验签认">
              {renderChecklistBox()}
            </SectionBlock>

            <SectionBlock title="遵循的学术规范">
              <ul className="space-y-1 text-[10.5px] leading-relaxed text-[#646975] dark:text-[#808798]">
                <li>• ASM / Proofig / Imagetwin (2023–2025) 误贴查重</li>
                <li>
                  • QUAREP-LiMi (<em>Nature Methods</em> 2023) 图像伦理
                </li>
                <li>
                  • Crameri (<em>Nature Commun.</em> 2020) 感知均匀色表
                </li>
                <li>
                  • Jambor (<em>PLOS Biology</em> 2021) 拆通道与色盲规范
                </li>
              </ul>
            </SectionBlock>
          </>
        )}
      </div>
    </aside>
  )
}
