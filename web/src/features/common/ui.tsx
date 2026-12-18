/** Pieces every list screen shares: pager, CSV export (FR-PLT-11), codes, money and notes. */
import clsx from 'clsx'
import { Download } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { downloadCsv } from '@/api/client'
import type { HistoryEntry, ListQuery } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { Pagination } from '@/components/Pagination'
import { codeClass } from '@/components/styles'
import { useToast } from '@/components/toast'
import { PAGE_SIZE } from '@/hooks/useListParams'
import { useI18n } from '@/i18n/context'
import type { Poisha } from '@/i18n/format'

/** "1–25 of 312" under a list. */
export function ListPager({ page, total, onPage, pageSize = PAGE_SIZE }: { page: number; total: number | undefined; onPage: (page: number) => void; pageSize?: number }) {
  if (!total || total <= pageSize) return null
  return <Pagination page={page} pageSize={pageSize} total={total} onPage={onPage} />
}

/**
 * Downloads the same list as CSV. Shown only to officers with reports.export; the server
 * checks it again and records the export in the activity log (FR-PLT-11).
 */
export function ExportButton({ path, fileName, query }: { path: string; fileName: string; query?: ListQuery }) {
  const { can } = useAuth()
  const { t } = useI18n()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!can(PERM.export)) return null
  const run = async () => {
    setBusy(true)
    try {
      const rest = { ...query }
      delete rest.page
      delete rest.pageSize
      await downloadCsv(path, fileName, rest)
      toast.success(t('common.exported'))
    } catch (error) {
      toast.error(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="outline" onClick={() => void run()} disabled={busy}>
      <Download aria-hidden className="size-3.5" />
      {busy ? t('common.exporting') : t('common.export')}
    </Button>
  )
}

/** Document numbers, lot and batch codes. */
export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx(codeClass, className)}>{children}</span>
}

export function Money({ value, className, strong }: { value: Poisha | null | undefined; className?: string; strong?: boolean }) {
  const { fmt } = useI18n()
  if (value === null || value === undefined) return <span className="text-ink-3">—</span>
  return <span className={clsx('tabular whitespace-nowrap', strong && 'font-semibold', className)}>{fmt.money(value)}</span>
}

/** A short line of muted text under a cell's main value. */
export function Sub({ children }: { children: ReactNode }) {
  return <span className="block text-[11px] text-ink-3">{children}</span>
}

/** Page body: cards stacked with even gaps. */
export function Stack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('grid min-w-0 grid-cols-1 gap-4', className)}>{children}</div>
}

/** A note box: info (lilac), warn (amber) or bad (red). */
export function Note({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'bad' | 'good'; children: ReactNode; className?: string }) {
  const tones = {
    info: 'border-violet/25 bg-lilac text-[#3f3290]',
    warn: 'border-amber/40 bg-warm text-[#7a4f00]',
    bad: 'border-danger/25 bg-danger/5 text-danger',
    good: 'border-primary/25 bg-brand-soft text-primary',
  }
  return <div className={clsx('rounded-xl border px-3 py-2 text-[13px]', tones[tone], className)}>{children}</div>
}

/** What happened to a record, oldest first, with who and when. */
export function History({ entries, title }: { entries: HistoryEntry[]; title?: ReactNode }) {
  const { t, fmt } = useI18n()
  if (entries.length === 0) return null
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{title ?? t('common.history')}</h3>
      <ol className="flex flex-col gap-2 text-[13px]">
        {entries.map((h, i) => (
          <li key={i} className="border-l-2 border-line pl-3">
            {h.text}
            <Sub>
              {h.by} · {fmt.dateTime(h.at)}
            </Sub>
          </li>
        ))}
      </ol>
    </section>
  )
}
