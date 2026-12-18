import clsx from 'clsx'
import { useEffect, useRef, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { ErrorCard } from './ErrorCard'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'left' | 'right' | 'center'
  className?: string
  /** Keeps the cell on one line (codes, money, dates). */
  nowrap?: boolean
}

interface DataTableProps<T> {
  /** Names the table for screen readers. */
  label: string
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  empty?: ReactNode
  /** Tick boxes in the first column. */
  selected?: Set<string>
  onSelectedChange?: (next: Set<string>) => void
  canSelect?: (row: T) => boolean
  onRowClick?: (row: T) => void
  rowClassName?: (row: T) => string | undefined
  /** Below this width the table scrolls sideways instead of squeezing (NFR-USE-02). */
  minWidth?: number
  foot?: ReactNode
  className?: string
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' }

/**
 * The one table used by every list. On phones it stays whole and scrolls sideways,
 * never stacked into cards (NFR-USE-02).
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  selected,
  onSelectedChange,
  canSelect = () => true,
  onRowClick,
  rowClassName,
  minWidth = 720,
  foot,
  className,
}: DataTableProps<T>) {
  const { t } = useI18n()
  const selectable = !!selected && !!onSelectedChange
  const colSpan = columns.length + (selectable ? 1 : 0)
  const pageKeys = (rows ?? []).filter(canSelect).map(rowKey)
  const ticked = pageKeys.filter((k) => selected?.has(k)).length
  const allBox = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = ticked > 0 && ticked < pageKeys.length
  }, [ticked, pageKeys.length])

  const toggleAll = () => {
    if (!selected || !onSelectedChange) return
    const next = new Set(selected)
    if (ticked === pageKeys.length) pageKeys.forEach((k) => next.delete(k))
    else pageKeys.forEach((k) => next.add(k))
    onSelectedChange(next)
  }
  const toggleOne = (key: string) => {
    if (!selected || !onSelectedChange) return
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    onSelectedChange(next)
  }

  let body: ReactNode
  if (error) {
    body = (
      <tr>
        <td colSpan={colSpan} className="p-3">
          <ErrorCard error={error} onRetry={onRetry} />
        </td>
      </tr>
    )
  } else if (!rows && loading !== false) {
    body = Array.from({ length: 6 }, (_, i) => (
      <tr key={i} className="border-t border-divider">
        <td colSpan={colSpan} className="px-3 py-2.5">
          <div aria-hidden className="h-4 animate-pulse rounded bg-inset" style={{ width: `${88 - ((i * 13) % 40)}%` }} />
        </td>
      </tr>
    ))
  } else if (!rows || rows.length === 0) {
    body = (
      <tr>
        <td colSpan={colSpan} className="px-3 py-10 text-center text-[13px] text-ink-3">
          {empty ?? t('common.noRows')}
        </td>
      </tr>
    )
  } else {
    body = rows.map((row) => {
      const key = rowKey(row)
      const isSelected = selected?.has(key) ?? false
      return (
        <tr
          key={key}
          tabIndex={onRowClick ? 0 : undefined}
          onClick={onRowClick ? () => onRowClick(row) : undefined}
          onKeyDown={onRowClick ? (e) => e.key === 'Enter' && e.target === e.currentTarget && onRowClick(row) : undefined}
          aria-selected={selectable ? isSelected : undefined}
          className={clsx(
            'border-t border-divider align-middle transition-colors',
            onRowClick && 'cursor-pointer hover:bg-inset focus-visible:bg-inset',
            isSelected && 'bg-brand-soft/60',
            rowClassName?.(row),
          )}
        >
          {selectable && (
            <td className="w-9 px-3 py-2" onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={isSelected}
                disabled={!canSelect(row)}
                onChange={() => toggleOne(key)}
                aria-label={t('common.selectRow')}
              />
            </td>
          )}
          {columns.map((c) => (
            <td key={c.key} className={clsx('px-3 py-2', ALIGN[c.align ?? 'left'], c.nowrap && 'whitespace-nowrap', c.className)}>
              {c.cell(row)}
            </td>
          ))}
        </tr>
      )
    })
  }

  return (
    <div className={clsx('relative overflow-x-auto rounded-[var(--radius-tile)] border border-line bg-surface', className)}>
      <table aria-label={label} aria-busy={loading || undefined} className="w-full border-collapse text-[13px]" style={{ minWidth }}>
        <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
          <tr>
            {selectable && (
              <th scope="col" className="w-9 px-3 py-2">
                <input
                  ref={allBox}
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={pageKeys.length > 0 && ticked === pageKeys.length}
                  onChange={toggleAll}
                  disabled={pageKeys.length === 0}
                  aria-label={t('common.selectAll')}
                />
              </th>
            )}
            {columns.map((c) => (
              <th key={c.key} scope="col" className={clsx('px-3 py-2 whitespace-nowrap', ALIGN[c.align ?? 'left'])}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{body}</tbody>
        {foot && rows && rows.length > 0 && <tfoot className="border-t-2 border-line bg-inset font-semibold">{foot}</tfoot>}
      </table>
    </div>
  )
}
