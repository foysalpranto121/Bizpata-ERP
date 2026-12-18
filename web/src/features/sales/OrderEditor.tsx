import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, Ban, CheckCircle2, ExternalLink, PackageX, Plus, Save, Search, Send, Trash2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { mastersApi, salesApi } from '@/api/endpoints'
import { errorMessage } from '@/api/errorMessage'
import type { CatalogItem, ChannelKey, Courier, Customer, Order, OrderInput, PaymentTerms } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { MoneyField, QtyStepper, SelectField, TextAreaField, TextField } from '@/components/form'
import { ReasonDialog } from '@/components/ReasonDialog'
import { SearchPicker } from '@/components/SearchPicker'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha, mulPoisha, parseTakaInput, poishaToInput, todayInDhaka, type Poisha } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { Code, History, Money, Note, Stack, Sub } from '../common/ui'
import type { OrderTab } from './orderTabs'

const EDITABLE = new Set(['draft', 'waiting_stock'])
const CHANNELS: readonly ChannelKey[] = ['callCentre', 'dealers', 'field', 'web']
const COURIERS: readonly Courier[] = ['pathao', 'sundarban', 'hand']

/** A line as the screen holds it; a null price means "this customer's price from the catalog". */
interface Line {
  itemId: string
  name: string
  packSize: number
  code: string
  qty: number
  priceText: string | null
}

interface PanelProps {
  tab: OrderTab
  onSaved: (orderId: string) => void
  onClose: () => void
}

/** One workspace tab: a new order, an order still being worked on, or a finished one to read. */
export function OrderPanel({ tab, onSaved, onClose }: PanelProps) {
  const i18n = useI18n()
  const { t } = i18n
  const order = useQuery({ queryKey: ['order', tab.orderId], queryFn: () => salesApi.order(tab.orderId!), enabled: !!tab.orderId })
  if (tab.orderId && !order.data) {
    return order.error ? (
      <Stack>
        <Note tone="bad">{errorMessage(order.error, i18n)}</Note>
        <div><Button variant="outline" onClick={onClose}>{t('common.close')}</Button></div>
      </Stack>
    ) : (
      <p className="py-10 text-center text-ink-3">{t('common.loading')}</p>
    )
  }
  if (order.data && !EDITABLE.has(order.data.status)) return <OrderView order={order.data} />
  return <OrderForm order={order.data ?? null} initialCustomerId={tab.customerId} onSaved={onSaved} />
}

// ---------------------------------------------------------------- taking or changing an order

interface FormProps {
  order: Order | null
  initialCustomerId: string | null
  onSaved: (orderId: string) => void
}

