import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight, Copy, Download, Eye, FilePen, History, LogIn, MessageCircleQuestion, Pencil, Printer, Search, X, type LucideIcon } from 'lucide-react'
import { Fragment } from 'react'
import { useSearchParams } from 'react-router'
import { LIST, platformApi } from '@/api/endpoints'
import type { ActivityAction, ActivityRow, ChangeRow } from '@/api/types'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { CheckboxField } from '@/components/form'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { inputClass, labelClass } from '@/components/styles'
import { Tabs } from '@/components/Tabs'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, DHAKA_TZ, dhakaDay, todayInDhaka } from '@/i18n/format'
import { usePagedList, useTabParam } from '../common/hooks'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

const TABS = ['activity', 'changes', 'replay'] as const
const ACTIONS: readonly ActivityAction[] = ['login', 'open', 'search', 'edit', 'print', 'copy', 'export', 'ask']
const ACTION_ICON: Record<ActivityAction, LucideIcon> = { login: LogIn, open: Eye, search: Search, edit: Pencil, print: Printer, copy: Copy, export: Download, ask: MessageCircleQuestion }
/** Office hours; use outside them is flagged (FR-PLT-13). */
const DAY_STARTS = 8
const DAY_ENDS = 20
/** A gap this long shows as a quiet spell in the replay. */
const QUIET_MINUTES = 45
/** Copying this many numbers in a day is flagged (FR-PLT-13). */
const MANY_COPIES = 3

const HOUR = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: DHAKA_TZ })
const oddHour = (at: string) => {
  const hour = Number(HOUR.format(new Date(at)))
  return hour < DAY_STARTS || hour >= DAY_ENDS
}

/**
 * The activity log, one row per request including refused ones (FR-PLT-06); the change log
 * with before, after, who, when and why (FR-PLT-05); and a replay of any officer's day.
 */
export function ActivityPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'activity')
  return (
    <section className="card p-4">
      <Tabs
        label={t('nav.settings.activity')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'activity', label: t('log.activity') },
          { id: 'changes', label: t('log.changes') },
          { id: 'replay', label: t('log.replay') },
        ]}
      >
        {tab === 'activity' && <ActivityTab />}
        {tab === 'changes' && <ChangesTab />}
        {tab === 'replay' && <ReplayTab />}
      </Tabs>
    </section>
  )
}

function ActionLabel({ action }: { action: ActivityAction }) {
  const { tk } = useI18n()
  const Icon = ACTION_ICON[action]
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon aria-hidden className="size-3.5 text-ink-3" />
      {tk(`enum.activity.${action}`)}
    </span>
  )
}

function Computer({ row }: { row: ActivityRow }) {
  const { t } = useI18n()
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Code>{row.computer}</Code>
      {!row.knownComputer && <StatusBadge status="unknown" tone="warn" label={t('log.unknownPc')} />}
    </span>
  )
}

function ActivityTab() {
  const { t, tk, fmt } = useI18n()
  const [, setSearch] = useSearchParams()
  const { params, query } = usePagedList('activity', platformApi.activity)
  const summary = query.data?.summary
  const columns: Column<ActivityRow>[] = [
    { key: 'at', header: t('log.time'), cell: (a) => <span className={clsx('tabular', oddHour(a.at) && 'font-semibold text-[#8a5a00]')}>{fmt.dateTime(a.at)}</span>, nowrap: true },
    { key: 'officer', header: t('log.officer'), cell: (a) => <span className="font-semibold">{a.officer}</span> },
    { key: 'action', header: t('log.action'), cell: (a) => <ActionLabel action={a.action} /> },
    { key: 'target', header: t('log.target'), cell: (a) => a.target },
    { key: 'computer', header: t('log.computer'), cell: (a) => <Computer row={a} />, nowrap: true },
    { key: 'result', header: t('log.result'), cell: (a) => (a.refused ? <StatusBadge status="refused" /> : <span className="text-xs text-ink-3">{t('log.allowed')}</span>), nowrap: true },
  ]
  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('log.search')} />
        <FilterSelect label={t('log.officer')} value={params.get('officer')} onChange={(officer) => params.set({ officer })} allLabel="" options={(summary?.officers ?? []).map((o) => ({ value: o, label: o }))} />
        <FilterSelect label={t('log.action')} value={params.get('action')} onChange={(action) => params.set({ action })} allLabel="" options={ACTIONS.map((a) => ({ value: a, label: tk(`enum.activity.${a}`) }))} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={(range) => params.set(range)} max={todayInDhaka()} />
        <CheckboxField label={t('log.refusedOnly')} checked={params.get('refused') === '1'} onChange={(on) => params.set({ refused: on ? '1' : '' })} className="self-end pb-2" />
        <div className="ml-auto self-end">
          <ExportButton path={LIST.activity} fileName="activity-log" query={params.query} />
        </div>
      </Toolbar>
      {query.data && (
        <p className="text-xs text-ink-2">
          {t('log.count', { count: query.data.total })}
          {summary && summary.refused > 0 && <span className="font-semibold text-danger"> · {t('log.refusedCount', { count: summary.refused })}</span>} · {t('log.rowHint')}
        </p>
      )}
      <div>
        <DataTable
          label={t('log.activity')}
          columns={columns}
          rows={query.data?.items}
          rowKey={(a) => a.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          onRowClick={(a) => setSearch({ tab: 'replay', officer: a.officer, day: dhakaDay(a.at) })}
          rowClassName={(a) => (a.refused ? 'bg-danger/[0.03]' : undefined)}
          minWidth={960}
          empty={t('log.empty')}
        />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </div>
    </Stack>
  )
}

