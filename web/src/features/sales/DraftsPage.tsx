import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Clock, FileQuestion, PackageX, PhoneForwarded, ScrollText } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, salesApi } from '@/api/endpoints'
import type { Lead, Order } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DataTable, type Column } from '@/components/DataTable'
import { SelectField, TextAreaField } from '@/components/form'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { FormModal } from '../common/FormModal'
import { usePagedList } from '../common/hooks'
import { useMe, useStaffOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Stack, Sub } from '../common/ui'

const DEFAULTS = { status: 'open' }
type View = 'all' | 'stale' | 'stockEmpty' | 'noReason'
const VIEWS: Array<{ id: View; icon: typeof ScrollText; filter: Record<string, string> }> = [
  { id: 'all', icon: ScrollText, filter: {} },
  { id: 'stale', icon: Clock, filter: { stale: '1' } },
  { id: 'stockEmpty', icon: PackageX, filter: { stockEmpty: '1' } },
  { id: 'noReason', icon: FileQuestion, filter: { noReason: '1' } },
]

/**
 * Drafts (FR-SAL-02, 03): every quotation and invoice can wait as a draft, with its maker and
 * age; an unfinished draft needs a reason and stale ones are flagged. A "stock empty" draft is
 * passed to a senior, who can change it or send it to the lead section as an urgent follow-up.
 */
export function DraftsPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const senior = can(PERM.confirmSale)
  const me = useMe()
  const { params, query } = usePagedList('drafts', salesApi.orders, DEFAULTS)
  const [following, setFollowing] = useState<Order | null>(null)
  const [cancelling, setCancelling] = useState<Order | null>(null)
  const view: View = params.get('stale') ? 'stale' : params.get('stockEmpty') ? 'stockEmpty' : params.get('noReason') ? 'noReason' : 'all'
  const pick = (v: View) => params.set({ stale: '', stockEmpty: '', noReason: '', ...VIEWS.find((x) => x.id === v)!.filter })

  const columns: Column<Order>[] = [
    { key: 'number', header: t('f.invoice'), nowrap: true, cell: (o) => <><Code>{o.number}</Code><Sub>{fmt.date(o.date)}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (o) => <><span className="font-semibold">{o.customer.name}</span><Sub>{tk(`channel.${o.channel}`)} · {o.customer.district}</Sub></> },
    {
      key: 'lines',
      header: t('draft.items'),
      cell: (o) => (
        <>
          <span className="line-clamp-2 max-w-[260px] text-xs">{o.lines.map((l) => `${l.item.name} × ${fmt.number(l.qty)}`).join(', ')}</span>
          <Sub><Money value={o.total} /></Sub>
        </>
      ),
    },
    {
      key: 'state',
      header: t('f.status'),
      cell: (o) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={o.status} />
          {o.stockEmpty && <StatusBadge status="stock_empty" label={t('order.stockEmpty')} />}
          {o.stale && <StatusBadge status="stale" label={t('order.stale')} />}
        </div>
      ),
    },
    {
      key: 'reason',
      header: t('draft.reason'),
      cell: (o) =>
        o.draftReason ? (
          <span className="line-clamp-2 max-w-[240px] text-xs">{o.draftReason}</span>
        ) : o.status === 'draft' ? (
          <span className="text-xs font-semibold text-[#8a5a00]">{t('draft.noReason')}</span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    {
      key: 'maker',
      header: t('f.maker'),
      cell: (o) => (
        <>
          {o.maker}
          <Sub>
            <span className={o.stale ? 'font-semibold text-danger' : undefined}>{o.ageDays === 0 ? t('common.today') : t('common.daysAgo', { n: fmt.digits(o.ageDays) })}</span>
          </Sub>
        </>
      ),
    },
    {
      key: 'act',
      header: <span className="sr-only">{t('common.actions')}</span>,
      align: 'right',
      cell: (o) => (
        <div className="flex justify-end gap-1.5">
          <Link to={`/sales/orders?open=${o.id}`} className={buttonClass('outline', 'sm')}>
            {t('common.open')}
          </Link>
          {senior && o.stockEmpty && (
            <Button size="sm" variant="outline" onClick={() => setFollowing(o)}>
              <PhoneForwarded aria-hidden className="size-3.5" />
              {t('draft.followUp')}
            </Button>
          )}
          {(senior || o.maker === me?.name) && (
            <Button size="sm" variant="ghost" onClick={() => setCancelling(o)} aria-label={t('draft.cancelOf', { number: o.number })}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      ),
    },
  ]

  return (
    <Stack>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label={t('draft.views')}>
        {VIEWS.map((v) => (
          <ViewTile key={v.id} view={v} active={view === v.id} onClick={() => pick(v.id)} />
        ))}
      </div>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('order.search')} />
            <FilterSelect
              label={t('f.status')}
              value={params.get('status')}
              onChange={(status) => params.set({ status })}
              options={[{ value: 'open', label: t('draft.allOpen') }, ...(['draft', 'waiting_stock', 'waiting_approval'] as const).map((s) => ({ value: s, label: tk(`status.${s}`) }))]}
            />
            <FilterSelect label={t('order.madeBy')} value={params.get('maker')} onChange={(maker) => params.set({ maker })} allLabel="" options={[{ value: 'me', label: t('order.mine') }]} />
            <div className="ml-auto">
              <ExportButton path={LIST.orders} fileName="drafts" query={params.query} />
            </div>
          </Toolbar>
          <p className="text-xs text-ink-3">{t('draft.rule')}</p>
          <DataTable
            label={t('nav.sales.drafts')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(o) => o.id}
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
            rowClassName={(o) => (o.stale ? 'bg-warm/40' : undefined)}
            minWidth={980}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>
      {following && <FollowUpForm order={following} onClose={() => setFollowing(null)} />}
      {cancelling && <CancelDraft order={cancelling} onClose={() => setCancelling(null)} />}
    </Stack>
  )
}

/** A count tile that also filters the list. */
function ViewTile({ view, active, onClick }: { view: (typeof VIEWS)[number]; active: boolean; onClick: () => void }) {
  const { tk, fmt } = useI18n()
  const count = useQuery({ queryKey: ['drafts', 'count', view.id], queryFn: () => salesApi.orders({ status: 'open', pageSize: 1, ...view.filter }) })
  const Icon = view.icon
  const warn = view.id !== 'all' && (count.data?.total ?? 0) > 0
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx('tile flex items-start gap-3 p-3 text-left transition-colors', active ? 'border-primary bg-brand-soft' : 'border-line bg-surface hover:bg-inset')}
    >
      <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full', active ? 'bg-primary text-white' : warn ? 'bg-warm text-[#9a5b12]' : 'bg-inset text-ink-2')}>
        <Icon aria-hidden className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-xs text-ink-2">{tk(`draft.view.${view.id}`)}</span>
        <span className="tabular mt-0.5 block font-display text-xl font-bold">{count.data ? fmt.number(count.data.total) : '…'}</span>
        <span className="block text-[11px] text-ink-3">{tk(`draft.viewHint.${view.id}`)}</span>
      </span>
    </button>
  )
}

