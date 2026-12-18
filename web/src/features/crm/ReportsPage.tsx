import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight, Frown, Hourglass, PhoneCall, PhoneMissed, ShoppingCart, UserRoundX, type LucideIcon } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { crmApi } from '@/api/endpoints'
import type { CallReport } from '@/api/types'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { Card } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { ErrorCard } from '@/components/ErrorCard'
import { TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { useI18n } from '@/i18n/context'
import { addDays, todayInDhaka } from '@/i18n/format'
import { Stack, Sub } from '../common/ui'
import { CallList } from './parts'

type OfficerRow = CallReport['officers'][number]
const ALERT: Record<string, { icon: LucideIcon; tone: string }> = {
  annoyed: { icon: Frown, tone: 'bg-danger/5 text-danger' },
  missed_callback: { icon: PhoneMissed, tone: 'bg-warm text-[#8a5a00]' },
  idle: { icon: Hourglass, tone: 'bg-lilac text-[#5b45c4]' },
}

/**
 * The call-centre head's day (FR-CRM-09): calls, misses, orders and overdue leads, each officer's
 * numbers, alerts that need a word, and everyone's recorded calls (crm.reports).
 */
export function ReportsPage() {
  const { t, fmt } = useI18n()
  const [params, setParams] = useSearchParams()
  const today = todayInDhaka()
  const day = params.get('date') || today
  const query = useQuery({ queryKey: ['crm-report', day], queryFn: () => crmApi.report(day), placeholderData: keepPreviousData })
  const setDay = (next: string) => setParams(!next || next >= today ? {} : { date: next }, { replace: true })
  const r = query.data
  const pct = (part: number, whole: number) => fmt.percent(whole ? (part / whole) * 100 : 0, 0)

  const columns: Column<OfficerRow>[] = [
    { key: 'officer', header: t('f.officer'), cell: (o) => <span className="font-semibold">{o.officer}</span> },
    { key: 'calls', header: t('rep.calls'), align: 'right', cell: (o) => <span className={clsx('tabular', o.calls < 4 && day === today && 'font-semibold text-danger')}>{fmt.number(o.calls)}</span> },
    { key: 'answered', header: t('rep.answered'), align: 'right', cell: (o) => (<><span className="tabular">{fmt.number(o.answered)}</span><Sub>{pct(o.answered, o.calls)}</Sub></>) },
    { key: 'talk', header: t('rep.talk'), align: 'right', nowrap: true, cell: (o) => <span className="tabular">{t('rep.minutes', { n: o.talkMinutes })}</span> },
    { key: 'orders', header: t('rep.orders'), align: 'right', cell: (o) => <span className="tabular">{fmt.number(o.orders)}</span> },
    { key: 'overdue', header: t('rep.overdue'), align: 'right', cell: (o) => <span className={clsx('tabular', o.overdue > 0 && 'font-semibold text-danger')}>{fmt.number(o.overdue)}</span> },
  ]

  return (
    <Stack>
      <section className="card flex flex-wrap items-end gap-2 p-4" aria-label={t('rep.dayPicker')}>
        <Button variant="outline" size="sm" className="mb-0.5" onClick={() => setDay(addDays(day, -1))} aria-label={t('rep.prevDay')}>
          <ChevronLeft aria-hidden className="size-4" />
        </Button>
        <TextField className="w-44" label={t('rep.day')} type="date" max={today} value={day} onChange={setDay} />
        <Button variant="outline" size="sm" className="mb-0.5" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label={t('rep.nextDay')}>
          <ChevronRight aria-hidden className="size-4" />
        </Button>
        {day !== today && (
          <Button variant="ghost" size="sm" className="mb-0.5" onClick={() => setDay(today)}>
            {t('rep.today')}
          </Button>
        )}
        <p className="mb-1.5 ml-auto text-xs text-ink-3">{day === today ? t('rep.live') : t('rep.past', { date: fmt.date(day) })}</p>
      </section>
      {query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !r ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <StatGrid>
            <Stat icon={PhoneCall} label={t('rep.calls')} value={fmt.number(r.totals.calls)} hint={t('rep.answeredOf', { n: r.totals.answered, share: pct(r.totals.answered, r.totals.calls) })} />
            <Stat icon={PhoneMissed} label={t('rep.missed')} value={fmt.number(r.totals.missed)} hint={t('rep.notReturned', { n: r.totals.missedCallbacks })} tone={r.totals.missedCallbacks > 0 ? 'bad' : 'plain'} />
            <Stat icon={ShoppingCart} label={t('rep.orders')} value={fmt.number(r.totals.orders)} hint={t('rep.ordersHint')} tone="good" />
            <Stat icon={UserRoundX} label={t('rep.overdueLeads')} value={fmt.number(r.totals.overdueLeads)} hint={<Link to="/crm/leads?overdue=1" className="underline">{t('rep.seeLeads')}</Link>} tone={r.totals.overdueLeads > 0 ? 'warm' : 'plain'} />
          </StatGrid>
          <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <Card title={t('rep.officers')} description={t('rep.officersHint')}>
              <DataTable label={t('rep.officers')} columns={columns} rows={r.officers} rowKey={(o) => o.officer} minWidth={560} />
            </Card>
            <Card title={t('rep.alerts')} description={t('rep.alertsHint')}>
              {r.alerts.length ? (
                <ul className="flex flex-col divide-y divide-line">
                  {r.alerts.map((a, i) => {
                    const look = ALERT[a.kind] ?? ALERT.idle
                    const Icon = look.icon
                    return (
                      <li key={`${a.kind}-${i}`} className="flex gap-3 py-2.5">
                        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', look.tone)}>
                          <Icon aria-hidden className="size-4" />
                        </span>
                        <div className="min-w-0 text-[13px]">
                          <p className="text-ink">{a.text}</p>
                          <p className="tabular text-xs text-ink-3">{fmt.time(a.at)}</p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="py-3 text-[13px] text-ink-3">{t('rep.noAlerts')}</p>
              )}
            </Card>
          </div>
          <Card
            title={t('rep.recordings')}
            description={t('rep.recordingsHint')}
            actions={
              <Link to={`/crm/desk`} className={buttonClass('ghost', 'sm')}>
                {t('nav.crm.desk')}
              </Link>
            }
          >
            <CallList calls={r.recordings} empty={t('rep.noRecordings')} showCustomer />
          </Card>
        </>
      )}
    </Stack>
  )
}
