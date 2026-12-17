import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

export function SectionBlock({
  title,
  action,
  collapsible = false,
  defaultOpen = true,
  children,
}: {
  title: string
  action?: ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  return (
    <section className="border-b border-[#e8ebf1] px-3.5 py-3.5 dark:border-white/[0.06]">
      <div className="flex items-center justify-between gap-2">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-[4px] text-left text-[12px] font-semibold tracking-[-0.015em] text-[#181b24] transition-colors hover:text-[#1d5fe0] dark:text-[#eef1f6] dark:hover:text-white"
          >
            <ChevronDown
              size={13}
              className={`text-[#7c8496] transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
            />
            <span>{title}</span>
          </button>
        ) : (
          <h3 className="text-[12px] font-semibold tracking-[-0.015em] text-[#181b24] dark:text-[#eef1f6]">
            {title}
          </h3>
        )}
        {action}
      </div>
      {collapsible ? (
        <div className="fs-accordion" data-open={open}>
          <div>
            <div className="space-y-2 pt-2.5">{children}</div>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">{children}</div>
      )}
    </section>
  )
}

export function MetricTile({
  label,
  value,
  tone = 'default',
}: {
  label: string
  value: string
  tone?: 'default' | 'ok' | 'warn' | 'error'
}) {
  const toneClass =
    tone === 'ok'
      ? 'text-[#15803d] dark:text-[#4ade80]'
      : tone === 'warn'
        ? 'text-[#b45309] dark:text-[#fbbf24]'
        : tone === 'error'
          ? 'text-[#dc2626] dark:text-[#f87171]'
          : 'text-[#14171f] dark:text-[#f2f4f8]'

  return (
    <div className="fs-well rounded-[8px] px-3 py-2">
      <div className="text-[11px] font-medium text-[#687080] dark:text-[#848da1]">{label}</div>
      <div
        className={`mt-0.5 truncate font-mono text-[13px] font-semibold tabular-nums tracking-[-0.02em] ${toneClass}`}
      >
        {value}
      </div>
    </div>
  )
}

/** 精密物理拨动开关（替代冗余的 [显示|隐藏] / [锁定] 方块按钮） */
export function Switch({
  checked,
  onChange,
  accent = 'blue',
  ariaLabel,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  accent?: 'blue' | 'emerald'
  ariaLabel?: string
}) {
  const onBg =
    accent === 'emerald'
      ? 'bg-[#16a34a] dark:bg-[#22c55e]'
      : 'bg-[#1d5fe0] dark:bg-[#3b82f6]'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors ${
        checked
          ? `${onBg} shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]`
          : 'bg-[#d5d9e3] shadow-[inset_0_1px_2px_rgba(15,18,28,0.16)] dark:bg-[#0c0e13] dark:ring-1 dark:ring-inset dark:ring-white/[0.1]'
      }`}
    >
      <span
        className={`block h-[16px] w-[16px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform duration-150 ${
          checked ? 'translate-x-[16px]' : 'translate-x-0'
        }`}
      />
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fs-field">
      <span className="fs-label">{label}</span>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">{children}</div>
    </div>
  )
}

export function NumberInput({
  value,
  onChange,
  min = 0,
  max = 100000,
  step = 1,
  suffix,
  className,
}: {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  suffix?: string
  className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const displayValue = draft ?? String(Number.isFinite(value) ? value : 0)

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim()
    setDraft(null)
    if (!trimmed) return
    const next = Number(trimmed)
    if (!Number.isFinite(next)) return
    const clamped = Math.min(max, Math.max(min, next))
    if (clamped !== value) onChange(clamped)
  }

  return (
    <div
      className={`fs-well flex h-[30px] items-center rounded-[7px] pr-2.5 transition-colors focus-within:border-[#3b82f6] focus-within:ring-2 focus-within:ring-[#3b82f6]/20 ${
        className ?? 'w-[98px]'
      }`}
    >
      <input
        type="number"
        className="h-full w-full bg-transparent px-2 text-right font-mono text-[12px] font-medium tabular-nums text-[#14171f] outline-none dark:text-[#f0f3f8]"
        value={displayValue}
        min={min}
        max={max}
        step={step}
        onFocus={() => setDraft(String(Number.isFinite(value) ? value : 0))}
        onChange={(e) => {
          const raw = e.target.value
          setDraft(raw)
          if (raw.trim() === '') return
          const next = Number(raw)
          if (Number.isFinite(next) && next >= min && next <= max && next !== value) {
            onChange(next)
          }
        }}
        onBlur={(e) => commitDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft(e.currentTarget.value)
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            setDraft(null)
            e.currentTarget.blur()
          }
        }}
      />
      {suffix ? (
        <span className="shrink-0 select-none font-mono text-[11px] font-medium text-[#7b8394] dark:text-[#747d90]">
          {suffix}
        </span>
      ) : null}
    </div>
  )
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string; group?: string }>
  className?: string
}) {
  const groups = new Map<string, Array<{ value: T; label: string }>>()
  for (const option of options) {
    const key = option.group ?? ''
    const list = groups.get(key)
    if (list) list.push(option)
    else groups.set(key, [option])
  }

  return (
    <select
      className={`fs-select ${className ?? ''}`}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {[...groups.entries()].map(([group, list]) =>
        group ? (
          <optgroup key={group} label={group}>
            {list.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ) : (
          list.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))
        ),
      )}
    </select>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  fullWidth,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string; title?: string }>
  fullWidth?: boolean
}) {
  return (
    <div className={`fs-seg ${fullWidth ? 'w-full' : ''}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          data-active={value === option.value}
          className={`fs-seg-item ${fullWidth ? 'flex-1' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="fs-field">
      <span className="fs-label">{label}</span>
      <span className="font-mono text-[12px] font-medium tabular-nums text-[#181b24] dark:text-[#e6eaf2]">
        {value}
      </span>
    </div>
  )
}

export function Stepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number
  min: number
  max: number
  onChange: (next: number) => void
}) {
  return (
    <div className="fs-well inline-flex h-[30px] items-center overflow-hidden rounded-[7px]">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="h-full w-[26px] font-mono text-[13px] text-[#5d6473] transition-colors hover:bg-black/[0.05] disabled:opacity-30 dark:text-[#9098aa] dark:hover:bg-white/[0.08]"
      >
        −
      </button>
      <span className="min-w-[26px] text-center font-mono text-[12px] font-semibold tabular-nums text-[#14171f] dark:text-[#eef1f6]">
        {value}
      </span>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="h-full w-[26px] font-mono text-[13px] text-[#5d6473] transition-colors hover:bg-black/[0.05] disabled:opacity-30 dark:text-[#9098aa] dark:hover:bg-white/[0.08]"
      >
        +
      </button>
    </div>
  )
}
