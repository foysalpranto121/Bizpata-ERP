import { useMutation, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { CalendarClock, Check, Lightbulb, Megaphone, PackageCheck, PhoneCall, PhoneMissed, Plus, Repeat, Search, Sprout, Truck, Users, Wallet, X, type LucideIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { crmApi, LIST, mastersApi } from '@/api/endpoints'
import { fieldErrors } from '@/api/errorMessage'
import type { Call, CallMood, CallResult, Customer, CustomerScreen, LeadStage } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { Card, DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { ErrorCard } from '@/components/ErrorCard'
import { FormError, SelectField, TextAreaField, TextField } from '@/components/form'
import { SearchPicker } from '@/components/SearchPicker'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { todayInDhaka, toAsciiDigits } from '@/i18n/format'
import { usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'
import { CustomerForm } from '../masters/CustomersPage'
import { CRM_KEYS, DESKS, LEAD_STAGES, MOODS, RESULTS, talkTime, type Trade } from './crm'
import { CallList, ChoiceField, LeadForm } from './parts'

/** Each desk's call log starts on its own callers (FR-CRM-10); module-level so the list helper can compare. */
const LOG_DEFAULTS: Record<Trade, Record<string, string>> = { retail: { trade: 'retail' }, wholesale: { trade: 'wholesale' } }
const SUGGESTION_ICON: Record<CustomerScreen['suggestions'][number]['kind'], LucideIcon> = { seasonal: Sprout, similar: Users, pattern: Repeat, campaign: Megaphone }
const LEVEL_STATUS = { good: 'on_track', weak: 'behind', new: 'new' } as const

/**
 * The call-centre desk (FR-CRM-01, 02, 03, 05, 10): retail and wholesale desks in tabs, each with
 * its waiting callbacks and call log. A caller's number or name opens the customer screen, and
 * every call ends with a wrap-up that moves the lead and books the next call.
 */
export function DeskPage() {
  const { t } = useI18n()
  const [search, setSearch] = useSearchParams()
  const customerId = search.get('customer')
  const screen = useQuery({ queryKey: ['crm-screen', customerId], queryFn: () => crmApi.screen(customerId!), enabled: !!customerId })
  const rawTab = search.get('tab')
  // A link to a customer opens the desk of their trade unless a desk is named.
  const desk: Trade = rawTab === 'retail' || rawTab === 'wholesale' ? rawTab : (screen.data?.customer.trade ?? 'retail')
  const retail = useWaiting('retail').data?.total ?? 0
  const wholesale = useWaiting('wholesale').data?.total ?? 0
  const waiting: Record<Trade, number> = { retail, wholesale }

  const changeDesk = (next: Trade) => {
    if (next !== desk) setSearch(next === 'retail' ? {} : { tab: next })
  }
  /** Opens a caller on their own desk when it is known, else on this one; null goes back to the desk. */
  const openCustomer = (id: string | null, trade: Trade = desk) =>
    setSearch((prev) => {
      const p = new URLSearchParams(prev)
      if (id) p.set('customer', id)
      else p.delete('customer')
      const target = id ? trade : desk
      if (target === 'retail') p.delete('tab')
      else p.set('tab', target)
      return p
    })

  return (
    <Stack>
      <Tabs
        label={t('desk.desks')}
        tabs={DESKS.map((d) => ({ id: d, label: t(d === 'retail' ? 'desk.retail' : 'desk.wholesale'), badge: waiting[d] ? <span aria-label={t('desk.waitingCount', { n: waiting[d] })}>{waiting[d]}</span> : undefined }))}
        value={desk}
        onChange={changeDesk}
      >
        {customerId ? (
          <Stack>
            <FindCaller key={desk} desk={desk} compact onOpen={openCustomer} />
            <CallerScreen query={screen} onClose={() => openCustomer(null)} />
          </Stack>
        ) : (
          <Stack>
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              <FindCaller key={desk} desk={desk} onOpen={openCustomer} />
              <WaitingCallbacks desk={desk} onOpen={openCustomer} />
            </div>
            <CallLog key={desk} desk={desk} onOpen={openCustomer} />
          </Stack>
        )}
      </Tabs>
    </Stack>
  )
}

/** Missed incoming calls nobody has returned yet, for one desk (FR-CRM-03). */
function useWaiting(trade: Trade) {
  return useQuery({ queryKey: ['calls', 'waiting', trade], queryFn: () => crmApi.calls({ trade, waiting: '1', pageSize: 50 }), staleTime: 30_000 })
}

// ---------------------------------------------------------------- finding the caller

function FindCaller({ desk, compact = false, onOpen }: { desk: Trade; compact?: boolean; onOpen: (id: string, trade?: Trade) => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const [phone, setPhone] = useState('')
  const [short, setShort] = useState(false)
  const [adding, setAdding] = useState<'customer' | 'lead' | null>(null)
  const lookup = useMutation({
    mutationFn: (digits: string) => crmApi.lookupPhone(digits),
    onSuccess: (found) => {
      if (!found.customer) return
      setPhone('')
      onOpen(found.customer.id)
    },
  })
  const digits = toAsciiDigits(phone).replace(/\D/g, '')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (digits.length < 6) return setShort(true)
    lookup.mutate(digits)
  }
  const result = lookup.data && !lookup.data.customer ? lookup.data : null

  return (
    <Card title={compact ? undefined : t('desk.findTitle')} description={compact ? undefined : t('desk.findHint')}>
      <div className="grid min-w-0 items-start gap-3 md:grid-cols-2">
        <form onSubmit={submit} className="flex min-w-0 items-start gap-2" noValidate>
          <TextField
            className="flex-1"
            label={t('desk.number')}
            type="tel"
            inputMode="tel"
            placeholder="01XXXXXXXXX"
            value={phone}
            onChange={(v) => {
              setPhone(v)
              setShort(false)
              lookup.reset()
            }}
            error={short ? t('desk.numberShort') : undefined}
          />
          <Button type="submit" variant="outline" className="mt-5 shrink-0" disabled={lookup.isPending}>
            <Search aria-hidden className="size-4" />
            {t('desk.lookUp')}
          </Button>
        </form>
        <SearchPicker<Customer>
          label={t('desk.findCustomer')}
          placeholder={t('cust.search')}
          value={null}
          onChange={(c) => c && onOpen(c.id, c.trade)}
          search={mastersApi.searchCustomers}
          queryKey="customers"
          itemKey={(c) => c.id}
          itemLabel={(c) => c.name}
          minChars={2}
          renderItem={(c) => (
            <>
              <span className="font-semibold">{c.name}</span> · {c.code}
              <Sub>
                {tk(`enum.trade.${c.trade}`)} · {fmt.digits(c.phone)} · {c.district.name}
              </Sub>
            </>
          )}
        />
      </div>
      {lookup.error && <FormError error={lookup.error} className="mt-3" />}
      {result && (
        <Note tone={result.lead ? 'info' : 'warn'} className="mt-3">
          {result.lead ? t('desk.leadOnly', { name: result.lead.name }) : t('desk.nobody')}{' '}
          <span className="inline-flex flex-wrap gap-x-3">
            {result.lead && (
              <Link to={`/crm/leads?open=${result.lead.id}`} className="font-semibold underline">
                {t('lead.openIt')}
              </Link>
            )}
            <button type="button" className="font-semibold underline" onClick={() => setAdding('customer')}>
              {t('desk.addCustomer')}
            </button>
            {!result.lead && can(PERM.editCrm) && (
              <button type="button" className="font-semibold underline" onClick={() => setAdding('lead')}>
                {t('desk.addLead')}
              </button>
            )}
          </span>
        </Note>
      )}
      {!compact && <p className="mt-3 text-[11px] text-ink-3">{t('desk.lineNote')}</p>}
      {adding === 'customer' && (
        <CustomerForm
          initialPhone={digits}
          initialTrade={desk}
          onClose={() => setAdding(null)}
          onOpen={(id) => {
            setAdding(null)
            onOpen(id)
          }}
          onAdded={(c) => {
            setPhone('')
            lookup.reset()
            onOpen(c.id, c.trade)
          }}
        />
      )}
      {adding === 'lead' && <LeadForm initialPhone={digits} onClose={() => setAdding(null)} onDone={() => lookup.reset()} />}
    </Card>
  )
}

function WaitingCallbacks({ desk, onOpen }: { desk: Trade; onOpen: (id: string) => void }) {
  const { t, fmt } = useI18n()
  const query = useWaiting(desk)
  const rows = query.data?.items ?? []
  return (
    <Card title={t('desk.waitingTitle')} description={t('desk.waitingHint')}>
      {query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-24" />
      ) : rows.length === 0 ? (
        <p className="py-3 text-[13px] text-ink-3">{t('desk.noneWaiting')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-danger/5 text-danger">
                <PhoneMissed aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-ink">{c.customer?.name ?? fmt.digits(c.phone)}</p>
                <p className="tabular text-xs text-ink-3">
                  {fmt.digits(c.phone)} · {t('desk.missedAt', { time: fmt.time(c.at) })}
                </p>
              </div>
              {c.customer && (
                <Button size="sm" variant="outline" onClick={() => onOpen(c.customer!.id)}>
                  <PhoneCall aria-hidden className="size-3.5" />
                  {t('desk.callBack')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function CallLog({ desk, onOpen }: { desk: Trade; onOpen: (id: string) => void }) {
  const { t, tk, fmt } = useI18n()
  const { params, query } = usePagedList('calls', crmApi.calls, LOG_DEFAULTS[desk])
  const columns: Column<Call>[] = [
    { key: 'at', header: t('desk.when'), nowrap: true, cell: (c) => (<><span className="tabular">{fmt.dateTime(c.at)}</span><Sub>{tk(`crm.dir.${c.direction}`)}</Sub></>) },
    { key: 'customer', header: t('f.customer'), cell: (c) => (<><span className="font-semibold">{c.customer?.name ?? '—'}</span><Sub>{fmt.digits(c.phone)}</Sub></>) },
    { key: 'officer', header: t('f.officer'), cell: (c) => c.officer },
    { key: 'result', header: t('desk.result'), className: 'min-w-[170px]', cell: (c) => (<span className="flex flex-wrap gap-1"><StatusBadge status={c.result} />{c.mood !== 'neutral' && <StatusBadge status={c.mood} />}</span>) },
    { key: 'talk', header: t('desk.talk'), align: 'right', nowrap: true, cell: (c) => (c.result === 'answered' ? <span className="tabular">{fmt.digits(talkTime(c.seconds))}</span> : <span className="text-ink-3">—</span>) },
    { key: 'summary', header: t('desk.summary'), className: 'min-w-[240px]', cell: (c) => (<>{c.summary || <span className="text-ink-3">—</span>}{c.wants && <Sub>{t('crm.wanted', { item: c.wants })}</Sub>}</>) },
  ]
  return (
    <Card title={t('desk.logTitle')} description={t('desk.logHint')}>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('desk.logSearch')} />
        <FilterSelect label={t('desk.result')} value={params.get('result')} onChange={(result) => params.set({ result })} allLabel="" options={RESULTS.map((r) => ({ value: r, label: tk(`status.${r}`) }))} />
        <FilterSelect label={t('desk.direction')} value={params.get('direction')} onChange={(direction) => params.set({ direction })} allLabel="" options={(['in', 'out'] as const).map((d) => ({ value: d, label: tk(`crm.dir.${d}`) }))} />
        <FilterSelect label={t('f.officer')} value={params.get('officer')} onChange={(officer) => params.set({ officer })} allLabel="" options={[{ value: 'me', label: t('desk.mine') }]} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto">
          <ExportButton path={LIST.calls} fileName={`calls-${desk}`} query={params.query} />
        </div>
      </Toolbar>
      <DataTable
        label={t('desk.logTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(c) => c.id}
        loading={query.isFetching}
        error={query.error}
        onRetry={() => void query.refetch()}
        onRowClick={(c) => c.customer && onOpen(c.customer.id)}
        minWidth={900}
        empty={t('desk.noCallsLog')}
      />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </Card>
  )
}

// ---------------------------------------------------------------- the customer screen (FR-CRM-01, 02)

function CallerScreen({ query, onClose }: { query: UseQueryResult<CustomerScreen>; onClose: () => void }) {
  const { can } = useAuth()
  if (query.error) return <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
  if (!query.data) return <Skeleton className="h-96" />
  const s = query.data
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
      <div className="flex min-w-0 flex-col gap-4">
        <CallerCard s={s} onClose={onClose} />
        <CallerStats s={s} />
        <PastOrders s={s} />
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <AskedFor s={s} />
          <Samples s={s} />
        </div>
        <RecentCalls s={s} />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {can(PERM.editCrm) && <WrapUp key={s.customer.id} s={s} />}
        {s.campaign && <CampaignCard campaign={s.campaign} />}
        <Suggestions s={s} />
        {s.openLead && <OpenLead s={s} />}
      </div>
    </div>
  )
}

function CallerCard({ s, onClose }: { s: CustomerScreen; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const c = s.customer
  return (
    <section className="card min-w-0 p-4" aria-labelledby="caller-name">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="caller-name" className="font-display text-lg font-semibold text-ink">
            {c.name}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            <Code>{c.code}</Code>
            <span className="tabular">{fmt.digits(c.phone)}</span>
            <span aria-hidden>·</span>
            <span>{c.district.name}</span>
            <span aria-hidden>·</span>
            <span>
              {tk(`enum.category.${c.category}`)} · {tk(`enum.trade.${c.trade}`)}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge status={LEVEL_STATUS[c.level]} label={tk(`enum.level.${c.level}`)} />
            {c.status !== 'approved' && <StatusBadge status={c.status} />}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can(PERM.createSale) && c.status !== 'blocked' && (
            <Link to={`/sales/orders?new=${c.id}`} className={buttonClass('primary', 'sm')}>
              <Plus aria-hidden className="size-3.5" />
              {t('cust.newOrder')}
            </Link>
          )}
          <Link to={`/crm/customers?open=${c.id}`} className={buttonClass('outline', 'sm')}>
            {t('desk.record')}
          </Link>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label={t('desk.closeCaller')} title={t('desk.closeCaller')}>
            <X aria-hidden className="size-4" />
          </Button>
        </div>
      </div>
      {c.status === 'blocked' && <Note tone="bad" className="mt-3">{t('desk.blocked')}</Note>}
      <div className="mt-3 border-t border-line pt-3">
        <DetailList
          cols={3}
          items={[
            { label: t('f.officer'), value: c.officer?.name },
            { label: t('f.bestCallTimes'), value: c.bestCallTimes || '—' },
            { label: t('f.creditLimit'), value: <>{fmt.money(c.creditLimit)} · {t('common.daysCount', { n: c.creditDays })}</> },
            { label: t('f.advance'), value: <Money value={c.advance} /> },
            { label: t('f.deliveryAddress'), value: c.deliveryAddress || '—' },
            { label: t('f.territory'), value: c.territory?.name },
          ]}
        />
      </div>
    </section>
  )
}

function CallerStats({ s }: { s: CustomerScreen }) {
  const { t, fmt } = useI18n()
  const c = s.customer
  const overdue = Number(c.overdue) > 0
  const returnedShare = s.packetsTaken > 0 ? (s.packetsReturned / s.packetsTaken) * 100 : 0
  return (
    <StatGrid>
      <Stat
        icon={CalendarClock}
        label={t('desk.lastOrder')}
        value={s.daysSinceLastOrder === null ? t('desk.never') : t('desk.daysAgo', { n: s.daysSinceLastOrder })}
        hint={c.lastOrderOn ? fmt.date(c.lastOrderOn) : undefined}
        tone={s.daysSinceLastOrder !== null && s.daysSinceLastOrder > 60 ? 'warm' : 'plain'}
      />
      <Stat icon={PackageCheck} label={t('desk.packets')} value={fmt.number(s.packetsTaken)} hint={t('desk.returned', { n: s.packetsReturned, share: fmt.percent(returnedShare) })} />
      <Stat icon={Truck} label={t('desk.courier')} value={t('desk.deliveredCount', { n: s.courier.delivered })} hint={t('desk.refusedCount', { n: s.courier.refused })} tone={s.courier.refused > 0 ? 'bad' : 'plain'} />
      <Stat icon={Wallet} label={t('f.due')} value={fmt.money(c.due)} hint={overdue ? `${t('f.overdue')} ${fmt.money(c.overdue)}` : t('desk.noOverdue')} tone={overdue ? 'bad' : 'plain'} />
    </StatGrid>
  )
}

function PastOrders({ s }: { s: CustomerScreen }) {
  const { t, fmt } = useI18n()
  const columns: Column<CustomerScreen['orders'][number]>[] = [
    { key: 'number', header: t('f.invoice'), nowrap: true, cell: (o) => (<Link to={`/sales/orders?open=${o.id}`} className="hover:underline"><Code>{o.number}</Code></Link>) },
    { key: 'date', header: t('f.date'), nowrap: true, cell: (o) => fmt.date(o.date) },
    { key: 'status', header: t('f.status'), cell: (o) => <StatusBadge status={o.status} /> },
    { key: 'total', header: t('f.total'), align: 'right', cell: (o) => <Money value={o.total} /> },
  ]
  return (
    <Card title={t('desk.orders')} description={t('desk.ordersHint')}>
      <DataTable label={t('desk.orders')} columns={columns} rows={s.orders} rowKey={(o) => o.id} empty={t('desk.noOrders')} minWidth={480} />
    </Card>
  )
}

function AskedFor({ s }: { s: CustomerScreen }) {
  const { t } = useI18n()
  return (
    <Card title={t('desk.asked')} description={t('desk.askedHint')}>
      {s.askedNotBought.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {s.askedNotBought.map((x) => (
            <li key={x} className="rounded-full border border-amber/40 bg-warm px-2.5 py-1 text-xs font-semibold text-[#8a5a00]">
              {x}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-ink-3">{t('desk.nothingAsked')}</p>
      )}
    </Card>
  )
}

function Samples({ s }: { s: CustomerScreen }) {
  const { t, fmt } = useI18n()
  return (
    <Card title={t('desk.samples')} description={t('desk.samplesHint')}>
      {s.samples.length ? (
        <ul className="flex flex-col gap-2">
          {s.samples.map((x) => (
            <li key={`${x.item}-${x.date}`} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="min-w-0">
                <span className="font-semibold">{x.item}</span>
                <Sub>{t('desk.sampleGiven', { date: fmt.date(x.date) })}</Sub>
              </span>
              <StatusBadge status={x.reported ? 'done' : 'missing'} label={x.reported ? t('desk.reported') : t('desk.notReported')} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-ink-3">{t('desk.noSamples')}</p>
      )}
    </Card>
  )
}

function RecentCalls({ s }: { s: CustomerScreen }) {
  const { t } = useI18n()
  return (
    <Card title={t('desk.calls')} description={t('desk.callsHint')}>
      <CallList calls={s.calls} empty={t('desk.noCalls')} />
    </Card>
  )
}

function CampaignCard({ campaign }: { campaign: NonNullable<CustomerScreen['campaign']> }) {
  const { t } = useI18n()
  return (
    <section className="card min-w-0 border-violet/30 bg-lilac/40 p-4" aria-labelledby="desk-campaign">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#4c3bb0] uppercase">
        <Megaphone aria-hidden className="size-3.5" />
        {t('desk.campaign')}
      </p>
      <h2 id="desk-campaign" className="mt-1 font-display text-[15px] font-semibold text-ink">
        {campaign.name}
      </h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {campaign.points.map((p) => (
          <li key={p} className="flex gap-2 text-[13px] text-ink">
            <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-violet" />
            {p}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Suggestions({ s }: { s: CustomerScreen }) {
  const { t, tk } = useI18n()
  // The campaign has its own card above.
  const rows = s.suggestions.filter((x) => !(x.kind === 'campaign' && s.campaign))
  return (
    <Card title={<span className="inline-flex items-center gap-1.5"><Lightbulb aria-hidden className="size-4 text-amber" />{t('desk.suggestions')}</span>} description={t('desk.suggestionsHint')}>
      {rows.length ? (
        <ul className="flex flex-col gap-2.5">
          {rows.map((x) => {
            const Icon = SUGGESTION_ICON[x.kind]
            return (
              <li key={`${x.kind}-${x.text}`} className="flex gap-2.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-primary">
                  <Icon aria-hidden className="size-3.5" />
                </span>
                <div className="min-w-0 text-[13px]">
                  <p className="text-[11px] font-semibold text-ink-3">{tk(`enum.suggestion.${x.kind}`)}</p>
                  <p className="text-ink">{x.text}</p>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-[13px] text-ink-3">{t('desk.noSuggestions')}</p>
      )}
    </Card>
  )
}

function OpenLead({ s }: { s: CustomerScreen }) {
  const { t, tk, fmt } = useI18n()
  const lead = s.openLead!
  return (
    <Card
      title={t('desk.openLead')}
      actions={
        <Link to={`/crm/leads?open=${lead.id}`} className={buttonClass('ghost', 'sm')}>
          {t('lead.openIt')}
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <StatusBadge status={lead.stage} />
        <span className="text-ink-2">{tk(`enum.purpose.${lead.purpose}`)}</span>
      </div>
      <div className="mt-3">
        <DetailList
          items={[
            { label: t('lead.owner'), value: lead.owner.name },
            {
              label: t('lead.nextOn'),
              value: lead.nextOn ? <span className={lead.overdue ? 'font-semibold text-danger' : undefined}>{fmt.date(lead.nextOn)}{lead.overdue && ` · ${t('status.overdue')}`}</span> : '—',
            },
          ]}
        />
      </div>
      {lead.note && <p className="mt-2 text-[13px] text-ink-2">{lead.note}</p>}
    </Card>
  )
}

// ---------------------------------------------------------------- the wrap-up (FR-CRM-05)

const BLANK = { result: '' as CallResult | '', mood: 'neutral' as CallMood, summary: '', askedFor: '', leadStage: '' as LeadStage | '', lostReason: '', nextOn: '' }

function WrapUp({ s }: { s: CustomerScreen }) {
  const { t, tk } = useI18n()
  const today = todayInDhaka()
  const [f, setF] = useState(BLANK)
  const set = (patch: Partial<typeof BLANK>) => setF((prev) => ({ ...prev, ...patch }))
  const answered = f.result === 'answered'
  const lost = f.leadStage === 'lost'
  const save = useAction(
    () =>
      crmApi.wrapUp({
        customerId: s.customer.id,
        result: f.result as CallResult,
        mood: answered ? f.mood : 'neutral',
        summary: f.summary.trim(),
        askedFor: answered ? f.askedFor.trim() || undefined : undefined,
        leadStage: f.leadStage || undefined,
        lostReason: lost ? f.lostReason.trim() : undefined,
        nextOn: !lost && f.nextOn ? f.nextOn : undefined,
      }),
    { success: t('desk.saved', { name: s.customer.name }), invalidate: CRM_KEYS, onSuccess: () => setF(BLANK), quietError: true },
  )
  const errors = fieldErrors(save.error)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!save.isPending) save.mutate()
  }
  return (
    <Card title={t('desk.wrapTitle')} description={t('desk.wrapHint')}>
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <ChoiceField label={t('desk.result')} value={f.result} onChange={(result) => set({ result })} options={RESULTS.map((r) => ({ value: r, label: tk(`status.${r}`) }))} error={errors.result} />
        {answered && <ChoiceField label={t('desk.mood')} value={f.mood} onChange={(mood) => set({ mood })} options={MOODS.map((m) => ({ value: m, label: tk(`enum.mood.${m}`) }))} />}
        <TextAreaField label={t('desk.summary')} value={f.summary} onChange={(summary) => set({ summary })} error={errors.summary} required={answered} rows={3} placeholder={t('desk.summaryPlaceholder')} />
        {answered && <TextField label={t('desk.askedFor')} value={f.askedFor} onChange={(askedFor) => set({ askedFor })} hint={t('desk.askedForHint')} />}
        <SelectField
          label={t('desk.leadStage')}
          value={f.leadStage}
          onChange={(v) => set({ leadStage: v as LeadStage | '' })}
          placeholder={s.openLead ? t('desk.keepStage', { stage: tk(`status.${s.openLead.stage}`) }) : t('desk.noLead')}
          options={LEAD_STAGES.map((x) => ({ value: x, label: tk(`status.${x}`) }))}
        />
        {lost ? (
          <TextAreaField label={t('lead.lostReason')} value={f.lostReason} onChange={(lostReason) => set({ lostReason })} error={errors.lostReason} required rows={2} placeholder={t('lead.lostPlaceholder')} />
        ) : (
          <TextField label={t('desk.nextOn')} type="date" min={today} value={f.nextOn} onChange={(nextOn) => set({ nextOn })} error={errors.nextOn} hint={t('desk.nextHint')} />
        )}
        {save.error && Object.keys(errors).length === 0 && <FormError error={save.error} />}
        {Object.keys(errors).length > 0 && <FormError error={t('error.VALIDATION')} />}
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('desk.save')}
        </Button>
      </form>
    </Card>
  )
}
