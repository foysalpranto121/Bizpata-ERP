import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CloudDownload, Import } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, webApi } from '@/api/endpoints'
import type { WebOrder } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { useToast } from '@/components/toast'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const STATUSES = ['new', 'imported', 'duplicate'] as const
const DEFAULTS = { status: 'new' }

/**
 * Website orders from WooCommerce (FR-WEB-01, INT-11): fetched, checked for the same phone on
 * the same day, and brought in as draft orders. A phone the ERP has not seen becomes a new
 * customer waiting for approval. Nothing is confirmed here; the office confirms as usual.
 */
export function WebImportPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const client = useQueryClient()
  const create = can(PERM.createSale)
  const { params, query } = usePagedList('web-orders', webApi.orders, DEFAULTS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const rows = query.data?.items ?? []
  const chosen = rows.filter((w) => selected.has(w.id) && w.status === 'new')

  const refresh = () => {
    for (const key of [['web-orders'], ['orders'], ['customers'], ['approvals'], ['approvals-inbox']]) void client.invalidateQueries({ queryKey: key })
  }
  const fetchNew = useMutation({
    mutationFn: webApi.fetchNew,
    onSuccess: (r) => {
      toast.success(t('web.fetched', { n: r.fetched }))
      refresh()
    },
    onError: (e) => toast.error(e),
  })
  const importNow = useMutation({
    mutationFn: () => webApi.importOrders(chosen.map((w) => w.id)),
    onSuccess: (r) => {
      toast.success(t('web.importedDone', { n: r.imported }) + (r.duplicates ? ` ${t('web.dupDone', { n: r.duplicates })}` : '') + (r.customersCreated ? ` ${t('web.newCustDone', { n: r.customersCreated })}` : ''))
      setSelected(new Set())
      refresh()
    },
    onError: (e) => toast.error(e),
  })

  const columns: Column<WebOrder>[] = [
    { key: 'woo', header: t('web.number'), nowrap: true, cell: (w) => <><Code>{w.wooNumber}</Code><Sub>{fmt.dateTime(w.date)}</Sub></> },
    {
      key: 'customer',
      header: t('f.customer'),
      cell: (w) => (
        <>
          <span className="font-medium">{w.customer.name}</span> <span className="tabular text-xs text-ink-2">{w.customer.phone}</span>
          <Sub>{w.customer.matched ? t('web.known', { name: w.customer.matched.name }) : t('web.newCustomer')} · {w.district}</Sub>
        </>
      ),
    },
    {
      key: 'lines',
      header: t('web.lines'),
      cell: (w) => (
        <ul className="text-xs leading-snug">
          {w.lines.map((l, i) => (
            <li key={i} className={l.matchedItem ? undefined : 'text-danger'}>
              {l.name} × {fmt.number(l.qty)}
              {!l.matchedItem && <span className="ml-1 font-semibold">({t('web.unmatched')})</span>}
            </li>
          ))}
        </ul>
      ),
    },
    { key: 'total', header: t('f.total'), align: 'right', cell: (w) => <Money value={w.total} strong /> },
    { key: 'pay', header: t('web.payment'), cell: (w) => <span className="text-xs font-semibold text-ink-2">{tk(`web.pay.${w.payment}`)}</span> },
    {
      key: 'status',
      header: t('f.status'),
      cell: (w) => (
        <>
          <StatusBadge status={w.status} />
          {w.erpOrder && (
            <Sub>
              <Link to={`/sales/orders?open=${w.erpOrder.id}`} className="font-semibold text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
                {w.erpOrder.number}
              </Link>
            </Sub>
          )}
          {w.note && <Sub>{w.note}</Sub>}
        </>
      ),
    },
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('web.search')} />
            <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => { setSelected(new Set()); params.set({ status }) }} allLabel="" options={STATUSES.map((s) => ({ value: s, label: tk(`status.${s}`) }))} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <div className="ml-auto flex flex-wrap items-end gap-2">
              <Button variant="outline" disabled={fetchNew.isPending} onClick={() => fetchNew.mutate()}>
                <CloudDownload aria-hidden className="size-4" />
                {fetchNew.isPending ? t('web.fetching') : t('web.fetch')}
              </Button>
              {create && (
                <Button disabled={!chosen.length || importNow.isPending} onClick={() => importNow.mutate()}>
                  <Import aria-hidden className="size-4" />
                  {chosen.length ? t('web.importN', { n: chosen.length }) : t('web.import')}
                </Button>
              )}
              <ExportButton path={LIST.webOrders} fileName="website-orders" query={params.query} />
            </div>
          </Toolbar>
          <Note>{t('web.rule')}</Note>
          <DataTable
            label={t('nav.woo.import')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(w) => w.id}
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
            selected={create ? selected : undefined}
            onSelectedChange={create ? setSelected : undefined}
            canSelect={(w) => w.status === 'new'}
            rowClassName={(w) => (w.status === 'duplicate' ? 'text-ink-3' : undefined)}
            minWidth={920}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>
    </Stack>
  )
}
