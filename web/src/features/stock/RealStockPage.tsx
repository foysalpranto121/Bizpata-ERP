import clsx from 'clsx'
import { Boxes, ChevronRight, ClipboardCheck, Package, Scale } from 'lucide-react'
import { Fragment, useState } from 'react'
import { LIST, stockApi } from '@/api/endpoints'
import type { Bag, BulkStockRow, RealStockRow, StockAdjustment } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { SearchPicker } from '@/components/SearchPicker'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { useCropOptions, useLocations } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

const TABS = ['packets', 'bulk', 'bags', 'counts'] as const
const WITH_STOCK = { withStock: '1' }

/** Real stock from stock moves only: packets by item (own and via alias), bulk seed by lot, bags in FIFO order, count corrections (FR-STK-01, 02, 09). */
export function RealStockPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'packets')
  return (
    <Stack>
      <Note>{t('stock.realNote')}</Note>
      <section className="card p-4">
        <Tabs
          label={t('nav.lots.realStock')}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'packets', label: t('stock.packets') },
            { id: 'bulk', label: t('stock.bulk') },
            { id: 'bags', label: t('stock.bags') },
            { id: 'counts', label: t('stock.counts') },
          ]}
        >
          {tab === 'packets' && <PacketsTab />}
          {tab === 'bulk' && <BulkTab />}
          {tab === 'bags' && <BagsTab />}
          {tab === 'counts' && <CountsTab />}
        </Tabs>
      </section>
    </Stack>
  )
}

