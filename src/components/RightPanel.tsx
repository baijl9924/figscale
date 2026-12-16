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
  defaultAdjustments,
  defaultViewport,
} from '../types'
import { HistogramControl } from './HistogramControl'
import { Field, NumberInput, Readout, SectionBlock, Segmented, Select, Stepper } from './ui'

interface RightPanelProps {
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
  legendText: string
  onLegendChange: (text: string) => void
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
    return <CheckCircle2 size={13} className="shrink-0 text-[#15803d] dark:text-[#4ade80]" />
  if (severity === 'warn')
    return <AlertTriangle size={13} className="shrink-0 text-[#b45309] dark:text-[#fbbf24]" />
  return <XCircle size={13} className="shrink-0 text-[#dc2626] dark:text-[#f87171]" />
}

const SWATCHES = ['#111111', '#ffffff', '#f59e0b', '#e11d48', '#2563eb', '#06b6d4']

export function RightPanel({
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
  legendText,
  onLegendChange,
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
  const [tab, setTab] = useState<'inspect' | 'style' | 'audit'>('inspect')
  const [docMode, setDocMode] = useState<'legend' | 'methods'>('legend')
  const [methodsText, setMethodsText] = useState('')
  const [copied, setCopied] = useState(false)

  const issueCount = quality.errorCount + quality.warnCount
  const selectedRect = selectedPanelIndex >= 0 ? computed.rects[selectedPanelIndex] : undefined
  const panelDpiInfo =
    selectedPanel && selectedFigure && selectedRect
      ? panelEffectiveDpi(selectedPanel, selectedFigure, selectedRect)
      : null

  const printedBarMM =
    selectedPanel && selectedFigure && selectedRect
      ? scaleBarLengthMM(
          selectedPanel.scaleBar,
          selectedFigure,
          selectedRect,
          selectedPanel.fit,
          selectedPanel.viewport,
          selectedPanel.adjustments,
        )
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
      setMethodsText(
        generateMethodsDisclosure({
          lang,
          layout,
          panels,
          figureMap,
          duplications: quality.duplications,
        }),
      )
    }
  }

  const selectedLutDef = selectedPanel ? SCIENTIFIC_LUTS[selectedPanel.adjustments.lut] : null

  return (
    <aside className="studio-surface flex w-[280px] shrink-0 flex-col border-l">
      {/* 3-Tab 顶栏 */}
      <div className="flex border-b border-[#d4d6dc] px-2 pt-2 dark:border-[#2e313a]">
        <button
          type="button"
          onClick={() => setTab('inspect')}
          className={`flex-1 border-b-2 pb-1.5 text-[11.5px] font-medium transition-colors ${
            tab === 'inspect'
              ? 'border-[#2563eb] text-[#18191d] dark:text-[#f2f4f8]'
              : 'border-transparent text-[#6b707d] hover:text-[#18191d] dark:hover:text-[#eceef2]'
          }`}
        >
          选中对象
        </button>
        <button
          type="button"
          onClick={() => setTab('style')}
          className={`flex-1 border-b-2 pb-1.5 text-[11.5px] font-medium transition-colors ${
            tab === 'style'
              ? 'border-[#2563eb] text-[#18191d] dark:text-[#f2f4f8]'
              : 'border-transparent text-[#6b707d] hover:text-[#18191d] dark:hover:text-[#eceef2]'
          }`}
        >
          标号与图注
        </button>
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`flex flex-1 items-center justify-center gap-1 border-b-2 pb-1.5 text-[11.5px] font-medium transition-colors ${
            tab === 'audit'
              ? 'border-[#2563eb] text-[#18191d] dark:text-[#f2f4f8]'
              : 'border-transparent text-[#6b707d] hover:text-[#18191d] dark:hover:text-[#eceef2]'
          }`}
        >
          <span>质检</span>
          {issueCount > 0 ? (
            <span
              className={`rounded-[3px] px-1 text-[10px] font-semibold tabular-nums text-white ${
                quality.errorCount > 0 ? 'bg-[#dc2626]' : 'bg-[#b45309]'
              }`}
            >
              {issueCount}
            </span>
          ) : (
            <CheckCircle2 size={11} className="text-[#15803d] dark:text-[#4ade80]" />
          )}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'inspect' ? (
          selectedAnnotation ? (
            <SectionBlock
              title={`矢量标注 · ${selectedAnnotation.kind === 'arrow' ? '箭头' : selectedAnnotation.kind === 'rect' ? '高亮框' : '文字'}`}
              action={
                <button
                  type="button"
                  className="fs-btn h-[22px] px-1.5 text-[#dc2626]"
                  onClick={() => onRemoveAnnotation(selectedAnnotation.id)}
                >
                  <Trash2 size={11} />
                  删除
                </button>
              }
            >
              {selectedAnnotation.kind === 'text' ? (
                <>
                  <Field label="内容">
                    <input
                      type="text"
                      className="fs-input text-left"
                      value={selectedAnnotation.text ?? ''}
                      onChange={(e) =>
                        onAnnotationChange(selectedAnnotation.id, { text: e.target.value })
                      }
                    />
                  </Field>
                  <div className="flex flex-wrap justify-end gap-1 py-0.5">
                    {['*', '**', '***', 'ns', 'p < 0.01'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="fs-btn h-[22px] px-1.5 text-[10.5px]"
                        onClick={() => onAnnotationChange(selectedAnnotation.id, { text: preset })}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <Field label="字号">
                    <NumberInput
                      value={selectedAnnotation.fontPt ?? 8}
                      min={5}
                      max={20}
                      step={0.5}
                      suffix="pt"
                      onChange={(v) => onAnnotationChange(selectedAnnotation.id, { fontPt: v })}
                    />
                    <button
                      type="button"
                      className="fs-btn h-[26px] px-2 font-bold"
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
              <Field label="对比描边">
                <Segmented
                  value={selectedAnnotation.outline ? 'on' : 'off'}
                  onChange={(v) => onAnnotationChange(selectedAnnotation.id, { outline: v === 'on' })}
                  options={[
                    { value: 'on', label: '开启' },
                    { value: 'off', label: '关闭' },
                  ]}
                />
              </Field>
              <Field label="颜色">
                <div className="flex items-center gap-1">
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onAnnotationChange(selectedAnnotation.id, { color: c })}
                      className={`h-[18px] w-[18px] rounded-[3px] border ${
                        selectedAnnotation.color.toLowerCase() === c
                          ? 'border-[#2563eb] ring-1 ring-[#2563eb]'
                          : 'border-[#cfd2d9] dark:border-[#3c404c]'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={selectedAnnotation.color}
                    onChange={(e) =>
                      onAnnotationChange(selectedAnnotation.id, { color: e.target.value })
                    }
                    className="h-[18px] w-6 cursor-pointer rounded-[3px] border border-[#cfd2d9] bg-transparent"
                  />
                </div>
              </Field>
            </SectionBlock>
          ) : selectedInset ? (
            <SectionBlock
              title={`局部放大框 · 面板 ${insetSrcPanel ? formatLabel(insetSrcPanel.label, labelConfig.style) : '—'}`}
              action={
                <button
                  type="button"
                  className="fs-btn h-[22px] px-1.5 text-[#dc2626]"
                  onClick={() => onRemoveInset(selectedInset.id)}
                >
                  <Trash2 size={11} />
                  删除
                </button>
              }
            >
              <Readout
                label="放大框有效 DPI"
                value={insetDpi !== null ? `${insetDpi} dpi${insetDpi < 300 ? '（偏低）' : ''}` : '—'}
              />
              <Field label="放大框宽">
                <NumberInput
                  value={round1(selectedInset.wMM)}
                  min={8}
                  max={computed.canvasW}
                  step={1}
                  suffix="mm"
                  onChange={(v) => onInsetChange(selectedInset.id, { wMM: v })}
                />
              </Field>
              <Field label="边框线宽">
                <NumberInput
                  value={selectedInset.borderMM}
                  min={0.15}
                  max={1.5}
                  step={0.05}
                  suffix="mm"
                  onChange={(v) => onInsetChange(selectedInset.id, { borderMM: v })}
                />
              </Field>
              <Field label="连接线">
                <Segmented
                  value={selectedInset.connect ? 'on' : 'off'}
                  onChange={(v) => onInsetChange(selectedInset.id, { connect: v === 'on' })}
                  options={[
                    { value: 'on', label: '显示' },
                    { value: 'off', label: '隐藏' },
                  ]}
                />
              </Field>
              <Field label="内置微缩标尺">
                <Segmented
                  value={selectedInset.showScaleBar ? 'on' : 'off'}
                  onChange={(v) => onInsetChange(selectedInset.id, { showScaleBar: v === 'on' })}
                  options={[
                    { value: 'on', label: '自动换算' },
                    { value: 'off', label: '关闭' },
                  ]}
                />
              </Field>
              <Field label="颜色">
                <div className="flex items-center gap-1">
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onInsetChange(selectedInset.id, { color: c })}
                      className={`h-[18px] w-[18px] rounded-[3px] border ${
                        selectedInset.color.toLowerCase() === c
                          ? 'border-[#2563eb] ring-1 ring-[#2563eb]'
                          : 'border-[#cfd2d9] dark:border-[#3c404c]'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </Field>
            </SectionBlock>
          ) : selectedPanel ? (
            <>
              <SectionBlock
                title={`面板 ${formatLabel(selectedPanel.label, labelConfig.style)}`}
                action={
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="fs-btn h-[22px] px-1.5 text-[10.5px]"
                      disabled={!selectedPanel.figureId}
                      onClick={() => onClearPanel(selectedPanel.id)}
                    >
                      清空
                    </button>
                    <button
                      type="button"
                      className="fs-btn h-[22px] px-1.5 text-[#dc2626]"
                      disabled={panels.length <= 1}
                      onClick={() => onRemovePanel(selectedPanel.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                }
              >
                <Readout label="素材" value={selectedFigure ? selectedFigure.name : '空槽位'} />
                {panelDpiInfo ? (
                  <div className="fs-field">
                    <span className="fs-label">真实有效 DPI</span>
                    <span
                      className={`text-[11.5px] font-semibold tabular-nums ${
                        panelDpiInfo.dpi >= 300
                          ? 'text-[#15803d] dark:text-[#4ade80]'
                          : panelDpiInfo.dpi >= 200
                            ? 'text-[#b45309] dark:text-[#fbbf24]'
                            : 'text-[#dc2626] dark:text-[#f87171]'
                      }`}
                    >
                      {Math.round(panelDpiInfo.dpi)} dpi
                    </span>
                  </div>
                ) : null}
                <Field label="角标短签">
                  <input
                    type="text"
                    placeholder="如 Control / Ch1"
                    className="fs-input w-[138px] text-left"
                    value={selectedPanel.headerTag ?? ''}
                    onChange={(e) => onPanelChange(selectedPanel.id, { headerTag: e.target.value })}
                  />
                </Field>
                <Field label="跨列 / 跨行">
                  <Stepper
                    value={selectedPanel.colSpan}
                    min={1}
                    max={layout.grid.cols}
                    onChange={(v) => onPanelChange(selectedPanel.id, { colSpan: v })}
                  />
                  <span className="text-[10px] text-[#787d8a]">×</span>
                  <Stepper
                    value={selectedPanel.rowSpan}
                    min={1}
                    max={4}
                    onChange={(v) => onPanelChange(selectedPanel.id, { rowSpan: v })}
                  />
                </Field>
                <Field label="适配模式">
                  <Segmented
                    value={selectedPanel.fit}
                    onChange={(v) => onPanelChange(selectedPanel.id, { fit: v })}
                    options={[
                      { value: 'cover', label: '裁切铺满' },
                      { value: 'contain', label: '完整留白' },
                    ]}
                  />
                </Field>
                <div className="pt-0.5">
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-[#5c606c] dark:text-[#969ba8]">无损视口缩放</span>
                    <div className="flex items-center gap-1.5">
                      <span className="tabular-nums">{Math.round(selectedPanel.viewport.zoom * 100)}%</span>
                      <button
                        type="button"
                        disabled={selectedPanel.viewport.zoom <= 1.01}
                        onClick={() => onViewportChange(selectedPanel.id, defaultViewport())}
                        className="text-[#6b707d] hover:text-[#18191d] disabled:opacity-35 dark:hover:text-white"
                        title="重置视口"
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    className="fs-slider"
                    min={MIN_VIEWPORT_ZOOM}
                    max={MAX_VIEWPORT_ZOOM}
                    step={0.05}
                    value={selectedPanel.viewport.zoom}
                    disabled={!selectedFigure}
                    onChange={(e) =>
                      onViewportChange(selectedPanel.id, {
                        ...selectedPanel.viewport,
                        zoom: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <button
                    type="button"
                    className={`fs-btn h-[24px] flex-1 px-1.5 text-[10.5px] ${
                      selectedPanel.syncSelected && syncEnabled ? 'border-[#2563eb] text-[#2563eb]' : ''
                    }`}
                    onClick={() => {
                      if (!syncEnabled) onToggleSync(true)
                      onTogglePanelSync(selectedPanel.id)
                    }}
                  >
                    <Link2 size={11} />
                    {selectedPanel.syncSelected && syncEnabled ? '已同步 ROI' : '同步 ROI'}
                  </button>
                  <button
                    type="button"
                    disabled={!selectedFigure}
                    className="fs-btn h-[24px] px-1.5 text-[10.5px]"
                    onClick={onStartInset}
                  >
                    + 放大 (Z)
                  </button>
                  {selectedFigure && selectedPanel.adjustments.channelMode === 'rgb' ? (
                    <button
                      type="button"
                      className="fs-btn h-[24px] w-full text-[10.5px]"
                      title="借鉴 QuickFigures 与 PLOS Biology 2021：拆成红通道灰度 + 绿通道灰度 + 品红/青 Merge 并绑定同步 ROI"
                      onClick={() => onSplitChannels(selectedPanel.id)}
                    >
                      <Layers size={11} />
                      一键拆荧光单通道组图 (Ch1 | Ch2 | Merge)
                    </button>
                  ) : null}
                </div>
              </SectionBlock>

              {selectedFigure ? (
                <>
                  <SectionBlock
                    title="物理标尺"
                    action={
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          className="fs-btn h-[22px] px-1.5 text-[10.5px]"
                          title="自动视觉检测并吸附原图底部自带白色标尺"
                          onClick={() => onAutoSnapScaleBar(selectedPanel.id)}
                        >
                          <Zap size={10} />
                          吸附
                        </button>
                        <button
                          type="button"
                          className="fs-btn h-[22px] px-1.5 text-[10.5px]"
                          onClick={onStartCalibrate}
                        >
                          <Ruler size={10} />
                          拉线 (R)
                        </button>
                      </div>
                    }
                  >
                    <Readout
                      label="像素比例"
                      value={
                        selectedFigure.umPerPx
                          ? `${(selectedFigure.umPerPx * 1000).toFixed(1)} nm/px`
                          : '未校准'
                      }
                    />
                    <Field label="显示标尺">
                      <Segmented
                        value={selectedPanel.scaleBar.enabled ? 'on' : 'off'}
                        onChange={(v) =>
                          onPanelScaleBarChange(selectedPanel.id, { enabled: v === 'on' })
                        }
                        options={[
                          { value: 'on', label: '显示' },
                          { value: 'off', label: '隐藏' },
                        ]}
                      />
                    </Field>
                    <Field label="物理长度">
                      <NumberInput
                        value={selectedPanel.scaleBar.lengthUM}
                        min={0.01}
                        max={100000}
                        step={0.5}
                        suffix="µm"
                        onChange={(v) => onPanelScaleBarChange(selectedPanel.id, { lengthUM: v })}
                      />
                    </Field>
                    <div className="flex items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        className="fs-btn h-[22px] flex-1 px-1 text-[10.5px]"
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
                        className="fs-btn h-[22px] px-2 text-[10.5px]"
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
                        className="fs-btn h-[22px] px-2 text-[10.5px]"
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
                      label="实际印刷长度"
                      value={printedBarMM > 0 ? `${round1(printedBarMM)} mm` : '—'}
                    />
                  </SectionBlock>

                  <SectionBlock
                    title="直方图线性窗 & 科学色表"
                    action={
                      <button
                        type="button"
                        className="text-[10.5px] text-[#6b707d] hover:text-[#18191d] dark:hover:text-white"
                        onClick={() =>
                          onPanelAdjustmentsChange(selectedPanel.id, defaultAdjustments())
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

                    <Field label="对照组公平锁">
                      <button
                        type="button"
                        className={`fs-btn h-[24px] px-2 text-[10.5px] ${
                          selectedPanel.adjustments.lutLocked
                            ? 'border-[#2563eb] bg-[#2563eb]/10 text-[#1d4ed8] dark:text-[#93c5fd]'
                            : ''
                        }`}
                        title="锁定后，所有已锁定面板强制同步完全一致的 Min/Max 线性显示窗与色表（QUAREP-LiMi）"
                        onClick={() =>
                          onPanelAdjustmentsChange(selectedPanel.id, {
                            lutLocked: !selectedPanel.adjustments.lutLocked,
                          })
                        }
                      >
                        <Lock size={11} />
                        {selectedPanel.adjustments.lutLocked ? '已锁定同步' : '加入公平锁'}
                      </button>
                    </Field>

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

                    <Field label="科学色表 LUT">
                      <Select<ScientificLutId>
                        className="w-[144px]"
                        value={selectedPanel.adjustments.lut}
                        onChange={(v) => onPanelAdjustmentsChange(selectedPanel.id, { lut: v })}
                        options={LUT_LIST.map((l) => ({ value: l.id, label: l.label }))}
                      />
                    </Field>

                    {selectedLutDef?.cssGradient ? (
                      <div className="flex items-center gap-2 py-0.5">
                        <div
                          className="h-2.5 flex-1 rounded-[2px] border border-black/15"
                          style={{ background: selectedLutDef.cssGradient }}
                        />
                        {selectedLutDef.table ? (
                          <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-[#5c606c] dark:text-[#969ba8]">
                            <input
                              type="checkbox"
                              checked={selectedPanel.adjustments.showColorbar}
                              onChange={(e) =>
                                onPanelAdjustmentsChange(selectedPanel.id, {
                                  showColorbar: e.target.checked,
                                })
                              }
                              className="accent-[#2563eb]"
                            />
                            色标
                          </label>
                        ) : null}
                      </div>
                    ) : null}

                    <Field label="底部黑条裁切">
                      <NumberInput
                        value={selectedPanel.adjustments.cropBottomPx}
                        min={0}
                        max={Math.floor(selectedFigure.height * 0.4)}
                        step={2}
                        suffix="px"
                        className="w-[74px]"
                        onChange={(v) =>
                          onPanelAdjustmentsChange(selectedPanel.id, { cropBottomPx: v })
                        }
                      />
                      <button
                        type="button"
                        className="fs-btn h-[26px] px-1.5 text-[10.5px]"
                        onClick={() => {
                          const px =
                            selectedFigure.detectedStripPx ??
                            detectInstrumentStrip(selectedFigure.canvas)
                          onPanelAdjustmentsChange(selectedPanel.id, { cropBottomPx: px })
                        }}
                      >
                        <Scissors size={11} />
                        自动
                      </button>
                    </Field>

                    <div className="flex items-center gap-1 pt-0.5">
                      <button
                        type="button"
                        className="fs-btn h-[24px] flex-1 text-[10.5px]"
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
                        <RotateCw size={11} />
                        旋转 ({selectedPanel.adjustments.rotation}°)
                      </button>
                      <button
                        type="button"
                        className={`fs-btn h-[24px] flex-1 text-[10.5px] ${
                          selectedPanel.adjustments.invert ? 'border-[#2563eb] text-[#2563eb]' : ''
                        }`}
                        onClick={() =>
                          onPanelAdjustmentsChange(selectedPanel.id, {
                            invert: !selectedPanel.adjustments.invert,
                          })
                        }
                      >
                        线性反色
                      </button>
                    </div>
                  </SectionBlock>
                </>
              ) : null}
            </>
          ) : (
            <SectionBlock title="画布概览">
              <Readout
                label="物理画幅"
                value={`${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm`}
              />
              <Readout label="面板 / 放大框" value={`${panels.length} 面板 · ${insets.length} 放大框`} />
              <Readout
                label="最低有效 DPI"
                value={quality.minPanelDpi ? `${quality.minPanelDpi} dpi` : '—'}
              />
              <div className="mt-2 space-y-1 border-t border-[#e2e4ea] pt-2 text-[11px] text-[#6b707d] dark:border-[#2e313a]">
                <div>• 选中面板可调 256 级直方图窗、Crameri 色表与拆通道</div>
                <div>• 按 R 拉线或点击「吸附」一键测旧标尺</div>
                <div>• 顶栏切 HiLo 实时查看 0 欠曝（蓝）与 255 过曝（红）</div>
                <div>• 「质检」内置本地 8 姿态防误贴重复查重</div>
              </div>
            </SectionBlock>
          )
        ) : tab === 'style' ? (
          <>
            <SectionBlock
              title="面板标号（锁定印刷磅值）"
              action={
                <Segmented
                  value={labelConfig.enabled ? 'on' : 'off'}
                  onChange={(v) => onLabelConfigChange({ enabled: v === 'on' })}
                  options={[
                    { value: 'on', label: '显' },
                    { value: 'off', label: '隐' },
                  ]}
                />
              }
            >
              <Field label="样式">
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
              <Field label="字体">
                <Select
                  className="w-[144px]"
                  value={labelConfig.font}
                  onChange={(v) => onLabelConfigChange({ font: v })}
                  options={LABEL_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                />
              </Field>
              <Field label="物理字号">
                <NumberInput
                  value={labelConfig.sizePt}
                  min={5}
                  max={14}
                  step={0.5}
                  suffix="pt"
                  className="w-[74px]"
                  onChange={(v) => onLabelConfigChange({ sizePt: v })}
                />
                <button
                  type="button"
                  className={`fs-btn h-[26px] px-2 font-bold ${labelConfig.bold ? 'border-[#2563eb] text-[#2563eb]' : ''}`}
                  onClick={() => onLabelConfigChange({ bold: !labelConfig.bold })}
                >
                  B
                </button>
              </Field>
              <Field label="锚点">
                <Segmented
                  value={labelConfig.anchor}
                  onChange={(v) => onLabelConfigChange({ anchor: v })}
                  options={[
                    { value: 'inside-tl', label: '左上内' },
                    { value: 'outside', label: '左上外' },
                    { value: 'inside-bl', label: '左下内' },
                  ]}
                />
              </Field>
              <Field label="衬底">
                <Segmented
                  value={labelConfig.backdrop}
                  onChange={(v) => onLabelConfigChange({ backdrop: v })}
                  options={[
                    { value: 'white', label: '白' },
                    { value: 'black', label: '黑' },
                    { value: 'none', label: '无' },
                  ]}
                />
              </Field>
              <Field label="颜色">
                <div className="flex items-center gap-1">
                  {['#111111', '#ffffff', '#2563eb', '#e11d48'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onLabelConfigChange({ color: c })}
                      className={`h-[18px] w-[18px] rounded-[3px] border ${
                        labelConfig.color.toLowerCase() === c
                          ? 'border-[#2563eb] ring-1 ring-[#2563eb]'
                          : 'border-[#cfd2d9] dark:border-[#3c404c]'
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
                <Segmented
                  value={scaleBarConfig.enabled ? 'on' : 'off'}
                  onChange={(v) => onScaleBarConfigChange({ enabled: v === 'on' })}
                  options={[
                    { value: 'on', label: '显' },
                    { value: 'off', label: '隐' },
                  ]}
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
              <Field label="线宽 / 描边">
                <NumberInput
                  value={scaleBarConfig.thicknessMM}
                  min={0.15}
                  max={1.5}
                  step={0.05}
                  suffix="mm"
                  className="w-[74px]"
                  onChange={(v) => onScaleBarConfigChange({ thicknessMM: v })}
                />
                <button
                  type="button"
                  className={`fs-btn h-[26px] px-2 text-[11px] ${scaleBarConfig.outline ? 'border-[#2563eb] text-[#2563eb]' : ''}`}
                  onClick={() => onScaleBarConfigChange({ outline: !scaleBarConfig.outline })}
                >
                  描边
                </button>
              </Field>
              <Field label="字号 / 文字">
                <NumberInput
                  value={scaleBarConfig.fontPt}
                  min={5.5}
                  max={12}
                  step={0.5}
                  suffix="pt"
                  className="w-[74px]"
                  onChange={(v) => onScaleBarConfigChange({ fontPt: v })}
                />
                <button
                  type="button"
                  className={`fs-btn h-[26px] px-2 text-[11px] ${scaleBarConfig.showLabel ? 'border-[#2563eb] text-[#2563eb]' : ''}`}
                  onClick={() => onScaleBarConfigChange({ showLabel: !scaleBarConfig.showLabel })}
                >
                  文字
                </button>
              </Field>
              <Field label="颜色">
                <div className="flex items-center gap-1">
                  {['#ffffff', '#111111', '#f59e0b', '#06b6d4'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onScaleBarConfigChange({ color: c })}
                      className={`h-[18px] w-[18px] rounded-[3px] border ${
                        scaleBarConfig.color.toLowerCase() === c
                          ? 'border-[#2563eb] ring-1 ring-[#2563eb]'
                          : 'border-[#cfd2d9] dark:border-[#3c404c]'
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
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="fs-btn h-[24px] flex-1 text-[10.5px]"
                  onClick={() => handleGenerateDoc('en')}
                >
                  生成英文 ({docMode === 'legend' ? 'Legend' : 'Methods'})
                </button>
                <button
                  type="button"
                  className="fs-btn h-[24px] flex-1 text-[10.5px]"
                  onClick={() => handleGenerateDoc('zh')}
                >
                  生成中文
                </button>
              </div>
              <textarea
                rows={4}
                value={activeDocText}
                onChange={(e) =>
                  docMode === 'legend' ? onLegendChange(e.target.value) : setMethodsText(e.target.value)
                }
                placeholder={
                  docMode === 'legend'
                    ? '点击上方按钮自动生成含面板标号、标尺长度与放大倍率的规范图注…'
                    : '一键生成符合 Nature / Science QUAREP-LiMi 要求的图像伦理与线性处理披露段…'
                }
                className="w-full resize-y rounded-[4px] border border-[#cfd2d9] bg-white p-2 text-[11px] leading-relaxed text-[#22242a] outline-none focus:border-[#2563eb] dark:border-[#353944] dark:bg-[#17191e] dark:text-[#e2e5ec]"
              />
              <button
                type="button"
                disabled={!activeDocText.trim()}
                className="fs-btn w-full"
                onClick={() => void handleCopyDoc()}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? '已复制到剪贴板' : '复制段落文本'}
              </button>
            </SectionBlock>
          </>
        ) : (
          <>
            <SectionBlock
              title="8 维投稿与学术诚信体检"
              action={
                <span className="text-[10.5px] tabular-nums text-[#6b707d]">
                  {quality.errorCount} 错 · {quality.warnCount} 警 · {quality.passCount} 过
                </span>
              }
            >
              <div className="space-y-1.5">
                {quality.items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-[4px] border border-[#d8dae0] bg-white px-2.5 py-2 dark:border-[#2f333c] dark:bg-[#23262d]"
                  >
                    <div className="flex items-start gap-2">
                      <span className="mt-[2px]">{severityIcon(item.severity)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-[#18191d] dark:text-[#eceef2]">
                          {item.title}
                        </div>
                        <div className="mt-0.5 text-[10.5px] leading-relaxed text-[#6b707d] dark:text-[#969ba8]">
                          {item.detail}
                        </div>
                        {item.action ? (
                          <button
                            type="button"
                            className="fs-btn fs-btn-primary mt-1.5 h-[24px] px-2 text-[10.5px]"
                            onClick={() => onQualityAction(item.action!)}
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

            <SectionBlock title="前沿论文与开源方法依据">
              <div className="space-y-1 text-[10.5px] leading-relaxed text-[#6b707d] dark:text-[#969ba8]">
                <div>• ASM / Proofig / Imagetwin (2023–2025) 投稿前重复与重叠自查</div>
                <div>• Schmied, Jambor et al. (2023) Nature Methods QUAREP-LiMi 清单</div>
                <div>• Crameri et al. (2020) Nature Communications 感知均匀色表</div>
                <div>• Jambor et al. (2021) PLOS Biology 拆通道与色盲无障碍规范</div>
                <div>• Mazo (2021) QuickFigures · EasyFigAssembler (ACS 2026) · OMERO.figure</div>
              </div>
            </SectionBlock>
          </>
        )}
      </div>
    </aside>
  )
}
