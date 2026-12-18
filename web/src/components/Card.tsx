import clsx from 'clsx'
import { useId, type ReactNode } from 'react'

interface CardProps {
  title?: ReactNode
  description?: ReactNode
  /** Buttons on the right of the title. */
  actions?: ReactNode
  children: ReactNode
  className?: string
}

/** A white page section with an optional title row; the building block of every screen. */
export function Card({ title, description, actions, children, className }: CardProps) {
  const titleId = useId()
  return (
    <section aria-labelledby={title ? titleId : undefined} className={clsx('card min-w-0 p-4', className)}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 id={titleId} className="font-display text-[16px] font-semibold text-ink">
                {title}
              </h2>
            )}
            {description && <div className="mt-0.5 text-xs text-ink-2">{description}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** Label/value pairs for record details. */
export function DetailList({ items, cols = 2 }: { items: Array<{ label: ReactNode; value: ReactNode } | false | null | undefined>; cols?: 2 | 3 }) {
  return (
    <dl className={clsx('grid gap-x-4 gap-y-2.5 text-[13px]', cols === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')}>
      {items.filter(Boolean).map((item, i) => {
        const { label, value } = item as { label: ReactNode; value: ReactNode }
        return (
          <div key={i} className="min-w-0">
            <dt className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{label}</dt>
            <dd className="mt-0.5 break-words text-ink">{value ?? '—'}</dd>
          </div>
        )
      })}
    </dl>
  )
}
