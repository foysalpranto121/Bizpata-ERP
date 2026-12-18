import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Building2, Eye, EyeOff, History as HistoryIcon, Pencil, Plus, Split, Trash2, UserRound, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import { platformApi, tasksApi } from '@/api/endpoints'
import type { Measure, Poisha, Target } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { FormGrid, MoneyField, SelectField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { addDays, daysBetween, parseTakaInput, poishaToInput, toAsciiDigits, todayInDhaka } from '@/i18n/format'
import { Segmented } from '../dashboard/parts'
import { FormModal } from '../common/FormModal'
import { useStaffOptions } from '../common/lookups'
import { History, Note, Stack, Sub } from '../common/ui'
import { ChoiceField } from '../crm/parts'
import { isMoneyMeasure, MEASURES, monthRange, weekStart } from './hr'

type Period = 'month' | 'week'
type Pace = 'met' | 'on_track' | 'behind'

const OWNER_ICON = { company: Building2, team: Users, officer: UserRound }

/** How far into its period a target is today, from 0 to 1. */
function elapsed(t: Target, today: string): number {
  const span = daysBetween(t.period.from, t.period.to) + 1
  return Math.max(0, Math.min(1, (daysBetween(t.period.from, today) + 1) / span))
}

function pace(t: Target, today: string): Pace {
  const target = Number(t.target)
  const achieved = Number(t.achieved)
  if (achieved >= target) return 'met'
  return achieved >= target * elapsed(t, today) ? 'on_track' : 'behind'
}

/**
 * Targets (FR-TSK-04, 05): set for the company, split to teams and on to officers, each split no
 * bigger than its parent. Weeks run Saturday to Friday. Admins change, hide or remove a target
 * with a reason; removed ones vanish from view but their history stays.
 */
export function TargetsPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const period: Period = params.get('period') === 'week' ? 'week' : 'month'
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['targets', period], queryFn: () => tasksApi.targets({ period }) })
  const manage = can(PERM.manageTargets)
  const today = todayInDhaka()
  const [adding, setAdding] = useState<{ parent: Target | null } | null>(null)
  const [acting, setActing] = useState<{ target: Target; kind: 'change' | 'hide' | 'remove' } | null>(null)
  const [history, setHistory] = useState<Target | null>(null)

  const { roots, kids } = useMemo(() => {
    const list = data ?? []
    const ids = new Set(list.map((x) => x.id))
    const kids = new Map<string, Target[]>()
    for (const x of list) if (x.parentId && ids.has(x.parentId)) kids.set(x.parentId, [...(kids.get(x.parentId) ?? []), x])
    const order = (x: Target) => MEASURES.indexOf(x.measure) * 10 + ['company', 'team', 'officer'].indexOf(x.owner.type)
    // An officer may see a split without its parent; it then stands on its own.
    const roots = list.filter((x) => !x.parentId || !ids.has(x.parentId)).sort((a, b) => order(a) - order(b))
    return { roots, kids }
  }, [data])

  const all = data ?? []
  const paces = all.map((x) => pace(x, today))
  const setPeriod = (p: Period) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (p === 'month') next.delete('period')
        else next.set('period', p)
        return next
      },
      { replace: true },
    )

  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Period> label={t('tgt.period')} value={period} onChange={setPeriod} options={[{ value: 'month', label: t('tgt.month') }, { value: 'week', label: t('tgt.week') }]} />
        <p className="text-xs text-ink-3">{period === 'week' ? t('tgt.weekHint') : t('tgt.monthHint')}</p>
        {manage && (
          <Button className="ml-auto" onClick={() => setAdding({ parent: null })}>
            <Plus aria-hidden className="size-4" />
            {t('tgt.add')}
          </Button>
        )}
      </div>
      <StatGrid>
        <Stat label={t('tgt.s.count')} value={fmt.number(all.length)} />
        <Stat label={t('tgt.s.met')} value={fmt.number(paces.filter((p) => p === 'met').length)} tone="good" />
        <Stat label={t('tgt.s.onTrack')} value={fmt.number(paces.filter((p) => p === 'on_track').length)} tone="teal" />
        <Stat label={t('tgt.s.behind')} value={fmt.number(paces.filter((p) => p === 'behind').length)} tone="warm" hint={t('tgt.s.behindHint')} />
      </StatGrid>
      {error ? (
        <Note tone="bad">
          {error instanceof ApiError ? error.message : String(error)}{' '}
          <button className="underline" onClick={() => void refetch()}>
            {t('common.retry')}
          </button>
        </Note>
      ) : isPending ? (
        <p className="text-sm text-ink-3">{t('common.loading')}</p>
      ) : roots.length === 0 ? (
        <section className="card p-6 text-center text-sm text-ink-3">{t('tgt.none')}</section>
      ) : (
        roots.map((root) => (
          <section key={root.id} className="card p-4" aria-labelledby={`tg-${root.id}`}>
            <header className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id={`tg-${root.id}`} className="font-display text-base font-bold">
                {tk(`enum.measure.${root.measure}`)} · {root.owner.name}
              </h2>
              <p className="tabular text-xs text-ink-3">
                {fmt.date(root.period.from)} – {fmt.date(root.period.to)}
              </p>
            </header>
            <ul>
              <TargetNode target={root} kids={kids} depth={0} today={today} manage={manage} onSplit={(parent) => setAdding({ parent })} onAct={(target, kind) => setActing({ target, kind })} onHistory={setHistory} />
            </ul>
          </section>
        ))
      )}
      {adding && <TargetForm parent={adding.parent} siblings={adding.parent ? (kids.get(adding.parent.id) ?? []) : []} period={period} onClose={() => setAdding(null)} />}
      {acting && <ActDialog key={`${acting.target.id}-${acting.kind}`} target={acting.target} kind={acting.kind} onClose={() => setActing(null)} />}
      <Modal open={!!history} onClose={() => setHistory(null)} title={t('tgt.historyOf', { name: history?.owner.name ?? '' })} description={history && tk(`enum.measure.${history.measure}`)}>
        {history && <History entries={[...history.history].reverse()} title={t('tgt.history')} />}
      </Modal>
    </Stack>
  )
}

