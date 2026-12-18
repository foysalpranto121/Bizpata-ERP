import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { CalendarCheck, ListChecks, PhoneCall, PhoneMissed, UserRoundCheck, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { crmApi } from '@/api/endpoints'
import type { MyDayItem } from '@/api/types'
import { buttonClass } from '@/components/buttonClass'
import { Card } from '@/components/Card'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { dhakaDay, todayInDhaka } from '@/i18n/format'
import { Stack } from '../common/ui'
import { Segmented } from '../dashboard/parts'

type Status = MyDayItem['status']
type Show = 'all' | Status
const MARKS: Array<Exclude<Status, 'todo'>> = ['done', 'not_called', 'no_answer']
const KIND_ICON: Record<MyDayItem['kind'], LucideIcon> = { call: PhoneCall, follow_up: UserRoundCheck, callback: PhoneMissed }
const KIND_TONE: Record<MyDayItem['kind'], string> = { call: 'bg-lilac text-[#5b45c4]', follow_up: 'bg-teal text-[#0f6b75]', callback: 'bg-danger/5 text-danger' }
const MARK_TONE: Record<Exclude<Status, 'todo'>, string> = { done: 'border-primary bg-primary text-white', not_called: 'border-violet bg-violet text-white', no_answer: 'border-amber bg-amber text-ink' }

/**
 * The officer's day (FR-CRM-08): list calls, lead follow-ups and missed-call callbacks in time
 * order, each marked done, not called or no answer, with a running count. Saving a call on the
 * desk marks that customer's items done by itself.
 */
export function MyDayPage() {
  const { t, fmt } = useI18n()
  const [show, setShow] = useState<Show>('all')
  const query = useQuery({ queryKey: ['my-day'], queryFn: crmApi.myDay })
  const items = query.data ?? []
  const count = (status: Status) => items.filter((x) => x.status === status).length
  const handled = items.length - count('todo')
  const rows = show === 'all' ? items : items.filter((x) => x.status === show)

  return (
    <Stack>
      <StatGrid>
        <Stat icon={ListChecks} label={t('day.progress')} value={t('day.handledOf', { n: handled, total: items.length })} hint={t('day.doneCount', { n: count('done') })} tone="good" />
        <Stat icon={PhoneCall} label={t('day.calls')} value={fmt.number(items.filter((x) => x.kind === 'call').length)} hint={t('day.callsHint')} />
        <Stat icon={UserRoundCheck} label={t('day.followUps')} value={fmt.number(items.filter((x) => x.kind === 'follow_up').length)} hint={t('day.followUpsHint')} />
        <Stat icon={PhoneMissed} label={t('day.callbacks')} value={fmt.number(items.filter((x) => x.kind === 'callback').length)} hint={t('day.callbacksHint')} tone={items.some((x) => x.kind === 'callback' && x.status === 'todo') ? 'bad' : 'plain'} />
      </StatGrid>
      <Card
        title={t('day.title')}
        description={t('day.hint')}
        actions={
          <Segmented<Show>
            label={t('day.show')}
            value={show}
            onChange={setShow}
            options={[
              { value: 'all', label: t('day.all', { n: items.length }) },
              { value: 'todo', label: t('day.todo', { n: count('todo') }) },
              { value: 'done', label: t('day.done', { n: count('done') }) },
              { value: 'not_called', label: t('day.notCalled', { n: count('not_called') }) },
              { value: 'no_answer', label: t('day.noAnswer', { n: count('no_answer') }) },
            ]}
          />
        }
      >
        {items.length > 0 && <Progress handled={handled} total={items.length} />}
        {query.error ? (
          <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : !query.data ? (
          <Skeleton className="h-64" />
        ) : rows.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={items.length ? t('day.noneHere') : t('day.empty')}>
            {items.length ? undefined : t('day.emptyHint')}
          </EmptyState>
        ) : (
          <ol className="flex flex-col divide-y divide-line">
            {rows.map((item) => (
              <DayRow key={item.id} item={item} />
            ))}
          </ol>
        )}
      </Card>
    </Stack>
  )
}

function Progress({ handled, total }: { handled: number; total: number }) {
  const { t, fmt } = useI18n()
  const share = total ? (handled / total) * 100 : 0
  return (
    <div className="mb-3">
      <div className="mb-1 flex justify-between text-xs text-ink-2">
        <span>{t('day.handledOf', { n: handled, total })}</span>
        <span className="tabular">{fmt.percent(share, 0)}</span>
      </div>
      <div role="progressbar" aria-label={t('day.progress')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={handled} className="h-2 overflow-hidden rounded-full bg-inset">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${share}%` }} />
      </div>
    </div>
  )
}

function DayRow({ item }: { item: MyDayItem }) {
  const { t, tk, fmt } = useI18n()
  const mark = useAction((status: Status) => crmApi.markMyDay(item.id, status), { invalidate: [['my-day'], ['crm-lists']] })
  const Icon = KIND_ICON[item.kind]
  const today = todayInDhaka()
  const day = dhakaDay(item.due)
  const late = day < today
  // A follow-up may be for someone who is only a lead, not yet a customer.
  const leadId = item.kind === 'follow_up' ? item.id.slice('lead:'.length) : null
  const isCustomer = item.customer.id !== leadId
  const handled = item.status !== 'todo'
  return (
    <li className={clsx('flex flex-wrap items-center gap-x-4 gap-y-2 py-3', handled && 'opacity-70')}>
      <div className="w-24 shrink-0">
        <p className={clsx('tabular text-[13px] font-semibold', late && !handled ? 'text-danger' : 'text-ink')}>{late ? fmt.date(day) : fmt.time(item.due)}</p>
        {late && !handled && <p className="text-[11px] text-danger">{t('status.overdue')}</p>}
      </div>
      <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', KIND_TONE[item.kind])} title={tk(`day.kind.${item.kind}`)}>
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-[13px]">
          <span className={clsx('font-semibold text-ink', item.status === 'done' && 'line-through decoration-ink-3')}>{item.customer.name}</span>
          <span className="tabular ml-2 text-ink-3">{fmt.digits(item.phone)}</span>
        </p>
        <p className="text-xs text-ink-2">
          <span className="font-semibold">{tk(`day.kind.${item.kind}`)}</span> · {item.reason}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {isCustomer ? (
          <Link to={`/crm/desk?customer=${item.customer.id}`} className={buttonClass('outline', 'sm')}>
            <PhoneCall aria-hidden className="size-3.5" />
            {t('day.open')}
          </Link>
        ) : (
          <Link to={`/crm/leads?open=${leadId}`} className={buttonClass('outline', 'sm')}>
            {t('lead.openIt')}
          </Link>
        )}
        <div role="group" aria-label={t('day.markFor', { name: item.customer.name })} className="inline-flex flex-wrap gap-1">
          {MARKS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={item.status === m}
              disabled={mark.isPending}
              onClick={() => mark.mutate(item.status === m ? 'todo' : m)}
              className={clsx('rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60', item.status === m ? MARK_TONE[m] : 'border-line bg-surface text-ink-2 hover:text-ink')}
            >
              {tk(`status.${m}`)}
            </button>
          ))}
        </div>
      </div>
    </li>
  )
}
