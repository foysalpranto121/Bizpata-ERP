import { useQuery } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LIST, mastersApi, purchasingApi } from '@/api/endpoints'
import type { PurchaseOrder } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, SelectField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, kgToMg, parseKgInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useSupplierOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Sub } from '../common/ui'

const CURRENCIES = ['USD', 'EUR', 'INR', 'CNY', 'THB', 'BDT']

/** Purchase orders by supplier and variety, with what has arrived against each line (FR-PUR-01). */
export function PurchaseOrdersPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const suppliers = useSupplierOptions()
  const { params, query } = usePagedList('purchase-orders', purchasingApi.orders)
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const totalKg = (po: PurchaseOrder) => po.lines.reduce((s, l) => s + kgToMg(l.kg), 0n)
  const receivedKg = (po: PurchaseOrder) => po.lines.reduce((s, l) => s + kgToMg(l.receivedKg), 0n)
  const columns: Column<PurchaseOrder>[] = [
    { key: 'no', header: t('f.number'), cell: (po) => <Code>{po.number}</Code>, nowrap: true },
    { key: 'date', header: t('f.date'), nowrap: true, cell: (po) => fmt.date(po.date) },
    ...(can(PERM.viewSuppliers) ? [{ key: 'sup', header: t('f.supplier'), cell: (po: PurchaseOrder) => po.supplier?.name ?? '—' }] : []),
    { key: 'lines', header: t('f.variety'), cell: (po) => (<ul>{po.lines.map((l) => <li key={l.variety.id}><span className="font-semibold">{l.crop} {l.variety.name}</span> <span className="text-xs text-ink-2">{fmt.kg(l.kg)}</span></li>)}</ul>) },
    { key: 'total', header: t('f.total'), align: 'right', cell: (po) => (po.totalForeign ? <span className="tabular">{po.currency} {fmt.number(Number(po.totalForeign), { minimumFractionDigits: 2 })}</span> : '—') },
    { key: 'expected', header: t('pur.expected'), nowrap: true, cell: (po) => fmt.date(po.expectedOn) },
    { key: 'received', header: t('pur.received'), align: 'right', cell: (po) => { const tk = totalKg(po); const rk = receivedKg(po); return <><span className="tabular">{tk ? fmt.percent(Number((rk * 1000n) / tk) / 10, 0) : '—'}</span><Sub>{t('pur.nShipments', { n: fmt.digits(po.shipments) })}</Sub></> } },
    { key: 'status', header: t('f.status'), cell: (po) => <StatusBadge status={po.status} /> },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={[{ value: 'open', label: t('pur.open') }, ...(['ordered', 'partly_received', 'received', 'closed'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))]} />
        {can(PERM.viewSuppliers) && <FilterSelect label={t('f.supplier')} value={params.get('supplierId')} onChange={(supplierId) => params.set({ supplierId })} allLabel="" options={suppliers} />}
        <DateRange from={params.get('from')} to={params.get('to')} onChange={(r) => params.set(r)} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.purchaseOrders} fileName="purchase-orders" query={params.query} />
          {can(PERM.editPurchasing) && can(PERM.viewSuppliers) && <Button onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('pur.addOrder')}</Button>}
        </div>
      </Toolbar>
      <DataTable label={t('nav.purchase.orders')} columns={columns} rows={query.data?.items} rowKey={(po) => po.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} onRowClick={(po) => setOpen(po.id)} minWidth={980} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {open && <OrderDrawer po={query.data?.items.find((p) => p.id === open)} onClose={() => setOpen(null)} />}
      {adding && <OrderForm onClose={() => setAdding(false)} onDone={(po) => setOpen(po.id)} />}
    </section>
  )
}

