import clsx from 'clsx'
import { ArrowUpRight, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useI18n } from '@/i18n/context'
import { toneCircle, toneTile, type Tone } from './tones'

interface KpiTileProps {
  tone: Tone
  icon: LucideIcon
  value: string
  label: string
  footer: ReactNode
  /** Where the arrow goes for the full list behind this number. */
  to: string
  linkLabel: string
}

/** The big-number tiles in "Sales Overview" (Figma Part 01). */
export function KpiTile({ tone, icon: Icon, value, label, footer, to, linkLabel }: KpiTileProps) {
  return (
    <div className={clsx('tile p-3.5', toneTile(tone))}>
      <div className="flex items-start gap-3">
        <span className={clsx('grid size-10 shrink-0 place-items-center rounded-full', toneCircle(tone))}>
          <Icon aria-hidden className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="tabular font-display text-[26px] leading-[1.1] font-bold break-words text-ink">{value}</p>
          <p className="mt-0.5 text-xs text-ink-2">{label}</p>
        </div>
        <Link to={to} aria-label={linkLabel} className="rounded-full p-1 text-primary hover:bg-surface/70">
          <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">{footer}</div>
    </div>
  )
}

/** "↗ 14.2%  From Last Day": rises in green, falls in red, always with an arrow (never colour alone). */
export function Trend({ pct, label }: { pct: number; label: string }) {
  const { fmt } = useI18n()
  const up = pct >= 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <>
      <span className={clsx('inline-flex items-center gap-1 font-semibold', up ? 'text-primary' : 'text-danger')}>
        <Icon aria-hidden className="size-3.5" />
        {fmt.percent(Math.abs(pct))}
      </span>
      <span className="text-ink-2">{label}</span>
    </>
  )
}

/** Two-option switch such as Today / Weekly or Chart / Table. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-full border border-line bg-inset p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
            value === option.value ? 'bg-primary text-white' : 'text-ink-2 hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