interface NodeProps {
  target: Target
  kids: Map<string, Target[]>
  depth: number
  today: string
  manage: boolean
  onSplit: (parent: Target) => void
  onAct: (target: Target, kind: 'change' | 'hide' | 'remove') => void
  onHistory: (target: Target) => void
}

function TargetNode({ target, kids, depth, today, manage, onSplit, onAct, onHistory }: NodeProps) {
  const { t, tk, fmt } = useI18n()
  const children = kids.get(target.id) ?? []
  const money = isMoneyMeasure(target.measure)
  const show = (v: Poisha) => (money ? fmt.money(v) : fmt.number(Number(v)))
  const Icon = OWNER_ICON[target.owner.type]
  const p = pace(target, today)
  const done = Number(target.target) > 0 ? Math.min(100, (Number(target.achieved) / Number(target.target)) * 100) : 0
  const expected = elapsed(target, today) * 100
  const split = children.reduce((s, x) => s + Number(x.target), 0)
  const left = Number(target.target) - split
  return (
    <li>
      <div className="grid items-center gap-x-4 gap-y-2 rounded-xl px-2 py-2 hover:bg-inset/70 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]">
        <div className="min-w-0">
          <span className="flex items-center gap-2 font-semibold">
            <Icon aria-hidden className="size-4 shrink-0 text-ink-3" />
            <span className="truncate">{target.owner.name}</span>
          </span>
          <Sub>
            {tk(`tgt.type.${target.owner.type}`)}
            {target.hidden && <span className="text-[#8a5a00]"> · {t('tgt.hidden')}</span>}
          </Sub>
        </div>
        <div className="tabular text-sm">
          <span className="font-semibold text-ink">{show(target.achieved)}</span>
          <span className="text-ink-3"> / {show(target.target)}</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative h-2 flex-1 rounded-full bg-inset" aria-hidden>
            <div className={clsx('h-full rounded-full', p === 'behind' ? 'bg-amber' : 'bg-primary')} style={{ width: `${done}%` }} />
            <div className="absolute -top-1 h-4 w-0.5 rounded bg-ink/60" style={{ left: `calc(${expected}% - 1px)` }} title={t('tgt.expected')} />
          </div>
          <span className="tabular w-12 text-right text-xs font-semibold text-ink-2">{fmt.percent(done, 0)}</span>
          <span className="sr-only">{t('tgt.expectedBy', { pct: fmt.percent(expected, 0) })}</span>
          <StatusBadge status={p === 'met' ? 'done' : p} label={tk(`tgt.pace.${p}`)} />
        </div>
        <div className="flex justify-end gap-0.5">
          {manage && (
            <>
              {target.owner.type !== 'officer' && (
                <IconButton label={t('tgt.splitOf', { name: target.owner.name })} onClick={() => onSplit(target)} icon={Split} />
              )}
              <IconButton label={t('tgt.changeOf', { name: target.owner.name })} onClick={() => onAct(target, 'change')} icon={Pencil} />
              {target.owner.type === 'officer' && (
                <IconButton label={target.hidden ? t('tgt.showTo', { name: target.owner.name }) : t('tgt.hideFrom', { name: target.owner.name })} onClick={() => onAct(target, 'hide')} icon={target.hidden ? Eye : EyeOff} />
              )}
              {target.owner.type !== 'company' && <IconButton label={t('tgt.removeOf', { name: target.owner.name })} onClick={() => onAct(target, 'remove')} icon={Trash2} />}
            </>
          )}
          <IconButton label={t('tgt.historyOf', { name: target.owner.name })} onClick={() => onHistory(target)} icon={HistoryIcon} />
        </div>
      </div>
      {children.length > 0 && (
        <>
          <p className={clsx('tabular px-2 pb-1 text-xs', left < 0 ? 'text-danger' : 'text-ink-3')}>
            {t('tgt.splitLine', { given: show(String(split)), total: show(target.target), count: children.length })}
            {left > 0 && <> · {t('tgt.notSplit', { left: show(String(left)) })}</>}
          </p>
          <ul className="ml-3 border-l-2 border-line pl-3">
            {children.map((c) => (
              <TargetNode key={c.id} target={c} kids={kids} depth={depth + 1} today={today} manage={manage} onSplit={onSplit} onAct={onAct} onHistory={onHistory} />
            ))}
          </ul>
        </>
      )}
    </li>
  )
}

