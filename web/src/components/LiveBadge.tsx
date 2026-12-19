import { useI18n } from '@/i18n/context'

/**
 * Marks what the real backend answers in the hybrid demo (VITE_LIVE_MODULES): a pulsing pill
 * on a panel, or a small solid one beside a menu entry (`compact`).
 */
export function LiveBadge({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const hint = t('app.liveBadgeHint')
  if (compact) {
    return (
      <span title={hint} className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-white">
        {t('app.liveBadge')}
        <span className="sr-only">: {hint}</span>
      </span>
    )
  }
  return (
    <span title={hint} className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
      <span aria-hidden className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60 motion-reduce:hidden" />
        <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
      </span>
      {t('app.liveBadge')}
      <span className="sr-only">: {hint}</span>
    </span>
  )
}
