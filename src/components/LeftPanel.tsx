import { useEffect, useRef, useState } from 'react'
import { Plus, ShieldAlert, Trash2, Upload, Wand2, X } from 'lucide-react'
import {
  ASPECT_PRESETS,
  CUSTOM_JOURNAL_ID,
  LAYOUT_TEMPLATES,
  findJournal,
  type SpanningLayoutTemplate,
} from '../lib/journals'
import { DEMO_SCENES, type DemoSceneId } from '../lib/samples'
import type { FigureItem, LayoutState } from '../types'
import { Field, NumberInput, SectionBlock, Segmented } from './ui'

interface LeftPanelProps {
  width: number
  isDrawer?: boolean
  onCloseDrawer?: () => void
  figures: FigureItem[]
  armedFigureId: string | null
  layout: LayoutState
  panelCount: number
  busy: boolean
  activeSceneId: DemoSceneId | null
  onLoadScene: (sceneId: DemoSceneId) => void
  onImportFiles: (files: File[]) => void
  onArmFigure: (id: string | null) => void
  onRemoveFigure: (id: string) => void
  onClearAll: () => void
  onApplyTemplate: (template: SpanningLayoutTemplate) => void
  onSmartLayout: () => void
  onAddPanel: () => void
  onLayoutChange: (patch: Partial<LayoutState>) => void
  onGridChange: (patch: Partial<LayoutState['grid']>) => void
}

const COMPACT_SCENE_LABELS: Record<DemoSceneId, { short: string; tag: string }> = {
  'nature-hero': { short: 'Nature 1+2', tag: '跨行焦点' },
  'split-channel': { short: 'PLOS 拆通道', tag: '单通道灰度' },
  'cell-blot-span': { short: 'Cell 通栏', tag: 'Blot+显微' },
  'integrity-audit': { short: '诚信排雷', tag: '查重+过曝' },
}

/** 12×12 结构微缩矢量图标（用真实版式几何取代无意义的装饰星星） */
function SceneMiniIcon({ sceneId, active }: { sceneId: DemoSceneId; active: boolean }) {
  if (sceneId === 'integrity-audit') {
    return (
      <ShieldAlert
        size={12}
        className={
          active ? 'shrink-0 text-[#fca5a5]' : 'shrink-0 text-[#dc2626] dark:text-[#f87171]'
        }
      />
    )
  }
  const tone = active
    ? 'text-[#93c5fd]'
    : 'text-[#7c8496] opacity-75 group-hover:opacity-100 dark:text-[#868fa2]'
  if (sceneId === 'nature-hero') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={`shrink-0 ${tone}`} aria-hidden="true">
        <rect x="0.75" y="1.25" width="6.25" height="9.5" rx="1" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1" />
        <rect x="8.25" y="1.25" width="3" height="4" rx="0.8" stroke="currentColor" strokeWidth="1" />
        <rect x="8.25" y="6.75" width="3" height="4" rx="0.8" stroke="currentColor" strokeWidth="1" />
      </svg>
    )
  }
  if (sceneId === 'split-channel') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={`shrink-0 ${tone}`} aria-hidden="true">
        <rect x="0.75" y="2" width="2.75" height="8" rx="0.8" stroke="currentColor" strokeWidth="1" />
        <rect x="4.6" y="2" width="2.75" height="8" rx="0.8" stroke="currentColor" strokeWidth="1" />
        <rect x="8.5" y="2" width="2.75" height="8" rx="0.8" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1" />
      </svg>
    )
  }
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={`shrink-0 ${tone}`} aria-hidden="true">
      <rect x="0.75" y="1.25" width="10.5" height="4" rx="0.9" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1" />
      <rect x="0.75" y="6.75" width="2.8" height="4" rx="0.8" stroke="currentColor" strokeWidth="1" />
      <rect x="4.6" y="6.75" width="2.8" height="4" rx="0.8" stroke="currentColor" strokeWidth="1" />
      <rect x="8.45" y="6.75" width="2.8" height="4" rx="0.8" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

