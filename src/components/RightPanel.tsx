import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Link2,
  Layers3,
  Plus,
  RotateCcw,
  Ruler,
  ScanSearch,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Type,
  XCircle,
} from 'lucide-react'
import type {
  FigureItem,
  InsetBox,
  LabelConfig,
  LayoutState,
  PanelScaleBar,
  PanelSlot,
  PanelViewport,
  ScaleBarConfig,
} from '../types'
import { MAX_VIEWPORT_ZOOM, MIN_VIEWPORT_ZOOM, defaultViewport } from '../types'
import { ASPECT_PRESETS, findJournal } from '../lib/journals'
import { EXPORT_DPI_OPTIONS, exportPixelSize } from '../lib/export'
import { PRINT_DPI, effectiveDpi, round1 } from '../lib/geometry'
import { LABEL_FONT_OPTIONS, formatLabel } from '../lib/labels'
import {
  formatPhysicalLength,
  niceScaleLength,
  scaleBarLengthMM,
  suggestBarLength,
} from '../lib/scalebar'
import { Field, NumberInput, Readout, Section, Segmented, Select } from './ui'

type Severity = 'ok' | 'warn' | 'error'

interface CheckItem {
  id: string
  severity: Severity
  title: string
  detail: string
}

interface RightPanelProps {
  layout: LayoutState
  computed: { canvasW: number; canvasH: number; panelW: number; panelH: number }
  panels: PanelSlot[]
  figureMap: Map<string, FigureItem>
  selectedPanel: PanelSlot | null
  selectedFigure: FigureItem | null
  labelConfig: LabelConfig
  onLabelConfigChange: (patch: Partial<LabelConfig>) => void
  scaleBarConfig: ScaleBarConfig
  onScaleBarConfigChange: (patch: Partial<ScaleBarConfig>) => void
  onPanelScaleBarChange: (panelId: string, patch: Partial<PanelScaleBar>) => void
  onFigureChange: (figureId: string, patch: Partial<FigureItem>) => void
  onExport: (dpi: number) => void
  insets: InsetBox[]
  selectedInset: InsetBox | null
  onSelectInset: (id: string | null) => void
  onAddInset: () => void
  onInsetChange: (id: string, patch: Partial<InsetBox>) => void
  onRemoveInset: (id: string) => void
  syncEnabled: boolean
  onToggleSync: (enabled: boolean) => void
  onTogglePanelSync: (panelId: string) => void
  onViewportChange: (panelId: string, viewport: PanelViewport) => void
  onLayoutChange: (patch: Partial<LayoutState>) => void
  onGridChange: (patch: Partial<LayoutState['grid']>) => void
  onPanelChange: (panelId: string, patch: Partial<PanelSlot>) => void
  onClearPanel: (panelId: string) => void
  onRemovePanel: (panelId: string) => void
}

function severityIcon(severity: Severity) {
  if (severity === 'ok') return <CheckCircle2 size={13} className="text-emerald-500" />
  if (severity === 'warn') return <AlertTriangle size={13} className="text-amber-500" />
  return <XCircle size={13} className="text-rose-500" />
}

