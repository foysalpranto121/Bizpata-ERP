import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { CalendarCheck, ListChecks, PhoneCall, Plus, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { crmApi, tasksApi } from '@/api/endpoints'
import type { CallingList, CallingListInput, CustomerCategory } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { CheckboxField, FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { useI18n } from '@/i18n/context'
import { dhakaDay } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useAreaOptions, useCropOptions, useMe } from '../common/lookups'
import { Note, Stack } from '../common/ui'
import { Segmented } from '../dashboard/parts'
import { CheckGroup, PickMany } from './parts'

type Show = 'active' | 'done' | 'all'
const CATEGORIES: CustomerCategory[] = ['dealer', 'retailer', 'agent', 'farmer']
const LEVELS = ['good', 'weak', 'new'] as const

/**
 * Calling lists (FR-CRM-06): customers picked by district, type, level, crop bought, last order
 * and best call time, with a brief of what to say and what to collect, split evenly across the
 * chosen officers. Each officer's share lands on their day screen; progress shows per officer.
 */
export function ListsPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const [show, setShow] = useState<Show>('active')
  const [adding, setAdding] = useState(false)
  const query = useQuery({ queryKey: ['crm-lists'], queryFn: crmApi.lists })
  const lists = query.data ?? []
  const active = lists.filter((l) => l.status === 'active')
  const rows = show === 'all' ? lists : lists.filter((l) => l.status === show)
  const toCall = active.reduce((sum, l) => sum + l.total, 0)
  const called = active.reduce((sum, l) => sum + l.done, 0)

  return (
    <Stack>
      <StatGrid>
        <Stat icon={ListChecks} label={t('lists.active')} value={fmt.number(active.length)} hint={t('lists.doneLists', { n: lists.length - active.length })} />
        <Stat icon={Users} label={t('lists.toCall')} value={fmt.number(toCall)} hint={t('lists.onActive')} />
        <Stat icon={PhoneCall} label={t('lists.called')} value={fmt.number(called)} hint={toCall ? fmt.percent((called / toCall) * 100, 0) : undefined} tone="good" />
        <Stat icon={CalendarCheck} label={t('lists.left')} value={fmt.number(toCall - called)} hint={t('lists.leftHint')} tone={toCall - called > 0 ? 'warm' : 'plain'} />
      </StatGrid>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Show>
          label={t('lists.show')}
          value={show}
          onChange={setShow}
          options={[
            { value: 'active', label: t('status.active') },
            { value: 'done', label: t('status.done') },
            { value: 'all', label: t('common.all') },
          ]}
        />
        {can(PERM.assignLists) && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t('lists.add')}
          </Button>
        )}
      </div>
      {query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !query.data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : rows.length === 0 ? (
        <section className="card">
          <EmptyState icon={ListChecks} title={t('lists.none')}>
            {t('lists.noneHint')}
          </EmptyState>
        </section>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {rows.map((l) => (
            <ListCard key={l.id} list={l} />
          ))}
        </div>
      )}
      {adding && <NewListForm onClose={() => setAdding(false)} />}
    </Stack>
  )
}

function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  const share = total ? (done / total) * 100 : 0
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-2 overflow-hidden rounded-full bg-inset">
      <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
    </div>
  )
}

function ListCard({ list }: { list: CallingList }) {
  const { t, fmt } = useI18n()
  const me = useMe()
  const mine = list.officers.find((o) => o.name === me?.name)
  const titleId = `list-${list.id}`
  return (
    <section className="card flex min-w-0 flex-col gap-3 p-4" aria-labelledby={titleId}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={titleId} className="font-display text-[15px] font-semibold text-ink">
            {list.name}
          </h2>
          <p className="text-xs text-ink-3">{t('lists.made', { date: fmt.date(dhakaDay(list.createdAt)) })}</p>
        </div>
        <StatusBadge status={list.status} />
      </header>
      <p className="rounded-lg bg-inset px-2.5 py-1.5 text-xs text-ink-2">
        <span className="font-semibold">{t('lists.who')}:</span> {list.filters}
      </p>
      <div>
        <div className="mb-1 flex justify-between text-xs text-ink-2">
          <span>{t('lists.progress', { n: list.done, total: list.total })}</span>
          <span className="tabular">{fmt.percent(list.total ? (list.done / list.total) * 100 : 0, 0)}</span>
        </div>
        <Bar done={list.done} total={list.total} label={t('lists.progressOf', { name: list.name })} />
      </div>
      <div className="grid gap-3 text-[13px] sm:grid-cols-2">
        <div className="min-w-0">
          <p className={labelClass}>{t('lists.say')}</p>
          <p className="mt-0.5 text-ink">{list.brief.say}</p>
        </div>
        <div className="min-w-0">
          <p className={labelClass}>{t('lists.collect')}</p>
          <p className="mt-0.5 text-ink">{list.brief.collect || '—'}</p>
        </div>
      </div>
      <div className="border-t border-line pt-3">
        <p className={labelClass}>{t('lists.byOfficer')}</p>
        <ul className="mt-2 flex flex-col gap-2">
          {list.officers.map((o) => (
            <li key={o.name} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-[13px]">
              <span className="truncate text-ink">{o.name}</span>
              <Bar done={o.done} total={o.total} label={t('lists.officerProgress', { name: o.name })} />
              <span className="tabular text-xs text-ink-2">{t('lists.ofTotal', { n: o.done, total: o.total })}</span>
            </li>
          ))}
        </ul>
      </div>
      {mine && list.status === 'active' && mine.done < mine.total && (
        <Link to="/crm/my-day" className="text-[13px] font-semibold text-primary hover:underline">
          {t('lists.yourShare', { n: mine.total - mine.done })}
        </Link>
      )}
    </section>
  )
}

