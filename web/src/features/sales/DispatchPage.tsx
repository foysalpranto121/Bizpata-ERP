import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Ban, Hand, PackageCheck, Pause, Play, RefreshCw, Send, Truck, Wrench } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { dispatchApi, LIST } from '@/api/endpoints'
import type { Courier, Parcel } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useAreaOptions } from '../common/lookups'
import { Code, ExportButton, History, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const STAGES = ['waiting', 'printed', 'packed', 'sent', 'delivered', 'returnPending', 'held', 'retrying', 'failed', 'cancelled'] as const
const BEFORE_SENT = new Set(['waiting', 'printed', 'packed'])
const COURIERS: readonly Courier[] = ['pathao', 'sundarban', 'hand']

/**
 * Dispatch queue (FR-DSP-01 to 05, 09, FR-ONE-06): every confirmed invoice has one parcel that
 * moves waiting → printed → packed → sent → delivered. Pathao parcels are booked in one click,
 * each separately; Sundarban parcels are marked with their numbers; held parcels never move.
 */
export function DispatchPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const edit = can(PERM.dispatch)
  const toast = useToast()
  const queryClient = useQueryClient()
  const { params, query } = usePagedList('parcels', dispatchApi.parcels)
  const [openId, setOpenId] = useOpenParam()
  const divisions = useAreaOptions('division')
  const districts = useAreaOptions('district', params.get('divisionId') || undefined)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [marking, setMarking] = useState<Parcel[] | null>(null)
  const counts = query.data?.summary ?? {}
  const rows = query.data?.items ?? []
  const chosen = rows.filter((p) => selected.has(p.id))
  const open = rows.find((p) => p.id === openId) ?? null
  const stage = params.get('stage')

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['parcels'] })
    void queryClient.invalidateQueries({ queryKey: ['printable'] })
    void queryClient.invalidateQueries({ queryKey: ['orders'] })
  }
  async function bulk(work: () => Promise<string>) {
    setBusy(true)
    try {
      toast.success(await work())
      setSelected(new Set())
    } catch (error) {
      toast.error(error)
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const pathao = chosen.filter((p) => p.courier === 'pathao' && p.booking !== 'booked' && BEFORE_SENT.has(p.stage) && !p.held)
  const sundarban = chosen.filter((p) => p.courier === 'sundarban' && p.booking !== 'booked' && BEFORE_SENT.has(p.stage) && !p.held)
  const toPack = chosen.filter((p) => p.stage === 'printed' && !p.held)
  const toSend = chosen.filter((p) => p.stage === 'packed' && !p.held && (p.courier === 'hand' || p.booking === 'booked'))

  const columns: Column<Parcel>[] = [
    { key: 'order', header: t('f.invoice'), cell: (p) => <><Code>{p.order.number}</Code><Sub>{fmt.date(p.order.date)}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (p) => <><span className="font-semibold">{p.customer.name}</span><Sub>{p.customer.phone} · {p.district}</Sub></> },
    { key: 'address', header: t('dsp.address'), cell: (p) => <span className="line-clamp-2 max-w-[220px] text-xs text-ink-2">{p.address}</span> },
    {
      key: 'courier',
      header: t('f.courier'),
      cell: (p) => (
        <>
          {tk(`enum.courier.${p.courier}`)}
          <Sub>{p.consignmentNo ? <span className="tabular">{p.consignmentNo}</span> : p.deliveryOn ? t('dsp.onDay', { date: fmt.date(p.deliveryOn) }) : t('dsp.sameDay')}</Sub>
        </>
      ),
    },
    {
      key: 'stage',
      header: t('dsp.stage'),
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge status={p.stage} />
          {p.held && <StatusBadge status="held" />}
          {p.courier !== 'hand' && BEFORE_SENT.has(p.stage) && <StatusBadge status={p.booking} />}
        </div>
      ),
    },
    { key: 'cash', header: t('dsp.cashToCollect'), align: 'right', cell: (p) => (p.terms === 'credit' ? <span className="text-xs text-ink-3">{t('dsp.credit')}</span> : <Money value={p.cashToCollect} strong />) },
    { key: 'packets', header: t('order.packets'), align: 'right', cell: (p) => <span className="tabular">{fmt.number(p.packets)}</span> },
  ]

  return (
    <Stack>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('dsp.stage')}>
        <StageChip label={t('order.allStatuses')} count={counts.all} active={!stage} onClick={() => params.set({ stage: '' })} />
        {STAGES.map((s) => (
          <StageChip key={s} label={tk(`dsp.stage.${s}`)} count={counts[s]} active={stage === s} tone={s === 'held' || s === 'failed' || s === 'returnPending' ? 'bad' : undefined} onClick={() => params.set({ stage: s })} />
        ))}
      </div>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('dsp.search')} />
            <FilterSelect label={t('f.courier')} value={params.get('courier')} onChange={(courier) => params.set({ courier })} allLabel="" options={COURIERS.map((c) => ({ value: c, label: tk(`enum.courier.${c}`) }))} />
            <FilterSelect label={t('enum.areaLevel.division')} value={params.get('divisionId')} onChange={(divisionId) => params.set({ divisionId, districtId: '' })} allLabel="" options={divisions} />
            <FilterSelect label={t('enum.areaLevel.district')} value={params.get('districtId')} onChange={(districtId) => params.set({ districtId })} allLabel="" options={districts} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <div className="ml-auto flex items-end gap-2">
              {edit && (
                <Button variant="outline" disabled={busy} onClick={() => bulk(async () => t('dsp.refreshed', { count: fmt.number((await dispatchApi.refreshStatuses()).updated) }))}>
                  <RefreshCw aria-hidden className="size-4" />
                  {t('dsp.refresh')}
                </Button>
              )}
              <ExportButton path={LIST.parcels} fileName="dispatch-queue" query={params.query} />
            </div>
          </Toolbar>
          <DataTable
            label={t('nav.sales.dispatch')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(p) => p.id}
            loading={query.isLoading}
            error={query.error}
            selected={edit ? selected : undefined}
            onSelectedChange={edit ? setSelected : undefined}
            onRowClick={(p) => setOpenId(p.id)}
            rowClassName={(p) => (p.held ? 'bg-danger/5' : p.booking === 'failed' ? 'bg-warm/60' : undefined)}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>

      {edit && chosen.length > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
          <span className="mr-2 text-[13px]">{t('dsp.chosen', { count: fmt.number(chosen.length) })}</span>
          <Button disabled={busy || pathao.length === 0} onClick={() => bulk(async () => {
            const r = await dispatchApi.bookPathao(pathao.map((p) => p.id))
            return r.retrying.length ? t('dsp.bookedSome', { booked: fmt.number(r.booked.length), retrying: fmt.number(r.retrying.length) }) : t('dsp.booked', { count: fmt.number(r.booked.length) })
          })}>
            <Truck aria-hidden className="size-4" />
            {t('dsp.bookPathao', { count: fmt.number(pathao.length) })}
          </Button>
          <Button variant="outline" disabled={busy || sundarban.length === 0} onClick={() => setMarking(sundarban)}>
            <Hand aria-hidden className="size-4" />
            {t('dsp.markSundarban', { count: fmt.number(sundarban.length) })}
          </Button>
          <Button variant="outline" disabled={busy || toPack.length === 0} onClick={() => bulk(async () => t('dsp.moved', { count: fmt.number((await dispatchApi.advance(toPack.map((p) => p.id), 'packed')).moved) }))}>
            <PackageCheck aria-hidden className="size-4" />
            {t('dsp.markPacked', { count: fmt.number(toPack.length) })}
          </Button>
          <Button variant="outline" disabled={busy || toSend.length === 0} onClick={() => bulk(async () => t('dsp.moved', { count: fmt.number((await dispatchApi.advance(toSend.map((p) => p.id), 'sent')).moved) }))}>
            <Send aria-hidden className="size-4" />
            {t('dsp.markSent', { count: fmt.number(toSend.length) })}
          </Button>
          <span className="ml-auto text-xs text-ink-3">{t('dsp.bulkHint')}</span>
        </div>
      )}

      {open && <ParcelDrawer parcel={open} edit={edit} onClose={() => setOpenId(null)} onChanged={refresh} />}
      {marking && <SundarbanForm parcels={marking} onClose={() => setMarking(null)} onDone={() => { setSelected(new Set()); refresh() }} />}
    </Stack>
  )
}

