import { useQuery } from '@tanstack/react-query'
import { ArrowRightLeft, FileText, HandCoins, MessageCircleQuestion, PackageMinus, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { errorMessage } from '@/api/errorMessage'
import { hrApi, LIST } from '@/api/endpoints'
import type { Asset, Consumable } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, MoneyField, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { Tabs } from '@/components/Tabs'
import { useToast } from '@/components/toast'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha, mulPoisha, parseTakaInput, toAsciiDigits, todayInDhaka, type Poisha } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList, useTabParam } from '../common/hooks'
import { useStaffOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'
import { ChoiceField } from '../crm/parts'
import { ASSET_CATEGORIES, ASSET_STATUSES, storedLabel } from './hr'

const VIEWS = ['assets', 'consumables'] as const
type View = (typeof VIEWS)[number]
const EXAMPLES = ['ast.example1', 'ast.example2'] as const
/** Invoice and warranty card: a PDF or a photo, at most 10 MB (FR-HR-06). */
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_FILE = 10 * 1024 * 1024
const MAX_PARTS = 8

const absPoisha = (value: Poisha) => String(value).replace(/^-/, '')

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/**
 * Assets and office consumables (FR-HR-06 to 08): numbered by category, with parts and warranty
 * ends, holders over time, invoice and warranty card, straight-line depreciation, sale or scrap
 * with its gain or loss, a warranty question box, and consumables issued from a stock list.
 */
export function AssetsPage() {
  const { t } = useI18n()
  const [view, setView] = useTabParam<View>(VIEWS, 'assets')
  return (
    <Stack>
      <Tabs
        label={t('ast.views')}
        value={view}
        onChange={setView}
        tabs={[
          { id: 'assets', label: t('ast.v.assets') },
          { id: 'consumables', label: t('ast.v.consumables') },
        ]}
      >
        {view === 'assets' ? <AssetsView /> : <ConsumablesView />}
      </Tabs>
    </Stack>
  )
}

// ---------------------------------------------------------------- assets

function WarrantyBox({ onOpen }: { onOpen: (id: string) => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const [question, setQuestion] = useState('')
  const ask = useAction((q: string) => hrApi.warrantyQuestion(q), { quietError: true })
  const send = (text: string) => {
    if (text.trim().length >= 3) ask.mutate(text.trim())
  }
  const answer = ask.data
  const openId = answer?.assetId
  return (
    <section className="card p-4" aria-labelledby="warranty-q">
      <h2 id="warranty-q" className="flex items-center gap-2 font-display text-sm font-bold">
        <MessageCircleQuestion aria-hidden className="size-4 text-primary" />
        {t('ast.askTitle')}
      </h2>
      <p className="mt-0.5 mb-2 text-xs text-ink-3">{t('ast.askHint')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send(question)
        }}
      >
        <TextField className="min-w-[240px] flex-1" label={<span className="sr-only">{t('ast.askTitle')}</span>} value={question} onChange={setQuestion} placeholder={t('ast.example1')} maxLength={200} />
        <Button type="submit" disabled={question.trim().length < 3 || ask.isPending}>
          {ask.isPending ? t('ast.asking') : t('ast.ask')}
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-ink-3">{t('ast.try')}</span>
        {EXAMPLES.map((key) => (
          <button
            key={key}
            type="button"
            className="rounded-full border border-line bg-inset px-2.5 py-1 text-ink-2 hover:border-primary hover:text-primary"
            onClick={() => {
              setQuestion(t(key))
              send(t(key))
            }}
          >
            {t(key)}
          </button>
        ))}
      </div>
      {answer && (
        <Note tone={openId ? undefined : 'warn'} className="mt-3">
          <span aria-live="polite">{answer.answer}</span>
          {openId && (
            <>
              {' '}
              <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => onOpen(openId)}>
                {t('ast.openAsset', { number: answer.asset ?? '' })}
              </button>
            </>
          )}
        </Note>
      )}
      {ask.error && (
        <Note tone="bad" className="mt-3">
          {errorMessage(ask.error, i18n)}
        </Note>
      )}
    </section>
  )
}