function PacketsTab() {
  const { t, fmt } = useI18n()
  const crops = useCropOptions()
  const { params, query } = usePagedList('real-stock', stockApi.realStock, WITH_STOCK)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const summary = query.data?.summary
  const toggle = (id: string) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const rows = query.data?.items ?? []
  return (
    <Stack>
      <StatGrid>
        <Stat icon={Package} tone="good" label={t('stock.packetsTotal')} value={summary ? fmt.number(summary.packets) : '…'} />
        <Stat icon={Scale} tone="warm" label={t('stock.bulkKg')} value={summary ? fmt.kg(summary.bulkKg) : '…'} />
        <Stat icon={Boxes} tone="teal" label={t('stock.itemsInStock')} value={summary ? fmt.number(summary.items) : '…'} />
      </StatGrid>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('prod.search')} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <FilterSelect label={t('stock.show')} value={params.get('withStock')} onChange={(withStock) => params.set({ withStock: withStock || 'all' })} options={[{ value: '1', label: t('stock.withStock') }, { value: 'all', label: t('stock.allItems') }]} />
        <div className="ml-auto"><ExportButton path={LIST.realStock} fileName="real-stock" query={params.query} /></div>
      </Toolbar>
      <div className="overflow-x-auto rounded-[var(--radius-tile)] border border-line">
        <table className="w-full min-w-[760px] border-collapse text-[13px]" aria-label={t('stock.packets')} aria-busy={query.isFetching}>
          <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
            <tr>
              <th className="px-3 py-2 text-left">{t('f.item')}</th>
              <th className="px-3 py-2 text-left">{t('f.packSize')}</th>
              <th className="px-3 py-2 text-right">{t('stock.own')}</th>
              <th className="px-3 py-2 text-right">{t('stock.viaAlias')}</th>
              <th className="px-3 py-2 text-right">{t('stock.real')}</th>
              <th className="px-3 py-2 text-right">{t('stock.batchesCount')}</th>
            </tr>
          </thead>
          <tbody>
            {query.error ? (
              <tr><td colSpan={6} className="p-3"><Note tone="bad">{t('error.generic')}</Note></td></tr>
            ) : !query.data ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-ink-3">{t('common.loading')}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-ink-3">{t('common.noRows')}</td></tr>
            ) : (
              rows.map((r: RealStockRow) => (
                <Fragment key={r.item.id}>
                  <tr className="cursor-pointer border-t border-divider hover:bg-inset" onClick={() => toggle(r.item.id)}>
                    <td className="px-3 py-2">
                      <button type="button" aria-expanded={expanded.has(r.item.id)} className="flex items-center gap-1.5 text-left">
                        <ChevronRight aria-hidden className={clsx('size-4 shrink-0 text-ink-3 transition-transform', expanded.has(r.item.id) && 'rotate-90')} />
                        <span>
                          <span className="font-semibold">{r.item.name}</span>
                          <Sub>{r.crop.name} · {r.item.code}</Sub>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmt.packSize(r.item.packSize)}</td>
                    <td className="tabular px-3 py-2 text-right">{fmt.number(r.own)}</td>
                    <td className="tabular px-3 py-2 text-right">{r.viaAlias ? fmt.number(r.viaAlias) : '—'}</td>
                    <td className={clsx('tabular px-3 py-2 text-right font-semibold', r.total === 0 && 'text-danger')}>{fmt.number(r.total)}</td>
                    <td className="tabular px-3 py-2 text-right">{fmt.number(r.batches.length)}</td>
                  </tr>
                  {expanded.has(r.item.id) && (
                    <tr className="bg-inset/50">
                      <td colSpan={6} className="px-3 py-2">
                        <p className="mb-1.5 text-[11px] text-ink-3">{t('stock.fifoNote')}</p>
                        <ol className="flex flex-col gap-1">
                          {r.batches.map((b, i) => (
                            <li key={b.id} className="flex flex-wrap items-center gap-2">
                              <span className="tabular w-5 text-right text-[11px] text-ink-3">{fmt.digits(i + 1)}.</span>
                              <Code>{b.number}</Code>
                              <span className="text-xs text-ink-2">{t('f.lot')} {b.lotNo} · {fmt.date(b.packedOn)}</span>
                              {b.aliasOf && <StatusBadge status="ai" tone="info" label={t('stock.aliasOf', { name: b.aliasOf })} />}
                              <span className="tabular ml-auto font-semibold">{fmt.number(b.left)}</span>
                            </li>
                          ))}
                        </ol>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </Stack>
  )
}

function BulkTab() {
  const { t, fmt } = useI18n()
  const crops = useCropOptions()
  const { params, query } = usePagedList('bulk-stock', stockApi.bulkStock, WITH_STOCK, 'b.')
  const columns: Column<BulkStockRow>[] = [
    { key: 'lot', header: t('f.lot'), cell: (r) => (<><Code>{r.lot.lotNo}</Code><Sub>{r.lot.crop} · {r.lot.variety}</Sub></>) },
    { key: 'status', header: t('f.status'), cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'kg', header: t('f.kg'), align: 'right', cell: (r) => <span className="tabular font-semibold">{fmt.kg(r.kg)}</span> },
    { key: 'bags', header: t('f.bags'), align: 'right', cell: (r) => fmt.number(r.bags) },
    { key: 'oldest', header: t('stock.oldestArrival'), nowrap: true, cell: (r) => fmt.date(r.oldestArrival) },
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <div className="ml-auto"><ExportButton path={LIST.bulkStock} fileName="bulk-stock" query={params.query} /></div>
      </Toolbar>
      <DataTable label={t('stock.bulk')} columns={columns} rows={query.data?.items} rowKey={(r) => r.lot.id} loading={query.isFetching} error={query.error} minWidth={640} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </>
  )
}

function BagsTab() {
  const { t, fmt } = useI18n()
  const locations = useLocations()
  const { params, query } = usePagedList('bags', stockApi.bags, WITH_STOCK, 'g.')
  const columns: Column<Bag>[] = [
    { key: 'bag', header: t('f.bag'), cell: (b) => (<><Code>{b.bagNo}</Code>{b.parentBagNo && <Sub>{t('stock.fromBag', { bag: b.parentBagNo })}</Sub>}</>) },
    { key: 'lot', header: t('f.lot'), cell: (b) => (<>{b.lot.lotNo}<Sub>{b.lot.crop} · {b.lot.variety}</Sub></>) },
    { key: 'arrival', header: t('f.arrival'), nowrap: true, cell: (b) => (<>{fmt.date(b.arrival.date)}<Sub>{b.arrival.receiptNo}</Sub></>) },
    { key: 'loc', header: t('f.location'), cell: (b) => b.location.name },
    { key: 'kg', header: t('f.kg'), align: 'right', cell: (b) => (<><span className="tabular font-semibold">{fmt.kg(b.kg)}</span><Sub>{t('stock.ofReceived', { kg: fmt.kg(b.receivedKg) })}</Sub></>) },
    { key: 'fifo', header: t('stock.fifo'), align: 'right', cell: (b) => (b.fifoRank === 1 ? <StatusBadge status="next" tone="good" label={t('stock.nextOut')} /> : b.fifoRank > 0 ? fmt.digits(b.fifoRank) : '—') },
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('stock.bagSearch')} />
        <FilterSelect label={t('f.location')} value={params.get('locationId')} onChange={(locationId) => params.set({ locationId })} allLabel="" options={(locations.data ?? []).map((l) => ({ value: l.id, label: `${l.code} · ${l.name}` }))} />
        <FilterSelect label={t('stock.show')} value={params.get('withStock')} onChange={(withStock) => params.set({ withStock: withStock || 'all' })} options={[{ value: '1', label: t('stock.withStock') }, { value: 'all', label: t('stock.allBags') }]} />
        <div className="ml-auto"><ExportButton path={LIST.bags} fileName="bags" query={params.query} /></div>
      </Toolbar>
      <DataTable label={t('stock.bags')} columns={columns} rows={query.data?.items} rowKey={(b) => b.id} loading={query.isFetching} error={query.error} minWidth={820} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </>
  )
}

function CountsTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('adjustments', stockApi.adjustments, undefined, 'c.')
  const [adding, setAdding] = useState(false)
  const columns: Column<StockAdjustment>[] = [
    { key: 'no', header: t('f.number'), cell: (a) => <Code>{a.number}</Code> },
    { key: 'date', header: t('f.date'), nowrap: true, cell: (a) => fmt.date(a.date) },
    { key: 'target', header: t('stock.counted'), cell: (a) => (<><Code>{a.target.code}</Code><Sub>{a.target.name}</Sub></>) },
    { key: 'before', header: t('f.before'), align: 'right', cell: (a) => a.before },
    { key: 'after', header: t('f.after'), align: 'right', cell: (a) => a.after },
    { key: 'diff', header: t('stock.difference'), align: 'right', cell: (a) => <span className={clsx('tabular font-semibold', a.difference.startsWith('-') ? 'text-danger' : 'text-primary')}>{a.difference}</span> },
    { key: 'why', header: t('f.reason'), cell: (a) => (<>{a.reason}<Sub>{a.by}</Sub></>) },
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.adjustments} fileName="count-corrections" query={params.query} />
          {can(PERM.editStock) && <Button onClick={() => setAdding(true)}><ClipboardCheck aria-hidden className="size-4" />{t('stock.newCount')}</Button>}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('stock.countsNote')}</Note>
      <DataTable label={t('stock.counts')} columns={columns} rows={query.data?.items} rowKey={(a) => a.id} loading={query.isFetching} error={query.error} minWidth={860} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <CountForm onClose={() => setAdding(false)} />}
    </>
  )
}

