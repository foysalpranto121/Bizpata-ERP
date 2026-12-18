import clsx from 'clsx'
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface TabItem<T extends string> {
  id: T
  label: ReactNode
  /** Small count after the label. */
  badge?: ReactNode
}

interface TabsProps<T extends string> {
  label: string
  tabs: Array<TabItem<T>>
  value: T
  onChange: (value: T) => void
  children?: ReactNode
  className?: string
  /** Classes for the panel around `children`; default top padding only. */
  panelClassName?: string
}

/** Tab list with arrow-key movement; the active tab's content goes in `children`. */
export function Tabs<T extends string>({ label, tabs, value, onChange, children, className, panelClassName = 'pt-4' }: TabsProps<T>) {
  const base = useId()
  const list = useRef<HTMLDivElement>(null)

  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((tab) => tab.id === value)
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = tabs[(i + step + tabs.length) % tabs.length]
    onChange(next.id)
    list.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus()
  }

  return (
    <div className={className}>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((tab) => {
          const active = tab.id === value
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              data-tab={tab.id}
              id={`${base}-${tab.id}`}
              aria-selected={active}
              aria-controls={`${base}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(tab.id)}
              className={clsx(
                '-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors',
                active ? 'border-primary text-primary' : 'border-transparent text-ink-2 hover:text-ink',
              )}
            >
              {tab.label}
              {tab.badge !== undefined && (
                <span className={clsx('rounded-full px-1.5 text-[10px]', active ? 'bg-primary text-white' : 'bg-inset text-ink-2')}>{tab.badge}</span>
              )}
            </button>
          )
        })}
      </div>
      {children !== undefined && (
        <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-${value}`} className={panelClassName}>
          {children}
        </div>
      )}
    </div>
  )
}