function OrderForm({ order, initialCustomerId, onSaved }: FormProps) {
  const i18n = useI18n()
  const { t, tk, fmt } = i18n
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const canConfirm = can(PERM.confirmSale)

  const [customerId, setCustomerId] = useState<string | null>(order?.customer.id ?? initialCustomerId)
  const customer = useQuery({ queryKey: ['customer', customerId], queryFn: () => mastersApi.customer(customerId!), enabled: !!customerId })
  const catalog = useQuery({ queryKey: ['catalog', customerId], queryFn: () => salesApi.catalog(customerId!, ''), enabled: !!customerId, staleTime: 30_000 })
  const byItem = useMemo(() => new Map((catalog.data ?? []).map((c) => [c.id, c])), [catalog.data])

  const [channel, setChannel] = useState<ChannelKey>(order?.channel ?? 'callCentre')
  const [terms, setTerms] = useState<PaymentTerms>(order?.terms ?? 'cash')
  const [courier, setCourier] = useState<Courier>(order?.courier ?? 'pathao')
  const [deliveryOn, setDeliveryOn] = useState(order?.deliveryOn ?? '')
  const [advance, setAdvance] = useState(order && Number(order.advancePaid) > 0 ? poishaToInput(order.advancePaid) : '')
  const [note, setNote] = useState(order?.note ?? '')
  const [draftReason, setDraftReason] = useState(order?.draftReason ?? '')
  const [lines, setLines] = useState<Line[]>(() =>
    (order?.lines ?? []).map((l) => ({ itemId: l.item.id, name: l.item.name, packSize: l.item.packSize, code: l.item.code, qty: l.qty, priceText: poishaToInput(l.price) })),
  )
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<null | 'save' | 'confirm' | 'flag'>(null)
  const [problem, setProblem] = useState<unknown>(null)
  const [asking, setAsking] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [q, setQ] = useState('')

  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setDirty(true)
  }

  // What each line costs: a typed price, or this customer's price.
  const priced = lines.map((l) => {
    const cat = byItem.get(l.itemId)
    const typed = l.priceText !== null ? parseTakaInput(l.priceText) : null
    const price: Poisha | null = l.priceText !== null ? typed : (cat?.price ?? null)
    const aboveMrp = !!cat && price !== null && comparePoisha(price, cat.mrp) > 0
    return { line: l, cat, price, badPrice: l.priceText !== null && typed === null, aboveMrp, amount: price !== null ? mulPoisha(price, l.qty) : null }
  })
  const total = addPoisha(...priced.map((p) => p.amount ?? '0'))
  const advancePoisha = advance.trim() ? parseTakaInput(advance) : '0'
  const due = advancePoisha !== null && comparePoisha(total, advancePoisha) > 0 ? addPoisha(total, `-${advancePoisha}`) : '0'
  const short = priced.filter((p) => p.cat && p.line.qty > p.cat.shown)
  const invalid = !customerId || lines.length === 0 || priced.some((p) => p.badPrice || p.aboveMrp) || advancePoisha === null

  const addItem = (c: CatalogItem) => {
    setDirty(true)
    setLines((prev) => (prev.some((l) => l.itemId === c.id) ? prev.map((l) => (l.itemId === c.id ? { ...l, qty: l.qty + 1 } : l)) : [...prev, { itemId: c.id, name: c.name, packSize: c.packSize, code: c.code, qty: 1, priceText: null }]))
  }
  const changeLine = (itemId: string, patch: Partial<Line>) => {
    setDirty(true)
    setLines((prev) => prev.map((l) => (l.itemId === itemId ? { ...l, ...patch } : l)))
  }
  const removeLine = (itemId: string) => {
    setDirty(true)
    setLines((prev) => prev.filter((l) => l.itemId !== itemId))
  }
  const pickCustomer = (c: Customer | null) => {
    setDirty(true)
    setCustomerId(c?.id ?? null)
    if (c) queryClient.setQueryData(['customer', c.id], c)
    // A new customer gets their own prices (TP or retail) unless a price is typed again.
    setLines((prev) => prev.map((l) => ({ ...l, priceText: null })))
    setProblem(null)
  }

  const input = (): OrderInput & { id?: string } => ({
    id: order?.id,
    customerId: customerId!,
    channel,
    terms,
    courier,
    deliveryOn: deliveryOn || null,
    advancePaid: advancePoisha ?? '0',
    note: note.trim(),
    draftReason: draftReason.trim() || undefined,
    lines: priced.map((p) => ({ itemId: p.line.itemId, qty: p.line.qty, ...(p.line.priceText !== null && p.price !== null ? { price: String(p.price) } : {}) })),
  })

  /** Saves when there is anything new, so confirming or asking always uses what is on screen. */
  async function persist(): Promise<Order> {
    if (order && !dirty) return order
    const saved = await salesApi.saveDraft(input())
    queryClient.setQueryData(['order', saved.id], saved)
    void queryClient.invalidateQueries({ queryKey: ['orders'] })
    if (!order) onSaved(saved.id)
    setDirty(false)
    return saved
  }

  async function run(kind: 'save' | 'confirm' | 'flag', work: () => Promise<void>) {
    setBusy(kind)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(error)
    } finally {
      setBusy(null)
    }
  }

  const save = () =>
    run('save', async () => {
      await persist()
      toast.success(t('order.saved'))
    })

  const confirm = () =>
    run('confirm', async () => {
      const saved = await persist()
      try {
        const result = await salesApi.confirm(saved.id)
        queryClient.setQueryData(['order', saved.id], result.order)
        toast.success(t('order.confirmedToast', { number: result.order.number }))
        if (result.restickerJobs.length) toast.info(t('order.restickerMade', { jobs: result.restickerJobs.join(', ') }))
      } finally {
        // Real stock, shown stock and the order's status may all have moved.
        void queryClient.invalidateQueries({ queryKey: ['order', saved.id] })
        void queryClient.invalidateQueries({ queryKey: ['orders'] })
        void queryClient.invalidateQueries({ queryKey: ['catalog'] })
        void queryClient.invalidateQueries({ queryKey: ['real-stock'] })
        void queryClient.invalidateQueries({ queryKey: ['shown-stock'] })
      }
    })

  const flagEmpty = () =>
    run('flag', async () => {
      const saved = await persist()
      const flagged = await salesApi.flagStockEmpty(saved.id)
      queryClient.setQueryData(['order', saved.id], flagged)
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      toast.success(t('order.flaggedEmpty'))
    })

  const apiProblem = problem instanceof ApiError ? problem : null
  const needsSenior = apiProblem?.code === 'NEEDS_ADVANCE' || apiProblem?.code === 'CREDIT_LIMIT'
  const c = customer.data

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Stack>
        {order && (
          <div className="flex flex-wrap items-center gap-2">
            <Code>{order.number}</Code>
            <StatusBadge status={order.status} />
            {order.stockEmpty && <StatusBadge status="stock_empty" label={t('order.stockEmpty')} />}
            {order.stale && <StatusBadge status="stale" label={t('order.stale')} />}
            <span className="text-xs text-ink-3">{t('order.madeByOn', { name: order.maker, date: fmt.date(order.date) })}</span>
            {dirty && <span className="text-xs font-semibold text-[#8a5a00]">{t('order.unsaved')}</span>}
          </div>
        )}
        {order?.status === 'waiting_stock' && <Note tone="warn">{t('order.waitingStockNote')}</Note>}

        {/* Customer */}
        <section className="rounded-[var(--radius-tile)] border border-line p-3">
          {c ? (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p className="font-semibold">
                  {c.name} <span className="font-normal text-ink-3">· {c.code}</span>
                </p>
                <span className="text-xs text-ink-2">
                  {tk(`enum.category.${c.category}`)} · {tk(`enum.level.${c.level}`)} · <span className="tabular">{c.phone}</span> · {c.district.name}
                  {c.territory ? ` · ${c.territory.name}` : ''}
                </span>
                <span className="ml-auto flex gap-3">
                  <Link to={`/crm/desk?customer=${c.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    <ExternalLink aria-hidden className="size-3.5" />
                    {t('order.customerScreen')}
                  </Link>
                  <button type="button" className="text-xs font-semibold text-ink-2 hover:text-ink hover:underline" onClick={() => pickCustomer(null)}>
                    {t('order.changeCustomer')}
                  </button>
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-5 gap-y-1 text-[12px] sm:grid-cols-4">
                <Figure label={t('order.creditLimit')} value={<Money value={c.creditLimit} />} />
                <Figure label={t('order.due')} value={<Money value={c.due} />} />
                <Figure label={t('f.overdue')} value={<Money value={c.overdue} className={Number(c.overdue) > 0 ? 'font-semibold text-danger' : undefined} />} />
                <Figure label={t('order.unmatched')} value={<Money value={c.advance} />} />
              </dl>
              {c.status === 'blocked' && <Note tone="bad">{t('error.CUSTOMER_BLOCKED')}</Note>}
              {c.status === 'new' && <Note tone="warn">{t('order.customerNew')}</Note>}
            </div>
          ) : customerId ? (
            <p className="text-ink-3">{t('common.loading')}</p>
          ) : (
            <SearchPicker<Customer>
              label={t('f.customer')}
              placeholder={t('order.customerSearch')}
              value={null}
              onChange={pickCustomer}
              search={(text) => mastersApi.searchCustomers(text)}
              queryKey="order-customers"
              itemKey={(x) => x.id}
              itemLabel={(x) => x.name}
              renderItem={(x) => (
                <>
                  <span className="font-semibold">{x.name}</span> · {x.code}
                  <Sub>{tk(`enum.category.${x.category}`)} · {x.phone} · {x.district.name}</Sub>
                </>
              )}
              autoFocus
            />
          )}
        </section>

        {/* Terms */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label={t('f.channel')} value={channel} onChange={edit((v: string) => setChannel(v as ChannelKey))} options={CHANNELS.map((x) => ({ value: x, label: tk(`channel.${x}`) }))} />
          <SelectField label={t('f.terms')} value={terms} onChange={edit((v: string) => setTerms(v as PaymentTerms))} options={(['cash', 'credit'] as const).map((x) => ({ value: x, label: tk(`enum.terms.${x}`) }))} />
          <SelectField label={t('f.courier')} value={courier} onChange={edit((v: string) => setCourier(v as Courier))} options={COURIERS.map((x) => ({ value: x, label: tk(`enum.courier.${x}`) }))} />
          <TextField label={t('order.deliveryOn')} type="date" min={todayInDhaka()} value={deliveryOn} onChange={edit(setDeliveryOn)} />
        </div>

        {/* Lines */}
        <div className="overflow-x-auto rounded-[var(--radius-tile)] border border-line">
          <table className="w-full min-w-[680px] border-collapse text-[13px]" aria-label={t('order.lines')}>
            <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
              <tr>
                <th className="px-3 py-2 text-left">{t('f.sellingName')}</th>
                <th className="px-3 py-2 text-right">{t('order.shownStock')}</th>
                <th className="px-3 py-2 text-center">{t('order.packets')}</th>
                <th className="px-3 py-2 text-right">{t('f.price')}</th>
                <th className="px-3 py-2 text-right">{t('f.amount')}</th>
                <th className="px-2 py-2"><span className="sr-only">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {priced.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-ink-3">{customerId ? t('order.noLines') : t('order.pickCustomerFirst')}</td></tr>
              ) : (
                priced.map(({ line, cat, price, badPrice, aboveMrp, amount }) => (
                  <tr key={line.itemId} className="border-t border-divider align-top">
                    <td className="px-3 py-2">
                      <span className="font-semibold">{line.name}</span> <span className="whitespace-nowrap text-ink-2">{fmt.packSize(line.packSize)}</span>
                      <Sub>
                        {line.code}
                        {cat?.currentLot ? ` · (${cat.currentLot})` : ''}
                      </Sub>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className={clsx('tabular', cat && line.qty > cat.shown && 'font-semibold text-[#8a5a00]')}>{cat ? fmt.number(cat.shown) : '…'}</span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <QtyStepper size="sm" min={1} value={line.qty} onChange={(qty) => changeLine(line.itemId, { qty })} label={t('order.packetsOf', { item: `${line.name} ${fmt.packSize(line.packSize)}` })} />
                      {cat && line.qty > cat.shown && <p className="mt-0.5 text-[11px] text-[#8a5a00]">{cat.shown === 0 ? t('order.stockEmptyShort') : t('order.overShown')}</p>}
                    </td>
                    <td className="w-32 px-3 py-2 text-right">
                      <input
                        aria-label={t('order.priceOf', { item: line.name })}
                        inputMode="decimal"
                        value={line.priceText ?? (cat ? poishaToInput(cat.price) : '')}
                        onChange={(e) => changeLine(line.itemId, { priceText: e.target.value })}
                        className={clsx('tabular h-7 w-24 rounded-lg border bg-surface px-2 text-right text-[13px]', badPrice || aboveMrp ? 'border-danger' : 'border-line focus:border-brand')}
                      />
                      {cat && (
                        <Sub>
                          {aboveMrp ? <span className="text-danger">{t('order.aboveMrp', { mrp: fmt.money(cat.mrp) })}</span> : line.priceText === null ? t(`order.priceKind.${cat.priceKind}`) : t('order.mrpIs', { mrp: fmt.money(cat.mrp) })}
                        </Sub>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{amount !== null && price !== null ? <Money value={amount} strong /> : '—'}</td>
                    <td className="px-2 py-2 text-right">
                      <button type="button" onClick={() => removeLine(line.itemId)} aria-label={t('order.removeLine', { item: line.name })} className="grid size-7 place-items-center rounded-full text-ink-3 hover:bg-inset hover:text-danger">
                        <Trash2 aria-hidden className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {priced.length > 0 && (
              <tfoot className="border-t border-line bg-inset/60 text-[13px]">
                <tr>
                  <td colSpan={4} className="px-3 py-2 text-right font-semibold">{t('f.total')}</td>
                  <td className="px-3 py-2 text-right"><Money value={total} strong /></td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Money and notes */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MoneyField label={t('order.advancePaid')} value={advance} onChange={edit(setAdvance)} error={advancePoisha === null ? t('order.badAmount') : undefined} hint={terms === 'cash' ? t('order.advanceHint') : t('order.creditHint')} />
          <div className="flex flex-col justify-end rounded-xl border border-line bg-inset px-3 py-2 text-[13px]">
            <span className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{t('order.dueOnDelivery')}</span>
            <Money value={due} strong />
          </div>
          <TextField label={t('order.draftReason')} value={draftReason} onChange={edit(setDraftReason)} hint={t('order.draftReasonHint')} className="lg:col-span-2" />
        </div>
        <TextAreaField label={t('f.note')} value={note} onChange={edit(setNote)} rows={2} />

        {short.length > 0 && <Note tone="warn">{t('order.shortNote', { items: short.map((p) => `${p.line.name} ${fmt.packSize(p.line.packSize)}`).join(', ') })}</Note>}
        {problem !== null && <ProblemPanel problem={problem} />}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          {canConfirm && (
            <Button onClick={confirm} disabled={invalid || busy !== null || c?.status === 'blocked'}>
              <CheckCircle2 aria-hidden className="size-4" />
              {busy === 'confirm' ? t('common.saving') : t('order.confirm')}
            </Button>
          )}
          <Button variant={canConfirm ? 'outline' : 'primary'} onClick={save} disabled={invalid || busy !== null || (!!order && !dirty)}>
            <Save aria-hidden className="size-4" />
            {busy === 'save' ? t('common.saving') : order ? t('order.saveChanges') : t('order.saveDraft')}
          </Button>
          {(needsSenior || !canConfirm) && (
            <Button variant="outline" onClick={() => setAsking(true)} disabled={invalid || busy !== null}>
              <Send aria-hidden className="size-4" />
              {t('order.askSenior')}
            </Button>
          )}
          {short.length > 0 && !order?.stockEmpty && (
            <Button variant="ghost" onClick={flagEmpty} disabled={invalid || busy !== null}>
              <PackageX aria-hidden className="size-4" />
              {t('order.flagEmpty')}
            </Button>
          )}
          {order && (
            <Button variant="ghost" className="ml-auto text-danger" onClick={() => setCancelling(true)} disabled={busy !== null}>
              <Ban aria-hidden className="size-4" />
              {t('order.cancel')}
            </Button>
          )}
        </div>
        {!canConfirm && <p className="text-xs text-ink-3">{t('order.officeConfirms')}</p>}
      </Stack>

      <CatalogPanel catalog={catalog.data} loading={catalog.isLoading && !!customerId} customerChosen={!!customerId} q={q} onQ={setQ} lines={lines} onAdd={addItem} />

      {asking && (
        <AskSeniorForm
          defaultKind={apiProblem?.code === 'CREDIT_LIMIT' || terms === 'credit' ? 'dealer_credit' : 'no_advance'}
          onClose={() => setAsking(false)}
          onSubmit={async (kind, text) => {
            const saved = await persist()
            const updated = await salesApi.requestApproval(saved.id, kind, text)
            queryClient.setQueryData(['order', saved.id], updated)
            void queryClient.invalidateQueries({ queryKey: ['orders'] })
            void queryClient.invalidateQueries({ queryKey: ['approvals'] })
            return updated
          }}
        />
      )}
      {order && (
        <ReasonDialog
          open={cancelling}
          onClose={() => setCancelling(false)}
          title={t('order.cancelTitle', { number: order.number })}
          description={t('order.cancelBody')}
          confirmLabel={t('order.cancel')}
          variant="danger"
          onConfirm={async (reason) => {
            const updated = await salesApi.cancel(order.id, reason)
            queryClient.setQueryData(['order', order.id], updated)
            void queryClient.invalidateQueries({ queryKey: ['orders'] })
            toast.success(t('order.cancelled'))
          }}
        />
      )}
    </div>
  )
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

/** Why the order did not go through, with the numbers the rule used (FR-SAL-07, FR-ONE-03). */
function ProblemPanel({ problem }: { problem: unknown }) {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const e = problem instanceof ApiError ? problem : null
  const details = (e?.details ?? {}) as Record<string, unknown>
  if (e?.code === 'OVER_REAL_STOCK') {
    const lines = (details.lines as Array<{ name: string; asked: number; real: number }> | undefined) ?? []
    return (
      <Note tone="bad">
        <p className="font-semibold">{t('error.OVER_REAL_STOCK')}</p>
        <ul className="mt-1 list-disc pl-5">
          {lines.map((l) => (
            <li key={l.name}>{t('order.shortLine', { item: l.name, real: fmt.number(l.real), asked: fmt.number(l.asked) })}</li>
          ))}
        </ul>
      </Note>
    )
  }
  if (e?.code === 'NEEDS_ADVANCE') {
    return (
      <Note tone="warn">
        <p className="font-semibold">{t('error.NEEDS_ADVANCE')}</p>
        <p className="mt-0.5">{t('order.advanceNumbers', { minimum: fmt.money(String(details.minimum ?? 0)), paid: fmt.money(String(details.paid ?? 0)) })}</p>
      </Note>
    )
  }
  if (e?.code === 'CREDIT_LIMIT') {
    return (
      <Note tone="warn">
        <p className="font-semibold">{t('error.CREDIT_LIMIT')}</p>
        <p className="mt-0.5">
          {t('order.creditNumbers', {
            limit: fmt.money(String(details.limit ?? 0)),
            due: fmt.money(String(details.due ?? 0)),
            overdue: fmt.money(String(details.overdue ?? 0)),
            total: fmt.money(String(details.total ?? 0)),
          })}
        </p>
      </Note>
    )
  }
  return (
    <Note tone="bad">
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle aria-hidden className="size-4" />
        {errorMessage(problem, i18n)}
      </span>
    </Note>
  )
}

interface CatalogProps {
  catalog: CatalogItem[] | undefined
  loading: boolean
  customerChosen: boolean
  q: string
  onQ: (q: string) => void
  lines: Line[]
  onAdd: (item: CatalogItem) => void
}

/** What this officer may offer this customer: shown stock and the customer's price (FR-SAL-04, FR-AVL-02). */
function CatalogPanel({ catalog, loading, customerChosen, q, onQ, lines, onAdd }: CatalogProps) {
  const { t, fmt } = useI18n()
  const needle = q.trim().toLowerCase()
  const items = (catalog ?? []).filter((c) => !needle || `${c.name} ${c.code} ${c.crop.name}`.toLowerCase().includes(needle))
  return (
    <aside className="flex max-h-[760px] min-h-0 flex-col rounded-[var(--radius-tile)] border border-line bg-inset/40">
      <div className="border-b border-line p-3">
        <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('order.catalog')}</h3>
        <label className="relative block">
          <span className="sr-only">{t('order.catalogSearch')}</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => onQ(e.target.value)} placeholder={t('order.catalogSearch')} disabled={!customerChosen} className="h-8 w-full rounded-full border border-line bg-surface pr-3 pl-8 text-[13px] focus:border-brand disabled:opacity-50" />
        </label>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {!customerChosen ? (
          <li className="px-2 py-6 text-center text-xs text-ink-3">{t('order.pickCustomerFirst')}</li>
        ) : loading ? (
          <li className="px-2 py-6 text-center text-xs text-ink-3">{t('common.loading')}</li>
        ) : items.length === 0 ? (
          <li className="px-2 py-6 text-center text-xs text-ink-3">{t('common.noRows')}</li>
        ) : (
          items.map((c) => {
            const inOrder = lines.find((l) => l.itemId === c.id)
            return (
              <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px]">
                    <span className="font-semibold">{c.name}</span> <span className="text-ink-2">{fmt.packSize(c.packSize)}</span>
                  </p>
                  <Sub>
                    <span className={clsx(c.shown === 0 && 'font-semibold text-danger')}>{c.shown === 0 ? t('order.stockEmpty') : t('order.shownN', { n: fmt.number(c.shown) })}</span>
                    {c.currentLot ? ` (${c.currentLot})` : ''} · {fmt.money(c.price)}
                    {c.comingSoon > 0 && c.comingOn ? ` · ${t('shown.coming', { n: fmt.number(c.comingSoon), date: fmt.date(c.comingOn) })}` : ''}
                  </Sub>
                  {inOrder && <span className="text-[11px] font-semibold text-primary">{t('order.inOrder', { n: fmt.number(inOrder.qty) })}</span>}
                </div>
                <Button size="sm" variant="ghost" onClick={() => onAdd(c)} aria-label={t('order.addItem', { item: `${c.name} ${fmt.packSize(c.packSize)}` })}>
                  <Plus aria-hidden className="size-3.5" />
                  {t('order.add')}
                </Button>
              </li>
            )
          })
        )}
      </ul>
    </aside>
  )
}

/** "Send without advance" or more credit: a senior decides, never on their own request (FR-SAL-07). */
function AskSeniorForm({ defaultKind, onClose, onSubmit }: { defaultKind: 'no_advance' | 'dealer_credit'; onClose: () => void; onSubmit: (kind: 'no_advance' | 'dealer_credit', note: string) => Promise<Order> }) {
  const { t } = useI18n()
  const [kind, setKind] = useState(defaultKind)
  const [text, setText] = useState('')
  return (
    <FormModal onClose={onClose} title={t('order.askSeniorTitle')} description={t('order.askSeniorBody')} submitLabel={t('order.sendRequest')} success={t('order.requestSent')} onSubmit={() => onSubmit(kind, text)}>
      {({ errors }) => (
        <>
          <SelectField
            label={t('order.askFor')}
            value={kind}
            onChange={(v) => setKind(v as 'no_advance' | 'dealer_credit')}
            options={[
              { value: 'no_advance', label: t('order.kind.no_advance') },
              { value: 'dealer_credit', label: t('order.kind.dealer_credit') },
            ]}
          />
          <TextAreaField label={t('order.askWhy')} value={text} onChange={setText} required error={errors.note} hint={t('order.askWhyHint')} />
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- a finished order

function OrderView({ order }: { order: Order }) {
  const { t, tk, fmt } = useI18n()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)
  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-2">
        <Code>{order.number}</Code>
        <StatusBadge status={order.status} />
        {order.approval && <StatusBadge status={order.approval.status} label={t('order.approvalState', { kind: tk(`order.kind.${order.approval.kind}`), state: tk(`status.${order.approval.status}`) })} />}
        {order.printed && <StatusBadge status="printed" label={t('order.printedN', { n: fmt.digits(order.printCount) })} />}
        <span className="text-xs text-ink-3">{t('order.madeByOn', { name: order.maker, date: fmt.date(order.date) })}</span>
        <div className="ml-auto flex gap-2">
          {order.status === 'confirmed' && (
            <>
              <Link to={`/sales/dispatch?q=${encodeURIComponent(order.number)}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-inset">
                {t('order.toDispatch')}
              </Link>
              <Link to={`/sales/returns?order=${order.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold hover:bg-inset">
                {t('order.toReturn')}
              </Link>
            </>
          )}
          {order.status === 'waiting_approval' && (
            <Button variant="ghost" className="text-danger" onClick={() => setCancelling(true)}>
              <Ban aria-hidden className="size-4" />
              {t('order.cancel')}
            </Button>
          )}
        </div>
      </div>
      {order.status === 'waiting_approval' && <Note tone="warn">{t('order.waitingApprovalNote')}</Note>}
      <DetailList
        cols={3}
        items={[
          { label: t('f.customer'), value: <>{order.customer.name}<Sub>{tk(`enum.category.${order.customer.category}`)} · {order.customer.phone} · {order.customer.district}</Sub></> },
          { label: t('f.channel'), value: tk(`channel.${order.channel}`) },
          { label: t('f.terms'), value: tk(`enum.terms.${order.terms}`) },
          { label: t('f.courier'), value: tk(`enum.courier.${order.courier}`) },
          { label: t('order.deliveryOn'), value: order.deliveryOn ? fmt.date(order.deliveryOn) : '—' },
          { label: t('order.advancePaid'), value: <Money value={order.advancePaid} /> },
          !!order.note && { label: t('f.note'), value: order.note },
          !!order.draftReason && { label: t('order.draftReason'), value: order.draftReason },
        ]}
      />
      <div className="overflow-x-auto rounded-[var(--radius-tile)] border border-line">
        <table className="w-full min-w-[640px] border-collapse text-[13px]" aria-label={t('order.lines')}>
          <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
            <tr>
              <th className="px-3 py-2 text-left">{t('f.sellingName')}</th>
              <th className="px-3 py-2 text-left">{t('order.batches')}</th>
              <th className="px-3 py-2 text-right">{t('order.packets')}</th>
              <th className="px-3 py-2 text-right">{t('f.price')}</th>
              <th className="px-3 py-2 text-right">{t('f.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((l) => (
              <tr key={l.id} className="border-t border-divider align-top">
                <td className="px-3 py-2">
                  <span className="font-semibold">{l.item.name}</span> <span className="text-ink-2">{fmt.packSize(l.item.packSize)}</span>
                  <Sub>{l.item.code} · {l.item.crop}</Sub>
                </td>
                <td className="px-3 py-2">
                  {l.batches.length === 0 ? (
                    <span className="text-ink-3">{order.status === 'confirmed' ? '—' : t('order.batchesOnConfirm')}</span>
                  ) : (
                    <ul className="flex flex-col gap-0.5">
                      {l.batches.map((b) => (
                        <li key={b.number} className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Code>{b.number}</Code>
                          <span className="text-ink-2">{t('f.lot')} {b.lotNo} · {fmt.number(b.qty)}</span>
                          {b.viaAlias && <StatusBadge status="ai" tone="info" label={t('order.viaAlias')} />}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="tabular px-3 py-2 text-right">
                  {fmt.number(l.qty)}
                  {l.returnedQty > 0 && <Sub>{t('order.returnedN', { n: fmt.number(l.returnedQty) })}</Sub>}
                </td>
                <td className="px-3 py-2 text-right"><Money value={l.price} /></td>
                <td className="px-3 py-2 text-right"><Money value={l.amount} strong /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-line bg-inset/60">
            <tr>
              <td colSpan={4} className="px-3 py-2 text-right font-semibold">{t('f.total')}</td>
              <td className="px-3 py-2 text-right"><Money value={order.total} strong /></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <History entries={order.history} />
      <ReasonDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        title={t('order.cancelTitle', { number: order.number })}
        description={t('order.cancelBody')}
        confirmLabel={t('order.cancel')}
        variant="danger"
        onConfirm={async (reason) => {
          const updated = await salesApi.cancel(order.id, reason)
          queryClient.setQueryData(['order', order.id], updated)
          void queryClient.invalidateQueries({ queryKey: ['orders'] })
          void queryClient.invalidateQueries({ queryKey: ['approvals'] })
          toast.success(t('order.cancelled'))
        }}
      />
    </Stack>
  )
}
