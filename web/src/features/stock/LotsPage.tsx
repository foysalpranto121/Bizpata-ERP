import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, FlaskConical, Printer, RotateCcw, Siren } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, stockApi } from '@/api/endpoints'
import type { Lot, LotSaleStatus } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useCropOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

/** Lots with their arrivals, bags, tests, batches and history; stop or recall a lot (FR-PUR-02, FR-STK-06, FR-STK-10). */
export function LotsPage() {
  const { t, fmt } = useI18n()
  const crops = useCropOptions()
  const { params, query } = usePagedList('lots', stockApi.lots)
  const [open, setOpen] = useOpenParam()
  const columns: Column<Lot>[] = [
    { key: 'lot', header: t('f.lot'), cell: (l) => <Code>{l.lotNo}</Code>, nowrap: true },
    { key: 'variety', header: t('f.variety'), cell: (l) => (<><span className="font-semibold">{l.variety.name}</span><Sub>{l.crop.name}{l.variety.code ? ` · ${l.variety.code}` : ''}</Sub></>) },
    { key: 'status', header: t('f.status'), cell: (l) => (<div className="flex flex-col items-start gap-1"><StatusBadge status={l.status} />{l.retestDue && l.status === 'open' && <StatusBadge status="retest_due" />}</div>) },
    { key: 'germ', header: t('f.germination'), align: 'right', cell: (l) => (l.germinationPct === null ? '—' : <><span className={l.germinationPct < 80 ? 'font-semibold text-danger' : 'font-semibold'}>{fmt.percent(l.germinationPct)}</span><Sub>{l.testedOn ? fmt.date(l.testedOn) : ''}</Sub></>) },
    { key: 'retest', header: t('f.retestOn'), nowrap: true, cell: (l) => (l.retestOn ? fmt.date(l.retestOn) : '—') },
    { key: 'bulk', header: t('stock.bulkKg'), align: 'right', cell: (l) => <span className="tabular">{fmt.kg(l.bulkKg)}</span> },
    { key: 'packets', header: t('stock.packetsLeft'), align: 'right', cell: (l) => fmt.number(l.packetsLeft) },
    { key: 'arr', header: t('f.arrival'), nowrap: true, cell: (l) => (<>{fmt.date(l.firstArrival)}<Sub>{t('stock.arrivalsBags', { a: fmt.digits(l.arrivals), b: fmt.digits(l.bags) })}</Sub></>) },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('stock.lotSearch')} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={(['open', 'retest_due', 'stopped', 'recalled'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))} />
        <div className="ml-auto"><ExportButton path={LIST.lots} fileName="lots" query={params.query} /></div>
      </Toolbar>
      <DataTable label={t('nav.lots.lots')} columns={columns} rows={query.data?.items} rowKey={(l) => l.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} onRowClick={(l) => setOpen(l.id)} rowClassName={(l) => (l.status !== 'open' ? 'bg-danger/[0.03]' : undefined)} minWidth={1000} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {open && <LotDrawer id={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

const DRAWER_TABS = ['bags', 'tests', 'batches', 'history'] as const

function LotDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: lot, error } = useQuery({ queryKey: ['lot', id], queryFn: () => stockApi.lot(id) })
  const [tab, setTab] = useState<(typeof DRAWER_TABS)[number]>('bags')
  const [changing, setChanging] = useState<LotSaleStatus | null>(null)
  const changeStatus = async (note: string) => {
    await stockApi.setLotStatus(id, changing!, note)
    toast.success(t('common.saved'))
    for (const key of [['lot', id], ['lots'], ['real-stock'], ['bulk-stock'], ['dashboard'], ['quality-tests']]) void queryClient.invalidateQueries({ queryKey: key })
  }
  return (
    <Modal open side onClose={onClose} title={lot ? `${t('f.lot')} ${lot.lotNo}` : t('common.loading')} description={lot && `${lot.crop.name} · ${lot.variety.name}`}>
      {error ? <Note tone="bad">{t('error.generic')}</Note> : !lot ? <p className="text-sm text-ink-3">{t('common.loading')}</p> : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={lot.status} />
            {lot.retestDue && lot.status === 'open' && <StatusBadge status="retest_due" />}
            {lot.statusNote && <span className="text-xs text-ink-2">{lot.statusNote}</span>}
          </div>
          <DetailList
            items={[
              { label: t('f.germination'), value: lot.germinationPct === null ? '—' : fmt.percent(lot.germinationPct) },
              { label: t('f.retestOn'), value: lot.retestOn ? fmt.date(lot.retestOn) : '—' },
              { label: t('stock.bulkKg'), value: fmt.kg(lot.bulkKg) },
              { label: t('stock.packetsLeft'), value: fmt.number(lot.packetsLeft) },
              lot.supplier && { label: t('f.supplier'), value: lot.supplier.name },
              !!lot.variety.code && { label: t('f.varietyCode'), value: <Code>{lot.variety.code}</Code> },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <Link to={`/packing/labels?lot=${lot.id}`} className={buttonClass('outline', 'sm')}><Printer aria-hidden className="size-3.5" />{t('stock.printLabels')}</Link>
            {can('purchasing.view') && <Link to={`/lots/quality?lotId=${lot.id}&open=new`} className={buttonClass('outline', 'sm')}><FlaskConical aria-hidden className="size-3.5" />{t('stock.addTest')}</Link>}
            {can(PERM.editPurchasing) && lot.status === 'open' && <Button size="sm" variant="outline" onClick={() => setChanging('stopped')}><Ban aria-hidden className="size-3.5" />{t('stock.stopLot')}</Button>}
            {can(PERM.editPurchasing) && lot.status !== 'recalled' && <Button size="sm" variant="danger" onClick={() => setChanging('recalled')}><Siren aria-hidden className="size-3.5" />{t('stock.recallLot')}</Button>}
            {can(PERM.editPurchasing) && lot.status !== 'open' && <Button size="sm" variant="outline" onClick={() => setChanging('open')}><RotateCcw aria-hidden className="size-3.5" />{t('stock.reopenLot')}</Button>}
            {lot.status === 'recalled' && <Link to={`/lots/recall?lotId=${lot.id}`} className={buttonClass('outline', 'sm')}>{t('stock.whoBought')}</Link>}
          </div>
          <Tabs
            label={t('f.lot')}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'bags', label: t('stock.bags'), badge: fmt.digits(lot.bagsList.length) },
              { id: 'tests', label: t('stock.tests'), badge: fmt.digits(lot.tests.length) },
              { id: 'batches', label: t('stock.batches'), badge: fmt.digits(lot.batches.length) },
              { id: 'history', label: t('common.history') },
            ]}
          >
            {tab === 'bags' && (
              <Stack className="gap-3">
                <ul className="divide-y divide-divider rounded-xl border border-line text-[13px]">
                  {lot.arrivalsList.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <Code>{a.receiptNo}</Code>
                      <span className="text-ink-2">{fmt.date(a.date)}</span>
                      <span className="ml-auto text-xs">{t('stock.arrivalKg', { left: fmt.kg(a.leftKg), received: fmt.kg(a.receivedKg) })}</span>
                    </li>
                  ))}
                </ul>
                <ul className="divide-y divide-divider rounded-xl border border-line text-[13px]">
                  {lot.bagsList.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <Code>{b.bagNo}</Code>
                      <span className="text-xs text-ink-2">{b.location.name}</span>
                      {b.fifoRank === 1 && <StatusBadge status="next" tone="good" label={t('stock.nextOut')} />}
                      <span className="tabular ml-auto font-semibold">{fmt.kg(b.kg)}</span>
                    </li>
                  ))}
                </ul>
              </Stack>
            )}
            {tab === 'tests' && (
              <ul className="divide-y divide-divider rounded-xl border border-line text-[13px]">
                {lot.tests.map((q) => (
                  <li key={q.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{fmt.date(q.testedOn)}</span>
                      <span className={q.germinationPct < 80 ? 'font-semibold text-danger' : ''}>{t('f.germination')} {fmt.percent(q.germinationPct)}</span>
                      <span className="text-xs text-ink-2">{t('f.purity')} {fmt.percent(q.purityPct)} · {t('f.moisture')} {fmt.percent(q.moisturePct)}</span>
                    </div>
                    <Sub>{q.tester} · {t('f.retestOn')} {fmt.date(q.retestOn)}{q.note ? ` · ${q.note}` : ''}</Sub>
                  </li>
                ))}
              </ul>
            )}
            {tab === 'batches' && (
              <ul className="divide-y divide-divider rounded-xl border border-line text-[13px]">
                {lot.batches.length === 0 && <li className="px-3 py-4 text-center text-ink-3">{t('common.noRows')}</li>}
                {lot.batches.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <Code>{b.number}</Code>
                    <span>{b.item}</span>
                    <span className="text-xs text-ink-3">{fmt.date(b.packedOn)}</span>
                    <span className="tabular ml-auto text-xs">{t('stock.leftOfMade', { left: fmt.number(b.left), made: fmt.number(b.made) })}</span>
                  </li>
                ))}
              </ul>
            )}
            {tab === 'history' && (
              <ol className="flex flex-col gap-2 text-[13px]">
                {lot.history.map((h, i) => (
                  <li key={i} className="border-l-2 border-line pl-3">
                    <p>{h.text}</p>
                    <Sub>{h.by} · {fmt.dateTime(h.at)}</Sub>
                  </li>
                ))}
              </ol>
            )}
          </Tabs>
        </div>
      )}
      <ReasonDialog
        open={!!changing}
        onClose={() => setChanging(null)}
        title={changing === 'stopped' ? t('stock.stopLot') : changing === 'recalled' ? t('stock.recallLot') : t('stock.reopenLot')}
        description={changing === 'stopped' ? t('stock.stopNote') : changing === 'recalled' ? t('stock.recallNote') : t('stock.reopenNote')}
        confirmLabel={changing === 'open' ? t('stock.reopenLot') : changing === 'recalled' ? t('stock.recallLot') : t('stock.stopLot')}
        variant={changing === 'open' ? 'primary' : 'danger'}
        reasonLabel={t('f.note')}
        onConfirm={changeStatus}
      />
    </Modal>
  )
}
