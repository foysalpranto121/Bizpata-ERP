import clsx from 'clsx'
import { useId, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { localDigits } from '@/i18n/format'

interface PanelProps {
  /** "01" … "07": the dashboard part number shown in the green chip. */
  part?: string
  title: string
  /** Buttons, toggles or a count on the right of the title. */
  action?: ReactNode
  className?: string
  children: ReactNode
}

/** A white dashboard card with its part chip and title (Figma: "Part 0X" cards). */
export function Panel({ part, title, action, className, children }: PanelProps) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={clsx('card flex min-w-0 flex-col p-4', className)}>
      <header className="mb-3 flex min-h-8 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {part && <PartChip part={part} />}
          <h2 id={titleId} className="truncate font-display text-[17px] font-semibold text-ink">
            {title}
          </h2>
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

export function PartChip({ part }: { part: string }) {
  const { t, lang } = useI18n()
  return (
    <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-[10px] font-semibold text-white">
      {t('dash.part', { n: localDigits(part, lang) })}
    </span>
  )
}
