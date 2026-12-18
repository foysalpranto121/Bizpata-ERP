import clsx from 'clsx'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type StatTone = 'plain' | 'warm' | 'lilac' | 'teal' | 'good' | 'bad'

const TONE: Record<StatTone, { tile: string; icon: string }> = {
  plain: { tile: 'bg-inset border-line', icon: 'bg-surface text-ink-2' },
  warm: { tile: 'bg-warm border-warm-strong', icon: 'bg-warm-strong text-[#9a5b12]' },
  lilac: { tile: 'bg-lilac border-lilac-strong', icon: 'bg-lilac-strong text-[#5b45c4]' },
  teal: { tile: 'bg-teal border-teal-strong', icon: 'bg-teal-strong text-[#0f6b75]' },
  good: { tile: 'bg-brand-soft border-brand/30', icon: 'bg-surface text-primary' },
  bad: { tile: 'bg-danger/5 border-danger/25', icon: 'bg-surface text-danger' },
}

/** A row of headline numbers above a list. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>{children}</div>
}

interface StatProps {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  tone?: StatTone
  icon?: LucideIcon
}

export function Stat({ label, value, hint, tone = 'plain', icon: Icon }: StatProps) {
  return (
    <div className={clsx('tile flex items-start gap-3 p-3', TONE[tone].tile)}>
      {Icon && (
        <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full', TONE[tone].icon)}>
          <Icon aria-hidden className="size-4" />
        </span>
      )}
      <div className="min-w-0">
        <p className="text-xs text-ink-2">{label}</p>
        <p className="tabular mt-0.5 font-display text-xl leading-tight font-bold break-words text-ink">{value}</p>
        {hint && <p className="mt-0.5 text-[11px] text-ink-3">{hint}</p>}
      </div>
    </div>
  )
}
