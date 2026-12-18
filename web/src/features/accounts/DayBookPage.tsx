import clsx from 'clsx'
import { Fragment } from 'react'
import { accountsApi, LIST } from '@/api/endpoints'
import type { DayBookEntry, JournalLine } from '@/api/types'
import { DataTable, type Column } from '@/components/DataTable'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { comparePoisha } from '@/i18n/format'
import { usePagedList } from '../common/hooks'
import { useChart } from '../common/lookups'
import { Code, ExportButton, ListPager, Stack } from '../common/ui'
import { DOC_TYPES, useDocLabel } from './docTypes'

/**
 * Day book (FR-ACC-05, 10): every document's journal lines, newest first. Debits come first and
 * credits are indented under them, as in a hand-kept journal. Nothing here can be edited.
 */
export function DayBookPage() {
  const { t, fmt } = useI18n()
  const chart = useChart()
  const docLabel = useDocLabel()
  const { params, query } = usePagedList('day-book', accountsApi.dayBook)
  const summary = query.data?.summary

  const columns: Column<DayBookEntry>[] = [
    { key: 'date', header: t('f.date'), nowrap: true, cell: (e) => <span className="tabular">{fmt.date(e.date)}</span> },
    {
      key: 'doc',
      header: t('book.document'),
      cell: (e) => (
        <>
          <span className="block text-xs font-semibold text-ink-2">{docLabel(e.doc.type)}</span>
          <Code>{e.doc.number}</Code>
        </>
      ),
    },
    { key: 'lines', header: t('book.entries'), cell: (e) => <JournalLines lines={e.lines} /> },
    { key: 'memo', header: t('f.note'), cell: (e) => <span className="line-clamp-2 max-w-[240px] text-xs text-ink-2">{e.memo}</span> },
    { key: 'maker', header: t('f.maker'), cell: (e) => <span className="text-xs text-ink-2">{e.maker}</span> },
  ]

  return (
    <section className="card p-4">
      <Stack>
        <Toolbar>
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('book.search')} />
          <FilterSelect label={t('book.docType')} value={params.get('docType')} onChange={(docType) => params.set({ docType })} allLabel="" options={DOC_TYPES.map((d) => ({ value: d, label: docLabel(d) }))} />
          <FilterSelect
            label={t('f.account')}
            value={params.get('account')}
            onChange={(account) => params.set({ account })}
            allLabel=""
            options={(chart.data ?? []).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }))}
          />
          <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
          <div className="ml-auto flex items-end">
            <ExportButton path={LIST.dayBook} fileName="day-book" query={params.query} />
          </div>
        </Toolbar>
        {summary && (
          <p className="text-xs text-ink-2">
            {t('book.totals', { debit: fmt.money(summary.debit), credit: fmt.money(summary.credit) })}
            {comparePoisha(summary.debit, summary.credit) === 0 && <span className="ml-2 font-semibold text-primary">{t('book.balanced')}</span>}
          </p>
        )}
        <DataTable label={t('nav.accounts.dayBook')} columns={columns} rows={query.data?.items} rowKey={(e) => `${e.doc.type}|${e.doc.number}|${e.date}`} loading={query.isLoading} error={query.error} minWidth={980} />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </Stack>
    </section>
  )
}

function JournalLines({ lines }: { lines: JournalLine[] }) {
  const { fmt } = useI18n()
  const sorted = [...lines].sort((a, b) => comparePoisha(b.debit, 0) - comparePoisha(a.debit, 0))
  return (
    <div className="grid min-w-[400px] grid-cols-[1fr_auto_auto] gap-x-4 gap-y-0.5 text-xs">
      {sorted.map((l) => {
        const debit = comparePoisha(l.debit, 0) > 0
        return (
          <Fragment key={l.id}>
            <span className={clsx('min-w-0 truncate', !debit && 'pl-5 text-ink-2')}>
              <span className="tabular font-semibold">{l.account.code}</span> {l.account.name}
              {l.party && <span className="text-ink-3"> · {l.party}</span>}
            </span>
            <span className="tabular text-right whitespace-nowrap">{debit ? fmt.money(l.debit) : ''}</span>
            <span className="tabular text-right whitespace-nowrap">{debit ? '' : fmt.money(l.credit)}</span>
          </Fragment>
        )
      })}
    </div>
  )
}
