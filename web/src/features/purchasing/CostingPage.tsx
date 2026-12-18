import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Calculator, Plus, ReceiptText, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LIST, purchasingApi } from '@/api/endpoints'
import type { Bill, CostHead, CostingQueueRow, CostingRun, CostingState } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DataTable, type Column } from '@/components/DataTable'
import { MoneyField, SelectField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { useToast } from '@/components/toast'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha, parseTakaInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const TABS = ['costing', 'bills'] as const
const HEADS: CostHead[] = ['goods', 'freight', 'insurance', 'duty', 'cnf', 'transport', 'bank', 'other']
const STATE_TONE: Record<CostingState, 'neutral' | 'warn' | 'bad' | 'good' | 'info'> = { no_bills: 'neutral', ready: 'info', blocked: 'bad', late_bill: 'warn', done: 'good' }

/**
 * Bills and landed costing (FR-PUR-03, 04). Bills carry real costs by head; a costing run
 * spreads bills minus the estimate over the shipment's lots by weight or value, revalues seed
 * still in bulk, sends the rest to 5110 and clears 2150. A late bill needs a rerun. Only
 * officers who may see costs open this screen (NFR-SEC-02).
 */
export function CostingPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'costing')
  const [billFor, setBillFor] = useState<string | null>(null)
  return (
    <Stack>
      <Tabs
        label={t('nav.purchase.costing')}
        tabs={[
          { id: 'costing', label: t('lc.tabCosting') },
          { id: 'bills', label: t('lc.tabBills') },
        ]}
        value={tab}
        onChange={setTab}
      >
        {tab === 'costing' ? <CostingTab onAddBill={setBillFor} /> : <BillsTab onAddBill={() => setBillFor('')} />}
      </Tabs>
      {billFor !== null && <BillForm shipmentId={billFor} onClose={() => setBillFor(null)} />}
    </Stack>
  )
}

// ---------------------------------------------------------------- costing

