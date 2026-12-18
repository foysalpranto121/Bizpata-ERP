import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { List, Plus, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { LIST, mastersApi, salesApi } from '@/api/endpoints'
import type { Order } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Stack, Sub } from '../common/ui'
import { OrderPanel } from './OrderEditor'
import { useOrderTabs, type OrderTab } from './orderTabs'

const OPEN_ONLY = { status: 'open' }
const CHANNELS = ['callCentre', 'dealers', 'field', 'web'] as const

/**
 * Orders in tabs (FR-SAL-11): the list stays one click away while orders are taken, opened
 * or checked. Taking an order hits real stock and lowers every linked name at once
 * (FR-SAL-01, 04, 07, 09, FR-ONE-02, 03).
 */
export function OrdersPage() {
  const { t } = useI18n()
  const { can } = useAuth()
  const workspace = useOrderTabs()
  const { tabs, current } = workspace
  return (
    <Stack>
      <div role="tablist" aria-label={t('nav.sales.orders')} className="-mb-2 flex flex-wrap items-end gap-1 border-b border-line">
        <WorkspaceTab selected={!current} onSelect={() => workspace.show(null)}>
          <List aria-hidden className="size-3.5" />
          {t('order.list')}
        </WorkspaceTab>
        {tabs.map((tab) => (
          <OrderTabButton key={tab.uid} tab={tab} selected={current?.uid === tab.uid} onSelect={() => workspace.show(tab.key)} onClose={() => workspace.close(tab)} />
        ))}
        {can(PERM.createSale) && (
          <Button size="sm" variant="ghost" className="mb-1 ml-1" onClick={workspace.startNew}>
            <Plus aria-hidden className="size-3.5" />
            {t('order.new')}
          </Button>
        )}
      </div>
      <section className="card p-4" role="tabpanel">
        {current ? (
          <OrderPanel key={current.uid} tab={current} onSaved={(orderId) => workspace.saved(current, orderId)} onClose={() => workspace.close(current)} />
        ) : (
          <OrderList onOpen={(o) => workspace.open(o.id)} onNew={can(PERM.createSale) ? workspace.startNew : undefined} />
        )}
      </section>
    </Stack>
  )
}

function WorkspaceTab({ selected, onSelect, children, onClose, closeLabel }: { selected: boolean; onSelect: () => void; children: ReactNode; onClose?: () => void; closeLabel?: string }) {
  return (
    <div
      className={clsx(
        'flex max-w-[260px] items-center rounded-t-xl border border-b-0 text-[12.5px]',
        selected ? 'border-line bg-surface font-semibold text-ink' : 'border-transparent text-ink-2 hover:bg-inset hover:text-ink',
      )}
    >
      <button type="button" role="tab" aria-selected={selected} onClick={onSelect} className="flex min-w-0 items-center gap-1.5 py-2 pr-2 pl-3">
        <span className="flex min-w-0 items-center gap-1.5 truncate">{children}</span>
      </button>
      {onClose && (
        <button type="button" onClick={onClose} aria-label={closeLabel} className="mr-1.5 grid size-5 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-inset hover:text-ink">
          <X aria-hidden className="size-3" />
        </button>
      )}
    </div>
  )
}