function ChangesTab() {
  const { t, fmt } = useI18n()
  const { params, query } = usePagedList('changes', platformApi.changes)
  const record = params.get('record')
  const columns: Column<ChangeRow>[] = [
    { key: 'at', header: t('log.time'), cell: (c) => <span className="tabular">{fmt.dateTime(c.at)}</span>, nowrap: true },
    { key: 'who', header: t('log.who'), cell: (c) => <span className="font-semibold">{c.who}</span> },
    {
      key: 'record',
      header: t('log.record'),
      cell: (c) => (
        <>
          {c.record}
          <Sub>{c.field}</Sub>
        </>
      ),
    },
    {
      key: 'change',
      header: t('log.beforeAfter'),
      cell: (c) => (
        <span className="break-words">
          <span className="text-ink-3 line-through decoration-ink-3/60">{c.before}</span>
          <span aria-hidden className="text-ink-3"> → </span>
          <span className="font-medium">{c.after}</span>
        </span>
      ),
    },
    { key: 'why', header: t('log.why'), cell: (c) => <span className="text-ink-2">“{c.why}”</span> },
  ]
  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('log.searchChanges')} />
        <FilterSelect label={t('log.who')} value={params.get('who')} onChange={(who) => params.set({ who })} allLabel="" options={(query.data?.summary?.people ?? []).map((p) => ({ value: p, label: p }))} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={(range) => params.set(range)} max={todayInDhaka()} />
        {record && (
          <button
            type="button"
            onClick={() => params.set({ record: '' })}
            aria-label={t('log.clearRecord', { record })}
            className="mb-1 inline-flex items-center gap-1.5 self-end rounded-full border border-line bg-inset px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface"
          >
            {t('log.recordFilter', { record })}
            <X aria-hidden className="size-3" />
          </button>
        )}
        <div className="ml-auto self-end">
          <ExportButton path={LIST.changes} fileName="change-log" query={params.query} />
        </div>
      </Toolbar>
      <div>
        <DataTable label={t('log.changes')} columns={columns} rows={query.data?.items} rowKey={(c) => c.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} minWidth={980} empty={t('log.empty')} />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </div>
    </Stack>
  )
}

function ReplayTab() {
  const { t } = useI18n()
  const [search, setSearch] = useSearchParams()
  const today = todayInDhaka()
  const officer = search.get('officer') ?? ''
  const asked = search.get('day') ?? ''
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today
  const setParams = (patch: Record<string, string>) =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v)
          else next.delete(k)
        }
        return next
      },
      { replace: true },
    )
  const everyone = useQuery({ queryKey: ['activity', 'officers'], queryFn: () => platformApi.activity({ pageSize: 1 }), staleTime: 60_000 })
  const officers = everyone.data?.summary?.officers ?? []
  return (
    <Stack>
      <div className="flex flex-wrap items-end gap-3">
        <FilterSelect
          label={t('log.officer')}
          value={officer}
          onChange={(v) => setParams({ officer: v })}
          allLabel={t('log.chooseOfficer')}
          options={officers.map((o) => ({ value: o, label: o }))}
          className="min-w-[220px]"
        />
        <div className="flex items-end gap-1.5">
          <Button variant="outline" className="h-9 w-9 px-0" aria-label={t('log.prevDay')} onClick={() => setParams({ day: addDays(day, -1) })}>
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>{t('log.day')}</span>
            <input type="date" value={day} max={today} onChange={(e) => setParams({ day: e.target.value })} className={clsx(inputClass, 'tabular w-[160px]')} />
          </label>
          <Button variant="outline" className="h-9 w-9 px-0" aria-label={t('log.nextDay')} disabled={day >= today} onClick={() => setParams({ day: addDays(day, 1) })}>
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </div>
      </div>
      {officer ? <DayReplay officer={officer} day={day} /> : <WorthALook onPick={(o, d) => setParams({ officer: o, day: d })} />}
    </Stack>
  )
}