/** 渲染跨越行列的极简版式 SVG 示意图 */
function TemplateThumb({ template }: { template: SpanningLayoutTemplate }) {
  const cols = template.cols
  const occupied: boolean[][] = []
  const boxes: Array<{ r: number; c: number; rs: number; cs: number }> = []
  let maxR = 1

  for (const s of template.slots) {
    let placed = false
    let r = 0
    let c = 0
    while (!placed && r < 10) {
      let ok = c + s.colSpan <= cols
      if (ok) {
        for (let dr = 0; dr < s.rowSpan && ok; dr++) {
          for (let dc = 0; dc < s.colSpan; dc++) {
            if (occupied[r + dr]?.[c + dc]) ok = false
          }
        }
      }
      if (ok) {
        for (let dr = 0; dr < s.rowSpan; dr++) {
          if (!occupied[r + dr]) occupied[r + dr] = []
          for (let dc = 0; dc < s.colSpan; dc++) occupied[r + dr][c + dc] = true
        }
        boxes.push({ r, c, rs: s.rowSpan, cs: s.colSpan })
        maxR = Math.max(maxR, r + s.rowSpan)
        placed = true
      } else {
        c++
        if (c >= cols) {
          c = 0
          r++
        }
      }
    }
  }

  const W = 48
  const H = 30
  const gap = 2.5
  const cw = (W - gap * (cols - 1)) / cols
  const ch = (H - gap * (maxR - 1)) / maxR

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0">
      {boxes.map((b, i) => (
        <rect
          key={i}
          x={b.c * (cw + gap)}
          y={b.r * (ch + gap)}
          width={b.cs * cw + (b.cs - 1) * gap}
          height={b.rs * ch + (b.rs - 1) * gap}
          rx={2}
          className={
            b.cs > 1 || b.rs > 1
              ? 'fill-[#3b82f6]/25 stroke-[#3b82f6]'
              : 'fill-current opacity-20 stroke-current'
          }
          strokeWidth={1}
        />
      ))}
    </svg>
  )
}

function formatPixelScale(umPerPx: number): string {
  if (umPerPx >= 1) return `${Math.round(umPerPx * 10) / 10} µm/px`
  const nm = umPerPx * 1000
  return nm >= 1 ? `${nm.toFixed(1)} nm/px` : `${nm.toFixed(2)} nm/px`
}

