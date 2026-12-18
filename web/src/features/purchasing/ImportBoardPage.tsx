import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronLeft, ChevronRight, PackageCheck, Ship } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { purchasingApi } from '@/api/endpoints'
import type { Shipment, ShipmentStage } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorCard } from '@/components/ErrorCard'
import { SelectField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, daysBetween, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam } from '../common/hooks'
import { Code, History, Stack, Sub } from '../common/ui'

const STAGES: ShipmentStage[] = ['ordered', 'lc_opened', 'shipped', 'at_port', 'released', 'received']
/** Received shipments stay on the board this many days, then live in goods receipts. */
const RECEIVED_DAYS = 120

/** Days past the expected arrival while the goods are not yet at the port; 0 when on time. */
function lateDays(x: Shipment, today: string): number {
  if (!x.eta || STAGES.indexOf(x.stage) >= STAGES.indexOf('at_port')) return 0
  return Math.max(0, daysBetween(x.eta, today))
}

/**
 * Import board (FR-PUR-08, FR-PUR-01): every shipment as a card in its stage, from order to
 * goods receipt. Stages move one step at a time; "received" comes only from a goods receipt.
 */
export function ImportBoardPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const canEdit = can(PERM.editPurchasing)
  const today = todayInDhaka()
  const [q, setQ] = useState('')
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const [back, setBack] = useState<Shipment | null>(null)
  const query = useQuery({ queryKey: ['shipments', 'board'], queryFn: () => purchasingApi.shipments({ pageSize: 200 }) })
  const move = useMoveStage()

  const needle = q.trim().toLowerCase()
  const all = (query.data?.items ?? []).filter((x) => x.stage !== 'received' || !x.eta || x.eta >= addDays(today, -RECEIVED_DAYS))
  const shown = needle ? all.filter((x) => `${x.number} ${x.po.number} ${x.lcNo} ${x.blNo} ${x.supplier?.name ?? ''} ${x.lines.map((l) => `${l.crop} ${l.variety}`).join(' ')}`.toLowerCase().includes(needle)) : all
  const late = all.filter((x) => lateDays(x, today) > 0).length
  const selected = all.find((x) => x.id === open)

  return (
    <Stack>
      <section className="card p-4">
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={t('imp.search')} />
          {late > 0 && <span className="text-sm font-semibold text-danger">{t('imp.lateCount', { n: fmt.digits(late) })}</span>}
          <div className="ml-auto flex gap-2">
            {canEdit && (
              <Button onClick={() => setAdding(true)}>
                <Ship aria-hidden className="size-4" />
                {t('imp.new')}
              </Button>
            )}
          </div>
        </Toolbar>
        <p className="mt-2 text-xs text-ink-3">{t('imp.rule')}</p>
      </section>

      {query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : (
        <div className="overflow-x-auto pb-2">
          <ol className="grid min-w-[1060px] grid-cols-6 gap-2" aria-label={t('nav.purchase.importBoard')}>
            {STAGES.map((stage) => {
              const cards = shown.filter((x) => x.stage === stage)
              return (
                <li key={stage} className="flex flex-col gap-2 rounded-2xl bg-inset/70 p-2" aria-labelledby={`stage-${stage}`}>
                  <h2 id={`stage-${stage}`} className="flex items-center justify-between px-1.5 pt-1 text-[13px] font-bold">
                    {t(`status.${stage}`)}
                    <span className="tabular rounded-full bg-surface px-2 text-xs text-ink-2">{query.data ? fmt.digits(cards.length) : '…'}</span>
                  </h2>
                  {query.isLoading ? (
                    <Skeleton className="h-28" />
                  ) : cards.length === 0 ? (
                    <p className="px-1.5 py-3 text-xs text-ink-3">{t('imp.empty')}</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {cards.map((x) => (
                        <li key={x.id}>
                          <ShipmentCard
                            x={x}
                            late={lateDays(x, today)}
                            canEdit={canEdit}
                            busy={move.isPending && move.variables?.x.id === x.id}
                            onOpen={() => setOpen(x.id)}
                            onForward={() => move.mutate({ x, to: STAGES[STAGES.indexOf(x.stage) + 1] })}
                            onBack={() => setBack(x)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {selected && <ShipmentDrawer x={selected} late={lateDays(selected, today)} onClose={() => setOpen(null)} />}
      {adding && <NewShipmentForm onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={!!back}
        onClose={() => setBack(null)}
        title={back ? t('imp.backTitle', { number: back.number, stage: t(`status.${STAGES[STAGES.indexOf(back.stage) - 1]}`) }) : ''}
        description={t('imp.backBody')}
        confirmLabel={t('imp.moveBack')}
        onConfirm={async () => {
          if (back) await move.mutateAsync({ x: back, to: STAGES[STAGES.indexOf(back.stage) - 1] })
          setBack(null)
        }}
      />
    </Stack>
  )
}

function useMoveStage() {
  const { t } = useI18n()
  const toast = useToast()
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ x, to }: { x: Shipment; to: ShipmentStage }) => purchasingApi.moveShipment(x.id, to),
    onSuccess: (x) => {
      toast.success(t('imp.moved', { number: x.number, stage: t(`status.${x.stage}`) }))
      for (const key of [['shipments'], ['purchase-orders'], ['dashboard']]) void client.invalidateQueries({ queryKey: key })
    },
    onError: (error) => toast.error(error),
  })
}

function ShipmentCard({ x, late, canEdit, busy, onOpen, onForward, onBack }: { x: Shipment; late: number; canEdit: boolean; busy: boolean; onOpen: () => void; onForward: () => void; onBack: () => void }) {
  const { t, fmt } = useI18n()
  const index = STAGES.indexOf(x.stage)
  const next = STAGES[index + 1]
  return (
    <article className={clsx('tile bg-surface p-3', late > 0 ? 'border-danger/40' : 'border-line')}>
      <button type="button" onClick={onOpen} className="block w-full text-left" aria-label={t('imp.openCard', { number: x.number })}>
        <Code>{x.number}</Code>
        <p className="mt-1.5 truncate text-sm font-semibold">{x.supplier?.name ?? x.po.number}</p>
        <Sub>
          {x.supplier ? `${x.po.number} · ` : ''}
          {x.currency}
          {x.port ? ` · ${x.port}` : ''}
        </Sub>
        <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
          {x.lines.map((l) => (
            <li key={`${l.crop}-${l.variety}`} className="flex justify-between gap-2">
              <span className="truncate">{l.crop} · {l.variety}</span>
              <span className="tabular shrink-0">{fmt.kg(l.kg)}</span>
            </li>
          ))}
        </ul>
        {x.stage !== 'received' && x.eta && (
          <p className={clsx('mt-1.5 text-xs font-semibold', late > 0 ? 'text-danger' : 'text-ink-2')}>
            {late > 0 ? t('imp.late', { n: fmt.digits(late), date: fmt.date(x.eta) }) : t('imp.eta', { date: fmt.date(x.eta) })}
          </p>
        )}
        <p className="mt-0.5 text-[11px] text-ink-3">{t('imp.daysOpen', { n: fmt.digits(x.daysOpen) })}</p>
      </button>
      {canEdit && x.stage !== 'received' && (
        <div className="mt-2 flex items-center gap-1 border-t border-line pt-2">
          <Button size="sm" variant="ghost" className="shrink-0 px-2" onClick={onBack} disabled={index === 0 || busy} aria-label={t('imp.backOf', { number: x.number })}>
            <ChevronLeft aria-hidden className="size-3.5" />
          </Button>
          {next === 'received' ? (
            <Link to={`/purchase/receipts?receive=${x.id}`} className={buttonClass('outline', 'sm', 'min-w-0 flex-1 justify-center')}>
              <PackageCheck aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{t('pur.receive')}</span>
            </Link>
          ) : (
            <Button size="sm" variant="outline" className="min-w-0 flex-1 justify-center" onClick={onForward} disabled={busy} aria-label={t('imp.forwardTo', { number: x.number, stage: t(`status.${next}`) })}>
              <span className="truncate">{t(`status.${next}`)}</span>
              <ChevronRight aria-hidden className="size-3.5 shrink-0" />
            </Button>
          )}
        </div>
      )}
    </article>
  )
}

function ShipmentDrawer({ x, late, onClose }: { x: Shipment; late: number; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const dash = (v: string | null) => v || '—'
  return (
    <Modal open onClose={onClose} side title={`${t('pur.shipment')} ${x.number}`}>
      <Stack>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={x.stage} />
          {late > 0 && <span className="text-sm font-semibold text-danger">{t('imp.late', { n: fmt.digits(late), date: fmt.date(x.eta!) })}</span>}
        </div>
        <DetailList
          items={[
            { label: t('imp.po'), value: <Code>{x.po.number}</Code> },
            ...(x.supplier ? [{ label: t('f.supplier'), value: x.supplier.name }] : []),
            { label: t('imp.currency'), value: x.exchangeRate ? `${x.currency} · ${t('imp.rateIs', { rate: x.exchangeRate })}` : x.currency },
            { label: t('imp.lc'), value: dash(x.lcNo) },
            { label: t('imp.bl'), value: dash(x.blNo) },
            { label: t('imp.carrier'), value: dash(x.carrier) },
            { label: t('imp.port'), value: dash(x.port) },
            { label: t('imp.etd'), value: x.etd ? fmt.date(x.etd) : '—' },
            { label: t('imp.etaLabel'), value: x.eta ? fmt.date(x.eta) : '—' },
            { label: t('imp.cnf'), value: dash(x.cnfAgent) },
          ]}
        />
        <section>
          <h3 className="mb-1 text-sm font-bold">{t('imp.goods')}</h3>
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {x.lines.map((l) => (
              <li key={`${l.crop}-${l.variety}`} className="flex justify-between px-3 py-2">
                <span>{l.crop} · {l.variety}</span>
                <span className="tabular font-semibold">{fmt.kg(l.kg)}</span>
              </li>
            ))}
          </ul>
        </section>
        <History entries={x.history} />
      </Stack>
    </Modal>
  )
}

/** A shipment against an open purchase order (FR-PUR-01). */
function NewShipmentForm({ onClose }: { onClose: () => void }) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  const orders = useQuery({ queryKey: ['purchase-orders', 'all'], queryFn: () => purchasingApi.orders({ pageSize: 200 }) })
  const shipments = useQuery({ queryKey: ['shipments', 'board'], queryFn: () => purchasingApi.shipments({ pageSize: 200 }) })
  const busy = new Set((shipments.data?.items ?? []).filter((x) => x.stage !== 'received').map((x) => x.po.id))
  const options = (orders.data?.items ?? [])
    .filter((po) => (po.status === 'ordered' || po.status === 'partly_received') && !busy.has(po.id))
    .map((po) => ({ value: po.id, label: `${po.number} · ${po.supplier?.name ?? po.currency} · ${po.lines.map((l) => l.variety.name).join(', ')}` }))
  const [f, setF] = useState({ poId: '', lcNo: '', blNo: '', carrier: '', port: '', etd: '', eta: addDays(today, 30), cnfAgent: '', exchangeRate: '' })
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }))
  const po = orders.data?.items.find((p) => p.id === f.poId)
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('imp.new')}
      description={t('imp.newBody')}
      submitLabel={t('imp.save')}
      disabled={!f.poId}
      onSubmit={() => purchasingApi.addShipment({ ...f, lcNo: f.lcNo.trim(), blNo: f.blNo.trim(), carrier: f.carrier.trim(), port: f.port.trim(), cnfAgent: f.cnfAgent.trim(), exchangeRate: f.exchangeRate.trim() })}
      success={(x: Shipment) => t('imp.saved', { number: x.number, stage: t(`status.${x.stage}`) })}
      invalidate={[['shipments'], ['purchase-orders'], ['dashboard'], ['shown-stock']]}
    >
      {({ errors }) => (
        <>
          <SelectField label={t('imp.po')} value={f.poId} onChange={(poId) => set({ poId })} options={options} placeholder={t('common.choose')} required error={errors.poId} hint={orders.data && options.length === 0 ? t('imp.noPo') : undefined} />
          {po && <p className="text-xs text-ink-2">{po.lines.map((l) => `${l.crop} ${l.variety.name} ${fmt.kg(l.kg)}`).join(' · ')}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('imp.rate', { currency: po?.currency ?? '' })} inputMode="decimal" value={f.exchangeRate} onChange={(exchangeRate) => set({ exchangeRate })} required error={errors.exchangeRate} hint={t('imp.rateHint')} />
            <TextField label={t('imp.lc')} value={f.lcNo} onChange={(lcNo) => set({ lcNo })} hint={t('imp.lcHint')} />
            <TextField label={t('imp.bl')} value={f.blNo} onChange={(blNo) => set({ blNo })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('imp.carrier')} value={f.carrier} onChange={(carrier) => set({ carrier })} />
            <TextField label={t('imp.port')} value={f.port} onChange={(port) => set({ port })} required error={errors.port} placeholder={t('imp.portPh')} />
            <TextField label={t('imp.cnf')} value={f.cnfAgent} onChange={(cnfAgent) => set({ cnfAgent })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('imp.etd')} type="date" value={f.etd} onChange={(etd) => set({ etd })} />
            <TextField label={t('imp.etaLabel')} type="date" min={f.etd || undefined} value={f.eta} onChange={(eta) => set({ eta })} required error={errors.eta} />
          </div>
        </>
      )}
    </FormModal>
  )
}
