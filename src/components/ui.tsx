import type { ReactNode } from 'react'

export function Section({
  title,
  icon,
  action,
  children,
  dense,
}: {
  title: string
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  dense?: boolean
}) {
  return (
    <section className="border-b border-slate-200 px-3 py-3 dark:border-slate-800">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="fs-section-title">
          {icon}
          <span>{title}</span>
        </h2>
        {action}
      </div>
      <div className={dense ? 'space-y-0.5' : 'space-y-1.5'}>{children}</div>
    </section>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fs-field">
      <span className="fs-label">{label}</span>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1">{children}</div>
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
    <div className={`flex items-center gap-1 ${className ?? 'w-[92px]'}`}>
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
      {suffix ? <span className="shrink-0 text-2xs text-slate-400">{suffix}</span> : null}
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
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string; title?: string }>
}) {
  return (
    <div className="fs-seg">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          data-active={value === option.value}
          className="fs-seg-item"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Readout({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="fs-field">
      <span className="fs-label">{label}</span>
      <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
        {value}
        {hint ? <span className="ml-1 text-2xs text-slate-400">{hint}</span> : null}
      </span>
    </div>
  )
}
