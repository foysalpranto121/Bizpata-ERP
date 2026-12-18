import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { LoaderCircle, Search, X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { inputClass, labelClass } from './styles'

interface SearchPickerProps<T> {
  label: string
  placeholder?: string
  value: T | null
  onChange: (item: T | null) => void
  /** Asks the API for matches; the officer's permissions decide what comes back. */
  search: (text: string) => Promise<T[]>
  /** Cache name for these searches, e.g. "customers". */
  queryKey: string
  itemKey: (item: T) => string
  itemLabel: (item: T) => string
  renderItem?: (item: T) => ReactNode
  minChars?: number
  error?: string
  className?: string
  autoFocus?: boolean
}

/**
 * Type-to-search picker (combobox). "cuc" finds cucumber, a phone number finds its
 * customer even when the officer only sees it masked (FR-PLT-08).
 */
export function SearchPicker<T>({
  label,
  placeholder,
  value,
  onChange,
  search,
  queryKey,
  itemKey,
  itemLabel,
  renderItem,
  minChars = 1,
  error,
  className,
  autoFocus,
}: SearchPickerProps<T>) {
  const { t } = useI18n()
  const id = useId()
  const [text, setText] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text.trim()), 250)
    return () => clearTimeout(timer)
  }, [text])

  const results = useQuery({
    queryKey: ['picker', queryKey, debounced],
    queryFn: () => search(debounced),
    enabled: open && debounced.length >= minChars,
    staleTime: 15_000,
  })
  const items = results.data ?? []

  const choose = (item: T) => {
    onChange(item)
    setText('')
    setOpen(false)
  }

  if (value) {
    return (
      <div className={clsx('flex min-w-0 flex-col gap-1', className)}>
        <span className={labelClass}>{label}</span>
        <div className="flex h-9 items-center gap-2 rounded-xl border border-brand/40 bg-brand-soft/50 px-3 text-[13px]">
          <span className="min-w-0 flex-1 truncate font-semibold">{itemLabel(value)}</span>
          <button type="button" onClick={() => onChange(null)} aria-label={t('common.change')} className="rounded-full p-0.5 text-ink-2 hover:bg-surface hover:text-ink">
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={clsx('relative flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative flex items-center">
        <Search aria-hidden className="pointer-events-none absolute left-3 size-4 text-ink-3" />
        <input
          id={id}
          role="combobox"
          aria-expanded={open && items.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${id}-${active}` : undefined}
          aria-invalid={!!error}
          autoComplete="off"
          autoFocus={autoFocus}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
            setActive(0)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              setActive((i) => Math.min(items.length - 1, i + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(0, i - 1))
            } else if (e.key === 'Enter' && open && items[active]) {
              e.preventDefault()
              choose(items[active])
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
          className={clsx(inputClass, 'pl-9')}
        />
        {results.isFetching && <LoaderCircle aria-hidden className="absolute right-3 size-4 animate-spin text-ink-3" />}
      </div>
      {error && <p className="text-[11px] font-medium text-danger">{error}</p>}
      {open && debounced.length >= minChars && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute top-full right-0 left-0 z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-lg"
        >
          {results.isSuccess && items.length === 0 && <li className="px-3 py-2 text-xs text-ink-3">{t('common.noMatches')}</li>}
          {items.map((item, i) => (
            <li
              key={itemKey(item)}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(item)}
              onMouseEnter={() => setActive(i)}
              className={clsx('cursor-pointer rounded-lg px-3 py-2 text-[13px]', i === active && 'bg-brand-soft')}
            >
              {renderItem ? renderItem(item) : itemLabel(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
