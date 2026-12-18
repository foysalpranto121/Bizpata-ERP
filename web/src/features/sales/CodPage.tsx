import { useQuery } from '@tanstack/react-query'
import { Banknote } from 'lucide-react'
import { useState } from 'react'
import { dispatchApi, LIST } from '@/api/endpoints'
import type { CodCourierSummary, CodParcel, CodSettlement } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { SelectField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { Tabs } from '@/components/Tabs'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addPoisha } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { useBookOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const TABS = ['parcels', 'settlements'] as const
const COURIERS = ['pathao', 'sundarban'] as const
const PARCEL_DEFAULTS = { courier: 'pathao', settled: 'no' }

/**
 * Cash on delivery from the couriers (FR-DSP-05, FR-ACC-05): delivered parcels, what each
 * courier collected and kept as fees, and the payouts matched to the bank. Recording a payout
 * posts it to the books (money in the bank, fees as courier cost).
 */
export function CodPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'parcels')
  const summary = useQuery({ queryKey: ['cod-summary'], queryFn: dispatchApi.codSummary })
  return (
    <Stack>
      <div className="grid gap-3 md:grid-cols-2">
        {summary.isLoading
          ? [0, 1].map((i) => <Skeleton key={i} className="h-36" />)
          : (summary.data ?? []).map((c) => <CourierCard key={c.courier} item={c} />)}
      </div>
      <section className="card p-4">
        <Tabs label={t('nav.woo.cod')} value={tab} onChange={setTab} tabs={[{ id: 'parcels', label: t('cod.parcels') }, { id: 'settlements', label: t('cod.settlements') }]}>
          {tab === 'parcels' ? <ParcelsTab /> : <SettlementsTab />}
        </Tabs>
      </section>
    </Stack>
  )
}

function CourierCard({ item: c }: { item: CodCourierSummary }) {
  const { t, tk, fmt } = useI18n()
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">{tk(`enum.courier.${c.courier}`)}</h2>
        <span className="text-xs text-ink-2">{t('cod.delivered', { n: c.delivered })}</span>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
        <div className="tile bg-inset p-2.5">
          <dt className="text-xs text-ink-2">{t('cod.collected')}</dt>
          <dd className="tabular font-semibold">{fmt.money(c.collected)}</dd>
        </div>
        <div className="tile bg-inset p-2.5">
          <dt className="text-xs text-ink-2">{t('cod.fees')}</dt>
          <dd className="tabular font-semibold">{fmt.money(c.fees)}</dd>
        </div>
        <div className="tile bg-inset p-2.5">
          <dt className="text-xs text-ink-2">{t('cod.net')}</dt>
          <dd className="tabular font-semibold">{fmt.money(c.net)}</dd>
        </div>
      </dl>
      <p className={c.unsettledParcels ? 'mt-3 text-[13px] font-semibold text-[#8a5a00]' : 'mt-3 text-[13px] text-primary'}>
        {c.unsettledParcels ? t('cod.waiting', { n: c.unsettledParcels, amount: fmt.money(c.unsettledNet) }) : t('cod.allPaid')}
      </p>
    </div>
  )
}

function ParcelsTab() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const post = can(PERM.postVoucher)
  const { params, query } = usePagedList('cod-parcels', dispatchApi.codParcels, PARCEL_DEFAULTS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [settling, setSettling] = useState(false)
  const rows = query.data?.items ?? []
  const chosen = rows.filter((p) => selected.has(p.id) && !p.settlement)
  const courier = params.get('courier') as (typeof COURIERS)[number]

  const columns: Column<CodParcel>[] = [
    { key: 'cn', header: t('cod.consignment'), nowrap: true, cell: (p) => <><Code>{p.consignmentNo}</Code><Sub>{p.order}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (p) => p.customer },
    { key: 'on', header: t('cod.deliveredOn'), nowrap: true, cell: (p) => fmt.date(p.deliveredOn) },
    { key: 'collected', header: t('cod.collected'), align: 'right', cell: (p) => <Money value={p.collected} /> },
    { key: 'fee', header: t('cod.fee'), align: 'right', cell: (p) => <Money value={p.fee} className="text-ink-2" /> },
    { key: 'net', header: t('cod.net'), align: 'right', cell: (p) => <Money value={p.net} strong /> },
    { key: 'settlement', header: t('cod.payout'), cell: (p) => (p.settlement ? <Code>{p.settlement}</Code> : <span className="text-xs font-semibold text-[#8a5a00]">{t('cod.notPaid')}</span>) },
  ]

  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('cod.search')} />
        <FilterSelect label={t('f.courier')} value={courier} onChange={(c) => { setSelected(new Set()); params.set({ courier: c }) }} options={COURIERS.map((c) => ({ value: c, label: tk(`enum.courier.${c}`) }))} />
        <FilterSelect
          label={t('cod.paidOut')}
          value={params.get('settled')}
          onChange={(settled) => { setSelected(new Set()); params.set({ settled }) }}
          options={[{ value: 'no', label: t('cod.notPaid') }, { value: 'yes', label: t('cod.paid') }, { value: 'all', label: t('common.all') }]}
        />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto flex items-end gap-2">
          {post && (
            <Button disabled={!chosen.length} onClick={() => setSettling(true)}>
              <Banknote aria-hidden className="size-4" />
              {chosen.length ? t('cod.recordN', { n: chosen.length }) : t('cod.record')}
            </Button>
          )}
          <ExportButton path={LIST.codParcels} fileName={`cod-${courier}`} query={params.query} />
        </div>
      </Toolbar>
      {post && <p className="text-xs text-ink-3">{t('cod.pickHint')}</p>}
      <DataTable
        label={t('cod.parcels')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(p) => p.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        selected={post ? selected : undefined}
        onSelectedChange={post ? setSelected : undefined}
        canSelect={(p) => !p.settlement}
      />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {settling && <SettleForm courier={courier} parcels={chosen} onClose={() => setSettling(false)} onDone={() => setSelected(new Set())} />}
    </Stack>
  )
}

