import { ClipboardList, Star } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { buttonClass } from '@/components/buttonClass'
import { useI18n } from '@/i18n/context'
import { locate } from '@/layout/navigation'

/**
 * Stands in for a screen that is not built yet. It shows which SRS requirements the screen
 * will deliver and where it sits in the build order, so the menu is complete from day one.
 */
export function PlannedPage() {
  const { t } = useI18n()
  const here = locate(useLocation().pathname)
  if (!here) return <NotFoundPage />

  const { page } = here
  const firstBuild = page.step !== undefined && page.step <= 6

  return (
    <section className="card max-w-3xl p-6">
      <div className="flex flex-wrap items-center gap-2">
        {firstBuild && (
          <span className="inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold text-white">
            <Star aria-hidden className="size-3" />
            {t('module.firstBuild')}
          </span>
        )}
        {page.step !== undefined && (
          <span className="rounded-full border border-line bg-inset px-2.5 py-1 text-[11px] font-semibold">
            {t('module.step', { step: page.step })}
          </span>
        )}
      </div>

      <h2 className="mt-4 flex items-center gap-2 font-display text-lg font-semibold">
        <ClipboardList aria-hidden className="size-5 text-brand" />
        {t('module.planned')}
      </h2>
      <p className="mt-1 text-sm text-ink-2">{t('module.plannedBody')}</p>

      <h3 className="mt-5 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('module.requirements')}</h3>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {page.srs.map((id) => (
          <li key={id} className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-xs">
            {id}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function NotFoundPage() {
  const { t } = useI18n()
  return (
    <section className="card max-w-xl p-6">
      <h2 className="font-display text-lg font-semibold">{t('notFound.title')}</h2>
      <Link to="/dashboard" className={buttonClass('primary', 'md', 'mt-4')}>
        {t('notFound.back')}
      </Link>
    </section>
  )
}

/** A menu page outside the officer's role, e.g. a typed or shared link (NFR-SEC-02). */
export function NoAccessPage() {
  const { t } = useI18n()
  return (
    <section className="card max-w-xl p-6">
      <h2 className="font-display text-lg font-semibold">{t('noAccess.title')}</h2>
      <p className="mt-1 text-sm text-ink-2">{t('noAccess.body')}</p>
      <Link to="/dashboard" className={buttonClass('primary', 'md', 'mt-4')}>
        {t('notFound.back')}
      </Link>
    </section>
  )
}
