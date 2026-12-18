import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, Lock, LockOpen, Scale } from 'lucide-react'
import { useState } from 'react'
import { accountsApi } from '@/api/endpoints'
import type { MonthCloseState } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { ErrorCard } from '@/components/ErrorCard'
import { SelectField } from '@/components/form'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { addDays, comparePoisha, todayInDhaka } from '@/i18n/format'
import { History, Money, Note, Stack } from '../common/ui'

type Month = MonthCloseState['months'][number]

/** 'YYYY-MM' → the month's last day. */
const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
const prevMonthEnd = (day: string) => addDays(`${day.slice(0, 7)}-01`, -1)

/** The month that closes next: the one after the last closed, or the oldest with entries. */
function nextToClose(state: MonthCloseState): string | null {
  if (state.closedThrough) return monthEnd(addDays(state.closedThrough, 1).slice(0, 7))
  const oldest = [...state.months].sort((a, b) => a.month.localeCompare(b.month)).find((m) => m.lines > 0)
  return oldest ? monthEnd(oldest.month) : null
}

const INVALIDATE = [['month-close'], ['vouchers'], ['day-book'], ['books'], ['book'], ['report']] as const

/**
 * Month close (FR-ACC-06): once a month is closed nobody can post on or before its last day;
 * a fix goes into the next open month as a reversal. Reopening needs a reason and is logged.
 */