function FollowUpForm({ order, onClose }: { order: Order; onClose: () => void }) {
  const { t } = useI18n()
  const me = useMe()
  const staff = useStaffOptions()
  const [ownerId, setOwnerId] = useState(me?.id ?? '')
  const [note, setNote] = useState(order.draftReason ?? '')
  return (
    <FormModal
      onClose={onClose}
      title={t('draft.followTitle', { number: order.number })}
      description={t('draft.followBody', { name: order.customer.name })}
      submitLabel={t('draft.followUp')}
      success={(lead: Lead) => t('draft.followDone', { name: lead.owner.name })}
      invalidate={[['drafts'], ['orders'], ['order'], ['leads'], ['my-day']]}
      disabled={!ownerId}
      onSubmit={() => salesApi.followUp(order.id, ownerId, note)}
    >
      {({ errors }) => (
        <>
          <SelectField label={t('draft.owner')} value={ownerId} onChange={setOwnerId} options={staff} placeholder={t('common.choose')} error={errors.ownerId} />
          <TextAreaField label={t('f.note')} value={note} onChange={setNote} rows={3} hint={t('draft.followHint')} />
        </>
      )}
    </FormModal>
  )
}

function CancelDraft({ order, onClose }: { order: Order; onClose: () => void }) {
  const { t } = useI18n()
  const toast = useToast()
  const client = useQueryClient()
  return (
    <ReasonDialog
      open
      onClose={onClose}
      title={t('draft.cancelTitle', { number: order.number })}
      description={t('order.cancelBody')}
      confirmLabel={t('draft.cancelConfirm')}
      variant="danger"
      onConfirm={async (reason) => {
        await salesApi.cancel(order.id, reason)
        toast.success(t('draft.cancelled', { number: order.number }))
        for (const key of [['drafts'], ['orders'], ['order'], ['approvals']]) void client.invalidateQueries({ queryKey: key })
      }}
    />
  )
}
