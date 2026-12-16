import { useRef, useState } from 'react'
import {
  Grid2x2,
  Image as ImageIcon,
  Images,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import type { FigureItem, LayoutState } from '../types'
import { GRID_PRESETS, JOURNAL_PRESETS, CUSTOM_JOURNAL_ID, findJournal } from '../lib/journals'
import { NumberInput, Section, Select } from './ui'

interface LeftPanelProps {
  figures: FigureItem[]
  armedFigureId: string | null
  layout: LayoutState
  panelCount: number
  busy: boolean
  onLoadSamples: () => void
  onImportFiles: (files: File[]) => void
  onArmFigure: (id: string | null) => void
  onRemoveFigure: (id: string) => void
  onAddPanel: () => void
  onLayoutChange: (patch: Partial<LayoutState>) => void
  onGridChange: (patch: Partial<LayoutState['grid']>) => void
}

export function LeftPanel({
  figures,
  armedFigureId,
  layout,
  panelCount,
  busy,
  onLoadSamples,
  onImportFiles,
  onArmFigure,
  onRemoveFigure,
  onAddPanel,
  onLayoutChange,
  onGridChange,
}: LeftPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const journal = findJournal(layout.journalId)
  const activeGridId =
    GRID_PRESETS.find((g) => g.rows === layout.grid.rows && g.cols === layout.grid.cols)?.id ?? 'custom'

  return (
    <aside className="flex w-[290px] shrink-0 flex-col overflow-y-auto border-r border-slate-300 bg-white dark:border-slate-800 dark:bg-[#101319]">
      <Section title="科研演示样本" icon={<Sparkles size={12} />}>
        <button
          type="button"
          className="fs-btn fs-btn-accent h-8 w-full"
          onClick={onLoadSamples}
          disabled={busy}
        >
          <Sparkles size={13} />
          一键加载科研演示样本
        </button>
        <p className="text-2xs leading-relaxed text-slate-400 dark:text-slate-500">
          纯代码 Canvas 离屏合成 4 张 1200×900 仿真图（SEM 微球 / SEM 晶格 / 荧光双通道 / IHC
          对比），自动排入 2×2 Nature 双栏 183mm 画布，全程无外部图片请求。
        </p>
      </Section>

      <Section title="本地导入" icon={<Upload size={12} />}>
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
          className={`cursor-pointer rounded-md border border-dashed px-3 py-4 text-center transition ${
            dragOver
              ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-500/10'
              : 'border-slate-300 bg-slate-50 hover:border-cyan-400 hover:bg-cyan-50/40 dark:border-slate-700 dark:bg-[#14171d] dark:hover:border-cyan-600 dark:hover:bg-cyan-500/5'
          }`}
        >
          <Upload size={16} className="mx-auto mb-1.5 text-slate-400" />
          <p className="text-[12px] font-medium text-slate-600 dark:text-slate-300">
            拖入图片或点击选择
          </p>
          <p className="mt-1 text-2xs text-slate-400">
            PNG · JPG · WebP，以及经 utif2 本地解码的 TIF / TIFF
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.tif,.tiff,image/png,image/jpeg,image/webp,image/tiff"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            if (files.length) onImportFiles(files)
            e.target.value = ''
          }}
        />
      </Section>

      <Section
        title="图库"
        icon={<Images size={12} />}
        action={
          <span className="text-2xs tabular-nums text-slate-400">{figures.length} 张</span>
        }
      >
        {figures.length === 0 ? (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-6 text-center text-2xs text-slate-400 dark:border-slate-800 dark:bg-[#14171d]">
            <ImageIcon size={18} className="mx-auto mb-1.5 opacity-50" />
            暂无图片，先加载演示样本或导入本地图片
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {figures.map((figure) => {
              const armed = armedFigureId === figure.id
              return (
                <div
                  key={figure.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-figscale-figure', figure.id)
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onClick={() => onArmFigure(armed ? null : figure.id)}
                  title={`${figure.name} · ${figure.width}×${figure.height}px${
                    armed ? '\n已就绪，点击画布中的空面板即可放入' : ''
                  }`}
                  className={`group relative cursor-pointer overflow-hidden rounded border bg-slate-100 transition dark:bg-[#14171d] ${
                    armed
                      ? 'border-cyan-500 ring-2 ring-cyan-500/40'
                      : 'border-slate-200 hover:border-cyan-400 dark:border-slate-700'
                  }`}
                >
                  <div className="checkerboard aspect-[4/3] w-full">
                    <img
                      src={figure.previewUrl}
                      alt={figure.name}
                      className="h-full w-full object-contain"
                      draggable={false}
                    />
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/78 to-transparent px-1.5 pb-1 pt-4">
                    <div className="truncate text-3xs font-medium text-white">{figure.name}</div>
                  </div>
                  <button
                    type="button"
                    title="从图库移除"
                    onClick={(e) => {
                      e.stopPropagation()
                      onRemoveFigure(figure.id)
                    }}
                    className="absolute right-1 top-1 hidden rounded bg-black/55 p-1 text-white hover:bg-rose-600 group-hover:block"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
        {armedFigureId ? (
          <p className="rounded bg-cyan-50 px-2 py-1 text-2xs text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300">
            已选中图片，点击画布中的空面板即可置入；也可直接把缩略图拖到面板上。
          </p>
        ) : null}
      </Section>

      <Section title="期刊与布局" icon={<Layers size={12} />}>
        <div className="fs-field">
          <span className="fs-label">期刊预设</span>
          <div className="w-[148px]">
            <Select
              value={layout.journalId}
              onChange={(value) => {
                const preset = findJournal(value)
                onLayoutChange({
                  journalId: value,
                  widthMM: value === CUSTOM_JOURNAL_ID ? layout.widthMM : preset.widthMM,
                })
              }}
              options={JOURNAL_PRESETS.map((j) => ({
                value: j.id,
                label: `${j.label} · ${j.widthMM}mm`,
                group: j.group === j.label ? undefined : j.group,
              }))}
            />
          </div>
        </div>

        <div className="fs-field">
          <span className="fs-label">印刷宽度</span>
          <NumberInput
            value={Math.round(layout.widthMM * 10) / 10}
            min={20}
            max={500}
            step={1}
            suffix="mm"
            onChange={(value) =>
              onLayoutChange({ widthMM: value, journalId: value === journal.widthMM ? layout.journalId : CUSTOM_JOURNAL_ID })
            }
          />
        </div>

        <div className="fs-field items-start pt-1">
          <span className="fs-label pt-1">网格布局</span>
          <div className="flex flex-wrap justify-end gap-1">
            {GRID_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`fs-btn h-6 px-2 text-[11px] ${
                  activeGridId === preset.id
                    ? 'border-cyan-500 bg-cyan-50 text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300'
                    : ''
                }`}
                onClick={() => onGridChange({ rows: preset.rows, cols: preset.cols })}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="fs-field">
          <span className="fs-label">自定义行列</span>
          <div className="flex items-center gap-1">
            <NumberInput
              value={layout.grid.rows}
              min={1}
              max={8}
              onChange={(value) => onGridChange({ rows: Math.round(value) })}
              className="w-[64px]"
            />
            <span className="text-2xs text-slate-400">×</span>
            <NumberInput
              value={layout.grid.cols}
              min={1}
              max={8}
              onChange={(value) => onGridChange({ cols: Math.round(value) })}
              className="w-[64px]"
            />
          </div>
        </div>

        <div className="fs-field">
          <span className="fs-label">面板间距</span>
          <NumberInput
            value={layout.grid.gapMM}
            min={0}
            max={40}
            step={0.5}
            suffix="mm"
            onChange={(value) => onGridChange({ gapMM: value })}
          />
        </div>

        <div className="fs-field">
          <span className="fs-label">面板管理</span>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              共 {panelCount} 个
            </span>
            <button
              type="button"
              className="fs-btn h-6 px-2"
              onClick={onAddPanel}
              title="在末尾追加一个空面板，标号自动重排"
            >
              <Plus size={12} />
              新增面板
            </button>
          </div>
        </div>

        <div className="flex items-start gap-1.5 rounded bg-slate-50 px-2 py-1.5 text-2xs text-slate-500 dark:bg-[#14171d] dark:text-slate-400">
          <Grid2x2 size={11} className="mt-[1px] shrink-0" />
          <span>
            当前 {layout.grid.rows} × {layout.grid.cols} · 画布宽度 {journal.widthMM}mm（严格按 mm
            定义，画布高度随面板比例自动推导）
          </span>
        </div>
      </Section>
    </aside>
  )
}
