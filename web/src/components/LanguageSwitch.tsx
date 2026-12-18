import clsx from 'clsx'
import { useI18n } from '@/i18n/context'
import type { Lang } from '@/i18n/format'

const OPTIONS: Array<{ lang: Lang; label: string }> = [
  { lang: 'en', label: 'EN' },
  { lang: 'bn', label: 'বাংলা' },
]

/** The "EN / বাংলা" pill from the top bar (NFR-USE-04). */
export function LanguageSwitch({ className }: { className?: string }) {
  const { lang, setLang, t } = useI18n()
  return (
    <div
      role="group"
      aria-label={t('common.language')}
      className={clsx('inline-flex h-8 items-center rounded-full border border-line bg-surface p-0.5 text-xs', className)}
    >
      {OPTIONS.map((option, i) => (
        <span key={option.lang} className="contents">
          {i > 0 && <span aria-hidden className="px-0.5 text-ink-3">/</span>}
          <button
            type="button"
            aria-pressed={lang === option.lang}
            onClick={() => setLang(option.lang)}
            className={clsx(
              'rounded-full px-2 py-1 font-semibold transition-colors',
              lang === option.lang ? 'text-ink' : 'text-ink-3 hover:text-ink',
            )}
          >
            {option.label}
          </button>
        </span>
      ))}
    </div>
  )
}
