import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { dispatchApi, LIST, salesApi } from '@/api/endpoints'
import type { ListQuery, Order, ReturnAction, ReturnDoc } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField, QtyStepper, TextAreaField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { SearchPicker } from '@/components/SearchPicker'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha, mulPoisha } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const ACTIONS: readonly ReturnAction[] = ['resell', 'rework']
const SENT = new Set(['sent', 'delivered', 'partial', 'returned'])

/** ?order= opens the return form for that invoice; the list itself never filters on it. */
const fetchReturns = (query: ListQuery) => salesApi.returns(Object.fromEntries(Object.entries(query).filter(([name]) => name !== 'order')))

const packetsOf = (r: ReturnDoc) => r.lines.reduce((sum, l) => sum + l.qty, 0)
const actionsOf = (r: ReturnDoc) => ACTIONS.filter((a) => r.lines.some((l) => l.action === a))

/**
 * Returns (FR-DSP-06): packets that came back are booked per invoice line. Resell puts them back
 * into the batch they came from (FIFO holds); rework opens them into a new bulk bag, and any loss
 * beyond bulk cost goes to 5270. The sale reverses, and money already paid beyond what is now
 * owed becomes the customer's advance.
 */
export function ReturnsPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const edit = can(PERM.dispatch)
  const { params, query } = usePagedList('returns', fetchReturns)
  const [search, setSearch] = useSearchParams()
  const [openId, setOpenId] = useOpenParam()
  const [booked, setBooked] = useState<ReturnDoc | null>(null)
  const bookFor = search.get('order')
  const summary = query.data?.summary
  const rows = query.data?.items ?? []
  const open = rows.find((r) => r.id === openId) ?? (booked && booked.id === openId ? booked : null)

  const setBookFor = (orderId: string | null) =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (orderId) next.set('order', orderId)
        else next.delete('order')
        return next
      },
      { replace: true },
    )

  // One address-bar change, so closing the form and opening the new return cannot undo each other.
  const showBooked = (doc: ReturnDoc) => {
    setBooked(doc)
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('order')
        next.set('open', doc.id)
        return next
      },
      { replace: true },
    )
  }

  const columns: Column<ReturnDoc>[] = [
    { key: 'number', header: t('ret.number'), cell: (r) => <><Code>{r.number}</Code><Sub>{fmt.date(r.date)}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (r) => <><span className="font-semibold">{r.customer.name}</span><Sub>{r.order.number}</Sub></> },
    { key: 'packets', header: t('f.packets'), align: 'right', cell: (r) => <span className="tabular">{fmt.number(packetsOf(r))}</span> },
    { key: 'action', header: t('f.action'), cell: (r) => <div className="flex flex-wrap gap-1">{actionsOf(r).map((a) => <StatusBadge key={a} status={a} />)}</div> },
    { key: 'total', header: t('ret.value'), align: 'right', cell: (r) => <Money value={r.total} strong /> },
    {
      key: 'advance',
      header: t('ret.advanceMade'),
      align: 'right',
      cell: (r) => (comparePoisha(r.advanceCreated, 0) > 0 ? <Money value={r.advanceCreated} /> : <span className="text-ink-3">—</span>),
    },
    { key: 'by', header: t('ret.by'), cell: (r) => <span className="text-xs text-ink-2">{r.by}</span> },
  ]

  return (
    <Stack>
      {bookFor && !edit && <Note tone="warn">{t('ret.noRight')}</Note>}
      {edit && <PendingReturns onBook={setBookFor} />}
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('ret.search')} />
            <FilterSelect label={t('f.action')} value={params.get('action')} onChange={(action) => params.set({ action })} allLabel="" options={ACTIONS.map((a) => ({ value: a, label: t(`status.${a}`) }))} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <div className="ml-auto flex items-end gap-2">
              {edit && (
                <Button onClick={() => setBookFor('new')}>
                  <Undo2 aria-hidden className="size-4" />
                  {t('ret.new')}
                </Button>
              )}
              <ExportButton path={LIST.returns} fileName="returns" query={params.query} />
            </div>
          </Toolbar>
          {summary && (
            <p className="text-xs text-ink-2">
              {t('ret.summary', { count: fmt.number(summary.count), packets: fmt.number(summary.packets), total: fmt.money(summary.total) })}
              {summary.rework > 0 && <> · {t('ret.reworkCount', { count: fmt.number(summary.rework) })}</>}
            </p>
          )}
          <DataTable
            label={t('nav.sales.returns')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(r) => r.id}
            loading={query.isLoading}
            error={query.error}
            onRowClick={(r) => setOpenId(r.id)}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>

      {open && <ReturnDrawer doc={open} onClose={() => setOpenId(null)} />}
      {edit && bookFor && <ReturnForm key={bookFor} orderId={bookFor === 'new' ? null : bookFor} onClose={() => setBookFor(null)} onDone={showBooked} />}
    </Stack>
  )
}

