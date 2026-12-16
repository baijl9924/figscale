import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Download, Moon, Ruler, ShieldCheck, Sparkles, Sun } from 'lucide-react'
import type { ThemeMode } from '../hooks/useTheme'
import { EXPORT_DPI_OPTIONS, exportPixelSize } from '../lib/export'

export function TopBar({
  theme,
  onToggleTheme,
  onLoadSamples,
  onExport,
  canvasW,
  canvasH,
  busy,
  themeLabel,
}: {
  theme: ThemeMode
  onToggleTheme: () => void
  onLoadSamples: () => void
  onExport: (dpi: number) => void
  canvasW: number
  canvasH: number
  busy: boolean
  themeLabel: string
}) {
  const [exportOpen, setExportOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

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

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-300 bg-white px-4 dark:border-slate-800 dark:bg-[#14171d]">
      <div className="flex items-center gap-2.5">
        <div className="grid h-8 w-8 place-items-center rounded-md bg-gradient-to-br from-cyan-500 to-cyan-700 text-white shadow-sm">
          <Ruler size={17} strokeWidth={2.2} />
        </div>
        <div className="leading-none">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              图尺
            </span>
            <span className="font-mono text-[13px] text-slate-400">FigScale</span>
          </div>
          <div className="mt-1 text-3xs uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
            figure assembly · physical scale workbench
          </div>
        </div>
      </div>

      <div className="mx-2 hidden h-7 w-px bg-slate-200 dark:bg-slate-800 lg:block" />

      <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 shadow-chip dark:border-emerald-500/40 dark:bg-emerald-500/10">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-2 w-2 animate-pulse-dot rounded-full bg-emerald-500" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400" />
        <span className="text-[12px] font-semibold tracking-wide text-emerald-700 dark:text-emerald-300">
          100% 本地浏览器计算 · 零上传防泄密
        </span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <span className="hidden text-2xs text-slate-400 xl:inline">
          所有图像的导入 / 解码 / 组图 / 标尺均在浏览器内存完成，不产生任何网络请求
        </span>
        <button
          type="button"
          className="fs-btn"
          onClick={onLoadSamples}
          disabled={busy}
        >
          <Sparkles size={13} />
          一键加载科研演示样本
        </button>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            className="fs-btn fs-btn-accent"
            onClick={() => setExportOpen((open) => !open)}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            title="导出印刷级 PNG（300 / 600 DPI）"
          >
            <Download size={13} />
            导出印刷级 PNG
            <ChevronDown
              size={12}
              className={`transition-transform ${exportOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {exportOpen ? (
            <div
              role="menu"
              className="absolute right-0 top-[calc(100%+6px)] z-50 w-[240px] overflow-hidden rounded-md border border-slate-300 bg-white shadow-paper dark:border-slate-700 dark:bg-[#15181e]"
            >
              <div className="border-b border-slate-200 px-3 py-2 text-2xs font-semibold uppercase tracking-wide text-slate-400 dark:border-slate-800 dark:text-slate-500">
                选择印刷分辨率
              </div>
              <div className="p-1">
                {EXPORT_DPI_OPTIONS.map((dpi) => {
                  const size = exportPixelSize(canvasW, canvasH, dpi)
                  return (
                    <button
                      key={dpi}
                      type="button"
                      role="menuitem"
                      className="flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-[#1d2129]"
                      onClick={() => {
                        setExportOpen(false)
                        onExport(dpi)
                      }}
                    >
                      <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200">
                        {dpi} DPI
                      </span>
                      <span className="font-mono text-2xs tabular-nums text-slate-500 dark:text-slate-400">
                        {size.width} × {size.height} px
                      </span>
                    </button>
                  )
                })}
              </div>
              <p className="border-t border-slate-200 px-3 py-2 text-2xs leading-relaxed text-slate-400 dark:border-slate-800 dark:text-slate-500">
                整块画布按物理 mm 渲染，并写入 300 / 600 DPI 物理分辨率，可在 Photoshop 或图像属性中直接验真。
              </p>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="fs-btn w-8 px-0"
          onClick={onToggleTheme}
          title={themeLabel}
          aria-label={themeLabel}
        >
          {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
        </button>
      </div>
    </header>
  )
}
