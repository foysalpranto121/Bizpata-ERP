import { useQuery } from '@tanstack/react-query'
import { PackageCheck, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LIST, purchasingApi } from '@/api/endpoints'
import type { GoodsReceipt, PurchaseOrder } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, SelectField, TextField } from '@/components/form'
import { DateRange, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { kgToMg, mgToKg, parseKgInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useLocations } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Sub } from '../common/ui'

/** Goods receipts: new lots and bags from a shipment, booked at estimated landed cost (FR-PUR-01, 03). */
export function ReceiptsPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('receipts', purchasingApi.receipts)
  // ?receive=<shipment id> (from the import board) or ?receive=new opens the form.
  const [receive, setReceive] = useOpenParam('receive')
  const columns: Column<GoodsReceipt>[] = [
    { key: 'no', header: t('f.number'), cell: (r) => <Code>{r.number}</Code>, nowrap: true },
    { key: 'date', header: t('f.date'), nowrap: true, cell: (r) => (<>{fmt.date(r.date)}<Sub>{r.by}</Sub></>) },
    { key: 'ship', header: t('pur.shipment'), cell: (r) => (r.shipment ? <Code>{r.shipment.number}</Code> : '—') },
    ...(can(PERM.viewSuppliers) ? [{ key: 'sup', header: t('f.supplier'), cell: (r: GoodsReceipt) => r.supplier?.name ?? '—' }] : []),
    { key: 'lots', header: t('pur.lots'), cell: (r) => (<ul>{r.lots.map((l) => <li key={l.lotNo}><Code>{l.lotNo}</Code> <span className="text-xs">{l.variety} · {fmt.kg(l.kg)} · {t('pur.nBags', { n: fmt.digits(l.bags) })}</span></li>)}</ul>) },
    ...(can(PERM.viewCosts) ? [{ key: 'cost', header: t('pur.estimatedCost'), align: 'right' as const, cell: (r: GoodsReceipt) => <Money value={r.estimatedCost} /> }] : []),
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('pur.receiptSearch')} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={(r) => params.set(r)} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.receipts} fileName="goods-receipts" query={params.query} />
          {can(PERM.editStock) && <Button onClick={() => setReceive('new')}><PackageCheck aria-hidden className="size-4" />{t('pur.receive')}</Button>}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('pur.receiptNote')}</Note>
      <DataTable label={t('nav.purchase.receipts')} columns={columns} rows={query.data?.items} rowKey={(r) => r.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} minWidth={900} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {receive && can(PERM.editStock) && <ReceiveForm initialShipmentId={receive === 'new' ? '' : receive} onClose={() => setReceive(null)} />}
    </section>
  )
}

interface LotRow { varietyId: string; lotNo: string; bags: Array<{ kg: string; locationId: string }> }

