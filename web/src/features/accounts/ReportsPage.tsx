import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useSearchParams } from 'react-router'
import { accountsApi } from '@/api/endpoints'
import type { Report, ReportColumn, ReportKey, ReportRow } from '@/api/types'
import { ErrorCard } from '@/components/ErrorCard'
import { TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { DateRange } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { todayInDhaka } from '@/i18n/format'
import { ExportButton, Stack } from '../common/ui'

const REPORTS: readonly ReportKey[] = ['trial_balance', 'profit_loss', 'balance_sheet', 'receivables', 'payables', 'sales_register', 'expenses', 'stock_ledger']
/** These show balances on the last day; the start date does not change them. */
const AS_OF = new Set<ReportKey>(['trial_balance', 'balance_sheet', 'payables'])
/** Today's figures: dates do not apply. */
const NOW = new Set<ReportKey>(['receivables'])

/**
 * Financial reports (FR-ACC-05, 09): each one filters by date and exports to Excel as CSV
 * (UTF-8 with BOM, money in taka). Every figure is a sum of journal lines (NFR-INT-03).
 */
export function ReportsPage() {
  const { t, tk, fmt } = useI18n()
  const [params, setParams] = useSearchParams()
  const today = todayInDhaka()
  const raw = params.get('report') as ReportKey | null
  const key: ReportKey = raw && REPORTS.includes(raw) ? raw : 'trial_balance'
  const from = params.get('from') || `${today.slice(0, 7)}-01`
  const to = params.get('to') || today
  const report = useQuery({ queryKey: ['report', key, from, to], queryFn: () => accountsApi.report(key, { from, to }), placeholderData: keepPreviousData })

  const set = (patch: Record<string, string>) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v)
        else next.delete(k)
      }
      return next
    }, { replace: true })

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <nav aria-label={t('nav.accounts.reports')} className="card h-fit p-2">
        <ul className="flex flex-col gap-0.5">
          {REPORTS.map((r) => (
            <li key={r}>
              <button
                type="button"
                aria-current={r === key ? 'page' : undefined}
                onClick={() => set({ report: r })}
                className={clsx('w-full rounded-xl px-3 py-2 text-left text-[13px]', r === key ? 'bg-brand-soft font-semibold text-primary' : 'text-ink-2 hover:bg-inset hover:text-ink')}
              >
                {tk(`report.${r}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className="card min-w-0 p-4">
        <Stack>
          <div className="flex flex-wrap items-end gap-3">
            <div className="mr-auto min-w-0">
              <h2 className="font-display text-lg font-bold">{tk(`report.${key}`)}</h2>
              <p className="text-xs text-ink-3">{tk(`report.${key}.hint`)}</p>
            </div>
            {AS_OF.has(key) ? (
              <TextField className="w-44" label={t('report.on')} type="date" value={to} max={today} onChange={(v) => v && set({ to: v })} />
            ) : (
              !NOW.has(key) && <DateRange from={from} to={to} max={today} onChange={(r) => set({ from: r.from, to: r.to })} />
            )}
            <ExportButton path={`/api/accounts/reports/${key}`} fileName={NOW.has(key) ? `${key}-${today}` : AS_OF.has(key) ? `${key}-${to}` : `${key}-${from}-${to}`} query={{ from, to }} />
          </div>
          <p className="text-xs text-ink-2">
            {NOW.has(key)
              ? t('report.today', { date: fmt.date(today) })
              : AS_OF.has(key)
                ? t('report.asOf', { date: fmt.date(to) })
                : t('report.between', { from: fmt.date(from), to: fmt.date(to) })}
          </p>
          {report.isLoading ? (
            <Skeleton className="h-72" />
          ) : report.error ? (
            <ErrorCard error={report.error} onRetry={() => void report.refetch()} retrying={report.isFetching} />
          ) : report.data ? (
            <ReportTable report={report.data} />
          ) : null}
        </Stack>
      </section>
    </div>
  )
}

function ReportTable({ report }: { report: Report }) {
  const { t, tk, has, fmt } = useI18n()
  const show = (column: ReportColumn, value: ReportRow[string], total = false) => {
    if (value === null || value === undefined || value === '') return ''
    if (column.kind === 'money' && !total && Number(value) === 0) return <span className="text-ink-3">—</span>
    if (column.kind === 'money') return fmt.money(value as number)
    if (column.kind === 'number') return fmt.number(Number(value))
    if (column.kind === 'date') return fmt.date(String(value))
    const text = String(value)
    if (column.key === 'month' && /^\d{4}-\d{2}$/.test(text)) return `${fmt.monthShort(text)} ${fmt.digits(text.slice(0, 4))}`
    if (column.key === 'channel' && has(`channel.${text}`)) return tk(`channel.${text}`)
    if (column.key === 'terms' && has(`enum.terms.${text}`)) return tk(`enum.terms.${text}`)
    return text
  }
  const numeric = (c: ReportColumn) => c.kind === 'money' || c.kind === 'number'
  if (report.rows.length === 0) return <p className="py-10 text-center text-[13px] text-ink-3">{t('report.empty')}</p>
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[560px] text-[13px]">
        <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
          <tr>
            {report.columns.map((c) => (
              <th key={c.key} scope="col" className={clsx('px-3 py-2', numeric(c) ? 'text-right' : 'text-left')}>
                {tk(c.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row, i) => (
            <tr key={i} className={clsx('border-t border-line', row._strong && 'bg-inset/40 font-semibold')}>
              {report.columns.map((c, j) => (
                <td key={c.key} className={clsx('px-3 py-1.5', numeric(c) ? 'tabular text-right whitespace-nowrap' : 'text-left', j === 0 && row._level ? 'pl-8' : undefined)}>
                  {show(c, row[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {report.totals && (
          <tfoot className="border-t-2 border-line bg-inset/60 font-semibold">
            <tr>
              {report.columns.map((c, j) => (
                <td key={c.key} className={clsx('px-3 py-2', numeric(c) ? 'tabular text-right whitespace-nowrap' : 'text-left')}>
                  {j === 0 ? t('common.total') : c.key in report.totals! ? show(c, report.totals![c.key], true) : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