function CostingTab({ onAddBill }: { onAddBill: (shipmentId: string) => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const canEdit = can(PERM.editPurchasing)
  const queue = useQuery({ queryKey: ['costing-queue'], queryFn: () => purchasingApi.costingQueue({ pageSize: 100 }) })
  const { params, query } = usePagedList('costings', purchasingApi.costings)
  const [running, setRunning] = useState<CostingQueueRow | null>(null)
  const [shown, setShown] = useState<CostingRun | null>(null)

  const queueColumns: Column<CostingQueueRow>[] = [
    {
      key: 'shipment',
      header: t('pur.shipment'),
      cell: (r) => (
        <>
          <Code>{r.shipment.number}</Code>
          <Sub>{r.po.number}{r.supplier ? ` · ${r.supplier.name}` : ''}</Sub>
        </>
      ),
    },
    { key: 'received', header: t('pur.receivedOn'), nowrap: true, cell: (r) => (r.receivedOn ? fmt.date(r.receivedOn) : '—') },
    {
      key: 'lots',
      header: t('pur.lots'),
      className: 'min-w-[210px]',
      cell: (r) => (
        <ul className="text-xs">
          {r.lots.map((l) => (
            <li key={l.lotNo}><Code>{l.lotNo}</Code> {l.variety} · {fmt.kg(l.kg)}</li>
          ))}
        </ul>
      ),
    },
    { key: 'est', header: t('lc.estimate'), align: 'right', cell: (r) => <Money value={r.estimated} /> },
    { key: 'bills', header: t('lc.bills'), align: 'right', cell: (r) => <Money value={r.billsTotal} /> },
    { key: 'costed', header: t('lc.spread'), align: 'right', cell: (r) => (r.runs ? <><Money value={r.costed} /><Sub>{t('lc.nRuns', { n: fmt.digits(r.runs) })}</Sub></> : <span className="text-ink-3">—</span>) },
    { key: 'pending', header: t('lc.toSpread'), align: 'right', cell: (r) => (comparePoisha(r.pending, 0) === 0 ? <span className="text-ink-3">—</span> : <Money value={r.pending} strong />) },
    {
      key: 'state',
      header: t('f.status'),
      cell: (r) => (
        <>
          <StatusBadge status={r.state} tone={STATE_TONE[r.state]} label={tk(`lc.state.${r.state}`)} />
          {r.blockedBy.length > 0 && <Sub>{t('lc.heldBy', { jobs: r.blockedBy.join(', ') })}</Sub>}
        </>
      ),
    },
    {
      key: 'act',
      header: <span className="sr-only">{t('common.actions')}</span>,
      align: 'right',
      cell: (r) =>
        !canEdit ? null : r.state === 'ready' || r.state === 'late_bill' ? (
          <Button size="sm" onClick={() => setRunning(r)}>
            <Calculator aria-hidden className="size-3.5" />
            {r.state === 'late_bill' ? t('lc.rerun') : t('lc.run')}
          </Button>
        ) : r.state === 'no_bills' || r.state === 'done' ? (
          <Button size="sm" variant="outline" onClick={() => onAddBill(r.shipment.id)}>
            <Plus aria-hidden className="size-3.5" />
            {r.state === 'done' ? t('lc.lateBill') : t('lc.addBill')}
          </Button>
        ) : null,
    },
  ]

  const runColumns: Column<CostingRun>[] = [
    { key: 'no', header: t('f.number'), nowrap: true, cell: (c) => (<><Code>{c.number}</Code><Sub>{fmt.date(c.date)} · {c.by}</Sub></>) },
    { key: 'shipment', header: t('pur.shipment'), cell: (c) => (<><Code>{c.shipment.number}</Code>{c.previous && <Sub>{t('lc.addsTo', { run: c.previous })}</Sub>}</>) },
    { key: 'method', header: t('lc.method'), cell: (c) => tk(`lc.by.${c.method}`) },
    { key: 'bills', header: t('lc.bills'), align: 'right', cell: (c) => <Money value={c.billsTotal} /> },
    { key: 'est', header: t('lc.estimate'), align: 'right', cell: (c) => <Money value={c.estimated} /> },
    { key: 'diff', header: t('lc.difference'), align: 'right', cell: (c) => <Money value={c.difference} strong /> },
    { key: 'sales', header: t('lc.toSales'), align: 'right', cell: (c) => <Money value={c.toCostOfSales} /> },
  ]

  return (
    <Stack>
      <section className="card p-4">
        <h2 className="mb-1 font-display text-base font-bold">{t('lc.queueTitle')}</h2>
        <p className="mb-3 text-xs text-ink-3">{t('lc.rule')}</p>
        <DataTable
          label={t('lc.queueTitle')}
          columns={queueColumns}
          rows={queue.data?.items}
          rowKey={(r) => r.shipment.id}
          loading={queue.isLoading}
          error={queue.error}
          onRetry={() => void queue.refetch()}
          empty={t('lc.queueEmpty')}
          minWidth={1100}
        />
      </section>
      <section className="card p-4">
        <Toolbar className="mb-3">
          <h2 className="font-display text-base font-bold">{t('lc.runsTitle')}</h2>
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('lc.runSearch')} />
          <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
          <div className="ml-auto"><ExportButton path={LIST.costings} fileName="costing-runs" query={params.query} /></div>
        </Toolbar>
        <DataTable
          label={t('lc.runsTitle')}
          columns={runColumns}
          rows={query.data?.items}
          rowKey={(c) => c.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          onRowClick={setShown}
          minWidth={900}
        />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </section>
      {running && <RunDialog row={running} onClose={() => setRunning(null)} onDone={setShown} />}
      {shown && <RunDetail run={shown} onClose={() => setShown(null)} />}
    </Stack>
  )
}

function RunDialog({ row, onClose, onDone }: { row: CostingQueueRow; onClose: () => void; onDone: (run: CostingRun) => void }) {
  const { t } = useI18n()
  const toast = useToast()
  const client = useQueryClient()
  const [method, setMethod] = useState<'weight' | 'value'>('weight')
  const rerun = row.state === 'late_bill'
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={t(rerun ? 'lc.rerunTitle' : 'lc.runTitle', { number: row.shipment.number })}
      description={t(rerun ? 'lc.rerunBody' : 'lc.runBody')}
      confirmLabel={rerun ? t('lc.rerun') : t('lc.run')}
      onConfirm={async () => {
        const run = await purchasingApi.runCosting(row.shipment.id, method)
        toast.success(t('lc.ran', { number: run.number }))
        for (const key of [['costing-queue'], ['costings'], ['day-book'], ['vouchers'], ['report'], ['lots'], ['real-stock']]) void client.invalidateQueries({ queryKey: key })
        onClose()
        onDone(run)
      }}
    >
      <Stack>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div><dt className="text-xs text-ink-3">{t('lc.bills')}</dt><dd><Money value={row.billsTotal} /></dd></div>
          <div><dt className="text-xs text-ink-3">{rerun ? t('lc.spread') : t('lc.estimate')}</dt><dd><Money value={rerun ? addPoisha(row.estimated, row.costed) : row.estimated} /></dd></div>
          <div><dt className="text-xs text-ink-3">{t('lc.toSpread')}</dt><dd><Money value={row.pending} strong /></dd></div>
        </dl>
        <SelectField
          label={t('lc.method')}
          value={method}
          onChange={(v) => setMethod(v === 'value' ? 'value' : 'weight')}
          options={[{ value: 'weight', label: t('lc.by.weight') }, { value: 'value', label: t('lc.by.value') }]}
          hint={t(method === 'weight' ? 'lc.weightHint' : 'lc.valueHint')}
        />
      </Stack>
    </ConfirmDialog>
  )
}