function IconButton({ label, onClick, icon: Icon }: { label: string; onClick: () => void; icon: typeof Pencil }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} aria-label={label} title={label}>
      <Icon aria-hidden className="size-4" />
    </Button>
  )
}

// ---------------------------------------------------------------- set or split a target

function TargetForm({ parent, siblings, period, onClose }: { parent: Target | null; siblings: Target[]; period: Period; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const staff = useStaffOptions()
  const teamsQuery = useQuery({ queryKey: ['teams'], queryFn: platformApi.teams, staleTime: 60_000 })
  const today = todayInDhaka()
  const month = monthRange(today.slice(0, 7))
  const week = { from: weekStart(today), to: addDays(weekStart(today), 6) }
  const start = parent?.period ?? (period === 'week' ? week : month)
  const [ownerType, setOwnerType] = useState<'team' | 'officer'>(parent?.owner.type === 'team' ? 'officer' : 'team')
  const [ownerId, setOwnerId] = useState('')
  const [measure, setMeasure] = useState<Measure>(parent?.measure ?? 'sales')
  const [from, setFrom] = useState(start.from)
  const [to, setTo] = useState(start.to)
  const [amount, setAmount] = useState('')
  const money = isMoneyMeasure(measure)
  const show = (v: number) => (money ? fmt.money(String(v)) : fmt.number(v))
  const used = siblings.reduce((s, x) => s + Number(x.target), 0)
  // Someone who already has a split here gets theirs changed, not a second one.
  const taken = new Set(siblings.filter((x) => x.owner.type === ownerType).map((x) => x.owner.id))
  const owners = (ownerType === 'team' ? (teamsQuery.data ?? []).map((x) => ({ value: x.id, label: x.name })) : staff).filter((o) => !taken.has(o.value))
  return (
    <FormModal
      onClose={onClose}
      title={parent ? t('tgt.splitTitle', { name: parent.owner.name }) : t('tgt.add')}
      description={parent ? `${tk(`enum.measure.${parent.measure}`)} · ${fmt.date(parent.period.from)} – ${fmt.date(parent.period.to)}` : undefined}
      submitLabel={t('tgt.save')}
      onSubmit={() =>
        tasksApi.addTarget({
          parentId: parent?.id ?? null,
          ownerType,
          ownerId,
          measure,
          from,
          to,
          target: money ? (parseTakaInput(amount) ?? '') : toAsciiDigits(amount).trim(),
        })
      }
      success={(x) => t('tgt.saved', { name: x.owner.name })}
      invalidate={[['targets']]}
    >
      {({ errors }) => (
        <>
          {parent && (
            <Note>
              {t('tgt.room', { left: show(Number(parent.target) - used), total: show(Number(parent.target)) })}
            </Note>
          )}
          <ChoiceField<'team' | 'officer'>
            label={t('tgt.forWhom')}
            value={ownerType}
            onChange={(v) => {
              setOwnerType(v)
              setOwnerId('')
            }}
            options={[
              { value: 'team', label: t('tgt.type.team') },
              { value: 'officer', label: t('tgt.type.officer') },
            ]}
          />
          <SelectField label={ownerType === 'team' ? t('tgt.type.team') : t('tgt.type.officer')} value={ownerId} onChange={setOwnerId} options={owners} placeholder={t('tgt.choose')} error={errors.ownerId} required />
          <SelectField
            label={t('tgt.measure')}
            value={measure}
            onChange={(v) => setMeasure(v as Measure)}
            options={MEASURES.map((m) => ({ value: m, label: tk(`enum.measure.${m}`) }))}
            disabled={!!parent}
            hint={parent ? t('tgt.sameMeasure') : undefined}
            error={errors.measure}
          />
          <FormGrid>
            <TextField type="date" label={t('tgt.from')} value={from} onChange={setFrom} error={errors.from} required />
            <TextField type="date" label={t('tgt.to')} value={to} onChange={setTo} min={from} error={errors.to} required />
          </FormGrid>
          {!parent && (
            <div className="-mt-1 flex flex-wrap items-center gap-2 text-xs">
              <Button size="sm" variant="outline" onClick={() => { setFrom(month.from); setTo(month.to) }}>
                {t('tgt.thisMonth')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setFrom(week.from); setTo(week.to) }}>
                {t('tgt.thisWeek')}
              </Button>
              <span className="text-ink-3">{t('tgt.weekHint')}</span>
            </div>
          )}
          {money ? (
            <MoneyField label={t('tgt.amount')} value={amount} onChange={setAmount} error={errors.target} required />
          ) : (
            <TextField label={t('tgt.amount')} value={amount} onChange={setAmount} inputMode="numeric" suffix={tk(`tgt.unit.${measure}`)} error={errors.target} required />
          )}
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- change, hide or remove

function ActDialog({ target, kind, onClose }: { target: Target; kind: 'change' | 'hide' | 'remove'; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const queryClient = useQueryClient()
  const toast = useToast()
  const money = isMoneyMeasure(target.measure)
  const [amount, setAmount] = useState(money ? poishaToInput(target.target) : target.target)
  const what = `${tk(`enum.measure.${target.measure}`)} · ${target.owner.name}`
  const confirm = async (reason: string) => {
    const input =
      kind === 'change'
        ? { target: money ? (parseTakaInput(amount) ?? '') : toAsciiDigits(amount).trim(), reason }
        : kind === 'hide'
          ? { hidden: !target.hidden, reason }
          : { removed: true, reason }
    await tasksApi.changeTarget(target.id, input)
    void queryClient.invalidateQueries({ queryKey: ['targets'] })
    toast.success(kind === 'change' ? t('tgt.changed', { name: target.owner.name }) : kind === 'remove' ? t('tgt.removed', { name: target.owner.name }) : target.hidden ? t('tgt.shown', { name: target.owner.name }) : t('tgt.hiddenDone', { name: target.owner.name }))
  }
  const title = kind === 'change' ? t('tgt.changeTitle') : kind === 'remove' ? t('tgt.removeTitle') : target.hidden ? t('tgt.showTitle') : t('tgt.hideTitle')
  const description = kind === 'remove' ? t('tgt.removeHint', { what }) : kind === 'hide' ? (target.hidden ? t('tgt.showHint', { what }) : t('tgt.hideHint', { what })) : what
  return (
    <ReasonDialog
      open
      onClose={onClose}
      title={title}
      description={description}
      confirmLabel={kind === 'change' ? t('tgt.save') : kind === 'remove' ? t('tgt.remove') : target.hidden ? t('tgt.show') : t('tgt.hide')}
      variant={kind === 'remove' ? 'danger' : 'primary'}
      onConfirm={confirm}
    >
      {kind === 'change' &&
        (money ? (
          <MoneyField label={t('tgt.newAmount')} value={amount} onChange={setAmount} hint={t('tgt.wasAmount', { amount: fmt.money(target.target) })} />
        ) : (
          <TextField label={t('tgt.newAmount')} value={amount} onChange={setAmount} inputMode="numeric" hint={t('tgt.wasAmount', { amount: fmt.number(Number(target.target)) })} />
        ))}
    </ReasonDialog>
  )
}