function SettleForm({ courier, parcels, onClose, onDone }: { courier: (typeof COURIERS)[number]; parcels: CodParcel[]; onClose: () => void; onDone: () => void }) {
  const { t, tk, fmt } = useI18n()
  const banks = useBookOptions().filter((b) => b.value !== '1100')
  const [bank, setBank] = useState('1110')
  const collected = addPoisha(0, ...parcels.map((p) => p.collected))
  const fees = addPoisha(0, ...parcels.map((p) => p.fee))
  const net = addPoisha(0, ...parcels.map((p) => p.net))
  return (
    <FormModal
      onClose={onClose}
      title={t('cod.settleTitle', { courier: tk(`enum.courier.${courier}`) })}
      description={t('cod.settleBody')}
      submitLabel={t('cod.settleSave')}
      success={(s: CodSettlement) => t('cod.settledDone', { number: s.number, amount: fmt.money(s.net) })}
      invalidate={[['cod-parcels'], ['cod-settlements'], ['cod-summary'], ['books'], ['book'], ['day-book'], ['reconciliation'], ['parcels']]}
      onSubmit={() => dispatchApi.settle(courier, parcels.map((p) => p.id), bank)}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
            {[
              [t('cod.parcels'), fmt.number(parcels.length)],
              [t('cod.collected'), fmt.money(collected)],
              [t('cod.fees'), fmt.money(fees)],
              [t('cod.net'), fmt.money(net)],
            ].map(([label, value]) => (
              <div key={label} className="tile bg-inset p-2.5">
                <dt className="text-xs text-ink-2">{label}</dt>
                <dd className="tabular font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <SelectField label={t('cod.bank')} value={bank} onChange={setBank} options={banks} error={errors.bankCode} hint={t('cod.bankHint')} />
          <Note>{t('cod.postsNote', { net: fmt.money(net), fees: fmt.money(fees) })}</Note>
        </>
      )}
    </FormModal>
  )
}

function SettlementsTab() {
  const { t, tk, fmt } = useI18n()
  const { params, query } = usePagedList('cod-settlements', dispatchApi.codSettlements)
  const columns: Column<CodSettlement>[] = [
    { key: 'number', header: t('cod.payout'), nowrap: true, cell: (s) => <><Code>{s.number}</Code><Sub>{fmt.date(s.date)}</Sub></> },
    { key: 'courier', header: t('f.courier'), cell: (s) => tk(`enum.courier.${s.courier}`) },
    { key: 'parcels', header: t('cod.parcels'), align: 'right', cell: (s) => fmt.number(s.parcels) },
    { key: 'collected', header: t('cod.collected'), align: 'right', cell: (s) => <Money value={s.collected} /> },
    { key: 'fees', header: t('cod.fees'), align: 'right', cell: (s) => <Money value={s.fees} className="text-ink-2" /> },
    { key: 'net', header: t('cod.net'), align: 'right', cell: (s) => <Money value={s.net} strong /> },
    { key: 'bank', header: t('cod.bank'), cell: (s) => s.bankAccount },
    { key: 'by', header: t('f.maker'), cell: (s) => <span className="text-xs text-ink-2">{s.by}</span> },
  ]
  return (
    <Stack>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('cod.searchPayout')} />
        <FilterSelect label={t('f.courier')} value={params.get('courier')} onChange={(courier) => params.set({ courier })} allLabel="" options={COURIERS.map((c) => ({ value: c, label: tk(`enum.courier.${c}`) }))} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto">
          <ExportButton path={LIST.codSettlements} fileName="cod-payouts" query={params.query} />
        </div>
      </Toolbar>
      <DataTable label={t('cod.settlements')} columns={columns} rows={query.data?.items} rowKey={(s) => s.id} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
    </Stack>
  )
}