function StageChip({ label, count, active, tone, onClick }: { label: string; count: number | undefined; active: boolean; tone?: 'bad'; onClick: () => void }) {
  const { fmt } = useI18n()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold',
        active ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink',
      )}
    >
      {label}
      <span className={clsx('tabular rounded-full px-1.5 text-[11px]', active ? 'bg-white/20' : tone === 'bad' && count ? 'bg-danger/10 text-danger' : 'bg-inset')}>{fmt.number(count ?? 0)}</span>
    </button>
  )
}

/** Sundarban is booked by hand: type each parcel's number (FR-ONE-06). */
function SundarbanForm({ parcels, onClose, onDone }: { parcels: Parcel[]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const [numbers, setNumbers] = useState<Record<string, string>>({})
  return (
    <FormModal
      onClose={onClose}
      title={t('dsp.sundarbanTitle')}
      description={t('dsp.sundarbanBody')}
      submitLabel={t('common.save')}
      success={t('dsp.sundarbanDone')}
      onSubmit={() => dispatchApi.markSundarban(parcels.map((p) => p.id), numbers)}
      onDone={onDone}
    >
      {({ errors }) => (
        <div className="grid gap-2">
          {parcels.map((p) => (
            <TextField key={p.id} label={`${p.order.number} · ${p.customer.name}`} value={numbers[p.id] ?? ''} onChange={(v) => setNumbers((prev) => ({ ...prev, [p.id]: v }))} error={errors[p.id]} required />
          ))}
        </div>
      )}
    </FormModal>
  )
}

function ParcelDrawer({ parcel: p, edit, onClose, onChanged }: { parcel: Parcel; edit: boolean; onClose: () => void; onChanged: () => void }) {
  const { t, tk, fmt } = useI18n()
  const toast = useToast()
  const [dialog, setDialog] = useState<null | 'hold' | 'release' | 'cancel' | 'fix'>(null)
  const beforeSent = BEFORE_SENT.has(p.stage)
  const act = async (work: () => Promise<unknown>, done: string) => {
    await work()
    toast.success(done)
    onChanged()
  }
  return (
    <Modal open side onClose={onClose} title={`${t('dsp.parcel')} · ${p.order.number}`} description={`${p.customer.name} · ${tk(`enum.courier.${p.courier}`)}`}>
      <Stack>
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge status={p.stage} />
          {p.held && <StatusBadge status="held" />}
          {p.courier !== 'hand' && <StatusBadge status={p.booking} />}
          {p.booking === 'retrying' && p.nextTryAt && <span className="text-xs text-ink-3">{t('dsp.nextTry', { time: fmt.time(p.nextTryAt), n: fmt.digits(p.attempts) })}</span>}
        </div>
        {p.held && p.holdReason && <Note tone="bad">{t('dsp.heldBecause', { reason: p.holdReason })}</Note>}
        {p.booking === 'failed' && <Note tone="warn">{t('dsp.failedNote')}</Note>}
        <DetailList
          items={[
            { label: t('f.customer'), value: <>{p.customer.name}<Sub>{p.customer.phone} · {tk(`enum.category.${p.customer.category}`)}</Sub></> },
            { label: t('dsp.address'), value: <>{p.address}<Sub>{[p.territory, p.district, p.division].filter(Boolean).join(' · ')}</Sub></> },
            { label: t('order.deliveryOn'), value: p.deliveryOn ? fmt.date(p.deliveryOn) : t('dsp.sameDay') },
            { label: t('dsp.consignment'), value: p.consignmentNo ? <Code>{p.consignmentNo}</Code> : '—' },
            { label: t('dsp.cashToCollect'), value: p.terms === 'credit' ? t('dsp.credit') : <Money value={p.cashToCollect} strong /> },
            { label: t('f.total'), value: <><Money value={p.total} /><Sub>{t('order.packets')}: {fmt.number(p.packets)}</Sub></> },
            Number(p.codCollected) > 0 && { label: t('dsp.codCollected'), value: <Money value={p.codCollected} /> },
            Number(p.fee) > 0 && { label: t('dsp.fee'), value: <Money value={p.fee} /> },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Link to={`/sales/orders?open=${p.order.id}`} className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-inset">{t('dsp.openOrder')}</Link>
          {p.stage === 'returned' && (
            <Link to={`/sales/returns?order=${p.order.id}`} className="inline-flex h-8 items-center rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-inset">{t('order.toReturn')}</Link>
          )}
        </div>
        {edit && beforeSent && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button variant="outline" onClick={() => setDialog('fix')}><Wrench aria-hidden className="size-4" />{t('dsp.fix')}</Button>
            {p.held ? (
              <Button variant="outline" onClick={() => setDialog('release')}><Play aria-hidden className="size-4" />{t('dsp.release')}</Button>
            ) : (
              <Button variant="outline" onClick={() => setDialog('hold')}><Pause aria-hidden className="size-4" />{t('dsp.hold')}</Button>
            )}
            {p.courier === 'pathao' && (p.booking === 'failed' || p.booking === 'retrying') && !p.held && (
              <Button variant="outline" onClick={() => act(() => dispatchApi.rebook(p.id), t('dsp.rebooked')).catch(toast.error)}><RefreshCw aria-hidden className="size-4" />{t('dsp.rebook')}</Button>
            )}
            <Button variant="ghost" className="ml-auto text-danger" onClick={() => setDialog('cancel')}><Ban aria-hidden className="size-4" />{t('dsp.cancel')}</Button>
          </div>
        )}
        <History entries={p.events} />
      </Stack>
      <ReasonDialog open={dialog === 'hold'} onClose={() => setDialog(null)} title={t('dsp.holdTitle', { number: p.order.number })} description={t('dsp.holdBody')} confirmLabel={t('dsp.hold')} onConfirm={(reason) => act(() => dispatchApi.hold(p.id, reason), t('dsp.heldDone'))} />
      <ReasonDialog open={dialog === 'release'} onClose={() => setDialog(null)} title={t('dsp.releaseTitle', { number: p.order.number })} confirmLabel={t('dsp.release')} onConfirm={(reason) => act(() => dispatchApi.release(p.id, reason), t('dsp.releasedDone'))} />
      <ReasonDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} title={t('dsp.cancelTitle', { number: p.order.number })} description={t('dsp.cancelBody')} confirmLabel={t('dsp.cancel')} variant="danger" onConfirm={(reason) => act(() => dispatchApi.cancel(p.id, reason), t('dsp.cancelledDone'))} />
      {dialog === 'fix' && <FixForm parcel={p} onClose={() => setDialog(null)} onDone={onChanged} />}
    </Modal>
  )
}

/** Fix address, courier or day before sending; every change logged with its reason (FR-DSP-03). */
function FixForm({ parcel: p, onClose, onDone }: { parcel: Parcel; onClose: () => void; onDone: () => void }) {
  const { t, tk } = useI18n()
  const [address, setAddress] = useState(p.address)
  const [courier, setCourier] = useState<Courier>(p.courier)
  const [deliveryOn, setDeliveryOn] = useState(p.deliveryOn ?? '')
  const [reason, setReason] = useState('')
  return (
    <FormModal
      onClose={onClose}
      title={t('dsp.fixTitle', { number: p.order.number })}
      submitLabel={t('common.save')}
      success={t('dsp.fixedDone')}
      onSubmit={() => dispatchApi.fix(p.id, { address, courier, deliveryOn: deliveryOn || null, reason })}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <TextAreaField label={t('dsp.address')} value={address} onChange={setAddress} rows={2} required error={errors.address} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t('f.courier')} value={courier} onChange={(v) => setCourier(v as Courier)} options={COURIERS.map((c) => ({ value: c, label: tk(`enum.courier.${c}`) }))} hint={courier !== p.courier ? t('dsp.courierChangeHint') : undefined} />
            <TextField label={t('order.deliveryOn')} type="date" min={todayInDhaka()} value={deliveryOn} onChange={setDeliveryOn} hint={t('dsp.emptySameDay')} />
          </div>
          <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} required error={errors.reason} hint={t('common.reasonHint')} />
        </>
      )}
    </FormModal>
  )
}