interface CountTarget { id: string; code: string; name: string; now: string }

function CountForm({ onClose }: { onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [kind, setKind] = useState<'batch' | 'bag'>('batch')
  const [target, setTarget] = useState<CountTarget | null>(null)
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const search = async (text: string): Promise<CountTarget[]> => {
    if (kind === 'batch') {
      const page = await stockApi.batches({ q: text, withStock: '', pageSize: 8 })
      return page.items.map((b) => ({ id: b.id, code: b.number, name: `${b.item.name} · ${fmt.packSize(b.item.packSize)}`, now: t('stock.nowPackets', { n: fmt.number(b.left) }) }))
    }
    const page = await stockApi.bags({ q: text, pageSize: 8 })
    return page.items.map((b) => ({ id: b.id, code: b.bagNo, name: `${b.lot.lotNo} · ${b.lot.variety}`, now: t('stock.nowKg', { kg: fmt.kg(b.kg) }) }))
  }
  return (
    <FormModal
      onClose={onClose}
      title={t('stock.newCount')}
      description={t('stock.countsNote')}
      submitLabel={t('common.save')}
      onSubmit={() => stockApi.adjust({ kind, targetId: target?.id ?? '', counted: counted.trim(), reason: reason.trim() })}
      success={(a: StockAdjustment) => t('stock.countSaved', { number: a.number })}
      invalidate={[['adjustments'], ['real-stock'], ['bulk-stock'], ['bags']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField label={t('f.type')} value={kind} onChange={(v) => { setKind(v as 'batch' | 'bag'); setTarget(null) }} options={[{ value: 'batch', label: t('stock.countBatch') }, { value: 'bag', label: t('stock.countBag') }]} />
            <SearchPicker<CountTarget> key={kind} label={kind === 'batch' ? t('f.batch') : t('f.bag')} value={target} onChange={setTarget} search={search} queryKey={`count-${kind}`} itemKey={(x) => x.id} itemLabel={(x) => `${x.code} · ${x.name}`} renderItem={(x) => (<><span className="font-semibold">{x.code}</span> · {x.name}<Sub>{x.now}</Sub></>)} />
          </FormGrid>
          {target && <Note>{target.now}</Note>}
          <TextField label={kind === 'batch' ? t('stock.countedPackets') : t('stock.countedKg')} inputMode={kind === 'batch' ? 'numeric' : 'decimal'} value={counted} onChange={setCounted} error={errors.counted} suffix={kind === 'batch' ? undefined : 'kg'} required />
          <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} error={errors.reason} required rows={2} hint={t('common.reasonHint')} />
        </>
      )}
    </FormModal>
  )
}