function OrderDrawer({ po, onClose }: { po: PurchaseOrder | undefined; onClose: () => void }) {
  const { t, fmt } = useI18n()
  return (
    <Modal open side onClose={onClose} title={po ? po.number : t('common.loading')} description={po?.supplier?.name}>
      {!po ? <p className="text-sm text-ink-3">{t('common.loading')}</p> : (
        <div className="flex flex-col gap-4">
          <DetailList items={[{ label: t('f.date'), value: fmt.date(po.date) }, { label: t('pur.expected'), value: fmt.date(po.expectedOn) }, { label: t('f.status'), value: <StatusBadge status={po.status} /> }, { label: t('f.currency'), value: po.currency }]} />
          <table className="w-full text-[13px]">
            <thead className="text-[11px] font-semibold text-ink-3 uppercase"><tr><th className="py-1 text-left">{t('f.variety')}</th><th className="py-1 text-right">{t('pur.ordered')}</th><th className="py-1 text-right">{t('pur.received')}</th><th className="py-1 text-right">{t('f.rate')}</th></tr></thead>
            <tbody>
              {po.lines.map((l) => (
                <tr key={l.variety.id} className="border-t border-divider">
                  <td className="py-1.5"><span className="font-semibold">{l.crop} {l.variety.name}</span>{l.variety.code && <Sub>{l.variety.code}</Sub>}</td>
                  <td className="tabular py-1.5 text-right">{fmt.kg(l.kg)}</td>
                  <td className="tabular py-1.5 text-right">{fmt.kg(l.receivedKg)}</td>
                  <td className="tabular py-1.5 text-right">{l.rate ? `${po.currency} ${l.rate}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('common.history')}</h3>
            <ol className="flex flex-col gap-2 text-[13px]">{po.history.map((h, i) => <li key={i} className="border-l-2 border-line pl-3">{h.text}<Sub>{h.by} · {fmt.dateTime(h.at)}</Sub></li>)}</ol>
          </div>
        </div>
      )}
    </Modal>
  )
}

function OrderForm({ onClose, onDone }: { onClose: () => void; onDone: (po: PurchaseOrder) => void }) {
  const { t } = useI18n()
  const suppliers = useSupplierOptions()
  const varieties = useQuery({ queryKey: ['varieties', 'all'], queryFn: () => mastersApi.varieties({ pageSize: 500 }), staleTime: 300_000 })
  const [supplierId, setSupplierId] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [expectedOn, setExpectedOn] = useState(addDays(todayInDhaka(), 90))
  const [lines, setLines] = useState([{ varietyId: '', kg: '', rate: '' }])
  const update = (i: number, patch: Partial<(typeof lines)[number]>) => setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const options = (varieties.data?.items ?? []).filter((v) => v.supplier?.id === supplierId).map((v) => ({ value: v.id, label: `${v.crop.name} · ${v.name}${v.code ? ` (${v.code})` : ''}` }))
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('pur.addOrder')}
      submitLabel={t('pur.placeOrder')}
      onSubmit={() => purchasingApi.addOrder({ supplierId, currency, expectedOn, lines: lines.filter((l) => l.varietyId).map((l) => ({ varietyId: l.varietyId, kg: parseKgInput(l.kg) ?? l.kg, rate: l.rate.trim() })) })}
      success={(po: PurchaseOrder) => t('pur.orderPlaced', { number: po.number })}
      invalidate={[['purchase-orders']]}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <FormGrid cols={3}>
            <SelectField label={t('f.supplier')} value={supplierId} onChange={(v) => { setSupplierId(v); setLines([{ varietyId: '', kg: '', rate: '' }]) }} options={suppliers} placeholder={t('common.choose')} error={errors.supplierId} required />
            <SelectField label={t('f.currency')} value={currency} onChange={setCurrency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} error={errors.currency} />
            <TextField label={t('pur.expected')} type="date" value={expectedOn} onChange={setExpectedOn} error={errors.expectedOn} required />
          </FormGrid>
          {supplierId && options.length === 0 && <Note tone="warn">{t('pur.noVarieties')}</Note>}
          <div className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[2fr_1fr_1fr_auto] items-end gap-2">
                <SelectField label={t('f.variety')} value={l.varietyId} onChange={(varietyId) => update(i, { varietyId })} options={options} placeholder={t('common.choose')} disabled={!supplierId} />
                <TextField label={t('f.kg')} inputMode="decimal" value={l.kg} onChange={(kg) => update(i, { kg })} suffix="kg" error={i === 0 ? errors.kg : undefined} />
                <TextField label={t('pur.ratePerKg', { currency })} inputMode="decimal" value={l.rate} onChange={(rate) => update(i, { rate })} error={i === 0 ? errors.rate : undefined} />
                <Button variant="ghost" aria-label={t('common.remove')} disabled={lines.length <= 1} onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}><Trash2 aria-hidden className="size-4" /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="self-start" disabled={!supplierId} onClick={() => setLines((prev) => [...prev, { varietyId: '', kg: '', rate: '' }])}><Plus aria-hidden className="size-3.5" />{t('common.addLine')}</Button>
          </div>
        </>
      )}
    </FormModal>
  )
}