/** A tab's name comes from the cached order or customer, so the bar never needs its own loading. */
function OrderTabButton({ tab, selected, onSelect, onClose }: { tab: OrderTab; selected: boolean; onSelect: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const order = useQuery({ queryKey: ['order', tab.orderId], queryFn: () => salesApi.order(tab.orderId!), enabled: !!tab.orderId })
  const customer = useQuery({ queryKey: ['customer', tab.customerId], queryFn: () => mastersApi.customer(tab.customerId!), enabled: !tab.orderId && !!tab.customerId })
  const label = order.data ? `${order.data.number} · ${order.data.customer.name}` : tab.orderId ? '…' : customer.data ? `${t('order.newTab')} · ${customer.data.name}` : t('order.newTab')
  return (
    <WorkspaceTab selected={selected} onSelect={onSelect} onClose={onClose} closeLabel={t('order.closeTab', { name: label })}>
      {order.data && <span aria-hidden className={clsx('size-1.5 shrink-0 rounded-full', order.data.status === 'confirmed' ? 'bg-primary' : order.data.status === 'cancelled' ? 'bg-danger' : 'bg-amber')} />}
      <span className="truncate">{label}</span>
    </WorkspaceTab>
  )
}

function OrderList({ onOpen, onNew }: { onOpen: (order: Order) => void; onNew?: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { params, query } = usePagedList('orders', salesApi.orders, OPEN_ONLY)
  const summary = query.data?.summary
  const columns: Column<Order>[] = [
    { key: 'number', header: t('f.invoice'), cell: (o) => <><Code>{o.number}</Code><Sub>{fmt.date(o.date)}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (o) => <><span className="font-semibold">{o.customer.name}</span><Sub>{tk(`enum.category.${o.customer.category}`)} · {o.customer.district}</Sub></> },
    { key: 'channel', header: t('f.channel'), cell: (o) => <>{tk(`channel.${o.channel}`)}<Sub>{tk(`enum.terms.${o.terms}`)} · {tk(`enum.courier.${o.courier}`)}</Sub></> },
    {
      key: 'status',
      header: t('f.status'),
      cell: (o) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={o.status} />
          {o.stockEmpty && <StatusBadge status="stock_empty" label={t('order.stockEmpty')} />}
          {o.stale && <StatusBadge status="stale" label={t('order.stale')} />}
          {o.printed && <StatusBadge status="printed" />}
        </div>
      ),
    },
    { key: 'total', header: t('f.total'), align: 'right', cell: (o) => <><Money value={o.total} strong />{Number(o.advancePaid) > 0 && <Sub>{t('order.advanceShort', { amount: fmt.money(o.advancePaid) })}</Sub>}</> },
    { key: 'maker', header: t('f.maker'), cell: (o) => <>{o.maker}<Sub>{o.ageDays === 0 ? t('common.today') : t('common.daysAgo', { n: fmt.digits(o.ageDays) })}</Sub></> },
  ]
  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('order.search')} />
        <FilterSelect
          label={t('f.status')}
          value={params.get('status')}
          onChange={(status) => params.set({ status: status || 'all' })}
          options={[
            { value: 'open', label: t('order.openOnes') },
            { value: 'all', label: t('order.allStatuses') },
            ...(['draft', 'waiting_stock', 'waiting_approval', 'confirmed', 'cancelled'] as const).map((s) => ({ value: s, label: tk(`status.${s}`) })),
          ]}
        />
        <FilterSelect label={t('f.channel')} value={params.get('channel')} onChange={(channel) => params.set({ channel })} allLabel="" options={CHANNELS.map((c) => ({ value: c, label: tk(`channel.${c}`) }))} />
        <FilterSelect label={t('order.madeBy')} value={params.get('maker')} onChange={(maker) => params.set({ maker })} allLabel="" options={[{ value: 'me', label: t('order.mine') }]} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto flex items-end gap-2">
          <ExportButton path={LIST.orders} fileName="orders" query={params.query} />
          {onNew && (
            <Button onClick={onNew}>
              <Plus aria-hidden className="size-4" />
              {t('order.new')}
            </Button>
          )}
        </div>
      </Toolbar>
      {summary && (
        <p className="text-xs text-ink-2">
          {t('order.summary', { count: fmt.number(summary.count), total: fmt.money(summary.total) })}
        </p>
      )}
      <DataTable label={t('nav.sales.orders')} columns={columns} rows={query.data?.items} rowKey={(o) => o.id} loading={query.isLoading} error={query.error} onRowClick={onOpen} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </Stack>
  )
}
