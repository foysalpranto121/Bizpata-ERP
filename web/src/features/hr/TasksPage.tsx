import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, Camera, ChevronLeft, ChevronRight, ListChecks, Mic, Paperclip, Plus, Repeat, Trash2, UserRound } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ApiError } from '@/api/client'
import { LIST, platformApi, tasksApi } from '@/api/endpoints'
import type { Priority, Task, TaskStatus } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { Card, DetailList } from '@/components/Card'
import { CheckboxField, FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { Tabs } from '@/components/Tabs'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { addDays, formatMonthLong, formatWeekday, toAsciiDigits, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList, useTabParam } from '../common/hooks'
import { useMe, useStaffOptions } from '../common/lookups'
import { ExportButton, History, Note, Stack } from '../common/ui'
import { ChoiceField } from '../crm/parts'
import { monthRange, nextDue, nextMove, PRIORITIES, PRIORITY_TONE, RECURRENCES, shiftMonth, TASK_STATUSES, taskRights, weekStart } from './hr'

const VIEWS = ['mine', 'board', 'calendar', 'inbox'] as const
type View = (typeof VIEWS)[number]

/** List defaults are module constants: the address-bar helper compares against them. */
const MINE = { owner: 'me', status: 'open', pageSize: '200' }
const BOARD = { pageSize: '300' }
const CALENDAR = { status: 'all', pageSize: '500' }

/**
 * Tasks (FR-TSK-01 to 03, 07): my own list, the team board, a calendar of due days and an inbox
 * of what waits on me. The owner works and submits; whoever gave the task checks it and marks it
 * done. Overdue tasks are red everywhere.
 */
export function TasksPage() {
  const { t } = useI18n()
  const [view, setView] = useTabParam<View>(VIEWS, 'mine')
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState<{ due?: string } | null>(null)
  const inbox = useTaskInbox()
  const add = (due?: string) => setAdding({ due })
  return (
    <Stack>
      <Tabs
        label={t('task.views')}
        value={view}
        onChange={setView}
        tabs={[
          { id: 'mine', label: t('task.v.mine') },
          { id: 'board', label: t('task.v.board') },
          { id: 'calendar', label: t('task.v.calendar') },
          { id: 'inbox', label: t('task.v.inbox'), badge: inbox.count || undefined },
        ]}
      >
        {view === 'mine' && <MyList onOpen={setOpen} onAdd={add} />}
        {view === 'board' && <Board onOpen={setOpen} onAdd={add} />}
        {view === 'calendar' && <CalendarView onOpen={setOpen} onAdd={add} />}
        {view === 'inbox' && <InboxView inbox={inbox} onOpen={setOpen} />}
      </Tabs>
      {open && <TaskDrawer id={open} onClose={() => setOpen(null)} />}
      {adding && <TaskForm initialDue={adding.due} onClose={() => setAdding(null)} onDone={(task) => setOpen(task.id)} />}
    </Stack>
  )
}

/**
 * What waits on me: submitted work I may check (what I gave, or for a head anything below them
 * that is not their own), and new work given to me.
 */
function useTaskInbox() {
  const me = useMe()
  const { can } = useAuth()
  const head = can(PERM.approve)
  const check = useQuery({
    queryKey: ['tasks', 'inbox', 'check', head],
    queryFn: () => tasksApi.tasks(head ? { status: 'submitted', pageSize: 100 } : { givenBy: 'me', status: 'submitted', pageSize: 100 }),
  })
  const mine = useQuery({ queryKey: ['tasks', 'inbox', 'mine'], queryFn: () => tasksApi.tasks({ owner: 'me', status: 'open', pageSize: 200 }) })
  const today = todayInDhaka()
  const tomorrow = addDays(today, 1)
  const items = mine.data?.items ?? []
  const toCheck = (check.data?.items ?? []).filter((x) => x.owner.id !== me?.id || x.givenBy.id === me?.id)
  const fresh = items.filter((x) => x.status === 'todo' && x.givenBy.id !== me?.id)
  const soon = items.filter((x) => x.due <= tomorrow)
  return { head, toCheck, fresh, soon, loading: check.isPending || mine.isPending, error: check.error ?? mine.error, count: toCheck.length + fresh.length }
}
type Inbox = ReturnType<typeof useTaskInbox>

// ---------------------------------------------------------------- my list

function MyList({ onOpen, onAdd }: { onOpen: (id: string) => void; onAdd: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { params, query } = usePagedList<Task>('tasks', tasksApi.tasks, MINE)
  const items = query.data?.items ?? []
  const today = todayInDhaka()
  const week = addDays(today, 7)
  const open = items.filter((x) => x.status !== 'done')
  const groups: Array<{ id: string; label: string; rows: Task[]; tone?: 'bad' }> = [
    { id: 'overdue', label: t('task.g.overdue'), rows: open.filter((x) => x.overdue), tone: 'bad' },
    { id: 'today', label: t('task.g.today'), rows: open.filter((x) => x.due === today) },
    { id: 'week', label: t('task.g.week'), rows: open.filter((x) => x.due > today && x.due <= week) },
    { id: 'later', label: t('task.g.later'), rows: open.filter((x) => x.due > week) },
    { id: 'done', label: t('task.g.done'), rows: items.filter((x) => x.status === 'done') },
  ]
  return (
    <div className="flex flex-col gap-4">
      <StatGrid>
        <Stat label={t('task.s.open')} value={fmt.number(open.length)} />
        <Stat label={t('task.s.overdue')} value={fmt.number(groups[0].rows.length)} tone={groups[0].rows.length ? 'bad' : 'plain'} />
        <Stat label={t('task.s.today')} value={fmt.number(groups[1].rows.length)} tone="warm" />
        <Stat label={t('task.s.waiting')} value={fmt.number(open.filter((x) => x.status === 'submitted').length)} tone="lilac" hint={t('task.s.waitingHint')} />
      </StatGrid>
      <section className="card p-4">
        <Toolbar className="mb-3">
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('task.search')} />
          <StatusFilter value={params.get('status')} onChange={(status) => params.set({ status })} />
          <FilterSelect label={t('task.priority')} value={params.get('priority')} onChange={(priority) => params.set({ priority })} allLabel="" options={PRIORITIES.map((p) => ({ value: p, label: tk(`enum.priority.${p}`) }))} />
          <PageButtons query={params.query} onAdd={onAdd} />
        </Toolbar>
        {query.error ? (
          <Note tone="bad">{errorText(query.error)}</Note>
        ) : query.isPending ? (
          <p className="text-sm text-ink-3">{t('common.loading')}</p>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-3">{t('task.noneMine')}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <section key={g.id} aria-label={g.label}>
                  <h3 className={clsx('mb-1.5 text-xs font-semibold tracking-wide uppercase', g.tone === 'bad' ? 'text-danger' : 'text-ink-3')}>
                    {g.label} <span className="tabular">({fmt.number(g.rows.length)})</span>
                  </h3>
                  <ul className="flex flex-col gap-1.5">
                    {g.rows.map((task) => (
                      <TaskRow key={task.id} task={task} onOpen={() => onOpen(task.id)} />
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        )}
      </section>
    </div>
  )
}

function StatusFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t, tk } = useI18n()
  return (
    <FilterSelect
      label={t('task.status')}
      value={value}
      onChange={onChange}
      options={[{ value: 'open', label: t('task.openOnes') }, { value: 'all', label: t('task.allOnes') }, ...TASK_STATUSES.map((s) => ({ value: s, label: tk(`status.${s}`) }))]}
    />
  )
}

function PageButtons({ query, onAdd }: { query: Record<string, string | number>; onAdd: () => void }) {
  const { t } = useI18n()
  const { can } = useAuth()
  return (
    <div className="ml-auto flex gap-2">
      <ExportButton path={LIST.tasks} fileName="tasks" query={query} />
      {can(PERM.editTasks) && (
        <Button onClick={() => onAdd()}>
          <Plus aria-hidden className="size-4" />
          {t('task.new')}
        </Button>
      )}
    </div>
  )
}

const errorText = (error: unknown) => (error instanceof ApiError ? error.message : String(error))

function TaskRow({ task, onOpen, showOwner = false }: { task: Task; onOpen: () => void; showOwner?: boolean }) {
  const { t, tk, fmt } = useI18n()
  const me = useMe()
  const stepsDone = task.subtasks.filter((s) => s.done).length
  const from = task.givenBy.id === me?.id ? t('task.ownTask') : t('task.from', { name: task.givenBy.name })
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={clsx(
          'flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors hover:border-ink-3/50',
          task.overdue ? 'border-danger/30 bg-danger/[0.03]' : 'border-line bg-surface',
        )}
      >
        <span className="min-w-0 flex-1">
          <span className={clsx('block font-semibold', task.status === 'done' && 'text-ink-3 line-through')}>{task.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
            <span>{showOwner ? t('task.forName', { name: task.owner.name }) : from}</span>
            {task.subtasks.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <ListChecks aria-hidden className="size-3.5" />
                {t('task.steps', { done: stepsDone, count: task.subtasks.length })}
              </span>
            )}
            {task.attachments.length > 0 && (
              <span className="inline-flex items-center gap-1" title={t('task.attachments')}>
                <Paperclip aria-hidden className="size-3.5" />
                <span className="sr-only">{t('task.attachments')}</span>
                {fmt.number(task.attachments.length)}
              </span>
            )}
            {task.recurrence !== 'none' && (
              <span className="inline-flex items-center gap-1">
                <Repeat aria-hidden className="size-3.5" />
                {repeatText(task, tk, t)}
              </span>
            )}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={clsx('tabular text-xs font-semibold', task.overdue ? 'text-danger' : 'text-ink-2')}>{fmt.date(task.due)}</span>
          <span className="flex flex-wrap justify-end gap-1">
            {task.priority !== 'normal' && <StatusBadge status={task.priority} tone={PRIORITY_TONE[task.priority]} label={tk(`enum.priority.${task.priority}`)} />}
            <StatusBadge status={task.status} />
          </span>
        </span>
      </button>
    </li>
  )
}

type Translate = ReturnType<typeof useI18n>['t']
type TranslateKey = ReturnType<typeof useI18n>['tk']
const repeatText = (task: Task, tk: TranslateKey, t: Translate) => (task.recurrence === 'every_n' ? t('task.everyN', { n: task.everyDays ?? 0 }) : tk(`enum.recurrence.${task.recurrence}`))

// ---------------------------------------------------------------- board

function useTeamOptions() {
  const { data } = useQuery({ queryKey: ['teams'], queryFn: platformApi.teams, staleTime: 60_000 })
  return useMemo(() => (data ?? []).map((x) => ({ value: x.id, label: x.name })), [data])
}

function Board({ onOpen, onAdd }: { onOpen: (id: string) => void; onAdd: () => void }) {
  const { t, tk } = useI18n()
  const { params, query } = usePagedList<Task>('tasks', tasksApi.tasks, BOARD)
  const staff = useStaffOptions()
  const teams = useTeamOptions()
  const items = query.data?.items ?? []
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('task.search')} />
        <FilterSelect label={t('task.team')} value={params.get('teamId')} onChange={(teamId) => params.set({ teamId })} allLabel="" options={teams} />
        <FilterSelect label={t('task.owner')} value={params.get('owner')} onChange={(owner) => params.set({ owner })} allLabel="" options={[{ value: 'me', label: t('task.me') }, ...staff]} />
        <FilterSelect label={t('task.givenBy')} value={params.get('givenBy')} onChange={(givenBy) => params.set({ givenBy })} allLabel="" options={[{ value: 'me', label: t('task.me') }, ...staff]} />
        <FilterSelect label={t('task.priority')} value={params.get('priority')} onChange={(priority) => params.set({ priority })} allLabel="" options={PRIORITIES.map((p) => ({ value: p, label: tk(`enum.priority.${p}`) }))} />
        <CheckboxField label={t('task.overdueOnly')} checked={params.get('overdue') === '1'} onChange={(on) => params.set({ overdue: on ? '1' : '' })} />
        <PageButtons query={params.query} onAdd={onAdd} />
      </Toolbar>
      {query.error ? (
        <Note tone="bad">{errorText(query.error)}</Note>
      ) : (
        <div className={clsx('grid gap-3 md:grid-cols-2 xl:grid-cols-4', query.isFetching && 'opacity-70')}>
          {TASK_STATUSES.map((s) => (
            <BoardColumn key={s} status={s} tasks={items.filter((x) => x.status === s)} loading={query.isPending} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  )
}

/** The done column shows the latest few; the list view has the rest. */
const DONE_SHOWN = 8

function BoardColumn({ status, tasks, loading, onOpen }: { status: TaskStatus; tasks: Task[]; loading: boolean; onOpen: (id: string) => void }) {
  const { t, tk, fmt } = useI18n()
  const shown = status === 'done' ? [...tasks].sort((a, b) => b.due.localeCompare(a.due)).slice(0, DONE_SHOWN) : tasks
  return (
    <section aria-label={tk(`status.${status}`)} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-inset p-2">
      <header className="flex items-center justify-between px-1 pt-0.5">
        <StatusBadge status={status} />
        <span className="tabular text-xs font-semibold text-ink-3">{fmt.number(tasks.length)}</span>
      </header>
      {loading ? (
        <p className="px-1 py-3 text-xs text-ink-3">{t('common.loading')}</p>
      ) : shown.length === 0 ? (
        <p className="px-1 py-3 text-center text-xs text-ink-3">{t('task.emptyColumn')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((task) => (
            <BoardCard key={task.id} task={task} onOpen={() => onOpen(task.id)} />
          ))}
        </ul>
      )}
      {tasks.length > shown.length && <p className="px-1 text-xs text-ink-3">{t('task.moreDone', { count: tasks.length - shown.length })}</p>}
    </section>
  )
}

function BoardCard({ task, onOpen }: { task: Task; onOpen: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const me = useMe()
  const next = can(PERM.editTasks) ? nextMove(task, taskRights(task, me?.id, can(PERM.approve))) : null
  const move = useAction((status: TaskStatus) => tasksApi.move(task.id, status), {
    success: (_r, status) => t('task.moved', { title: task.title, status: tk(`status.${status}`) }),
    invalidate: [['tasks']],
  })
  const stepsDone = task.subtasks.filter((s) => s.done).length
  return (
    <li className={clsx('rounded-xl border bg-surface p-2.5', task.overdue ? 'border-danger/40' : 'border-line')}>
      <button type="button" onClick={onOpen} className="block w-full text-left">
        <span className={clsx('line-clamp-2 text-[13px] font-semibold', task.status === 'done' && 'text-ink-3 line-through')}>{task.title}</span>
        <span className="mt-1 flex items-center gap-1 text-xs text-ink-2">
          <UserRound aria-hidden className="size-3.5 text-ink-3" />
          {task.owner.name}
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className={clsx('tabular text-[11px] font-semibold', task.overdue ? 'text-danger' : 'text-ink-3')}>
            {task.overdue ? t('task.lateSince', { date: fmt.date(task.due) }) : fmt.date(task.due)}
          </span>
          {(task.priority === 'high' || task.priority === 'urgent') && <StatusBadge status={task.priority} tone={PRIORITY_TONE[task.priority]} label={tk(`enum.priority.${task.priority}`)} />}
          {task.recurrence !== 'none' && (
            <span className="inline-flex text-ink-3" title={repeatText(task, tk, t)}>
              <Repeat aria-hidden className="size-3.5" />
              <span className="sr-only">{repeatText(task, tk, t)}</span>
            </span>
          )}
        </span>
        {task.subtasks.length > 0 && (
          <span className="mt-2 flex items-center gap-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-inset" aria-hidden>
              <span className="block h-full rounded-full bg-primary" style={{ width: `${(stepsDone / task.subtasks.length) * 100}%` }} />
            </span>
            <span className="tabular text-[11px] text-ink-3">
              {fmt.number(stepsDone)}/{fmt.number(task.subtasks.length)}
            </span>
          </span>
        )}
      </button>
      {next && (
        <Button size="sm" variant="outline" className="mt-2 w-full" disabled={move.isPending} onClick={() => move.mutate(next)} aria-label={t('task.moveNamed', { title: task.title, action: tk(`task.do.${next}`) })}>
          {tk(`task.do.${next}`)}
          <ArrowRight aria-hidden className="size-3.5" />
        </Button>
      )}
    </li>
  )
}

// ---------------------------------------------------------------- calendar

function CalendarView({ onOpen, onAdd }: { onOpen: (id: string) => void; onAdd: (due?: string) => void }) {
  const { t, fmt, lang } = useI18n()
  const { can } = useAuth()
  const today = todayInDhaka()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState<string | null>(null)
  const { params, query } = usePagedList<Task>('tasks', tasksApi.tasks, CALENDAR)
  const staff = useStaffOptions()
  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const task of query.data?.items ?? []) map.set(task.due, [...(map.get(task.due) ?? []), task])
    return map
  }, [query.data])
  const { from, to } = monthRange(month)
  const days: string[] = []
  for (let d = weekStart(from); d <= addDays(weekStart(to), 6); d = addDays(d, 1)) days.push(d)
  const pickedTasks = picked ? (byDay.get(picked) ?? []) : []
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t('task.prevMonth')}>
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          <h2 className="min-w-[150px] text-center font-display text-base font-bold" aria-live="polite">
            {formatMonthLong(month, lang)}
          </h2>
          <Button variant="outline" size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t('task.nextMonth')}>
            <ChevronRight aria-hidden className="size-4" />
          </Button>
          {month !== today.slice(0, 7) && (
            <Button variant="ghost" size="sm" onClick={() => setMonth(today.slice(0, 7))}>
              {t('task.thisMonth')}
            </Button>
          )}
        </div>
        <FilterSelect label={t('task.owner')} value={params.get('owner')} onChange={(owner) => params.set({ owner })} allLabel="" options={[{ value: 'me', label: t('task.me') }, ...staff]} />
        <StatusFilter value={params.get('status')} onChange={(status) => params.set({ status })} />
        <PageButtons query={params.query} onAdd={onAdd} />
      </Toolbar>
      {query.error && <Note tone="bad" className="mb-3">{errorText(query.error)}</Note>}
      <div className="overflow-x-auto">
        <div className={clsx('grid min-w-[720px] grid-cols-7 gap-px overflow-hidden rounded-xl border border-line bg-line', query.isFetching && 'opacity-70')}>
          {days.slice(0, 7).map((d) => (
            <div key={d} className="bg-inset px-2 py-1.5 text-[11px] font-semibold text-ink-3">
              {formatWeekday(d, lang)}
            </div>
          ))}
          {days.map((d) => {
            const list = byDay.get(d) ?? []
            const inMonth = d.startsWith(month)
            return (
              <div key={d} className={clsx('flex min-h-[104px] flex-col gap-1 p-1.5', inMonth ? 'bg-surface' : 'bg-inset/70', picked === d && 'ring-2 ring-primary ring-inset')}>
                <button
                  type="button"
                  onClick={() => setPicked(picked === d ? null : d)}
                  aria-label={t('task.dayTasks', { date: fmt.date(d), count: list.length })}
                  aria-pressed={picked === d}
                  className={clsx(
                    'tabular grid size-6 place-items-center self-start rounded-full text-xs font-semibold',
                    d === today ? 'bg-primary text-white' : inMonth ? 'text-ink hover:bg-inset' : 'text-ink-3 hover:bg-surface',
                  )}
                >
                  {fmt.number(Number(d.slice(8)))}
                </button>
                {list.slice(0, 3).map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onOpen(task.id)}
                    title={task.title}
                    className={clsx(
                      'block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium',
                      task.status === 'done' ? 'bg-inset text-ink-3 line-through' : task.overdue ? 'bg-danger/10 text-danger' : task.priority === 'urgent' || task.priority === 'high' ? 'bg-warm text-[#8a5a00]' : 'bg-brand-soft text-primary',
                    )}
                  >
                    {task.title}
                  </button>
                ))}
                {list.length > 3 && (
                  <button type="button" onClick={() => setPicked(d)} className="text-left text-[11px] font-semibold text-ink-2 hover:underline">
                    {t('task.moreOnDay', { count: list.length - 3 })}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {picked && (
        <section className="mt-4" aria-label={fmt.date(picked)}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold">
              {t('task.onDay', { date: fmt.date(picked) })} <span className="tabular text-ink-3">({fmt.number(pickedTasks.length)})</span>
            </h3>
            {can(PERM.editTasks) && picked >= today && (
              <Button size="sm" variant="outline" onClick={() => onAdd(picked)}>
                <Plus aria-hidden className="size-3.5" />
                {t('task.newOnDay')}
              </Button>
            )}
          </div>
          {pickedTasks.length === 0 ? (
            <p className="text-sm text-ink-3">{t('task.noneOnDay')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {pickedTasks.map((task) => (
                <TaskRow key={task.id} task={task} onOpen={() => onOpen(task.id)} showOwner />
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- inbox

function InboxView({ inbox, onOpen }: { inbox: Inbox; onOpen: (id: string) => void }) {
  const { t } = useI18n()
  const { can } = useAuth()
  const [sendBack, setSendBack] = useState<Task | null>(null)
  const moveTask = (v: { task: Task; status: TaskStatus; note?: string }) => tasksApi.move(v.task.id, v.status, v.note)
  const inboxWords = (v: { task: Task; status: TaskStatus; note?: string }) =>
    v.status === 'done' ? t('task.closed', { title: v.task.title }) : v.note ? t('task.sentBack', { title: v.task.title }) : t('task.started', { title: v.task.title })
  const move = useAction(moveTask, { success: (_r, v) => inboxWords(v), invalidate: [['tasks']] })
  // The reason dialog shows its own error, so this one stays quiet.
  const moveBack = useAction(moveTask, { success: (_r, v) => inboxWords(v), invalidate: [['tasks']], quietError: true })
  const canEdit = can(PERM.editTasks)
  if (inbox.error) return <Note tone="bad">{errorText(inbox.error)}</Note>
  if (inbox.loading) return <p className="text-sm text-ink-3">{t('common.loading')}</p>
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('task.i.check')} description={inbox.head ? t('task.i.checkHintHead') : t('task.i.checkHint')} className="lg:col-span-2">
        {inbox.toCheck.length === 0 ? (
          <p className="text-sm text-ink-3">{t('task.i.checkNone')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {inbox.toCheck.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 flex-1 text-left">
                  <span className="block font-semibold hover:underline">{task.title}</span>
                  <span className="text-xs text-ink-3">
                    {t('task.forName', { name: task.owner.name })} · {t('task.lastNote', { text: task.notes.at(-1)?.text ?? '—' })}
                  </span>
                </button>
                {canEdit && (
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setSendBack(task)}>
                      {t('task.do.back')}
                    </Button>
                    <Button size="sm" disabled={move.isPending} onClick={() => move.mutate({ task, status: 'done' })}>
                      {t('task.do.done')}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t('task.i.new')} description={t('task.i.newHint')}>
        {inbox.fresh.length === 0 ? (
          <p className="text-sm text-ink-3">{t('task.i.newNone')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {inbox.fresh.map((task) => (
              <li key={task.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 flex-1 text-left">
                  <span className="block font-semibold hover:underline">{task.title}</span>
                  <DueLine task={task} />
                </button>
                {canEdit && (
                  <Button size="sm" variant="outline" disabled={move.isPending} onClick={() => move.mutate({ task, status: 'in_progress' })}>
                    {t('task.do.in_progress')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={t('task.i.soon')} description={t('task.i.soonHint')}>
        {inbox.soon.length === 0 ? (
          <p className="text-sm text-ink-3">{t('task.i.soonNone')}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {inbox.soon.map((task) => (
              <TaskRow key={task.id} task={task} onOpen={() => onOpen(task.id)} />
            ))}
          </ul>
        )}
      </Card>
      <ReasonDialog
        open={!!sendBack}
        onClose={() => setSendBack(null)}
        title={t('task.backTitle')}
        description={sendBack?.title}
        confirmLabel={t('task.do.back')}
        reasonLabel={t('task.backReason')}
        onConfirm={(reason) => moveBack.mutateAsync({ task: sendBack!, status: 'in_progress', note: reason })}
      />
    </div>
  )
}

function DueLine({ task }: { task: Task }) {
  const { t, fmt } = useI18n()
  return (
    <span className={clsx('text-xs', task.overdue ? 'font-semibold text-danger' : 'text-ink-3')}>
      {t('task.from', { name: task.givenBy.name })} · {task.overdue ? t('task.lateSince', { date: fmt.date(task.due) }) : t('task.dueOn', { date: fmt.date(task.due) })}
    </span>
  )
}

// ---------------------------------------------------------------- new task

function TaskForm({ onClose, onDone, initialDue }: { onClose: () => void; onDone: (task: Task) => void; initialDue?: string }) {
  const { t, tk } = useI18n()
  const { can } = useAuth()
  const me = useMe()
  const staff = useStaffOptions()
  const teams = useTeamOptions()
  const canGive = can(PERM.approve)
  const today = todayInDhaka()
  const [title, setTitle] = useState('')
  const [ownerId, setOwnerId] = useState(me?.id ?? '')
  const [teamId, setTeamId] = useState('')
  const [due, setDue] = useState(initialDue ?? addDays(today, 1))
  const [priority, setPriority] = useState<Priority>('normal')
  const [steps, setSteps] = useState<string[]>([])
  const [recurrence, setRecurrence] = useState<Task['recurrence']>('none')
  const [everyDays, setEveryDays] = useState('')
  const [note, setNote] = useState('')
  const owners = canGive ? staff : staff.filter((s) => s.value === me?.id)
  return (
    <FormModal
      size="lg"
      onClose={onClose}
      title={t('task.new')}
      submitLabel={t('task.give')}
      onSubmit={() =>
        tasksApi.addTask({
          title: title.trim(),
          ownerId,
          teamId: teamId || undefined,
          due,
          priority,
          subtasks: steps.map((s) => s.trim()).filter(Boolean),
          recurrence,
          everyDays: recurrence === 'every_n' ? Number(toAsciiDigits(everyDays)) || 0 : undefined,
          note: note.trim() || undefined,
        })
      }
      success={(task) => t('task.added', { name: task.owner.name })}
      invalidate={[['tasks']]}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <TextField label={t('task.title')} value={title} onChange={setTitle} error={errors.title} placeholder={t('task.titleHint')} maxLength={140} autoFocus required />
          <FormGrid>
            <SelectField label={t('task.owner')} value={ownerId} onChange={setOwnerId} options={owners} error={errors.ownerId} disabled={!canGive} hint={canGive ? undefined : t('task.selfOnly')} required />
            <TextField type="date" label={t('task.due')} value={due} onChange={setDue} min={today} error={errors.due} required />
          </FormGrid>
          <ChoiceField label={t('task.priority')} value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: p, label: tk(`enum.priority.${p}`) }))} error={errors.priority} />
          {canGive && <SelectField label={t('task.team')} value={teamId} onChange={setTeamId} options={teams} placeholder={t('task.ownersTeam')} hint={t('task.teamHint')} />}
          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>{t('task.stepsLabel')}</legend>
            {steps.map((s, i) => (
              <div key={i} className="flex items-start gap-2">
                <TextField className="flex-1" label={<span className="sr-only">{t('task.stepN', { n: i + 1 })}</span>} value={s} onChange={(text) => setSteps(steps.map((x, j) => (j === i ? text : x)))} />
                <Button variant="ghost" size="sm" className="mt-1" onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label={t('task.removeStep', { n: i + 1 })}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            ))}
            {steps.length < 10 && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => setSteps([...steps, ''])}>
                <Plus aria-hidden className="size-3.5" />
                {t('task.addStep')}
              </Button>
            )}
          </fieldset>
          <FormGrid>
            <SelectField
              label={t('task.repeat')}
              value={recurrence}
              onChange={(v) => setRecurrence(v as Task['recurrence'])}
              options={RECURRENCES.map((r) => ({ value: r, label: tk(`enum.recurrence.${r}`) }))}
              hint={recurrence === 'none' ? undefined : t('task.repeatHint')}
            />
            {recurrence === 'every_n' && <TextField label={t('task.everyDays')} value={everyDays} onChange={setEveryDays} inputMode="numeric" suffix={t('task.daysUnit')} error={errors.everyDays} required />}
          </FormGrid>
          <TextAreaField label={t('task.firstNote')} value={note} onChange={setNote} rows={2} />
          <p className="text-xs text-ink-3">{t('task.attachHint')}</p>
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- one task

const KIND_ICON = { photo: Camera, voice: Mic, file: Paperclip }

function TaskDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const me = useMe()
  const { data: task, error, refetch } = useQuery({ queryKey: ['tasks', 'one', id], queryFn: () => tasksApi.task(id) })
  const [asking, setAsking] = useState<'submit' | 'back' | null>(null)
  const [note, setNote] = useState('')
  const move = useAction((v: { status: TaskStatus; note?: string }) => tasksApi.move(id, v.status, v.note), {
    success: (r) => t('task.moved', { title: r.title, status: tk(`status.${r.status}`) }),
    invalidate: [['tasks']],
  })
  const moveWithNote = useAction((v: { status: TaskStatus; note?: string }) => tasksApi.move(id, v.status, v.note), {
    success: (r) => t('task.moved', { title: r.title, status: tk(`status.${r.status}`) }),
    invalidate: [['tasks']],
    quietError: true,
  })
  const toggle = useAction((subtaskId: string) => tasksApi.toggleSubtask(id, subtaskId), { invalidate: [['tasks']] })
  const addNote = useAction(() => tasksApi.addNote(id, note.trim()), { success: t('task.noteAdded'), invalidate: [['tasks']], onSuccess: () => setNote('') })

  if (error || !task) {
    return (
      <Modal open side onClose={onClose} title={t('task.one')}>
        {error ? (
          <Note tone="bad">
            {errorText(error)}{' '}
            <button className="underline" onClick={() => void refetch()}>
              {t('common.retry')}
            </button>
          </Note>
        ) : (
          <p className="text-sm text-ink-3">{t('common.loading')}</p>
        )}
      </Modal>
    )
  }

  const rights = taskRights(task, me?.id, can(PERM.approve))
  const canEdit = can(PERM.editTasks)
  const selfTask = rights.isOwner && rights.isGiver
  const stepsDone = task.subtasks.filter((s) => s.done).length
  const next = nextDue(task)
  const busy = move.isPending
  return (
    <Modal open side onClose={onClose} title={task.title} description={t('task.givenTo', { giver: task.givenBy.name, owner: task.owner.name })}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status} />
          {task.overdue && <StatusBadge status="overdue" />}
          <StatusBadge status={task.priority} tone={PRIORITY_TONE[task.priority]} label={tk(`enum.priority.${task.priority}`)} />
        </div>
        <DetailList
          items={[
            { label: t('task.owner'), value: task.owner.name },
            { label: t('task.givenBy'), value: task.givenBy.name },
            { label: t('task.due'), value: <span className={clsx('tabular', task.overdue && 'font-semibold text-danger')}>{fmt.date(task.due)}</span> },
            { label: t('task.team'), value: task.team?.name ?? '—' },
            { label: t('task.repeat'), value: repeatText(task, tk, t) },
            { label: t('task.created'), value: fmt.dateTime(task.createdAt) },
          ]}
        />
        {canEdit && task.status !== 'done' && (
          <div className="flex flex-wrap gap-2">
            {task.status === 'todo' && rights.mayWork && (
              <Button disabled={busy} onClick={() => move.mutate({ status: 'in_progress' })}>
                {t('task.do.in_progress')}
              </Button>
            )}
            {task.status === 'in_progress' && rights.mayWork && !rights.isGiver && (
              <Button disabled={busy} onClick={() => setAsking('submit')}>
                {t('task.do.submitted')}
              </Button>
            )}
            {rights.mayClose && (
              <Button variant={task.status === 'submitted' || selfTask ? 'primary' : 'outline'} disabled={busy} onClick={() => move.mutate({ status: 'done' })}>
                {t('task.do.done')}
              </Button>
            )}
            {task.status === 'submitted' && rights.mayClose && !selfTask && (
              <Button variant="outline" disabled={busy} onClick={() => setAsking('back')}>
                {t('task.do.back')}
              </Button>
            )}
            {task.status === 'submitted' && rights.isOwner && !rights.mayClose && (
              <Button variant="ghost" disabled={busy} onClick={() => move.mutate({ status: 'in_progress' })}>
                {t('task.do.takeBack')}
              </Button>
            )}
          </div>
        )}
        {task.status === 'submitted' && rights.isOwner && !rights.mayClose && <Note>{t('task.waitingCheck', { name: task.givenBy.name })}</Note>}
        {task.status !== 'submitted' && task.status !== 'done' && rights.isOwner && !rights.isGiver && <p className="text-xs text-ink-3">{t('task.flowHint', { name: task.givenBy.name })}</p>}
        {next && task.status !== 'done' && <Note>{t('task.nextMade', { date: fmt.date(next) })}</Note>}

        {task.subtasks.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-ink-3 uppercase">
              {t('task.stepsLabel')} · <span className="tabular">{t('task.stepsDone', { done: stepsDone, count: task.subtasks.length })}</span>
            </h3>
            <div className="flex flex-col gap-1.5">
              {task.subtasks.map((s) => (
                <CheckboxField key={s.id} label={s.title} checked={s.done} disabled={!canEdit || !rights.mayTouch || toggle.isPending} onChange={() => toggle.mutate(s.id)} />
              ))}
            </div>
          </section>
        )}

        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('task.attachments')}</h3>
          {task.attachments.length === 0 ? (
            <p className="text-sm text-ink-3">{t('task.noAttachments')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {task.attachments.map((a) => {
                const Icon = KIND_ICON[a.kind]
                return (
                  <li key={a.name} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-inset px-2.5 py-1 text-xs">
                    <Icon aria-hidden className="size-3.5 text-ink-3" />
                    <span className="sr-only">{tk(`task.kind.${a.kind}`)}: </span>
                    {a.name}
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-1 text-xs text-ink-3">{t('task.attachHint')}</p>
        </section>

        {canEdit && rights.mayTouch && (
          <section className="flex flex-col gap-2">
            <TextAreaField label={t('task.addNote')} value={note} onChange={setNote} rows={2} />
            <Button variant="outline" className="self-start" disabled={note.trim().length < 2 || addNote.isPending} onClick={() => addNote.mutate()}>
              {t('task.saveNote')}
            </Button>
          </section>
        )}
        <History entries={[...task.notes].reverse()} title={t('task.notes')} />
      </div>
      <ReasonDialog
        open={asking === 'submit'}
        onClose={() => setAsking(null)}
        title={t('task.submitTitle')}
        description={t('task.submitHint', { name: task.givenBy.name })}
        confirmLabel={t('task.do.submitted')}
        reasonLabel={t('task.submitNote')}
        optional
        onConfirm={(reason) => moveWithNote.mutateAsync({ status: 'submitted', note: reason || undefined })}
      />
      <ReasonDialog
        open={asking === 'back'}
        onClose={() => setAsking(null)}
        title={t('task.backTitle')}
        description={task.title}
        confirmLabel={t('task.do.back')}
        reasonLabel={t('task.backReason')}
        onConfirm={(reason) => moveWithNote.mutateAsync({ status: 'in_progress', note: reason })}
      />
    </Modal>
  )
}