/** Parcels the courier brought back that nobody has booked back yet. */
function PendingReturns({ onBook }: { onBook: (orderId: string) => void }) {
  const { t, tk, fmt } = useI18n()
  const pending = useQuery({ queryKey: ['parcels', 'returnPending'], queryFn: () => dispatchApi.parcels({ stage: 'returnPending', pageSize: 60 }) })
  const items = pending.data?.items ?? []
  if (items.length === 0) return null
  return (
    <section className="card p-4" aria-labelledby="pending-returns">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="pending-returns" className="text-sm font-semibold">
          {t('ret.pendingTitle')}
        </h2>
        <span className="tabular rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-semibold text-danger">{fmt.number(items.length)}</span>
        <p className="w-full text-xs text-ink-3">{t('ret.pendingBody')}</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{p.customer.name}</div>
              <Sub>
                <span className="tabular">{p.order.number}</span> · {tk(`enum.courier.${p.courier}`)} · {t('ret.packetsN', { count: fmt.number(p.packets) })}
              </Sub>
            </div>
            <Button size="sm" variant="outline" onClick={() => onBook(p.order.id)}>
              {t('ret.bookBack')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ReturnDrawer({ doc: r, onClose }: { doc: ReturnDoc; onClose: () => void }) {
  const { t, fmt } = useI18n()
  return (
    <Modal open side onClose={onClose} title={t('ret.drawerTitle', { number: r.number })} description={`${r.customer.name} · ${r.order.number}`}>
      <Stack>
        <div className="flex flex-wrap gap-1.5">
          {actionsOf(r).map((a) => (
            <StatusBadge key={a} status={a} />
          ))}
        </div>
        <DetailList
          items={[
            { label: t('f.date'), value: fmt.date(r.date) },
            { label: t('ret.by'), value: r.by },
            { label: t('f.invoice'), value: <Code>{r.order.number}</Code> },
            { label: t('f.customer'), value: r.customer.name },
            { label: t('ret.value'), value: <><Money value={r.total} strong /><Sub>{t('ret.salesReversed')}</Sub></> },
            {
              label: t('ret.advanceMade'),
              value: comparePoisha(r.advanceCreated, 0) > 0 ? <><Money value={r.advanceCreated} /><Sub>{t('ret.advanceHint')}</Sub></> : '—',
            },
            r.reworkLoss !== null && { label: t('ret.reworkLoss'), value: <Money value={r.reworkLoss} /> },
            r.reversedCharges.length > 0 && { label: t('ret.reversed'), value: r.reversedCharges.join(', ') },
          ]}
        />
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-[13px]">
            <thead className="bg-inset text-left text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
              <tr>
                <th className="px-3 py-2">{t('f.item')}</th>
                <th className="px-3 py-2">{t('f.batch')}</th>
                <th className="px-3 py-2 text-right">{t('f.packets')}</th>
                <th className="px-3 py-2">{t('f.action')}</th>
                <th className="px-3 py-2 text-right">{t('ret.value')}</th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-2">
                    <span className="font-semibold">{l.item}</span> <span className="whitespace-nowrap text-ink-2">{fmt.packSize(l.packSize)}</span>
                  </td>
                  <td className="px-3 py-2"><Code>{l.batchNo}</Code></td>
                  <td className="tabular px-3 py-2 text-right">{fmt.number(l.qty)}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={l.action} />
                    {l.newBag && <Sub>{t('ret.intoBag', { bag: l.newBag })}</Sub>}
                  </td>
                  <td className="px-3 py-2 text-right"><Money value={l.amount} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.note && (
          <div>
            <div className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{t('f.note')}</div>
            <p className="mt-1 text-[13px]">{r.note}</p>
          </div>
        )}
        <div>
          <Link to={`/sales/orders?open=${r.order.id}`} className={buttonClass('outline')}>
            {t('dsp.openOrder')}
          </Link>
        </div>
      </Stack>
    </Modal>
  )
}

/** Books what came back on one invoice, line by line (FR-DSP-06). */
function ReturnForm({ orderId: initial, onClose, onDone }: { orderId: string | null; onClose: () => void; onDone: (doc: ReturnDoc) => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const [orderId, setOrderId] = useState(initial)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [action, setAction] = useState<Record<string, ReturnAction>>({})
  const [reverseFee, setReverseFee] = useState(false)
  const [note, setNote] = useState('')
  const order = useQuery({ queryKey: ['order', orderId], queryFn: () => salesApi.order(orderId!), enabled: !!orderId })
  const o = order.data
  const parcel = useQuery({
    queryKey: ['parcels', 'of', orderId],
    queryFn: async () => (await dispatchApi.parcels({ q: o!.number, pageSize: 5 })).items.find((p) => p.order.id === orderId) ?? null,
    enabled: !!o && can('dispatch.view'),
  })
  const p = parcel.data ?? null
  const lines = (o?.lines ?? []).filter((l) => (qty[l.id] ?? 0) > 0)
  const packets = lines.reduce((sum, l) => sum + qty[l.id], 0)
  const value = addPoisha(0, ...lines.map((l) => mulPoisha(l.price, qty[l.id])))
  const rework = lines.some((l) => action[l.id] === 'rework')
  const confirmed = o?.status === 'confirmed'
  const left = (o?.lines ?? []).reduce((sum, l) => sum + l.qty - l.returnedQty, 0)

  const pick = (next: Order | null) => {
    setOrderId(next?.id ?? null)
    setQty({})
    setAction({})
    setReverseFee(false)
  }
  const everything = () => setQty(Object.fromEntries((o?.lines ?? []).map((l) => [l.id, l.qty - l.returnedQty])))

  return (
    <FormModal
      onClose={onClose}
      size="xl"
      title={t('ret.formTitle')}
      description={t('ret.formBody')}
      submitLabel={packets > 0 ? t('ret.bookN', { count: fmt.number(packets) }) : t('ret.new')}
      disabled={!confirmed || packets === 0}
      stayOpen
      success={(doc) => t('ret.booked', { number: doc.number })}
      invalidate={[['returns'], ['order', orderId], ['orders'], ['parcels'], ['printable'], ['real-stock'], ['batches'], ['bulk-stock']]}
      onSubmit={() =>
        salesApi.addReturn({
          orderId: orderId ?? '',
          lines: lines.map((l) => ({ lineId: l.id, qty: qty[l.id], action: action[l.id] ?? 'resell' })),
          reverseCourierFee: reverseFee,
          note,
        })
      }
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          {!orderId ? (
            <SearchPicker<Order>
              label={t('f.invoice')}
              placeholder={t('ret.invoiceSearch')}
              value={null}
              onChange={pick}
              search={async (text) => (await salesApi.orders({ q: text, status: 'confirmed', pageSize: 10 })).items}
              queryKey="return-invoices"
              itemKey={(x) => x.id}
              itemLabel={(x) => `${x.number} · ${x.customer.name}`}
              renderItem={(x) => (
                <>
                  <span className="font-semibold">{x.number}</span> · {x.customer.name}
                  <Sub>
                    {fmt.date(x.date)} · {fmt.money(x.total)} · {x.customer.district}
                  </Sub>
                </>
              )}
              error={errors.orderId}
              autoFocus
            />
          ) : order.isLoading ? (
            <Skeleton className="h-40" />
          ) : order.error || !o ? (
            <Note tone="bad">{t('error.NOT_FOUND')}</Note>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-inset/60 px-3 py-2">
                <Code>{o.number}</Code>
                <span className="font-semibold">{o.customer.name}</span>
                <span className="text-xs text-ink-2">
                  {fmt.date(o.date)} · {tk(`enum.category.${o.customer.category}`)} · {tk(`enum.terms.${o.terms}`)}
                </span>
                {p && <StatusBadge status={p.stage} />}
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => pick(null)}>
                  {t('ret.otherInvoice')}
                </Button>
              </div>

              {!confirmed && <Note tone="bad">{t('ret.notConfirmed', { status: tk(`status.${o.status}`) })}</Note>}
              {confirmed && p && !SENT.has(p.stage) && (
                <Note tone="warn">
                  {t('ret.notSent')}{' '}
                  <Link to={`/sales/dispatch?q=${encodeURIComponent(o.number)}`} className="font-semibold underline">
                    {t('ret.toDispatch')}
                  </Link>
                </Note>
              )}

              {confirmed && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[13px] font-semibold">{t('ret.whatCameBack')}</h3>
                    <Button size="sm" variant="outline" className="ml-auto" disabled={left === 0} onClick={everything}>
                      {t('ret.everything')}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={packets === 0} onClick={() => setQty({})}>
                      {t('common.reset')}
                    </Button>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-line">
                    <table className="w-full text-[13px]">
                      <thead className="bg-inset text-left text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                        <tr>
                          <th className="px-3 py-2">{t('f.item')}</th>
                          <th className="px-3 py-2 text-right">{t('ret.sold')}</th>
                          <th className="px-3 py-2 text-right">{t('ret.before')}</th>
                          <th className="px-3 py-2">{t('ret.cameBack')}</th>
                          <th className="px-3 py-2">{t('f.action')}</th>
                          <th className="px-3 py-2 text-right">{t('ret.value')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {o.lines.map((l) => {
                          const room = l.qty - l.returnedQty
                          const n = qty[l.id] ?? 0
                          const label = `${l.item.name} ${fmt.packSize(l.item.packSize)}`
                          return (
                            <tr key={l.id} className={clsx('border-t border-line align-middle', n > 0 && 'bg-brand-soft/50')}>
                              <td className="px-3 py-2">
                                <span className="font-semibold">{l.item.name}</span> <span className="whitespace-nowrap text-ink-2">{fmt.packSize(l.item.packSize)}</span>
                                <Sub>{l.batches.map((b) => b.number).join(', ') || '—'}</Sub>
                              </td>
                              <td className="tabular px-3 py-2 text-right">{fmt.number(l.qty)}</td>
                              <td className="tabular px-3 py-2 text-right">{l.returnedQty > 0 ? fmt.number(l.returnedQty) : '—'}</td>
                              <td className="px-3 py-2">
                                {room > 0 ? (
                                  <QtyStepper size="sm" value={n} max={room} onChange={(v) => setQty((prev) => ({ ...prev, [l.id]: v }))} label={t('ret.packetsBackOf', { item: label })} />
                                ) : (
                                  <span className="text-xs text-ink-3">{t('ret.allBack')}</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <ActionToggle value={action[l.id] ?? 'resell'} disabled={n === 0} label={t('ret.actionFor', { item: label })} onChange={(a) => setAction((prev) => ({ ...prev, [l.id]: a }))} />
                              </td>
                              <td className="px-3 py-2 text-right">{n > 0 ? <Money value={mulPoisha(l.price, n)} /> : <span className="text-ink-3">—</span>}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {errors.lines && <p className="text-xs text-danger">{t('ret.nothingChosen')}</p>}

                  <div className="grid gap-2 text-xs text-ink-2 sm:grid-cols-2">
                    <p>
                      <StatusBadge status="resell" className="mr-1.5" />
                      {t('ret.resellHint')}
                    </p>
                    <p>
                      <StatusBadge status="rework" className="mr-1.5" />
                      {t('ret.reworkHint')}
                    </p>
                  </div>

                  {p && comparePoisha(p.fee, 0) > 0 && (
                    <CheckboxField label={t('ret.reverseFee', { amount: fmt.money(p.fee) })} hint={t('ret.reverseFeeHint')} checked={reverseFee} onChange={setReverseFee} />
                  )}
                  <TextAreaField label={t('f.reason')} value={note} onChange={setNote} required rows={2} error={errors.note} hint={t('ret.noteHint')} />

                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-xl border border-line bg-surface px-3 py-2 text-[13px]">
                    <span>{t('ret.packetsBack', { count: fmt.number(packets) })}</span>
                    <span className="font-semibold">
                      {t('ret.valueBack')}: <Money value={value} strong />
                    </span>
                    {rework && <span className="text-xs text-ink-3">{t('ret.reworkLossHint')}</span>}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </FormModal>
  )
}

function ActionToggle({ value, onChange, disabled, label }: { value: ReturnAction; onChange: (value: ReturnAction) => void; disabled: boolean; label: string }) {
  const { t } = useI18n()
  return (
    <div role="radiogroup" aria-label={label} className={clsx('inline-flex rounded-full border border-line bg-surface p-0.5', disabled && 'opacity-50')}>
      {ACTIONS.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={value === a}
          disabled={disabled}
          onClick={() => onChange(a)}
          className={clsx(
            'rounded-full px-2.5 py-0.5 text-xs font-semibold',
            value === a ? (a === 'resell' ? 'bg-primary text-white' : 'bg-violet text-white') : 'text-ink-2 hover:text-ink',
          )}
        >
          {t(`status.${a}`)}
        </button>
      ))}
    </div>
  )
}