function WarrantyCell({ asset }: { asset: Asset }) {
  const { t, fmt } = useI18n()
  const live = asset.parts.filter((p) => p.underWarranty)
  if (asset.disposal || asset.parts.length === 0) return <span className="text-ink-3">—</span>
  if (live.length === 0) return <span className="text-ink-3">{t('ast.warrantyOver')}</span>
  const next = [...live].sort((x, y) => x.warrantyEnd.localeCompare(y.warrantyEnd))[0]
  return (
    <>
      <span className="font-semibold text-primary">{t('ast.partsUnder', { count: live.length })}</span>
      <Sub>{t('ast.nextEnds', { date: fmt.date(next.warrantyEnd) })}</Sub>
    </>
  )
}

function AssetsView() {
  const i18n = useI18n()
  const { t, tk, fmt } = i18n
  const { can } = useAuth()
  const { params, query } = usePagedList<Asset>('assets', hrApi.assets)
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const staff = useStaffOptions()
  const columns: Column<Asset>[] = [
    {
      key: 'number',
      header: t('ast.number'),
      nowrap: true,
      cell: (a) => (
        <>
          <Code>{a.number}</Code>
          <Sub>{storedLabel(i18n, 'assetCategory', a.category)}</Sub>
        </>
      ),
    },
    { key: 'name', header: t('ast.name'), className: 'min-w-[200px]', cell: (a) => <span className="font-semibold">{a.name}</span> },
    { key: 'holder', header: t('ast.holder'), cell: (a) => a.holder?.name ?? <span className="text-ink-3">{a.disposal ? '—' : t('ast.store')}</span> },
    { key: 'bought', header: t('ast.bought'), nowrap: true, cell: (a) => fmt.date(a.purchasedOn) },
    { key: 'cost', header: t('ast.cost'), align: 'right', cell: (a) => <Money value={a.cost} /> },
    {
      key: 'book',
      header: t('ast.bookValue'),
      align: 'right',
      cell: (a) =>
        a.disposal ? (
          <span className="text-ink-3">—</span>
        ) : (
          <>
            <Money value={a.bookValue} strong />
            <Sub>{comparePoisha(a.bookValue, 0) > 0 ? t('ast.perMonth', { amount: fmt.money(a.monthlyDepreciation) }) : t('ast.writtenOff')}</Sub>
          </>
        ),
    },
    { key: 'warranty', header: t('ast.warranty'), cell: (a) => <WarrantyCell asset={a} /> },
    { key: 'status', header: t('ast.status'), cell: (a) => <StatusBadge status={a.status} /> },
  ]
  return (
    <div className="flex flex-col gap-4">
      <WarrantyBox onOpen={setOpen} />
      <section className="card p-4">
        <Toolbar className="mb-3">
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('ast.search')} />
          <FilterSelect label={t('ast.category')} value={params.get('category')} onChange={(category) => params.set({ category })} allLabel="" options={ASSET_CATEGORIES.map((c) => ({ value: c, label: storedLabel(i18n, 'assetCategory', c) }))} />
          <FilterSelect label={t('ast.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={ASSET_STATUSES.map((s) => ({ value: s, label: tk(`status.${s}`) }))} />
          <FilterSelect label={t('ast.holder')} value={params.get('holderId')} onChange={(holderId) => params.set({ holderId })} allLabel="" options={staff} />
          <div className="ml-auto flex gap-2">
            <ExportButton path={LIST.assets} fileName="assets" query={params.query} />
            {can(PERM.editHr) && (
              <Button onClick={() => setAdding(true)}>
                <Plus aria-hidden className="size-4" />
                {t('ast.add')}
              </Button>
            )}
          </div>
        </Toolbar>
        <DataTable
          label={t('ast.v.assets')}
          columns={columns}
          rows={query.data?.items}
          rowKey={(a) => a.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          onRowClick={(a) => setOpen(a.id)}
          minWidth={1040}
          empty={t('ast.none')}
        />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        <p className="mt-3 text-xs text-ink-3">{t('ast.depreciation')}</p>
      </section>
      {open && <AssetDrawer id={open} onClose={() => setOpen(null)} />}
      {adding && <AssetForm onClose={() => setAdding(false)} onDone={(a) => setOpen(a.id)} />}
    </div>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-ink-3 uppercase">{children}</h3>
}

function AssetDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const { can } = useAuth()
  const { data: a, error, refetch } = useQuery({ queryKey: ['assets', 'one', id], queryFn: () => hrApi.asset(id) })
  const [acting, setActing] = useState<'move' | 'dispose' | null>(null)
  const editable = can(PERM.editHr)
  return (
    <Modal open side onClose={onClose} title={a ? `${a.number} · ${a.name}` : t('common.loading')} description={a && storedLabel(i18n, 'assetCategory', a.category)}>
      {error ? (
        <Note tone="bad">
          {errorMessage(error, i18n)}{' '}
          <button className="underline" onClick={() => void refetch()}>
            {t('common.retry')}
          </button>
        </Note>
      ) : !a ? (
        <p className="text-sm text-ink-3">{t('common.loading')}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={a.status} />
            {!a.disposal && a.parts.some((p) => p.underWarranty) && <StatusBadge status="active" label={t('ast.someUnder')} />}
          </div>
          {a.disposal && (
            <Note tone={comparePoisha(a.disposal.result, 0) < 0 ? 'warn' : undefined}>
              {a.disposal.kind === 'sold' ? t('ast.soldOn', { date: fmt.date(a.disposal.on), price: fmt.money(a.disposal.price) }) : t('ast.scrappedOn', { date: fmt.date(a.disposal.on) })}{' '}
              {comparePoisha(a.disposal.result, 0) > 0
                ? t('ast.gain', { amount: fmt.money(a.disposal.result) })
                : comparePoisha(a.disposal.result, 0) < 0
                  ? t('ast.loss', { amount: fmt.money(absPoisha(a.disposal.result)) })
                  : t('ast.evenOut')}
            </Note>
          )}
          <DetailList
            items={[
              { label: t('ast.holder'), value: a.holder?.name ?? (a.disposal ? '—' : t('ast.store')) },
              { label: t('ast.bought'), value: fmt.date(a.purchasedOn) },
              { label: t('ast.cost'), value: <Money value={a.cost} /> },
              { label: t('ast.life'), value: t('ast.months', { count: a.lifeMonths }) },
              { label: t('ast.monthly'), value: <Money value={a.monthlyDepreciation} /> },
              ...(a.disposal ? [] : [{ label: t('ast.bookValue'), value: <Money value={a.bookValue} strong /> }]),
            ]}
          />
          {editable && (
            <div className="flex flex-wrap gap-2">
              {!a.disposal && (
                <>
                  <Button onClick={() => setActing('move')}>
                    <ArrowRightLeft aria-hidden className="size-4" />
                    {t('ast.move')}
                  </Button>
                  <Button variant="outline" onClick={() => setActing('dispose')}>
                    <HandCoins aria-hidden className="size-4" />
                    {t('ast.dispose')}
                  </Button>
                </>
              )}
              <AttachButton asset={a} />
            </div>
          )}
          <section>
            <SectionTitle>{t('ast.parts')}</SectionTitle>
            {a.parts.length === 0 ? (
              <p className="text-sm text-ink-3">{t('ast.noParts')}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {a.parts.map((p) => (
                  <li key={`${p.name}-${p.serial}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line px-3 py-2 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">{p.name}</span>
                      <Sub>
                        <span className="font-mono">{p.serial || '—'}</span>
                      </Sub>
                    </span>
                    <span className="text-right">
                      <StatusBadge status={p.underWarranty ? 'active' : 'expired'} label={p.underWarranty ? t('ast.under') : t('ast.ended')} />
                      <Sub>{p.underWarranty ? t('ast.until', { date: fmt.date(p.warrantyEnd) }) : t('ast.endedOn', { date: fmt.date(p.warrantyEnd) })}</Sub>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <SectionTitle>{t('ast.holders')}</SectionTitle>
            <ol className="flex flex-col gap-1.5 text-[13px]">
              {[...a.holders].reverse().map((h, i) => (
                <li key={`${h.from}-${i}`} className={i === 0 && !a.disposal ? 'border-l-2 border-primary pl-3' : 'border-l-2 border-line pl-3'}>
                  <span className="font-semibold">{h.name ?? t('ast.store')}</span>
                  <Sub>{h.to ? t('ast.fromTo', { from: fmt.date(h.from), to: fmt.date(h.to) }) : t('ast.since', { date: fmt.date(h.from) })}</Sub>
                </li>
              ))}
            </ol>
          </section>
          <section>
            <SectionTitle>{t('ast.files')}</SectionTitle>
            {a.attachments.length === 0 ? (
              <p className="text-sm text-ink-3">{t('ast.noFiles')}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {a.attachments.map((f) => (
                  <li key={f} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-inset px-2.5 py-1 text-xs">
                    <FileText aria-hidden className="size-3.5 text-ink-3" />
                    {f}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {acting === 'move' && <MoveForm asset={a} onClose={() => setActing(null)} />}
          {acting === 'dispose' && <DisposeForm asset={a} onClose={() => setActing(null)} />}
        </div>
      )}
    </Modal>
  )
}

function AttachButton({ asset }: { asset: Asset }) {
  const { t } = useI18n()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const attach = useAction((file: { name: string; type: string; content: string }) => hrApi.attachAssetFile(asset.id, file), {
    success: (_a, file) => t('ast.attached', { name: file.name }),
    invalidate: [['assets']],
  })
  const pick = async (file: File | undefined) => {
    if (!file) return
    if (!FILE_TYPES.includes(file.type)) return toast.info(t('ast.fileType'))
    if (file.size > MAX_FILE) return toast.info(t('ast.fileBig'))
    attach.mutate({ name: file.name, type: file.type, content: await readBase64(file) })
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        accept=".pdf,.jpg,.jpeg,.png,.webp"
        onChange={(e) => {
          void pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <Button variant="outline" disabled={attach.isPending} onClick={() => input.current?.click()}>
        <Paperclip aria-hidden className="size-4" />
        {attach.isPending ? t('ast.attaching') : t('ast.attach')}
      </Button>
    </>
  )
}

function MoveForm({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { t } = useI18n()
  const staff = useStaffOptions()
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')
  // Only places it is not already in.
  const options = [...(asset.holder ? [{ value: 'store', label: t('ast.toStore') }] : []), ...staff.filter((s) => s.value !== asset.holder?.id)]
  return (
    <FormModal
      onClose={onClose}
      title={t('ast.moveTitle', { number: asset.number })}
      description={asset.holder ? t('ast.withNow', { name: asset.holder.name }) : t('ast.inStoreNow')}
      submitLabel={t('ast.move')}
      onSubmit={() => hrApi.moveAsset(asset.id, { holderId: to === 'store' ? null : to, reason: reason.trim() })}
      success={(a) => t('ast.moved', { number: a.number })}
      invalidate={[['assets']]}
    >
      {({ errors }) => (
        <>
          <SelectField label={t('ast.movesTo')} value={to} onChange={setTo} options={options} placeholder={t('common.choose')} error={errors.holderId} required />
          <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} placeholder={t('ast.moveReasonPh')} error={errors.reason} required />
        </>
      )}
    </FormModal>
  )
}

/** Sale or scrap, with the journal it posts worked out the way the server does (FR-HR-07). */
function DisposeForm({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [kind, setKind] = useState<'sold' | 'scrapped'>('sold')
  const [price, setPrice] = useState('')
  const [reason, setReason] = useState('')
  const typed = parseTakaInput(price)
  const got = kind === 'sold' && typed !== null && comparePoisha(typed, 0) > 0 ? typed : '0'
  const writtenOff = addPoisha(asset.cost, `-${asset.bookValue}`)
  const result = addPoisha(got, `-${asset.bookValue}`)
  const sign = comparePoisha(result, 0)
  const priceMissing = kind === 'sold' && got === '0'
  const rows: Array<{ code: string; name: string; debit?: Poisha; credit?: Poisha }> = [
    ...(comparePoisha(writtenOff, 0) > 0 ? [{ code: '1510', name: t('ast.acc1510'), debit: writtenOff }] : []),
    ...(got !== '0' ? [{ code: '1110', name: t('ast.acc1110'), debit: got }] : []),
    ...(sign < 0 ? [{ code: '5880', name: t('ast.acc5880'), debit: absPoisha(result) }] : []),
    { code: '1500', name: t('ast.acc1500'), credit: asset.cost },
    ...(sign > 0 ? [{ code: '4310', name: t('ast.acc4310'), credit: result }] : []),
  ]
  return (
    <FormModal
      onClose={onClose}
      title={t('ast.disposeTitle', { number: asset.number })}
      description={asset.name}
      submitLabel={kind === 'sold' ? t('ast.confirmSell') : t('ast.confirmScrap')}
      variant="danger"
      onSubmit={() => hrApi.disposeAsset(asset.id, { kind, price: kind === 'sold' ? (typed ?? '') : '0', reason: reason.trim() })}
      success={(a) => (a.disposal?.kind === 'sold' ? t('ast.soldDone', { number: a.number }) : t('ast.scrappedDone', { number: a.number }))}
      invalidate={[['assets']]}
    >
      {({ errors }) => (
        <>
          <ChoiceField
            label={t('ast.what')}
            value={kind}
            onChange={setKind}
            options={[
              { value: 'sold', label: t('ast.sell') },
              { value: 'scrapped', label: t('ast.scrap') },
            ]}
            error={errors.kind}
          />
          {kind === 'sold' && <MoneyField label={t('ast.price')} value={price} onChange={setPrice} error={errors.price} hint={t('ast.priceHint')} required />}
          <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} placeholder={kind === 'sold' ? t('ast.sellReasonPh') : t('ast.scrapReasonPh')} error={errors.reason} required />
          <Note>
            {t('ast.bookToday', { amount: fmt.money(asset.bookValue) })}{' '}
            {priceMissing ? t('ast.typePrice') : sign > 0 ? t('ast.willGain', { amount: fmt.money(result) }) : sign < 0 ? t('ast.willLose', { amount: fmt.money(absPoisha(result)) }) : t('ast.evenOut')}
          </Note>
          {!priceMissing && (
            <table className="w-full text-[13px]">
              <caption className="mb-1 text-left text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('ast.posting')}</caption>
              <thead className="text-[11px] tracking-wide text-ink-3 uppercase">
                <tr>
                  <th scope="col" className="py-1 text-left font-semibold">
                    {t('f.account')}
                  </th>
                  <th scope="col" className="py-1 text-right font-semibold">
                    {t('f.debit')}
                  </th>
                  <th scope="col" className="py-1 text-right font-semibold">
                    {t('f.credit')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.code} className="border-t border-line">
                    <td className="py-1.5">
                      {r.code} · {r.name}
                    </td>
                    <td className="py-1.5 text-right">{r.debit !== undefined && <Money value={r.debit} />}</td>
                    <td className="py-1.5 text-right">{r.credit !== undefined && <Money value={r.credit} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </FormModal>
  )
}

interface PartLine {
  name: string
  serial: string
  warrantyEnd: string
}

function AssetForm({ onClose, onDone }: { onClose: () => void; onDone: (a: Asset) => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const staff = useStaffOptions()
  const today = todayInDhaka()
  const [category, setCategory] = useState('')
  const [name, setName] = useState('')
  const [purchasedOn, setPurchasedOn] = useState(today)
  const [cost, setCost] = useState('')
  const [life, setLife] = useState('36')
  const [holderId, setHolderId] = useState('')
  const [parts, setParts] = useState<PartLine[]>([])
  const setPart = (i: number, patch: Partial<PartLine>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <FormModal
      size="lg"
      onClose={onClose}
      title={t('ast.add')}
      description={t('ast.addHint')}
      submitLabel={t('ast.save')}
      onSubmit={() =>
        hrApi.addAsset({
          category,
          name: name.trim(),
          purchasedOn,
          cost: parseTakaInput(cost) ?? '',
          lifeMonths: Number(toAsciiDigits(life)) || 0,
          holderId,
          parts: parts.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), serial: p.serial.trim(), warrantyEnd: p.warrantyEnd })),
        })
      }
      success={(a) => t('ast.saved', { number: a.number })}
      invalidate={[['assets']]}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField label={t('ast.category')} value={category} onChange={setCategory} options={ASSET_CATEGORIES.map((c) => ({ value: c, label: storedLabel(i18n, 'assetCategory', c) }))} placeholder={t('common.choose')} error={errors.category} required />
            <TextField label={t('ast.name')} value={name} onChange={setName} placeholder={t('ast.namePlaceholder')} error={errors.name} required />
          </FormGrid>
          <FormGrid cols={3}>
            <TextField type="date" label={t('ast.bought')} value={purchasedOn} onChange={setPurchasedOn} max={today} error={errors.purchasedOn} required />
            <MoneyField label={t('ast.cost')} value={cost} onChange={setCost} error={errors.cost} required />
            <TextField label={t('ast.life')} value={life} onChange={setLife} inputMode="numeric" suffix={t('ast.monthsUnit')} error={errors.lifeMonths} hint={t('ast.lifeHint')} required />
          </FormGrid>
          <SelectField label={t('ast.holder')} value={holderId} onChange={setHolderId} options={staff} placeholder={t('ast.keepInStore')} />
          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>{t('ast.parts')}</legend>
            {parts.length === 0 && <p className="text-xs text-ink-3">{t('ast.partsHint')}</p>}
            {parts.map((p, i) => (
              <div key={i} className="grid items-start gap-2 rounded-xl border border-line p-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <TextField label={t('ast.partN', { n: i + 1 })} value={p.name} onChange={(v) => setPart(i, { name: v })} placeholder={t('ast.partPlaceholder')} />
                <TextField label={t('ast.serial')} value={p.serial} onChange={(v) => setPart(i, { serial: v })} />
                <TextField type="date" label={t('ast.warrantyEnd')} value={p.warrantyEnd} onChange={(v) => setPart(i, { warrantyEnd: v })} min={purchasedOn} required={!!p.name.trim()} />
                <Button variant="ghost" size="sm" className="mt-6" onClick={() => setParts(parts.filter((_, j) => j !== i))} aria-label={t('ast.removePart', { n: i + 1 })}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </div>
            ))}
            {errors.parts && (
              <p role="alert" className="text-[11px] font-medium text-danger">
                {errors.parts}
              </p>
            )}
            {parts.length < MAX_PARTS && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => setParts([...parts, { name: '', serial: '', warrantyEnd: '' }])}>
                <Plus aria-hidden className="size-3.5" />
                {t('ast.addPart')}
              </Button>
            )}
          </fieldset>
          <p className="text-xs text-ink-3">{t('ast.filesHint')}</p>
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- consumables

function ConsumablesView() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['consumables'], queryFn: hrApi.consumables })
  const [issuing, setIssuing] = useState<Consumable | null>(null)
  const editable = can(PERM.editHr)
  const items = data ?? []
  // Less left than went out this month: about a month's use or less.
  const low = (c: Consumable) => c.inStock < c.issuedThisMonth
  const stockValue = addPoisha(...items.map((c) => mulPoisha(c.costEach, c.inStock)))
  const usedValue = addPoisha(...items.map((c) => mulPoisha(c.costEach, c.issuedThisMonth)))
  const columns: Column<Consumable>[] = [
    { key: 'name', header: t('cons.item'), cell: (c) => <span className="font-semibold">{c.name}</span> },
    {
      key: 'stock',
      header: t('cons.inStock'),
      align: 'right',
      cell: (c) => (
        <>
          <span className={low(c) ? 'font-semibold text-[#8a5a00]' : undefined}>{t('cons.qty', { n: c.inStock, unit: c.unit })}</span>
          {low(c) && <Sub>{t('cons.low')}</Sub>}
        </>
      ),
    },
    { key: 'issued', header: t('cons.issued'), align: 'right', cell: (c) => t('cons.qty', { n: c.issuedThisMonth, unit: c.unit }) },
    { key: 'each', header: t('cons.each'), align: 'right', cell: (c) => <Money value={c.costEach} /> },
    { key: 'value', header: t('cons.value'), align: 'right', cell: (c) => <Money value={mulPoisha(c.costEach, c.inStock)} strong /> },
    ...(editable
      ? [
          {
            key: 'act',
            header: <span className="sr-only">{t('cons.issue')}</span>,
            align: 'right' as const,
            cell: (c: Consumable) => (
              <Button size="sm" variant="outline" disabled={c.inStock === 0} onClick={() => setIssuing(c)} aria-label={t('cons.issueOne', { name: c.name })}>
                <PackageMinus aria-hidden className="size-3.5" />
                {t('cons.issue')}
              </Button>
            ),
          },
        ]
      : []),
  ]
  return (
    <div className="flex flex-col gap-4">
      <StatGrid>
        <Stat label={t('cons.s.items')} value={fmt.number(items.length)} />
        <Stat label={t('cons.s.stock')} value={fmt.money(stockValue)} tone="teal" />
        <Stat label={t('cons.s.used')} value={fmt.money(usedValue)} hint={t('cons.s.usedHint')} />
        <Stat label={t('cons.s.low')} value={fmt.number(items.filter(low).length)} tone={items.some(low) ? 'warm' : 'plain'} hint={t('cons.s.lowHint')} />
      </StatGrid>
      <section className="card p-4">
        <Note className="mb-3">{t('cons.hint')}</Note>
        <DataTable
          label={t('ast.v.consumables')}
          columns={columns}
          rows={data}
          rowKey={(c) => c.id}
          loading={isPending}
          error={error}
          onRetry={() => void refetch()}
          minWidth={760}
          empty={t('cons.none')}
          foot={
            data && (
              <tr>
                <td className="px-3 py-2 font-semibold" colSpan={4}>
                  {t('f.total')}
                </td>
                <td className="px-3 py-2 text-right">
                  <Money value={stockValue} strong />
                </td>
                {editable && <td />}
              </tr>
            )
          }
        />
      </section>
      {issuing && <IssueForm item={issuing} onClose={() => setIssuing(null)} />}
    </div>
  )
}

function IssueForm({ item, onClose }: { item: Consumable; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const staff = useStaffOptions()
  const [qty, setQty] = useState('1')
  const [toStaffId, setToStaffId] = useState('')
  const n = Number(toAsciiDigits(qty.trim()))
  const whole = Number.isInteger(n) && n > 0
  return (
    <FormModal
      onClose={onClose}
      title={t('cons.issueTitle', { name: item.name })}
      description={t('cons.left', { n: item.inStock, unit: item.unit })}
      submitLabel={t('cons.issue')}
      onSubmit={() => hrApi.issueConsumable(item.id, whole ? n : 0, toStaffId)}
      success={(c) => t('cons.issuedDone', { name: c.name })}
      invalidate={[['consumables']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <TextField label={t('cons.howMany')} value={qty} onChange={setQty} inputMode="numeric" suffix={item.unit} error={errors.qty} required />
            <SelectField label={t('cons.toWhom')} value={toStaffId} onChange={setToStaffId} options={staff} placeholder={t('common.choose')} error={errors.toStaffId} required />
          </FormGrid>
          {whole && n > item.inStock && <Note tone="warn">{t('cons.over', { n: item.inStock, unit: item.unit })}</Note>}
          {whole && n <= item.inStock && <p className="text-xs text-ink-3">{t('cons.costNote', { amount: fmt.money(mulPoisha(item.costEach, n)) })}</p>}
        </>
      )}
    </FormModal>
  )
}
