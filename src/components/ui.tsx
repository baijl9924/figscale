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
  const visible = collapsible ? open : true

  return (
    <section className="border-b border-[#eceef2] px-3.5 py-3 dark:border-white/[0.06]">
      <div className="flex items-center justify-between gap-2">
        {collapsible ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 text-left text-[11.5px] font-semibold tracking-[-0.01em] text-[#1c1f28] transition-colors hover:text-[#1d5fe0] dark:text-[#e6e9f0] dark:hover:text-white"
          >
            <ChevronDown
              size={12}
              className={`text-[#808694] transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
            />
            <span>{title}</span>
          </button>
        ) : (
          <h3 className="text-[11.5px] font-semibold tracking-[-0.01em] text-[#1c1f28] dark:text-[#e6e9f0]">
            {title}
          </h3>
        )}
        {action}
      </div>
      {visible ? <div className="mt-2.5 space-y-1.5">{children}</div> : null}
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
          : 'text-[#14161c] dark:text-[#f2f4f8]'

  return (
    <div className="rounded-[7px] bg-[#f1f2f5] px-2.5 py-2 dark:bg-[#1a1d24] dark:ring-1 dark:ring-inset dark:ring-white/[0.05]">
      <div className="text-[10px] font-medium text-[#707584] dark:text-[#7e8698]">{label}</div>
      <div className={`mt-0.5 truncate text-[12.5px] font-semibold tabular-nums ${toneClass}`}>
        {value}
      </div>
    </div>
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
  return (
    <div
      className={`flex h-[28px] items-center rounded-[6px] bg-[#f1f2f5] pr-2 transition-colors focus-within:bg-white focus-within:ring-1 focus-within:ring-[#2563eb] hover:bg-[#e8eaef] dark:bg-[#1a1d24] dark:hover:bg-[#21252f] dark:focus-within:bg-[#15181f] dark:focus-within:ring-[#3b82f6] ${
        className ?? 'w-[92px]'
      }`}
    >
      <input
        type="number"
        className="h-full w-full bg-transparent px-2 text-right text-[11.5px] font-medium tabular-nums text-[#14161c] outline-none dark:text-[#eef0f4]"
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const next = Number(e.target.value)
          if (Number.isNaN(next)) return
          onChange(Math.min(max, Math.max(min, next)))
        }}
      />
      {suffix ? (
        <span className="shrink-0 select-none text-[10px] font-medium text-[#808694] dark:text-[#6f7787]">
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
      <span className="text-[11.5px] font-medium tabular-nums text-[#1c1f28] dark:text-[#e2e5ec]">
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
    <div className="inline-flex h-[28px] items-center overflow-hidden rounded-[6px] bg-[#f1f2f5] dark:bg-[#1a1d24] dark:ring-1 dark:ring-inset dark:ring-white/[0.05]">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="h-full w-[24px] text-[12px] text-[#5e6472] transition-colors hover:bg-[#e4e6ec] disabled:opacity-35 dark:text-[#8c93a3] dark:hover:bg-white/[0.07]"
      >
        −
      </button>
      <span className="min-w-[24px] text-center text-[11.5px] font-semibold tabular-nums text-[#14161c] dark:text-[#eef0f4]">
        {value}
      </span>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="h-full w-[24px] text-[12px] text-[#5e6472] transition-colors hover:bg-[#e4e6ec] disabled:opacity-35 dark:text-[#8c93a3] dark:hover:bg-white/[0.07]"
      >
        +
      </button>
    </div>
  )
}