function RunDetail({ run, onClose }: { run: CostingRun; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const columns: Column<CostingRun['lots'][number]>[] = [
    { key: 'lot', header: t('f.lot'), cell: (l) => (<><Code>{l.lotNo}</Code><Sub>{l.variety}</Sub></>) },
    { key: 'kg', header: t('lc.kg'), align: 'right', cell: (l) => <span className="tabular">{fmt.kg(l.kg)}</span> },
    { key: 'share', header: t('lc.share'), align: 'right', cell: (l) => <Money value={l.share} strong /> },
    { key: 'perKg', header: t('lc.perKg'), align: 'right', cell: (l) => <Money value={l.perKg} /> },
    { key: 'bulk', header: t('lc.stillBulk'), align: 'right', cell: (l) => <span className="tabular">{fmt.kg(l.stillInBulkKg)}</span> },
  ]
  return (
    <Modal open onClose={onClose} size="lg" title={t('lc.runOf', { number: run.number, shipment: run.shipment.number })} description={`${fmt.date(run.date)} · ${tk(`lc.by.${run.method}`)} · ${run.by}`}>
      <Stack>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-ink-3">{t('lc.bills')}</dt><dd><Money value={run.billsTotal} /></dd></div>
          <div><dt className="text-xs text-ink-3">{t('lc.estimate')}</dt><dd><Money value={run.estimated} /></dd></div>
          <div><dt className="text-xs text-ink-3">{t('lc.difference')}</dt><dd><Money value={run.difference} strong /></dd></div>
          <div><dt className="text-xs text-ink-3">{t('lc.toSales')}</dt><dd><Money value={run.toCostOfSales} /></dd></div>
        </dl>
        {run.previous && <Note>{t('lc.addsToLong', { run: run.previous })}</Note>}
        <DataTable label={t('pur.lots')} columns={columns} rows={run.lots} rowKey={(l) => l.lotNo} minWidth={520} />
        <p className="text-xs text-ink-3">{t('lc.posting')}</p>
      </Stack>
    </Modal>
  )
}

// ---------------------------------------------------------------- bills

function BillsTab({ onAddBill }: { onAddBill: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('bills', purchasingApi.bills)
  const shipments = useShipmentOptions()
  const columns: Column<Bill>[] = [
    { key: 'no', header: t('f.number'), nowrap: true, cell: (b) => (<><Code>{b.number}</Code><Sub>{fmt.date(b.date)}</Sub></>) },
    { key: 'party', header: t('lc.party'), cell: (b) => b.party?.name ?? '—' },
    { key: 'shipment', header: t('pur.shipment'), cell: (b) => (b.shipment ? <Code>{b.shipment.number}</Code> : '—') },
    {
      key: 'heads',
      header: t('lc.heads'),
      cell: (b) => (
        <ul className="flex flex-wrap gap-1">
          {b.heads.map((h) => (
            <li key={h.head} className="rounded-full bg-inset px-2 py-0.5 text-[11px]">
              {tk(`lc.head.${h.head}`)} <span className="tabular font-semibold">{fmt.money(h.amount)}</span>
            </li>
          ))}
        </ul>
      ),
    },
    { key: 'total', header: t('f.total'), align: 'right', cell: (b) => <Money value={b.total} strong /> },
    { key: 'status', header: t('f.status'), cell: (b) => <StatusBadge status={b.status} /> },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('lc.billSearch')} />
        <FilterSelect label={t('pur.shipment')} value={params.get('shipmentId')} onChange={(shipmentId) => params.set({ shipmentId })} allLabel="" options={shipments} />
        <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={(['unpaid', 'paid'] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.bills} fileName="bills" query={params.query} />
          {can(PERM.editPurchasing) && (
            <Button onClick={onAddBill}>
              <ReceiptText aria-hidden className="size-4" />
              {t('lc.addBill')}
            </Button>
          )}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('lc.billNote')}</Note>
      <DataTable label={t('lc.tabBills')} columns={columns} rows={query.data?.items} rowKey={(b) => b.id} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} minWidth={940} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </section>
  )
}