function ReceiveForm({ initialShipmentId, onClose }: { initialShipmentId: string; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const locations = useLocations()
  const shipments = useQuery({ queryKey: ['shipments', 'receivable'], queryFn: () => purchasingApi.shipments({ stage: 'open', pageSize: 100 }) })
  const orders = useQuery({ queryKey: ['purchase-orders', 'all'], queryFn: () => purchasingApi.orders({ pageSize: 200 }) })
  const [shipmentId, setShipmentId] = useState(initialShipmentId)
  const [date, setDate] = useState(todayInDhaka())
  // Null until edited: the rows then follow the chosen shipment's order lines.
  const [edited, setEdited] = useState<LotRow[] | null>(null)
  const receivable = (shipments.data?.items ?? []).filter((x) => x.stage === 'at_port' || x.stage === 'released')
  const shipment = receivable.find((x) => x.id === shipmentId)
  const po: PurchaseOrder | undefined = orders.data?.items.find((p) => p.id === shipment?.po.id)
  const locationOptions = (locations.data ?? []).filter((l) => l.active).map((l) => ({ value: l.id, label: `${l.code} · ${l.name}` }))
  const lots = edited ?? (po?.lines ?? []).map((l) => ({ varietyId: l.variety.id, lotNo: '', bags: [{ kg: '', locationId: '' }] }))
  const choose = (id: string) => {
    setShipmentId(id)
    setEdited(null)
  }
  const setLot = (i: number, patch: Partial<LotRow>) => setEdited((prev) => (prev ?? lots).map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const setBag = (i: number, b: number, patch: Partial<LotRow['bags'][number]>) => setLot(i, { bags: lots[i].bags.map((x, k) => (k === b ? { ...x, ...patch } : x)) })
  const lotKg = (l: LotRow) => mgToKg(l.bags.reduce((s, b) => s + (parseKgInput(b.kg) ? kgToMg(parseKgInput(b.kg)!) : 0n), 0n))
  return (
    <FormModal
      onClose={onClose}
      size="xl"
      title={t('pur.receive')}
      description={t('pur.receiveNote')}
      submitLabel={t('pur.receiveSubmit')}
      disabled={!shipment}
      onSubmit={() => purchasingApi.receive({ shipmentId, date, lots: lots.filter((l) => l.lotNo.trim() || l.bags.some((b) => b.kg.trim())).map((l) => ({ varietyId: l.varietyId, lotNo: l.lotNo.trim().toUpperCase(), bags: l.bags.filter((b) => b.kg.trim()).map((b) => ({ kg: parseKgInput(b.kg) ?? b.kg, locationId: b.locationId })) })) })}
      success={(r: GoodsReceipt) => t('pur.receiptSaved', { number: r.number })}
      invalidate={[['receipts'], ['shipments'], ['purchase-orders'], ['lots'], ['bags'], ['bulk-stock'], ['real-stock']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField label={t('pur.shipment')} value={shipmentId} onChange={choose} placeholder={t('common.choose')} error={errors.shipmentId} required options={receivable.map((x) => ({ value: x.id, label: `${x.number} · ${x.po.number} · ${t(`status.${x.stage}`)}${x.supplier ? ` · ${x.supplier.name}` : ''}` }))} />
            <TextField label={t('pur.receivedOn')} type="date" value={date} onChange={setDate} max={todayInDhaka()} error={errors.date} required />
          </FormGrid>
          {shipments.data && receivable.length === 0 && <Note tone="warn">{t('pur.noReceivable')}</Note>}
          {lots.map((l, i) => {
            const line = po?.lines.find((x) => x.variety.id === l.varietyId)
            return (
              <fieldset key={i} className="rounded-xl border border-line p-3">
                <legend className="px-1 text-[13px] font-semibold">{line ? `${line.crop} ${line.variety.name}` : ''} <span className="font-normal text-ink-3">· {t('pur.ordered')} {line ? fmt.kg(line.kg) : '—'}</span></legend>
                <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
                  <TextField label={t('pur.supplierLot')} value={l.lotNo} onChange={(lotNo) => setLot(i, { lotNo })} error={errors.lotNo} placeholder="ULK-2612-A" />
                  <div className="flex flex-col gap-2">
                    {l.bags.map((b, k) => (
                      <div key={k} className="grid grid-cols-[1fr_1.5fr_auto] items-end gap-2">
                        <TextField label={t('pur.bagKg', { n: fmt.digits(k + 1) })} inputMode="decimal" value={b.kg} onChange={(kg) => setBag(i, k, { kg })} suffix="kg" />
                        <SelectField label={t('f.location')} value={b.locationId} onChange={(locationId) => setBag(i, k, { locationId })} options={locationOptions} placeholder={t('common.choose')} />
                        <Button variant="ghost" aria-label={t('common.remove')} disabled={l.bags.length <= 1} onClick={() => setLot(i, { bags: l.bags.filter((_, j) => j !== k) })}><Trash2 aria-hidden className="size-4" /></Button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between gap-2">
                      <Button variant="outline" size="sm" onClick={() => setLot(i, { bags: [...l.bags, { kg: '', locationId: l.bags[l.bags.length - 1]?.locationId ?? '' }] })}><Plus aria-hidden className="size-3.5" />{t('repack.addBag')}</Button>
                      <span className="text-xs text-ink-2">{t('pur.lotTotal', { kg: fmt.kg(lotKg(l)) })}</span>
                    </div>
                  </div>
                </div>
              </fieldset>
            )
          })}
        </>
      )}
    </FormModal>
  )
}