export function RightPanel({
  layout,
  computed,
  panels,
  figureMap,
  selectedPanel,
  selectedFigure,
  labelConfig,
  onLabelConfigChange,
  scaleBarConfig,
  onScaleBarConfigChange,
  onPanelScaleBarChange,
  onFigureChange,
  onExport,
  insets,
  selectedInset,
  onSelectInset,
  onAddInset,
  onInsetChange,
  onRemoveInset,
  syncEnabled,
  onToggleSync,
  onTogglePanelSync,
  onViewportChange,
  onLayoutChange,
  onGridChange,
  onPanelChange,
  onClearPanel,
  onRemovePanel,
}: RightPanelProps) {
  const journal = findJournal(layout.journalId)
  const filled = panels.filter((p) => p.figureId && figureMap.has(p.figureId))
  const empty = panels.length - filled.length

  // 「按已知标尺反推校准」的临时输入（已知物理长度 µm / 对应像素）
  const [calibUM, setCalibUM] = useState(10)
  const [calibPx, setCalibPx] = useState(100)

  const checks: CheckItem[] = []

  if (empty > 0) {
    checks.push({
      id: 'empty',
      severity: 'warn',
      title: `还有 ${empty} 个面板未放置图片`,
      detail: '空面板在论文中会显示为空白区域，建议补齐或删除多余面板。',
    })
  } else {
    checks.push({
      id: 'empty',
      severity: 'ok',
      title: '所有面板均已放置图片',
      detail: `${panels.length} / ${panels.length} 个面板已填充。`,
    })
  }

  let worstDpi = Number.POSITIVE_INFINITY
  let worstPanel = ''
  for (const panel of panels) {
    const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
    if (!figure) continue
    const dpi = effectiveDpi(figure.width, computed.panelW)
    if (dpi < worstDpi) {
      worstDpi = dpi
      worstPanel = `面板 ${panel.label} · ${figure.name}`
    }
  }

  if (Number.isFinite(worstDpi)) {
    const rounded = Math.round(worstDpi)
    if (worstDpi >= PRINT_DPI) {
      checks.push({
        id: 'dpi',
        severity: 'ok',
        title: `最低有效分辨率 ${rounded} dpi`,
        detail: `按 ${round1(computed.panelW)}mm 面板宽度换算，全部面板达到 ${PRINT_DPI} dpi 印刷标准（${worstPanel}）。`,
      })
    } else if (worstDpi >= 150) {
      checks.push({
        id: 'dpi',
        severity: 'warn',
        title: `最低有效分辨率仅 ${rounded} dpi`,
        detail: `${worstPanel} 未达 ${PRINT_DPI} dpi，建议更换更高分辨率原图或缩小印刷尺寸。`,
      })
    } else {
      checks.push({
        id: 'dpi',
        severity: 'error',
        title: `最低有效分辨率仅 ${rounded} dpi`,
        detail: `${worstPanel} 明显不足，印刷会出现模糊与锯齿。`,
      })
    }
  }

  checks.push({
    id: 'mm',
    severity: 'ok',
    title: `画布 ${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm`,
    detail: `宽度严格采用 ${journal.label} 的 ${journal.widthMM}mm 物理宽度，高度由面板比例自动推导。`,
  })

  const errorCount = checks.filter((c) => c.severity === 'error').length
  const warnCount = checks.filter((c) => c.severity === 'warn').length

  // 同步裁剪组：勾选面板的源图尺寸是否一致
  const checked = filled.filter((p) => p.syncSelected)
  const checkedSizes = new Set(
    checked.map((p) => {
      const f = p.figureId ? figureMap.get(p.figureId) : undefined
      return f ? `${f.width}x${f.height}` : ''
    }),
  )
  const sizeMismatch = checkedSizes.size > 1

  const viewport = selectedPanel?.viewport ?? defaultViewport()
  let vpAtBase = false
  if (selectedPanel && selectedFigure) {
    vpAtBase = viewport.zoom <= MIN_VIEWPORT_ZOOM + 1e-6
  }

  // 物理标尺：当前面板标尺换算到印刷画布上的长度（mm）
  const suggestUM = selectedFigure ? suggestBarLength(selectedFigure) : 10
  const panelBar = selectedPanel?.scaleBar ?? null
  const printedBarMM =
    selectedPanel && selectedFigure && panelBar
      ? scaleBarLengthMM(
          panelBar,
          selectedFigure,
          { x: 0, y: 0, w: computed.panelW, h: computed.panelH },
          selectedPanel.fit,
          selectedPanel.viewport,
        )
      : 0

  const insetSource = selectedInset
    ? (panels.find((p) => p.id === selectedInset.sourcePanelId) ?? null)
    : null
  const insetSourceFigure =
    insetSource?.figureId ? (figureMap.get(insetSource.figureId) ?? null) : null

  return (
    <aside className="flex w-[318px] shrink-0 flex-col overflow-y-auto border-l border-slate-300 bg-white dark:border-slate-800 dark:bg-[#101319]">
      <Section title="画布属性" icon={<SlidersHorizontal size={12} />}>
        <div className="fs-field">
          <span className="fs-label">期刊 / 宽度</span>
          <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
            {journal.label}
          </span>
        </div>
        <Field label="页边距">
          <NumberInput
            value={layout.grid.marginMM}
            min={0}
            max={30}
            step={0.5}
            suffix="mm"
            onChange={(value) => onGridChange({ marginMM: value })}
          />
        </Field>
        <Field label="面板宽高比">
          <div className="w-[104px]">
            <Segmented
              value={
                ASPECT_PRESETS.find((a) => Math.abs(a.value - layout.panelAspect) < 0.001)?.id ??
                'custom'
              }
              onChange={(id) => {
                const preset = ASPECT_PRESETS.find((a) => a.id === id)
                if (preset) onLayoutChange({ panelAspect: preset.value })
              }}
              options={ASPECT_PRESETS.map((a) => ({ value: a.id, label: a.label }))}
            />
          </div>
        </Field>
        <div className="fs-field">
          <span className="fs-label">手动比例</span>
          <NumberInput
            value={Math.round(layout.panelAspect * 100) / 100}
            min={0.2}
            max={5}
            step={0.01}
            onChange={(value) => onLayoutChange({ panelAspect: value })}
          />
        </div>
        <div className="mt-1 rounded bg-slate-50 px-2 py-1.5 dark:bg-[#14171d]">
          <Readout
            label="画布物理尺寸"
            value={`${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm`}
          />
          <Readout
            label="单面板尺寸"
            value={`${round1(computed.panelW)} × ${round1(computed.panelH)} mm`}
          />
          <Readout
            label={`${PRINT_DPI} dpi 输出`}
            value={`${Math.round((computed.canvasW / 25.4) * PRINT_DPI)} × ${Math.round(
              (computed.canvasH / 25.4) * PRINT_DPI,
            )} px`}
          />
        </div>
      </Section>

      <Section title="导出 / 输出" icon={<Download size={12} />}>
        <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
          整块画布按物理 mm 离屏渲染为印刷级 PNG，包含面板标号、物理标尺与局部放大连线框，并在文件内写入
          300 / 600 DPI 物理分辨率，可直接用于印刷验真。
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {EXPORT_DPI_OPTIONS.map((dpi) => {
            const size = exportPixelSize(computed.canvasW, computed.canvasH, dpi)
            return (
              <button
                key={dpi}
                type="button"
                className="fs-btn fs-btn-accent h-10 flex-col gap-0.5 px-2"
                onClick={() => onExport(dpi)}
                title={`导出 ${size.width} × ${size.height} px 印刷级 PNG`}
              >
                <span className="text-[12px] font-semibold leading-none">{dpi} DPI</span>
                <span className="font-mono text-2xs font-normal leading-none opacity-90">
                  {size.width} × {size.height} px
                </span>
              </button>
            )
          })}
        </div>
        <Readout
          label="输出物理尺寸"
          value={`${round1(computed.canvasW)} × ${round1(computed.canvasH)} mm`}
        />
      </Section>

      <Section title="选中面板" icon={<Layers3 size={12} />}>
        {selectedPanel ? (
          <>
            <div className="fs-field">
              <span className="fs-label">面板标号</span>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-100 dark:text-slate-900">
                  {formatLabel(selectedPanel.label, labelConfig.style)}
                </span>
                <button
                  type="button"
                  className="fs-btn h-6 px-2"
                  onClick={() => onClearPanel(selectedPanel.id)}
                  disabled={!selectedPanel.figureId}
                >
                  清空图片
                </button>
                <button
                  type="button"
                  className="fs-btn h-6 px-2 text-rose-600 dark:text-rose-400"
                  onClick={() => onRemovePanel(selectedPanel.id)}
                  title="删除该面板"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
            <div className="fs-field">
              <span className="fs-label">来源图片</span>
              <span
                className="max-w-[168px] truncate text-[11px] text-slate-600 dark:text-slate-300"
                title={selectedFigure?.name}
              >
                {selectedFigure ? selectedFigure.name : '（空）'}
              </span>
            </div>

            <Field label="填充方式">
              <Segmented
                value={selectedPanel.fit}
                onChange={(value) => onPanelChange(selectedPanel.id, { fit: value })}
                options={[
                  { value: 'contain', label: '完整', title: '完整适配，不裁切（推荐用于科研图像）' },
                  { value: 'cover', label: '裁剪', title: '保持原图比例裁剪铺满面板' },
                ]}
              />
            </Field>

            <div className="fs-field">
              <span className="fs-label">视口缩放</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                {Math.round(viewport.zoom * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={MIN_VIEWPORT_ZOOM}
              max={MAX_VIEWPORT_ZOOM}
              step={0.05}
              value={viewport.zoom}
              disabled={!selectedFigure}
              onChange={(event) => {
                const zoom = Number(event.target.value)
                onViewportChange(selectedPanel.id, { ...viewport, zoom })
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-slate-200 accent-cyan-600 disabled:opacity-40 dark:bg-slate-700"
            />
            <div className="flex items-center justify-between">
              <span className="text-2xs text-slate-400">100%</span>
              <button
                type="button"
                className="fs-btn h-6 px-2"
                disabled={!selectedFigure || vpAtBase}
                onClick={() =>
                  onViewportChange(selectedPanel.id, {
                    ...defaultViewport(),
                  })
                }
              >
                <RotateCcw size={11} />
                重置视口
              </button>
              <span className="text-2xs text-slate-400">500%</span>
            </div>
            <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
              原图始终完整保留、绝不拉伸。选中面板后在面板内拖动可平移视口，面板上滚轮可缩放视口。
            </p>
          </>
        ) : (
          <p className="rounded bg-slate-50 px-2 py-3 text-center text-2xs text-slate-400 dark:bg-[#14171d]">
            点击画布中的任意面板以编辑其属性
          </p>
        )}
      </Section>

      <Section
        title="同步裁剪组（Sync ROI）"
        icon={<Link2 size={12} />}
        action={
          <button
            type="button"
            className={`fs-btn h-6 px-2 ${syncEnabled ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
            onClick={() => onToggleSync(!syncEnabled)}
            aria-pressed={syncEnabled}
          >
            {syncEnabled ? '已开启' : '已关闭'}
          </button>
        }
      >
        {filled.length === 0 ? (
          <p className="rounded bg-slate-50 px-2 py-3 text-center text-2xs text-slate-400 dark:bg-[#14171d]">
            先在面板中放入图片，再勾选需要同步的面板
          </p>
        ) : (
          <>
            <div className="space-y-1">
              {filled.map((panel) => {
                const figure = panel.figureId ? figureMap.get(panel.figureId) : undefined
                if (!figure) return null
                const on = panel.syncSelected
                return (
                  <button
                    key={panel.id}
                    type="button"
                    onClick={() => onTogglePanelSync(panel.id)}
                    className={`flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left transition ${
                      on
                        ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-500/10'
                        : 'border-slate-200 bg-slate-50/80 hover:border-cyan-400 dark:border-slate-800 dark:bg-[#14171d]'
                    }`}
                  >
                    <span
                      className={`grid h-4 w-4 shrink-0 place-items-center rounded-[3px] border text-[10px] font-bold ${
                        on
                          ? 'border-cyan-600 bg-cyan-600 text-white'
                          : 'border-slate-300 bg-white text-transparent dark:border-slate-600 dark:bg-[#12151b]'
                      }`}
                    >
                      ✓
                    </span>
                    <span className="w-5 shrink-0 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {formatLabel(panel.label, labelConfig.style)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-600 dark:text-slate-300">
                      {figure.name}
                    </span>
                    <span className="shrink-0 font-mono text-2xs tabular-nums text-slate-400">
                      {figure.width}×{figure.height}
                    </span>
                  </button>
                )
              })}
            </div>
            {sizeMismatch ? (
              <p className="flex items-start gap-1.5 rounded bg-amber-50 px-2 py-1.5 text-2xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertTriangle size={11} className="mt-[1px] shrink-0" />
                勾选面板的原始像素尺寸不一致，仅相同尺寸的面板会同步相对像素坐标。
              </p>
            ) : (
              <p className="text-2xs leading-relaxed text-slate-400 dark:text-slate-500">
                开启后勾选多个同尺寸面板；拖动其中任一勾选面板的视口平移 / 缩放，全部勾选面板按完全一致的相对像素坐标裁剪对齐。
              </p>
            )}
          </>
        )}
      </Section>

      <Section
        title="面板标号（锁定磅值）"
        icon={<Type size={12} />}
        action={
          <button
            type="button"
            className={`fs-btn h-6 px-2 ${labelConfig.enabled ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
            onClick={() => onLabelConfigChange({ enabled: !labelConfig.enabled })}
            aria-pressed={labelConfig.enabled}
          >
            {labelConfig.enabled ? '已显示' : '已隐藏'}
          </button>
        }
      >
        <Field label="标号风格">
          <div className="w-[170px]">
            <Segmented
              value={labelConfig.style}
              onChange={(value) => onLabelConfigChange({ style: value })}
              options={[
                { value: 'lower', label: 'a b c' },
                { value: 'upper', label: 'A B C' },
                { value: 'paren', label: '(a) (b)' },
              ]}
            />
          </div>
        </Field>
        <div className="fs-field">
          <span className="fs-label">字体</span>
          <div className="w-[168px]">
            <Select
              value={labelConfig.font}
              onChange={(value) => onLabelConfigChange({ font: value })}
              options={LABEL_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
            />
          </div>
        </div>
        <Field label="物理字号">
          <NumberInput
            value={labelConfig.sizePt}
            min={6}
            max={12}
            step={0.5}
            suffix="pt"
            className="w-[80px]"
            onChange={(value) => onLabelConfigChange({ sizePt: value })}
          />
          <button
            type="button"
            className="fs-btn h-6 px-2"
            onClick={() => onLabelConfigChange({ bold: !labelConfig.bold })}
            aria-pressed={labelConfig.bold}
            title="粗体"
          >
            <span className="font-bold">B</span>
          </button>
        </Field>
        <Field label="标号位置">
          <div className="w-[190px]">
            <Segmented
              value={labelConfig.anchor}
              onChange={(value) => onLabelConfigChange({ anchor: value })}
              options={[
                { value: 'outside', label: '左上外', title: '左上角外' },
                { value: 'inside-tl', label: '左上内', title: '左上角内' },
                { value: 'inside-bl', label: '左下内', title: '左下角内' },
              ]}
            />
          </div>
        </Field>
        <div className="fs-field">
          <span className="fs-label">文字颜色</span>
          <div className="flex items-center gap-1.5">
            {['#111111', '#ffffff', '#c026d3', '#0ea5e9'].map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                onClick={() => onLabelConfigChange({ color: c })}
                className={`h-5 w-5 rounded border ${
                  labelConfig.color.toLowerCase() === c
                    ? 'border-cyan-500 ring-2 ring-cyan-500/40'
                    : 'border-slate-300 dark:border-slate-600'
                }`}
                style={{ background: c }}
              />
            ))}
            <input
              type="color"
              value={labelConfig.color}
              onChange={(event) => onLabelConfigChange({ color: event.target.value })}
              className="h-5 w-7 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-slate-600"
            />
          </div>
        </div>
        <Field label="衬底">
          <div className="w-[150px]">
            <Segmented
              value={labelConfig.backdrop}
              onChange={(value) => onLabelConfigChange({ backdrop: value })}
              options={[
                { value: 'none', label: '无' },
                { value: 'white', label: '白' },
                { value: 'black', label: '黑' },
              ]}
            />
          </div>
        </Field>
        <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
          标号在整块印刷画布上按物理 mm 定位、按 pt 设定字号，因此切换单栏 / 双栏或改动面板尺寸时印刷磅值严格不变。
        </p>
      </Section>

      <Section
        title="印刷质检"
        icon={<ShieldAlert size={12} />}
        action={
          <span className="text-2xs tabular-nums text-slate-400">
            {errorCount > 0
              ? `${errorCount} 项不通过`
              : warnCount > 0
                ? `${warnCount} 项提醒`
                : '全部通过'}
          </span>
        }
      >
        <div className="space-y-1.5">
          {checks.map((check) => (
            <div
              key={check.id}
              className="flex gap-2 rounded border border-slate-200 bg-slate-50/70 px-2 py-1.5 dark:border-slate-800 dark:bg-[#14171d]"
            >
              <span className="mt-[1px] shrink-0">{severityIcon(check.severity)}</span>
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-slate-700 dark:text-slate-200">
                  {check.title}
                </div>
                <div className="mt-0.5 text-2xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {check.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="物理标尺（Scale Bar）"
        icon={<Ruler size={12} />}
        action={
          <button
            type="button"
            className={`fs-btn h-6 px-2 ${scaleBarConfig.enabled ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
            onClick={() => onScaleBarConfigChange({ enabled: !scaleBarConfig.enabled })}
            aria-pressed={scaleBarConfig.enabled}
          >
            {scaleBarConfig.enabled ? '已显示' : '已隐藏'}
          </button>
        }
      >
        <div className="text-2xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          ① 物理校准（µm / px）
        </div>
        {selectedFigure ? (
          <>
            <div className="fs-field">
              <span className="fs-label">当前校准</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                {selectedFigure.umPerPx && selectedFigure.umPerPx > 0
                  ? `${selectedFigure.umPerPx.toPrecision(4)} µm/px`
                  : '未校准'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <NumberInput
                value={calibUM}
                min={0.001}
                max={100000}
                step={0.5}
                suffix="µm"
                className="flex-1"
                onChange={setCalibUM}
              />
              <span className="shrink-0 text-2xs text-slate-400">对应</span>
              <NumberInput
                value={calibPx}
                min={1}
                max={100000}
                step={1}
                suffix="px"
                className="flex-1"
                onChange={setCalibPx}
              />
            </div>
            <button
              type="button"
              className="fs-btn h-6 w-full"
              disabled={calibPx <= 0 || calibUM <= 0}
              onClick={() => onFigureChange(selectedFigure.id, { umPerPx: calibUM / calibPx })}
            >
              按已知标尺反推校准
            </button>
          </>
        ) : (
          <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs text-slate-400 dark:bg-[#14171d]">
            选中一个含图片的面板即可进行物理校准
          </p>
        )}

        <div className="mt-1 text-2xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          ② 选中面板标尺
        </div>
        {selectedPanel && selectedFigure && panelBar ? (
          <>
            <Field label="该面板标尺">
              <button
                type="button"
                className={`fs-btn h-6 px-2 ${panelBar.enabled ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
                onClick={() =>
                  onPanelScaleBarChange(selectedPanel.id, { enabled: !panelBar.enabled })
                }
              >
                {panelBar.enabled ? '已显示' : '已隐藏'}
              </button>
            </Field>
            <Field label="代表的物理长度">
              <NumberInput
                value={panelBar.lengthUM}
                min={0.01}
                max={1000000}
                step={0.5}
                suffix="µm"
                className="w-[104px]"
                onChange={(value) => onPanelScaleBarChange(selectedPanel.id, { lengthUM: value })}
              />
            </Field>
            <div className="flex items-center gap-1">
              <span className="fs-label shrink-0">快速取值</span>
              <div className="flex flex-1 flex-wrap items-center justify-end gap-1">
                {[1, 2, 5, 10, 20, 50, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`fs-btn h-6 px-1.5 text-2xs ${Math.abs(panelBar.lengthUM - v) < 1e-6 ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
                    onClick={() => onPanelScaleBarChange(selectedPanel.id, { lengthUM: v })}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <span className="fs-label shrink-0">快捷</span>
              <button
                type="button"
                className="fs-btn h-6 px-2"
                onClick={() => onPanelScaleBarChange(selectedPanel.id, { lengthUM: suggestUM })}
              >
                推荐 {formatPhysicalLength(suggestUM)}
              </button>
              <button
                type="button"
                className="fs-btn h-6 px-2"
                onClick={() =>
                  onPanelScaleBarChange(selectedPanel.id, {
                    lengthUM: niceScaleLength(panelBar.lengthUM / 2),
                  })
                }
              >
                ÷2
              </button>
              <button
                type="button"
                className="fs-btn h-6 px-2"
                onClick={() =>
                  onPanelScaleBarChange(selectedPanel.id, {
                    lengthUM: niceScaleLength(panelBar.lengthUM * 2),
                  })
                }
              >
                ×2
              </button>
            </div>
            <Readout
              label="印刷长度"
              value={printedBarMM > 0 ? `${round1(printedBarMM)} mm` : '—'}
              hint="随放大倍率换算"
            />
          </>
        ) : (
          <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs text-slate-400 dark:bg-[#14171d]">
            选中面板后可设置该面板标尺代表的物理长度
          </p>
        )}

        <div className="mt-1 text-2xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          ③ 全局外观
        </div>
        <Field label="位置">
          <div className="w-[176px]">
            <Segmented
              value={scaleBarConfig.position}
              onChange={(value) => onScaleBarConfigChange({ position: value })}
              options={[
                { value: 'tl', label: '左上' },
                { value: 'tr', label: '右上' },
                { value: 'bl', label: '左下' },
                { value: 'br', label: '右下' },
              ]}
            />
          </div>
        </Field>
        <Field label="线宽">
          <NumberInput
            value={scaleBarConfig.thicknessMM}
            min={0.1}
            max={1.5}
            step={0.05}
            suffix="mm"
            className="w-[80px]"
            onChange={(value) => onScaleBarConfigChange({ thicknessMM: value })}
          />
          <button
            type="button"
            className={`fs-btn h-6 px-2 ${scaleBarConfig.outline ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
            onClick={() => onScaleBarConfigChange({ outline: !scaleBarConfig.outline })}
            title="在深浅背景上都可读：为标尺描一圈对比色"
          >
            描边
          </button>
        </Field>
        <Field label="文字字号">
          <NumberInput
            value={scaleBarConfig.fontPt}
            min={6}
            max={12}
            step={0.5}
            suffix="pt"
            className="w-[80px]"
            onChange={(value) => onScaleBarConfigChange({ fontPt: value })}
          />
          <button
            type="button"
            className="fs-btn h-6 px-2"
            onClick={() => onScaleBarConfigChange({ bold: !scaleBarConfig.bold })}
            aria-pressed={scaleBarConfig.bold}
            title="粗体"
          >
            <span className="font-bold">B</span>
          </button>
          <button
            type="button"
            className={`fs-btn h-6 px-2 ${scaleBarConfig.showLabel ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
            onClick={() => onScaleBarConfigChange({ showLabel: !scaleBarConfig.showLabel })}
          >
            {scaleBarConfig.showLabel ? '带文字' : '仅线条'}
          </button>
        </Field>
        <div className="fs-field">
          <span className="fs-label">字体 / 颜色</span>
          <div className="flex items-center gap-1.5">
            <div className="w-[104px]">
              <Select
                value={scaleBarConfig.font}
                onChange={(value) => onScaleBarConfigChange({ font: value })}
                options={LABEL_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
              />
            </div>
            {['#ffffff', '#111111', '#e11d48', '#0ea5e9'].map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                onClick={() => onScaleBarConfigChange({ color: c })}
                className={`h-5 w-5 rounded border ${
                  scaleBarConfig.color.toLowerCase() === c
                    ? 'border-cyan-500 ring-2 ring-cyan-500/40'
                    : 'border-slate-300 dark:border-slate-600'
                }`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
        <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
          标尺印刷长度 = 物理长度 ÷ 校准 × 面板显示缩放；线宽按 mm、文字按 pt 渲染，因此放大或切换单栏 / 双栏后物理含义与印刷字号严格不变。
        </p>
      </Section>

      <Section
        title="局部放大连线框（Inset）"
        icon={<ScanSearch size={12} />}
        action={
          <button
            type="button"
            className="fs-btn fs-btn-accent h-6 px-2"
            onClick={onAddInset}
            disabled={filled.length === 0}
            title="以选中面板为源，新增一个局部放大框"
          >
            <Plus size={11} />
            新增
          </button>
        }
      >
        {insets.length === 0 ? (
          <p className="rounded bg-slate-50 px-2 py-2 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
            选中一个含图片的面板，点击「新增」即可从该面板裁一块 ROI 放大显示，并自动用折线相连（QuickFigures Inset Tool 范式）。
          </p>
        ) : (
          <>
            <div className="space-y-1">
              {insets.map((inset) => {
                const srcIdx = panels.findIndex((p) => p.id === inset.sourcePanelId)
                const src = srcIdx >= 0 ? panels[srcIdx] : null
                const on = inset.id === selectedInset?.id
                return (
                  <div
                    key={inset.id}
                    className={`flex items-center gap-2 rounded border px-2 py-1.5 ${
                      on
                        ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-500/10'
                        : 'border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-[#14171d]'
                    }`}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => onSelectInset(inset.id)}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-[2px]"
                        style={{ background: inset.color }}
                      />
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {src ? formatLabel(src.label, labelConfig.style) : '—'}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-2xs text-slate-500 dark:text-slate-400">
                        ROI {Math.round(inset.roi.w * 100)}% × {Math.round(inset.roi.h * 100)}%
                      </span>
                    </button>
                    <button
                      type="button"
                      className="fs-btn h-6 w-6 shrink-0 px-0 text-rose-600 dark:text-rose-400"
                      onClick={() => onRemoveInset(inset.id)}
                      title="删除该放大框"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                )
              })}
            </div>

            {selectedInset ? (
              <>
                <Field label="连接折线">
                  <button
                    type="button"
                    className={`fs-btn h-6 px-2 ${selectedInset.connect ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : ''}`}
                    onClick={() =>
                      onInsetChange(selectedInset.id, { connect: !selectedInset.connect })
                    }
                  >
                    {selectedInset.connect ? '已开启' : '已关闭'}
                  </button>
                </Field>
                <Field label="边框线宽">
                  <NumberInput
                    value={selectedInset.borderMM}
                    min={0.1}
                    max={1.5}
                    step={0.05}
                    suffix="mm"
                    className="w-[80px]"
                    onChange={(value) => onInsetChange(selectedInset.id, { borderMM: value })}
                  />
                </Field>
                <Field label="放大框宽度">
                  <NumberInput
                    value={Math.round(selectedInset.wMM * 10) / 10}
                    min={4}
                    max={Math.max(8, computed.canvasW)}
                    step={0.5}
                    suffix="mm"
                    className="w-[80px]"
                    onChange={(value) => onInsetChange(selectedInset.id, { wMM: value })}
                  />
                </Field>
                <div className="fs-field">
                  <span className="fs-label">颜色</span>
                  <div className="flex items-center gap-1.5">
                    {['#e11d48', '#0ea5e9', '#111111', '#16a34a'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        title={c}
                        onClick={() => onInsetChange(selectedInset.id, { color: c })}
                        className={`h-5 w-5 rounded border ${
                          selectedInset.color.toLowerCase() === c
                            ? 'border-cyan-500 ring-2 ring-cyan-500/40'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                        style={{ background: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={selectedInset.color}
                      onChange={(event) =>
                        onInsetChange(selectedInset.id, { color: event.target.value })
                      }
                      className="h-5 w-7 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-slate-600"
                    />
                  </div>
                </div>
                <Readout
                  label="源图 ROI"
                  value={`${Math.round(selectedInset.roi.w * 100)}% × ${Math.round(
                    selectedInset.roi.h * 100,
                  )}%${
                    insetSourceFigure
                      ? ` · ${Math.round(selectedInset.roi.w * insetSourceFigure.width)}×${Math.round(
                          selectedInset.roi.h * insetSourceFigure.height,
                        )} px`
                      : ''
                  }`}
                />
                <button
                  type="button"
                  className="fs-btn h-6 w-full"
                  disabled={!insetSourceFigure}
                  onClick={() =>
                    onInsetChange(selectedInset.id, {
                      roi: {
                        x: (1 - selectedInset.roi.w) / 2,
                        y: (1 - selectedInset.roi.h) / 2,
                        w: selectedInset.roi.w,
                        h: selectedInset.roi.h,
                      },
                    })
                  }
                >
                  ROI 居中
                </button>
                <p className="rounded bg-slate-50 px-2 py-1.5 text-2xs leading-relaxed text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
                  画布上拖动放大框可移动，选中后拖右下角调整宽度。拖动源面板上的虚线区域移动 ROI，拖其右下角调整 ROI 大小。放大框高度始终锁定 ROI 源图比例，绝不拉伸。
                </p>
              </>
            ) : null}
          </>
        )}
      </Section>
    </aside>
  )
}