const BLANK: CallingListInput = { name: '', districtIds: [], categories: [], levels: [], cropId: '', lastOrderBefore: '', bestTime: '', say: '', collect: '', officerIds: [], useAi: false }

function NewListForm({ onClose }: { onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const districts = useAreaOptions('district')
  const crops = useCropOptions()
  const staffQuery = useQuery({ queryKey: ['staff-options'], queryFn: tasksApi.staffOptions, staleTime: 5 * 60_000 })
  // Call-centre people first; anyone can be given a share.
  const staff = useMemo(() => [...(staffQuery.data ?? [])].sort((a, b) => Number(!/call centre/i.test(a.post)) - Number(!/call centre/i.test(b.post)) || a.name.localeCompare(b.name)), [staffQuery.data])
  const [f, setF] = useState(BLANK)
  const set = (patch: Partial<CallingListInput>) => setF((prev) => ({ ...prev, ...patch }))
  const pick = { districtIds: f.districtIds, categories: f.categories, levels: f.levels, cropId: f.cropId, lastOrderBefore: f.lastOrderBefore, bestTime: f.bestTime.trim() }
  const preview = useQuery({
    queryKey: ['crm-list-preview', pick],
    queryFn: () => crmApi.previewList({ ...BLANK, ...pick }),
    placeholderData: keepPreviousData,
  })
  const count = preview.data?.count ?? 0
  const each = f.officerIds.length ? Math.ceil(count / f.officerIds.length) : 0

  return (
    <FormModal
      onClose={onClose}
      size="xl"
      title={t('lists.addTitle')}
      description={t('lists.addHint')}
      submitLabel={t('lists.add')}
      onSubmit={() => crmApi.addList({ ...f, name: f.name.trim(), bestTime: f.bestTime.trim(), say: f.say.trim(), collect: f.collect.trim() })}
      success={(l: CallingList) => t('lists.added', { name: l.name, n: l.total })}
      invalidate={[['crm-lists'], ['my-day']]}
    >
      {({ errors }) => (
        <>
          <TextField label={t('lists.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required autoFocus placeholder={t('lists.namePlaceholder')} />
          <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-ink-2">{t('lists.whoTitle')}</legend>
            <FormGrid>
              <PickMany label={t('lists.districts')} options={districts} value={f.districtIds} onChange={(districtIds) => set({ districtIds })} placeholder={t('lists.anyDistrict')} />
              <SelectField label={t('lists.crop')} value={f.cropId} onChange={(cropId) => set({ cropId })} options={crops} placeholder={t('lists.anyCrop')} />
              <CheckGroup label={t('f.category')} options={CATEGORIES.map((c) => ({ value: c, label: tk(`enum.category.${c}`) }))} value={f.categories} onChange={(categories) => set({ categories })} />
              <CheckGroup label={t('lists.level')} options={LEVELS.map((l) => ({ value: l, label: tk(`enum.level.${l}`) }))} value={f.levels} onChange={(levels) => set({ levels })} />
              <TextField label={t('lists.noOrderSince')} type="date" value={f.lastOrderBefore} onChange={(lastOrderBefore) => set({ lastOrderBefore })} hint={t('lists.noOrderHint')} />
              <TextField label={t('lists.bestTime')} value={f.bestTime} onChange={(bestTime) => set({ bestTime })} hint={t('lists.bestTimeHint')} />
            </FormGrid>
            <Note tone={count ? 'info' : 'warn'}>
              {preview.isFetching && !preview.data ? t('common.loading') : count ? t('lists.matches', { n: count, names: (preview.data?.sample ?? []).join(', ') }) : t('lists.noMatch')}
            </Note>
          </fieldset>
          <FormGrid>
            <TextAreaField label={t('lists.say')} value={f.say} onChange={(say) => set({ say })} error={errors.say} required rows={3} placeholder={t('lists.sayPlaceholder')} />
            <TextAreaField label={t('lists.collect')} value={f.collect} onChange={(collect) => set({ collect })} rows={3} placeholder={t('lists.collectPlaceholder')} />
          </FormGrid>
          <fieldset className="flex flex-col gap-2 rounded-xl border border-line p-3" aria-describedby={errors.officerIds ? 'list-officers-error' : undefined}>
            <legend className="px-1 text-xs font-semibold text-ink-2">{t('lists.officers')}</legend>
            <div className="grid max-h-48 gap-x-4 gap-y-1.5 overflow-y-auto sm:grid-cols-2">
              {staff.map((s) => (
                <CheckboxField
                  key={s.id}
                  label={s.name}
                  hint={s.post}
                  checked={f.officerIds.includes(s.id)}
                  onChange={(on) => set({ officerIds: on ? [...f.officerIds, s.id] : f.officerIds.filter((x) => x !== s.id) })}
                />
              ))}
            </div>
            <CheckboxField label={t('lists.useAi')} hint={t('lists.useAiHint')} checked={false} disabled onChange={() => undefined} />
            {errors.officerIds && (
              <p id="list-officers-error" className="text-[11px] font-medium text-danger">
                {errors.officerIds}
              </p>
            )}
            {each > 0 && <p className="text-xs text-ink-2">{t('lists.split', { n: each, officers: f.officerIds.length, total: fmt.number(count) })}</p>}
          </fieldset>
        </>
      )}
    </FormModal>
  )
}
