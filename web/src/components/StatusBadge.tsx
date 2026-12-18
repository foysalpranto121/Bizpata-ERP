import clsx from 'clsx'
import { useI18n } from '@/i18n/context'
import { statusTone, TONE_CLASS, type StatusTone } from './statusTones'

interface StatusBadgeProps {
  /** The API's status word, e.g. "waiting_stock"; its label is messages["status.waiting_stock"]. */
  status: string
  /** Overrides the colour family when a screen knows better. */
  tone?: StatusTone
  /** Shown instead of the standard label. */
  label?: string
  className?: string
}

export function StatusBadge({ status, tone, label, className }: StatusBadgeProps) {
  const { tk } = useI18n()
  const classes = TONE_CLASS[tone ?? statusTone(status)]
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap',
        classes.badge,
        className,
      )}
    >
      <span aria-hidden className={clsx('size-1.5 rounded-full', classes.dot)} />
      {label ?? tk(`status.${status}`)}
    </span>
  )
}