/** Days with refused requests or an unknown computer, as a way in to the replay. */
function WorthALook({ onPick }: { onPick: (officer: string, day: string) => void }) {
  const { t, fmt } = useI18n()
  const flagged = useQuery({ queryKey: ['activity', 'flagged'], queryFn: () => platformApi.activity({ flagged: '1', pageSize: 300 }), staleTime: 60_000 })
  return (
    <div className="flex flex-col gap-3">
      <EmptyState icon={History} title={t('log.chooseTitle')}>
        {t('log.chooseHint')}
      </EmptyState>
      <section className="flex flex-col gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-ink">{t('log.worthALook')}</h3>
          <p className="text-xs text-ink-2">{t('log.worthHint')}</p>
        </div>
        <QueryState query={flagged} skeleton={<Skeleton className="h-20" />}>
          {(page) => {
            const groups = new Map<string, { officer: string; day: string; refused: number; unknown: boolean }>()
            for (const a of page.items) {
              const day = dhakaDay(a.at)
              const key = `${a.officer}|${day}`
              const g = groups.get(key) ?? { officer: a.officer, day, refused: 0, unknown: false }
              if (a.refused) g.refused++
              if (!a.knownComputer) g.unknown = true
              groups.set(key, g)
            }
            const list = [...groups.values()].sort((a, b) => b.day.localeCompare(a.day) || Number(b.unknown) - Number(a.unknown) || b.refused - a.refused).slice(0, 9)
            if (list.length === 0) return <p className="text-xs text-ink-3">{t('log.nothingFlagged')}</p>
            return (
              <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((g) => (
                  <li key={`${g.officer}|${g.day}`}>
                    <button
                      type="button"
                      onClick={() => onPick(g.officer, g.day)}
                      className="flex w-full flex-col items-start gap-1.5 rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
                    >
                      <span className="text-[13px] font-semibold text-ink">{g.officer}</span>
                      <span className="text-xs text-ink-2">{fmt.date(g.day)}</span>
                      <span className="flex flex-wrap gap-1.5">
                        {g.refused > 0 && <StatusBadge status="refused" label={t('log.flagRefused', { count: g.refused })} />}
                        {g.unknown && <StatusBadge status="unknown" tone="warn" label={t('log.unknownPc')} />}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }}
        </QueryState>
      </section>
    </div>
  )
}

type ReplayEvent = { at: string; key: string } & ({ kind: 'act'; row: ActivityRow } | { kind: 'change'; row: ChangeRow })

/** One officer's day in time order: requests, refusals and saved changes, with what stands out. */
function DayReplay({ officer, day }: { officer: string; day: string }) {
  const { t, fmt } = useI18n()
  const acts = useQuery({ queryKey: ['activity', 'replay', officer, day], queryFn: () => platformApi.activity({ officer, from: day, to: day, pageSize: 500 }) })
  const changes = useQuery({ queryKey: ['changes', 'replay', officer, day], queryFn: () => platformApi.changes({ who: officer, from: day, to: day, pageSize: 500 }) })
  if (acts.isError || changes.isError) {
    const failed = acts.isError ? acts : changes
    return <ErrorCard error={failed.error} onRetry={() => void failed.refetch()} retrying={failed.isFetching} />
  }
  if (!acts.data || !changes.data) return <Skeleton className="h-72 rounded-2xl" />

  const rows = acts.data.items
  const events: ReplayEvent[] = [
    ...rows.map((row): ReplayEvent => ({ at: row.at, key: row.id, kind: 'act', row })),
    ...changes.data.items.map((row): ReplayEvent => ({ at: row.at, key: row.id, kind: 'change', row })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  if (events.length === 0) return <EmptyState icon={History} title={t('log.noDay', { officer, day: fmt.date(day) })} />

  const refused = rows.filter((r) => r.refused).length
  const computers = [...new Set(rows.map((r) => r.computer))]
  const unknown = [...new Set(rows.filter((r) => !r.knownComputer).map((r) => r.computer))]
  const odd = events.filter((e) => oddHour(e.at))
  const copies = rows.filter((r) => r.action === 'copy').length
  const flags: string[] = []
  if (odd.length > 0) {
    const times = odd.length <= 3 ? odd.map((e) => fmt.time(e.at)).join(', ') : t('log.until', { from: fmt.time(odd[0].at), to: fmt.time(odd[odd.length - 1].at) })
    flags.push(t('log.flagOdd', { times }))
  }
  if (unknown.length > 0) flags.push(t('log.flagUnknown', { list: unknown.join(', ') }))
  if (refused > 0) flags.push(t('log.flagRefused', { count: refused }))
  if (copies >= MANY_COPIES) flags.push(t('log.flagCopies', { count: copies }))

  return (
    <Stack>
      <StatGrid>
        <Stat label={t('log.firstLast')} value={t('log.until', { from: fmt.time(events[0].at), to: fmt.time(events[events.length - 1].at) })} hint={fmt.date(day)} />
        <Stat label={t('log.requests')} value={fmt.number(rows.length)} hint={refused > 0 ? t('log.refusedCount', { count: refused }) : undefined} tone={refused > 0 ? 'bad' : 'plain'} />
        <Stat label={t('log.computers')} value={fmt.number(computers.length)} hint={computers.join(', ') || undefined} tone={unknown.length > 0 ? 'warm' : 'plain'} />
        <Stat label={t('log.changesMade')} value={fmt.number(changes.data.items.length)} />
      </StatGrid>
      {flags.length > 0 ? (
        <Note tone="warn">
          <p className="font-semibold">{t('log.flags')}</p>
          <ul className="mt-1 list-disc pl-4">
            {flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Note>
      ) : (
        <Note tone="good">{t('log.noFlags')}</Note>
      )}
      <section aria-label={t('log.timeline')} className="relative">
        <div aria-hidden className="absolute top-3 bottom-3 left-[84px] w-px -translate-x-1/2 bg-line" />
        <ol className="relative flex flex-col">
          {events.map((e, i) => {
            const gap = i > 0 ? Math.round((Date.parse(e.at) - Date.parse(events[i - 1].at)) / 60_000) : 0
            return (
              <Fragment key={e.key}>
                {gap >= QUIET_MINUTES && <li className="py-1 pl-[108px] text-[11px] text-ink-3 italic">{gap < 60 ? t('log.quietMin', { n: gap }) : t('log.quietHour', { h: Math.floor(gap / 60), m: gap % 60 })}</li>}
                <TimelineItem event={e} />
              </Fragment>
            )
          })}
        </ol>
      </section>
    </Stack>
  )
}

function TimelineItem({ event }: { event: ReplayEvent }) {
  const { t, tk, fmt } = useI18n()
  const odd = oddHour(event.at)
  const time = (
    <span className={clsx('tabular pt-1 text-right text-xs', odd ? 'font-semibold text-[#8a5a00]' : 'text-ink-2')}>
      {fmt.time(event.at)}
      {odd && <span className="block text-[10px] font-medium">{t('log.oddHour')}</span>}
    </span>
  )
  if (event.kind === 'change') {
    const c = event.row
    return (
      <li className="grid grid-cols-[60px_24px_minmax(0,1fr)] items-start gap-3 py-1.5">
        {time}
        <span className="relative grid size-6 place-items-center rounded-full bg-lilac text-[#4c3bb0] ring-4 ring-surface">
          <FilePen aria-hidden className="size-3.5" />
        </span>
        <div className="min-w-0 text-[13px]">
          <p>
            <span className="font-semibold">{t('log.changed', { field: c.field })}</span> · {c.record}
          </p>
          <p className="break-words">
            <span className="text-ink-3 line-through decoration-ink-3/60">{c.before}</span>
            <span aria-hidden className="text-ink-3"> → </span>
            {c.after}
          </p>
          <p className="text-xs text-ink-2">“{c.why}”</p>
        </div>
      </li>
    )
  }
  const a = event.row
  const Icon = ACTION_ICON[a.action]
  return (
    <li className="grid grid-cols-[60px_24px_minmax(0,1fr)] items-start gap-3 py-1.5">
      {time}
      <span className={clsx('relative grid size-6 place-items-center rounded-full ring-4 ring-surface', a.refused ? 'bg-danger/10 text-danger' : 'bg-inset text-ink-2')}>
        <Icon aria-hidden className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[13px]">
        <span className="font-semibold">{tk(`enum.activity.${a.action}`)}</span>
        <span className="min-w-0 break-words">{a.target}</span>
        <Computer row={a} />
        {a.refused && <StatusBadge status="refused" />}
      </div>
    </li>
  )
}
