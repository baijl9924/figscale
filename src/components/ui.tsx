import type { ReactNode } from 'react'

export function SectionBlock({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="border-b border-[#d4d6dc] px-3 py-2.5 dark:border-[#2e313a]">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold text-[#22242a] dark:text-[#e2e5ec]">{title}</h3>
        {action}
      </div>
      <div className="space-y-1">{children}</div>
    </section>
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
    <div className={`flex items-center gap-1 ${className ?? 'w-[86px]'}`}>
      <input
        type="number"
        className="fs-input"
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
      {suffix ? <span className="shrink-0 text-[10.5px] text-[#787d8a]">{suffix}</span> : null}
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
      <span className="text-[11.5px] tabular-nums text-[#22242a] dark:text-[#e2e5ec]">{value}</span>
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
    <div className="inline-flex items-center overflow-hidden rounded-[4px] border border-[#cfd2d9] bg-white dark:border-[#353944] dark:bg-[#17191e]">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="h-[24px] w-[22px] text-[12px] text-[#5c606c] hover:bg-[#f0f1f4] disabled:opacity-35 dark:text-[#969ba8] dark:hover:bg-[#2a2e37]"
      >
        −
      </button>
      <span className="min-w-[22px] text-center text-[11.5px] font-medium tabular-nums text-[#18191d] dark:text-[#eceef2]">
        {value}
      </span>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="h-[24px] w-[22px] text-[12px] text-[#5c606c] hover:bg-[#f0f1f4] disabled:opacity-35 dark:text-[#969ba8] dark:hover:bg-[#2a2e37]"
      >
        +
      </button>
    </div>
  )
}
