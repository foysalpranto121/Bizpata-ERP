import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useI18n } from '@/i18n/context'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}

/** "1–25 of 312" with previous and next. */
export function Pagination({ page, pageSize, total, onPage }: PaginationProps) {
  const { t } = useI18n()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const button = 'grid size-8 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:bg-inset disabled:opacity-40'
  return (
    <nav aria-label={t('common.pages')} className="flex items-center justify-end gap-2 pt-3 text-xs text-ink-2">
      <span className="tabular">{t('common.range', { from, to, total })}</span>
      <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('common.previous')}>
        <ChevronLeft aria-hidden className="size-4" />
      </button>
      <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('common.next')}>
        <ChevronRight aria-hidden className="size-4" />
      </button>
    </nav>
  )
}
