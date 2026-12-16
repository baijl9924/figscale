import { useRef, useState } from 'react'
import { Plus, Trash2, Upload, Wand2 } from 'lucide-react'
import {
  ASPECT_PRESETS,
  CUSTOM_JOURNAL_ID,
  LAYOUT_TEMPLATES,
  findJournal,
  type SpanningLayoutTemplate,
} from '../lib/journals'
import { formatPhysicalLength } from '../lib/scalebar'
import { DEMO_SCENES, type DemoSceneId } from '../lib/samples'
import type { FigureItem, LayoutState } from '../types'
import { Field, NumberInput, SectionBlock, Segmented } from './ui'

interface LeftPanelProps {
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

  const W = 44
  const H = 28
  const gap = 2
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
          rx={1.5}
          className={
            b.cs > 1 || b.rs > 1
              ? 'fill-[#2563eb]/25 stroke-[#2563eb]'
              : 'fill-current opacity-20 stroke-current'
          }
          strokeWidth={0.9}
        />
      ))}
    </svg>
  )
}

export function LeftPanel({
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
  const inputRef = useRef<HTMLInputElement>(null)
  const journal = findJournal(layout.journalId)

  return (
    <aside className="studio-surface flex w-[236px] shrink-0 flex-col border-r">
      {/* 双标签页切换 */}
      <div className="flex border-b border-[#d4d6dc] px-2 pt-2 dark:border-[#2e313a]">
        <button
          type="button"
          onClick={() => setTab('assets')}
          className={`flex-1 border-b-2 pb-1.5 text-[11.5px] font-medium transition-colors ${
            tab === 'assets'
              ? 'border-[#2563eb] text-[#18191d] dark:text-[#f2f4f8]'
              : 'border-transparent text-[#6b707d] hover:text-[#18191d] dark:hover:text-[#eceef2]'
          }`}
        >
          素材图库 ({figures.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('layout')}
          className={`flex-1 border-b-2 pb-1.5 text-[11.5px] font-medium transition-colors ${
            tab === 'layout'
              ? 'border-[#2563eb] text-[#18191d] dark:text-[#f2f4f8]'
              : 'border-transparent text-[#6b707d] hover:text-[#18191d] dark:hover:text-[#eceef2]'
          }`}
        >
          版式网格
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'assets' ? (
          <>
            <SectionBlock title="导入本地实验图">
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
                className={`cursor-pointer rounded-[4px] border border-dashed px-2.5 py-3 text-center transition-colors ${
                  dragOver
                    ? 'border-[#2563eb] bg-[#2563eb]/10'
                    : 'border-[#c3c7d1] bg-white hover:border-[#2563eb] dark:border-[#393d4a] dark:bg-[#17191e]'
                }`}
              >
                <Upload size={14} className="mx-auto mb-1 text-[#6b707d]" />
                <div className="text-[11.5px] font-medium text-[#22242a] dark:text-[#e2e5ec]">
                  拖入或选择图片
                </div>
                <div className="mt-0.5 text-[10px] text-[#787d8a]">
                  TIF(含电镜标尺) · PNG · JPG · SVG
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
            </SectionBlock>

            <SectionBlock
              title="内置科研场景"
              action={
                <button
                  type="button"
                  onClick={onClearAll}
                  className="text-[10.5px] text-[#6b707d] hover:text-[#dc2626]"
                  title="清空画布与图库"
                >
                  清空
                </button>
              }
            >
              <div className="space-y-1">
                {DEMO_SCENES.map((scene) => {
                  const active = activeSceneId === scene.id
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      disabled={busy}
                      onClick={() => onLoadScene(scene.id)}
                      className={`w-full rounded-[4px] border px-2 py-1.5 text-left transition-colors ${
                        active
                          ? 'border-[#2563eb] bg-[#2563eb]/10 text-[#18191d] dark:text-white'
                          : 'border-[#d8dae0] bg-white hover:border-[#adb2bf] dark:border-[#30343e] dark:bg-[#23262d]'
                      }`}
                    >
                      <div className="text-[11.5px] font-medium">{scene.title}</div>
                      <div className="mt-0.5 text-[10px] text-[#6b707d] dark:text-[#969ba8]">
                        {scene.desc}
                      </div>
                    </button>
                  )
                })}
              </div>
            </SectionBlock>

            <SectionBlock title="已载入素材">
              {figures.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-[#787d8a]">
                  拖入本地图片或选择上方科研场景
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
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
                          fig.calibrationSource ? `\n${fig.calibrationSource}` : '\n未校准物理标尺'
                        }`}
                        className={`group relative cursor-pointer overflow-hidden rounded-[4px] border bg-white transition-colors dark:bg-[#17191e] ${
                          armed
                            ? 'border-[#2563eb] ring-1 ring-[#2563eb]'
                            : 'border-[#d4d6dc] hover:border-[#8f95a3] dark:border-[#323640]'
                        }`}
                      >
                        <div className="checkerboard aspect-[4/3] w-full">
                          <img
                            src={fig.previewUrl}
                            alt={fig.name}
                            className="h-full w-full object-contain"
                            draggable={false}
                          />
                        </div>
                        <div className="border-t border-[#e5e7ec] px-1.5 py-1 dark:border-[#2a2d36]">
                          <div className="truncate text-[10.5px] font-medium text-[#22242a] dark:text-[#e2e5ec]">
                            {fig.name}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[9.5px] tabular-nums text-[#787d8a]">
                            <span>
                              {fig.width}×{fig.height}
                            </span>
                            <span
                              className={
                                fig.umPerPx ? 'text-[#15803d] dark:text-[#4ade80]' : 'text-[#8c919e]'
                              }
                            >
                              {fig.umPerPx ? formatPhysicalLength(fig.umPerPx * 100) : '未校准'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          title="从图库移除"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRemoveFigure(fig.id)
                          }}
                          className="absolute right-1 top-1 hidden rounded-[3px] bg-[#18191d]/75 p-0.5 text-white hover:bg-[#dc2626] group-hover:block"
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
                className="fs-btn fs-btn-primary h-[30px] w-full"
                onClick={onSmartLayout}
              >
                <Wand2 size={13} />
                Smart Layout 自动寻优
              </button>
            </SectionBlock>

            <SectionBlock title="跨栏与网格模板">
              <div className="grid grid-cols-2 gap-1.5">
                {LAYOUT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="flex flex-col items-center gap-1 rounded-[4px] border border-[#d4d6dc] bg-white px-1.5 py-2 text-[#4b4f5a] transition-colors hover:border-[#2563eb] hover:text-[#18191d] dark:border-[#323640] dark:bg-[#23262d] dark:text-[#a2a7b4] dark:hover:border-[#3b82f6] dark:hover:text-white"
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
                <button type="button" className="fs-btn h-[22px] px-1.5 text-[10.5px]" onClick={onAddPanel}>
                  <Plus size={11} />
                  槽位 ({panelCount})
                </button>
              }
            >
              <Field label="印刷宽">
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
                  value={layout.grid.marginMM}
                  min={0}
                  max={20}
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