/** Shipments past "ordered", newest first: the ones a bill can belong to. */
function useShipmentOptions() {
  const query = useQuery({ queryKey: ['shipments', 'board'], queryFn: () => purchasingApi.shipments({ pageSize: 200 }) })
  return (query.data?.items ?? []).filter((x) => x.stage !== 'ordered').map((x) => ({ value: x.id, label: `${x.number} · ${x.po.number}` }))
}

function BillForm({ shipmentId: start, onClose }: { shipmentId: string; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const shipments = useShipmentOptions()
  const [partyName, setPartyName] = useState('')
  const [shipmentId, setShipmentId] = useState(start)
  const [date, setDate] = useState(todayInDhaka())
  const [rows, setRows] = useState<Array<{ head: CostHead; amount: string }>>([{ head: 'duty', amount: '' }])
  const amounts = rows.map((r) => (r.amount.trim() ? parseTakaInput(r.amount) : null))
  const bad = amounts.some((a, i) => rows[i].amount.trim() && (a === null || comparePoisha(a, 0) <= 0))
  const total = amounts.reduce<string>((s, a) => (a ? addPoisha(s, a) : s), '0')
  const update = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const unused = HEADS.filter((h) => !rows.some((r) => r.head === h))
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('lc.addBill')}
      description={t('lc.billNote')}
      submitLabel={t('lc.saveBill')}
      disabled={!shipmentId || partyName.trim().length < 2 || bad || comparePoisha(total, 0) <= 0}
      onSubmit={() =>
        purchasingApi.addBill({
          partyName: partyName.trim(),
          shipmentId,
          date,
          heads: rows.flatMap((r, i) => (amounts[i] ? [{ head: r.head, amount: amounts[i] }] : [])),
        })
      }
      success={(b: Bill) => t('lc.billSaved', { number: b.number, total: fmt.money(b.total) })}
      invalidate={[['bills'], ['costing-queue'], ['day-book'], ['books'], ['report']]}
    >
      {({ errors }) => (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('lc.party')} value={partyName} onChange={setPartyName} required error={errors.partyName} placeholder={t('lc.partyPh')} className="sm:col-span-2" />
            <TextField label={t('f.date')} type="date" max={todayInDhaka()} value={date} onChange={setDate} required error={errors.date} />
          </div>
          <SelectField label={t('pur.shipment')} value={shipmentId} onChange={setShipmentId} options={shipments} placeholder={t('common.choose')} required error={errors.shipmentId} />
          <div className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <SelectField
                  label={t('lc.head')}
                  value={r.head}
                  onChange={(head) => update(i, { head: head as CostHead })}
                  options={[r.head, ...unused].map((h) => ({ value: h, label: tk(`lc.head.${h}`) }))}
                />
                <MoneyField label={t('f.amount')} value={r.amount} onChange={(amount) => update(i, { amount })} error={rows[i].amount.trim() && (amounts[i] === null || comparePoisha(amounts[i]!, 0) <= 0) ? t('vch.badAmount') : undefined} />
                <Button variant="ghost" aria-label={t('common.remove')} disabled={rows.length <= 1} onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            ))}
            {unused.length > 0 && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => setRows((prev) => [...prev, { head: unused[0], amount: '' }])}>
                <Plus aria-hidden className="size-3.5" />
                {t('lc.addHead')}
              </Button>
            )}
          </div>
          <p className="text-right text-sm">
            {t('f.total')} <span className="tabular font-bold">{fmt.money(total)}</span>
          </p>
          {errors.heads && <Note tone="bad">{errors.heads}</Note>}
        </>
      )}
    </FormModal>
  )
}
