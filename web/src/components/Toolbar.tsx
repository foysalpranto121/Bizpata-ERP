import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import type { Option } from './form'
import { inputClass, labelClass } from './styles'

/** One row of filters above a list; wraps on narrow screens. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('flex flex-wrap items-end gap-2', className)}>{children}</div>
}

interface SearchBoxProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}

/** Searches after the officer stops typing for a moment (fewer requests, same answer). */
export function SearchBox({ value, onChange, placeholder, className }: SearchBoxProps) {
  const { t } = useI18n()
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(value)
  }

  useEffect(() => {
    if (text === value) return
    const timer = setTimeout(() => onChange(text), 300)
    return () => clearTimeout(timer)
  }, [text, value, onChange])

  return (
    <label className={clsx('relative flex min-w-[200px] flex-1 items-center sm:max-w-xs', className)}>
      <span className="sr-only">{t('common.search')}</span>
      <Search aria-hidden className="pointer-events-none absolute left-3 size-4 text-ink-3" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder ?? t('common.searchPlaceholder')}
        className={clsx(inputClass, 'pl-9')}
      />
    </label>
  )
}

interface FilterSelectProps {
  label: string
  value: string
  onChange: (value: string) => void
  options: Option[]
  /** Text of the "no filter" choice; leave out to force a choice. */
  allLabel?: string
  className?: string
}

export function FilterSelect({ label, value, onChange, options, allLabel, className }: FilterSelectProps) {
  const { t } = useI18n()
  return (
    <label className={clsx('flex min-w-[140px] flex-col gap-1', className)}>
      <span className={labelClass}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={clsx(inputClass, 'pr-8')}>
        {allLabel !== undefined && <option value="">{allLabel || t('common.all')}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}

interface DateRangeProps {
  from: string
  to: string
  onChange: (range: { from: string; to: string }) => void
  max?: string
}

export function DateRange({ from, to, onChange, max }: DateRangeProps) {
  const { t } = useI18n()
  return (
    <div className="flex items-end gap-1.5">
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('common.from')}</span>
        <input type="date" value={from} max={to || max} onChange={(e) => onChange({ from: e.target.value, to })} className={clsx(inputClass, 'tabular w-[150px]')} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>{t('common.to')}</span>
        <input type="date" value={to} min={from} max={max} onChange={(e) => onChange({ from, to: e.target.value })} className={clsx(inputClass, 'tabular w-[150px]')} />
      </label>
    </div>
  )
}