export function MonthClosePage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const client = useQueryClient()
  const today = todayInDhaka()
  const state = useQuery({ queryKey: ['month-close'], queryFn: accountsApi.monthClose })
  const [closing, setClosing] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [back, setBack] = useState<string | null>(null)
  const allowed = can(PERM.closeMonth)

  const label = (month: string) => `${fmt.monthShort(month)} ${fmt.digits(month.slice(0, 4))}`
  const columns: Column<Month>[] = [
    { key: 'month', header: t('f.month'), cell: (m) => <span className="font-medium">{label(m.month)}</span>, nowrap: true },
    { key: 'lines', header: t('close.entries'), cell: (m) => fmt.number(m.lines), align: 'right' },
    { key: 'debit', header: t('f.debit'), cell: (m) => <Money value={m.debit} />, align: 'right', nowrap: true },
    { key: 'credit', header: t('f.credit'), cell: (m) => <Money value={m.credit} />, align: 'right', nowrap: true },
    {
      key: 'balanced',
      header: t('close.balanced'),
      cell: (m) =>
        comparePoisha(m.debit, m.credit) === 0 ? (
          <span className="inline-flex items-center gap-1 text-primary">
            <Scale aria-hidden className="size-3.5" />
            {t('common.yes')}
          </span>
        ) : (
          <span className="font-semibold text-danger">{t('common.no')}</span>
        ),
    },
    { key: 'status', header: t('f.status'), cell: (m) => <StatusBadge status={m.status} /> },
  ]

  if (state.isLoading) return <Skeleton className="h-96" />
  if (state.error || !state.data) return <ErrorCard error={state.error} onRetry={() => void state.refetch()} retrying={state.isFetching} />
  const data = state.data
  const next = nextToClose(data)
  const nextMonth = next ? label(next.slice(0, 7)) : ''
  const ended = next !== null && next < today
  const openMonths = data.months.filter((m) => m.status === 'open' && monthEnd(m.month) < today)
  const reopenTo = data.months
    .map((m) => monthEnd(m.month))
    .filter((end) => data.closedThrough && end < data.closedThrough)
    .sort((a, b) => b.localeCompare(a))
  const target = back ?? (data.closedThrough ? prevMonthEnd(data.closedThrough) : '')
  const done = (fresh: MonthCloseState) => {
    client.setQueryData(['month-close'], fresh)
    for (const key of INVALIDATE.slice(1)) void client.invalidateQueries({ queryKey: [...key] })
  }

  return (
    <Stack>
      <section className="card flex flex-wrap items-center gap-4 p-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-primary">
          <Lock aria-hidden className="size-5" />
        </span>
        <div className="mr-auto min-w-0">
          <h2 className="font-display text-lg font-bold">
            {data.closedThrough ? t('close.through', { date: fmt.date(data.closedThrough) }) : t('close.none')}
          </h2>
          <p className="text-xs text-ink-2">{t('close.rule')}</p>
        </div>
        {allowed && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!data.closedThrough} onClick={() => setReopening(true)}>
              <LockOpen aria-hidden className="size-4" />
              {t('close.reopen')}
            </Button>
            <Button disabled={!ended} onClick={() => setClosing(true)}>
              <CalendarCheck aria-hidden className="size-4" />
              {next ? t('close.closeMonth', { month: nextMonth }) : t('close.nothing')}
            </Button>
          </div>
        )}
      </section>

      {!allowed && <Note>{t('close.noRight')}</Note>}
      {allowed && next && !ended && <Note>{t('close.waitEnd', { month: nextMonth, date: fmt.date(addDays(next, 1)) })}</Note>}

      <StatGrid>
        <Stat icon={Lock} tone="good" label={t('close.closedThrough')} value={data.closedThrough ? fmt.date(data.closedThrough) : t('close.noneShort')} />
        <Stat icon={CalendarCheck} tone={openMonths.length > 1 ? 'warm' : 'plain'} label={t('close.endedOpen')} value={fmt.number(openMonths.length)} hint={openMonths.length > 1 ? t('close.endedOpenHint') : undefined} />
        <Stat label={t('close.closedCount')} value={fmt.number(data.months.filter((m) => m.status === 'closed').length)} hint={t('close.lastYear')} />
        <Stat label={t('close.thisMonth')} value={fmt.number(data.months.find((m) => m.month === today.slice(0, 7))?.lines ?? 0)} hint={t('close.thisMonthHint')} />
      </StatGrid>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <DataTable label={t('close.months')} columns={columns} rows={data.months} rowKey={(m) => m.month} minWidth={560} />
        <section className="card h-fit p-4">
          {data.history.length ? (
            <History
              title={t('close.history')}
              entries={data.history.map((h) => ({
                at: h.at,
                by: h.by,
                text:
                  h.action === 'close'
                    ? t('close.histClose', { date: h.through ? fmt.date(h.through) : '—', reason: h.reason })
                    : h.through
                      ? t('close.histReopen', { date: fmt.date(h.through), reason: h.reason })
                      : t('close.histReopenAll', { reason: h.reason }),
              }))}
            />
          ) : (
            <p className="text-[13px] text-ink-3">{t('close.noHistory')}</p>
          )}
        </section>
      </div>

      <ReasonDialog
        open={closing}
        onClose={() => setClosing(false)}
        title={t('close.confirmTitle', { month: nextMonth })}
        description={next ? t('close.confirmBody', { date: fmt.date(next) }) : undefined}
        confirmLabel={t('close.confirm')}
        reasonLabel={t('close.reasonLabel')}
        onConfirm={async (reason) => {
          const fresh = await accountsApi.closeThrough(next!, reason)
          done(fresh)
          toast.success(t('close.closedDone', { month: nextMonth }))
        }}
      />
      <ReasonDialog
        open={reopening}
        onClose={() => {
          setReopening(false)
          setBack(null)
        }}
        title={t('close.reopenTitle')}
        description={t('close.reopenBody')}
        confirmLabel={t('close.reopen')}
        variant="danger"
        reasonLabel={t('close.reopenReason')}
        onConfirm={async (reason) => {
          if (reason.length < 5) throw t('close.reopenShort')
          const fresh = await accountsApi.reopen(target || null, reason)
          done(fresh)
          toast.success(target ? t('close.reopenedDone', { date: fmt.date(target) }) : t('close.reopenedAll'))
        }}
      >
        <SelectField
          label={t('close.reopenTo')}
          value={target}
          onChange={setBack}
          options={[...reopenTo.map((end) => ({ value: end, label: t('close.keepThrough', { date: fmt.date(end) }) })), { value: '', label: t('close.openAll') }]}
          hint={t('close.reopenToHint')}
        />
      </ReasonDialog>
    </Stack>
  )
}