export function LeftPanel({
  width,
  isDrawer = false,
  onCloseDrawer,
  figures,
  armedFigureId,
  layout,
  panelCount,
  busy,
  activeSceneId,
  onLoadScene,
  onImportFiles,
  onArmFigure,
  onRemoveFigure,
  onClearAll,
  onApplyTemplate,
  onSmartLayout,
  onAddPanel,
  onLayoutChange,
  onGridChange,
}: LeftPanelProps) {
  const [tab, setTab] = useState<'assets' | 'layout'>('assets')
  const [dragOver, setDragOver] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const journal = findJournal(layout.journalId)
  const maxSafeMargin = Math.max(0, Math.min(20, Math.floor((layout.widthMM - 12) / 2)))

  useEffect(() => {
    if (!confirmClear) return
    const timer = window.setTimeout(() => setConfirmClear(false), 3500)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  return (
    <aside
      className={`studio-surface flex shrink-0 flex-col border-r ${
        isDrawer ? 'fixed bottom-0 left-0 top-[48px] z-40 max-w-[85vw] shadow-popover' : ''
      }`}
      style={{ width }}
    >
      {/* 精致分段胶囊切换 */}
      <div className="flex items-center gap-1.5 border-b border-[#eceef2] p-2.5 dark:border-white/[0.06]">
        <div className="fs-seg flex-1">
          <button
            type="button"
            data-active={tab === 'assets'}
            onClick={() => setTab('assets')}
            className="fs-seg-item flex-1"
          >
            素材图库 ({figures.length})
          </button>
          <button
            type="button"
            data-active={tab === 'layout'}
            onClick={() => setTab('layout')}
            className="fs-seg-item flex-1"
          >
            版式网格
          </button>
        </div>
        {isDrawer && onCloseDrawer ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="关闭左侧栏"
            className="fs-btn-ghost h-[28px] w-[28px] shrink-0 p-0"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'assets' ? (
          <>
            {/* 紧凑单行本地上传区 */}
            <div className="border-b border-[#eceef2] px-3.5 py-3 dark:border-white/[0.06]">
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  const files = Array.from(e.dataTransfer.files)
                  if (files.length) onImportFiles(files)
                }}
                onClick={() => inputRef.current?.click()}
                className={`flex cursor-pointer items-center gap-2.5 rounded-[8px] border border-dashed px-3 py-2.5 transition-colors ${
                  dragOver
                    ? 'border-[#3b82f6] bg-[#3b82f6]/10'
                    : 'border-[#cfd3dd] bg-[#f1f2f5]/75 hover:border-[#8c94a6] hover:bg-[#eceef2] dark:border-white/[0.12] dark:bg-[#1a1d24] dark:hover:border-white/[0.24] dark:hover:bg-[#20242e]'
                }`}
              >
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-[6px] bg-white text-[#525763] shadow-sm dark:bg-white/[0.07] dark:text-[#c7cdd9]">
                  <Upload size={13} />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#181b24] dark:text-[#eef1f6]">
                    导入本地实验图
                  </div>
                  <div className="truncate text-[10.5px] text-[#757d8f] dark:text-[#80889b]">
                    TIF · PNG · JPG · SVG
                  </div>
                </div>
              </div>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,.svg,.tif,.tiff,image/*"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length) onImportFiles(files)
                  e.target.value = ''
                }}
              />
            </div>

            {/* 紧凑 2×2 科研演示场景速切（释放 60% 侧栏空间给素材图库） */}
            <SectionBlock
              title="示例科研场景"
              action={
                <button
                  type="button"
                  onClick={() => {
                    if (confirmClear) {
                      setConfirmClear(false)
                      onClearAll()
                    } else {
                      setConfirmClear(true)
                    }
                  }}
                  className={
                    confirmClear
                      ? 'rounded-[4px] bg-[#dc2626] px-1.5 py-0.5 text-[10.5px] font-semibold text-white'
                      : 'text-[10.5px] font-medium text-[#7c8290] transition-colors hover:text-[#dc2626] dark:hover:text-[#f87171]'
                  }
                  title={confirmClear ? '再次点击确认清空全部图版与素材（支持 Ctrl+Z 撤销）' : '清空画布与图库'}
                >
                  {confirmClear ? '确认清空?' : '清空'}
                </button>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                {DEMO_SCENES.map((scene) => {
                  const active = activeSceneId === scene.id
                  const meta = COMPACT_SCENE_LABELS[scene.id]
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      disabled={busy}
                      title={`${scene.title}：${scene.desc}`}
                      onClick={() => onLoadScene(scene.id)}
                      className={`group flex flex-col items-start rounded-[8px] px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border border-[#3b82f6]/65 bg-gradient-to-b from-[#252d3e] to-[#1b2130] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_2px_6px_rgba(0,0,0,0.4)]'
                          : 'fs-btn h-auto flex-col items-start justify-start py-2'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="truncate text-[11.5px] font-semibold tracking-[-0.01em]">
                          {meta.short}
                        </span>
                        <SceneMiniIcon sceneId={scene.id} active={active} />
                      </div>
                      <span
                        className={`mt-0.5 truncate text-[11px] font-normal ${
                          active ? 'text-white/75' : 'text-[#687080] dark:text-[#868fa2]'
                        }`}
                      >
                        {meta.tag}
                      </span>
                    </button>
                  )
                })}
              </div>
            </SectionBlock>

            {/* 宽敞高质感素材卡片网格（像素尺寸与标尺状态绝不换行撞车） */}
            <SectionBlock title="已载入素材">
              {figures.length === 0 ? (
                <div className="rounded-[8px] bg-[#f1f2f5]/70 py-6 text-center text-[11px] text-[#7c8290] dark:bg-[#1a1d24]/60">
                  拖入本地图片或点选上方科研场景
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {figures.map((fig) => {
                    const armed = armedFigureId === fig.id
                    return (
                      <div
                        key={fig.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-figscale-figure', fig.id)
                          e.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={() => onArmFigure(armed ? null : fig.id)}
                        title={`${fig.name} (${fig.width}×${fig.height}px)${
                          fig.calibrationSource
                            ? `\n${fig.calibrationSource}`
                            : fig.nonMicroscopy
                              ? '\n非显微图像（无需物理标尺）'
                              : '\n未校准物理标尺'
                        }`}
                        className={`group relative cursor-pointer overflow-hidden rounded-[8px] bg-[#ffffff] shadow-[0_1px_2px_rgba(15,18,28,0.06)] transition-colors dark:bg-[#1a1e26] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_1px_3px_rgba(0,0,0,0.45)] ${
                          armed
                            ? 'ring-2 ring-[#2563eb] dark:ring-[#3b82f6]'
                            : 'ring-1 ring-inset ring-black/[0.08] hover:ring-black/[0.2] dark:ring-white/[0.08] dark:hover:ring-white/[0.2]'
                        }`}
                      >
                        <div className="checkerboard relative aspect-[4/3] w-full overflow-hidden">
                          <img
                            src={fig.previewUrl}
                            alt={fig.name}
                            className="h-full w-full object-contain"
                            draggable={false}
                          />
                          {fig.umPerPx ? (
                            <span
                              className="absolute bottom-1 right-1 rounded-[4px] bg-[#0c0e13]/85 px-1.5 py-[1px] font-mono text-[9.5px] font-semibold tabular-nums text-[#4ade80] ring-1 ring-inset ring-white/[0.08]"
                              title={`像素物理比例：${formatPixelScale(fig.umPerPx)}`}
                            >
                              {formatPixelScale(fig.umPerPx)}
                            </span>
                          ) : null}
                        </div>
                        <div className="px-2 py-1.5">
                          <div className="truncate text-[11.5px] font-medium text-[#14171f] dark:text-[#eef1f6]">
                            {fig.name}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10.5px] tabular-nums text-[#70788a] dark:text-[#848da1]">
                            <span className="whitespace-nowrap">
                              {fig.width}×{fig.height}
                            </span>
                            {!fig.umPerPx ? (
                              <span className="whitespace-nowrap font-sans text-[10.5px] text-[#9098aa]">
                                {fig.nonMicroscopy ? '免标尺' : '未校准'}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="从图库移除"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveFigure(fig.id)
                          }}
                          className="absolute right-1 top-1 hidden rounded-[4px] bg-[#0e1015]/80 p-1 text-white transition-colors hover:bg-[#dc2626] group-hover:block"
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </SectionBlock>
          </>
        ) : (
          <>
            <SectionBlock title="智能寻优">
              <button
                type="button"
                className="fs-btn fs-btn-primary h-[32px] w-full rounded-[7px]"
                onClick={onSmartLayout}
              >
                <Wand2 size={13} />
                Smart Layout 自动寻优
              </button>
            </SectionBlock>

            <SectionBlock title="跨栏与网格模板">
              <div className="grid grid-cols-2 gap-2">
                {LAYOUT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="flex flex-col items-center gap-1.5 rounded-[8px] bg-[#f1f2f5] px-2 py-2.5 text-[#525763] transition-colors hover:bg-[#e5e7ee] hover:text-[#14161c] dark:bg-[#1a1d24] dark:text-[#969dad] dark:ring-1 dark:ring-inset dark:ring-white/[0.05] dark:hover:bg-[#222631] dark:hover:text-white"
                  >
                    <TemplateThumb template={tpl} />
                    <span className="text-[11px] font-medium">{tpl.label}</span>
                  </button>
                ))}
              </div>
            </SectionBlock>

            <SectionBlock
              title="物理尺寸与网格"
              action={
                <button
                  type="button"
                  className="fs-btn h-[24px] px-2 text-[10.5px]"
                  onClick={onAddPanel}
                >
                  <Plus size={11} />
                  槽位 ({panelCount})
                </button>
              }
            >
              <Field label="印刷宽度">
                <NumberInput
                  value={Math.round(layout.widthMM * 10) / 10}
                  min={30}
                  max={400}
                  step={1}
                  suffix="mm"
                  onChange={(v) =>
                    onLayoutChange({
                      widthMM: v,
                      journalId: v === journal.widthMM ? layout.journalId : CUSTOM_JOURNAL_ID,
                    })
                  }
                />
              </Field>
              <Field label="网格列数">
                <NumberInput
                  value={layout.grid.cols}
                  min={1}
                  max={6}
                  step={1}
                  suffix="列"
                  onChange={(v) => onGridChange({ cols: Math.round(v) })}
                />
              </Field>
              <Field label="面板间距">
                <NumberInput
                  value={layout.grid.gapMM}
                  min={0}
                  max={25}
                  step={0.5}
                  suffix="mm"
                  onChange={(v) => onGridChange({ gapMM: v })}
                />
              </Field>
              <Field label="页边距">
                <NumberInput
                  value={Math.min(layout.grid.marginMM, maxSafeMargin)}
                  min={0}
                  max={maxSafeMargin}
                  step={0.5}
                  suffix="mm"
                  onChange={(v) => onGridChange({ marginMM: v })}
                />
              </Field>
              <Field label="行高策略">
                <Segmented
                  value={layout.aspectMode}
                  onChange={(v) => onLayoutChange({ aspectMode: v })}
                  options={[
                    { value: 'uniform', label: '统一' },
                    { value: 'natural', label: '自然比例' },
                  ]}
                />
              </Field>
              {layout.aspectMode === 'uniform' ? (
                <Field label="单元格比例">
                  <Segmented
                    value={
                      ASPECT_PRESETS.find((a) => Math.abs(a.value - layout.panelAspect) < 0.01)
                        ?.id ?? '4:3'
                    }
                    onChange={(id) => {
                      const p = ASPECT_PRESETS.find((a) => a.id === id)
                      if (p) onLayoutChange({ panelAspect: p.value })
                    }}
                    options={ASPECT_PRESETS.map((a) => ({ value: a.id, label: a.label }))}
                  />
                </Field>
              ) : null}
            </SectionBlock>
          </>
        )}
      </div>
    </aside>
  )
}
