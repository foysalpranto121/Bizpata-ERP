import { useQuery } from '@tanstack/react-query'
import { Check, Megaphone, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { crmApi } from '@/api/endpoints'
import type { Campaign, CampaignInput } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { FormGrid, TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { useI18n } from '@/i18n/context'
import { addDays, addPoisha, daysBetween, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useAreaOptions } from '../common/lookups'
import { Money, Stack } from '../common/ui'
import { Segmented } from '../dashboard/parts'
import { PickMany } from './parts'

type Show = 'active' | 'upcoming' | 'closed' | 'all'
type Result = Campaign['results'][number]

/**
 * Focus campaigns (FR-CRM-07): a product pushed in some districts for a while, with talking points
 * that show on every call screen there, and calls, orders and sales counted per officer.
 */
export function CampaignsPage() {
  const { t } = useI18n()
  const { can } = useAuth()
  const [show, setShow] = useState<Show>('active')
  const [adding, setAdding] = useState(false)
  const query = useQuery({ queryKey: ['campaigns'], queryFn: crmApi.campaigns })
  const all = query.data ?? []
  const rows = show === 'all' ? all : all.filter((c) => c.status === show)
  const count = (s: Show) => all.filter((c) => c.status === s).length

  return (
    <Stack>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Show>
          label={t('cmp.show')}
          value={show}
          onChange={setShow}
          options={[
            { value: 'active', label: t('cmp.activeN', { n: count('active') }) },
            { value: 'upcoming', label: t('cmp.upcomingN', { n: count('upcoming') }) },
            { value: 'closed', label: t('cmp.closedN', { n: count('closed') }) },
            { value: 'all', label: t('common.all') },
          ]}
        />
        {can(PERM.assignLists) && (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t('cmp.add')}
          </Button>
        )}
      </div>
      {query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !query.data ? (
        <Skeleton className="h-80" />
      ) : rows.length === 0 ? (
        <section className="card">
          <EmptyState icon={Megaphone} title={t('cmp.none')}>
            {t('cmp.noneHint')}
          </EmptyState>
        </section>
      ) : (
        rows.map((c) => <CampaignCard key={c.id} campaign={c} />)
      )}
      {adding && <CampaignForm onClose={() => setAdding(false)} onDone={() => setShow('all')} />}
    </Stack>
  )
}

function CampaignCard({ campaign: c }: { campaign: Campaign }) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  const when =
    c.status === 'active' ? t('cmp.daysLeft', { n: daysBetween(today, c.to) }) : c.status === 'upcoming' ? t('cmp.startsIn', { n: daysBetween(today, c.from) }) : t('cmp.endedOn', { date: fmt.date(c.to) })
  const totals = c.results.reduce((sum, r) => ({ calls: sum.calls + r.calls, orders: sum.orders + r.orders, amount: addPoisha(sum.amount, r.amount) }), { calls: 0, orders: 0, amount: '0' })
  const columns: Column<Result>[] = [
    { key: 'officer', header: t('f.officer'), cell: (r) => r.officer },
    { key: 'calls', header: t('cmp.calls'), align: 'right', cell: (r) => <span className="tabular">{fmt.number(r.calls)}</span> },
    { key: 'orders', header: t('cmp.orders'), align: 'right', cell: (r) => <span className="tabular">{fmt.number(r.orders)}</span> },
    { key: 'amount', header: t('cmp.sales'), align: 'right', cell: (r) => <Money value={r.amount} /> },
  ]
  const titleId = `cmp-${c.id}`
  return (
    <section className="card min-w-0 p-4" aria-labelledby={titleId}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={titleId} className="font-display text-[16px] font-semibold text-ink">
              {c.name}
            </h2>
            <StatusBadge status={c.status} />
          </div>
          <p className="mt-0.5 text-[13px] text-ink-2">
            {c.product} · {fmt.date(c.from)} – {fmt.date(c.to)} · <span className="font-semibold">{when}</span>
          </p>
        </div>
      </header>
      <div className="mt-3 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <div>
            <p className={labelClass}>{t('cmp.districts')}</p>
            {c.districts.length ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {c.districts.map((d) => (
                  <li key={d} className="rounded-full border border-line bg-inset px-2.5 py-0.5 text-xs text-ink-2">
                    {d}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[13px] text-ink-2">{t('cmp.everywhere')}</p>
            )}
          </div>
          <div>
            <p className={labelClass}>{t('cmp.points')}</p>
            <ul className="mt-1 flex flex-col gap-1.5">
              {c.points.map((p) => (
                <li key={p} className="flex gap-2 text-[13px] text-ink">
                  <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="min-w-0">
          <p className={labelClass}>{t('cmp.results')}</p>
          {c.status === 'upcoming' ? (
            <p className="mt-1 text-[13px] text-ink-3">{t('cmp.notStarted')}</p>
          ) : (
            <DataTable
              className="mt-1"
              label={t('cmp.resultsOf', { name: c.name })}
              columns={columns}
              rows={c.results}
              rowKey={(r) => r.officer}
              minWidth={400}
              empty={t('cmp.noResults')}
              foot={
                c.results.length > 1 ? (
                  <tr className="font-semibold">
                    <td className="px-3 py-2">{t('f.total')}</td>
                    <td className="tabular px-3 py-2 text-right">{fmt.number(totals.calls)}</td>
                    <td className="tabular px-3 py-2 text-right">{fmt.number(totals.orders)}</td>
                    <td className="px-3 py-2 text-right">
                      <Money value={totals.amount} strong />
                    </td>
                  </tr>
                ) : undefined
              }
            />
          )}
        </div>
      </div>
    </section>
  )
}

function CampaignForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const districts = useAreaOptions('district')
  const today = todayInDhaka()
  const [f, setF] = useState<CampaignInput>({ name: '', product: '', from: today, to: addDays(today, 30), districtIds: [], points: [''] })
  const set = (patch: Partial<CampaignInput>) => setF((prev) => ({ ...prev, ...patch }))
  const setPoint = (i: number, text: string) => set({ points: f.points.map((p, j) => (j === i ? text : p)) })
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('cmp.addTitle')}
      description={t('cmp.addHint')}
      submitLabel={t('cmp.add')}
      onSubmit={() => crmApi.addCampaign({ ...f, name: f.name.trim(), product: f.product.trim(), points: f.points.map((p) => p.trim()).filter(Boolean) })}
      success={(c: Campaign) => t('cmp.added', { name: c.name })}
      invalidate={[['campaigns'], ['crm-screen']]}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <TextField label={t('cmp.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required autoFocus placeholder={t('cmp.namePlaceholder')} />
            <TextField label={t('cmp.product')} value={f.product} onChange={(product) => set({ product })} error={errors.product} required placeholder={t('cmp.productPlaceholder')} hint={t('cmp.productHint')} />
            <TextField label={t('cmp.from')} type="date" value={f.from} onChange={(from) => set({ from })} error={errors.from} required />
            <TextField label={t('cmp.to')} type="date" min={f.from} value={f.to} onChange={(to) => set({ to })} error={errors.to} required />
          </FormGrid>
          <PickMany label={t('cmp.districts')} options={districts} value={f.districtIds} onChange={(districtIds) => set({ districtIds })} placeholder={t('cmp.addDistrict')} hint={t('cmp.districtsHint')} />
          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>
              {t('cmp.points')}
              <span aria-hidden className="text-danger">
                {' '}*
              </span>
            </legend>
            {f.points.map((p, i) => (
              <div key={i} className="flex items-start gap-2">
                <TextField className="flex-1" label={<span className="sr-only">{t('cmp.pointN', { n: i + 1 })}</span>} value={p} onChange={(text) => setPoint(i, text)} placeholder={t('cmp.pointPlaceholder')} />
                {f.points.length > 1 && (
                  <Button variant="ghost" size="sm" className="mt-1" onClick={() => set({ points: f.points.filter((_, j) => j !== i) })} aria-label={t('cmp.removePoint', { n: i + 1 })}>
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                )}
              </div>
            ))}
            {errors.points && <p className="text-[11px] font-medium text-danger">{errors.points}</p>}
            {f.points.length < 6 && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => set({ points: [...f.points, ''] })}>
                <Plus aria-hidden className="size-3.5" />
                {t('cmp.addPoint')}
              </Button>
            )}
          </fieldset>
        </>
      )}
    </FormModal>
  )
}
