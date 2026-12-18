import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { mastersApi, stockApi } from '@/api/endpoints'
import type { Lot, PackBatch, Poisha } from '@/api/types'
import { Barcode } from '@/components/Barcode'
import { Button } from '@/components/Button'
import { CheckboxField, TextField } from '@/components/form'
import { PrintPortal } from '@/components/PrintPortal'
import { SearchPicker } from '@/components/SearchPicker'
import { Tabs } from '@/components/Tabs'
import { useI18n } from '@/i18n/context'
import { Note, Stack, Sub } from '../common/ui'

interface BagLabel { code: string; lotNo: string; crop: string; variety: string; kg: string; arrival: string; receipt: string; location: string; germination: number | null; testedOn: string | null }
interface BatchLabel { code: string; name: string; packSize: number; lotNo: string; packedOn: string; germination: number | null; testedOn: string | null; mrp: Poisha }

/** Bag labels for a lot and packet labels for a batch, with a barcode of the number (FR-STK-10). */
export function LabelsPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'bags' | 'batch'>(params.get('batch') ? 'batch' : 'bags')
  return (
    <section className="card p-4">
      <Tabs label={t('nav.packing.labels')} value={tab} onChange={setTab} tabs={[{ id: 'bags', label: t('labels.bags') }, { id: 'batch', label: t('labels.batch') }]}>
        {tab === 'bags' ? <BagLabels initialLot={params.get('lot')} /> : <BatchLabels initialBatch={params.get('batch')} />}
      </Tabs>
    </section>
  )
}

function BagLabels({ initialLot }: { initialLot: string | null }) {
  const { t, fmt } = useI18n()
  // undefined = not touched yet, so a ?lot= link fills the picker without an effect.
  const [picked, setLot] = useState<Lot | null | undefined>(undefined)
  const preset = useQuery({ queryKey: ['lot', initialLot], queryFn: () => stockApi.lot(initialLot!), enabled: !!initialLot && picked === undefined })
  const lot = picked === undefined ? (preset.data ?? null) : picked
  const detail = useQuery({ queryKey: ['lot', lot?.id], queryFn: () => stockApi.lot(lot!.id), enabled: !!lot })
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const bags = (detail.data?.bagsList ?? []).filter((b) => Number(b.kg) > 0)
  const labels: BagLabel[] = bags
    .filter((b) => !skip.has(b.id))
    .map((b) => ({ code: b.bagNo, lotNo: b.lot.lotNo, crop: b.lot.crop, variety: b.lot.variety, kg: b.kg, arrival: b.arrival.date, receipt: b.arrival.receiptNo, location: b.location.name, germination: detail.data!.germinationPct, testedOn: detail.data!.testedOn }))
  const print = () => window.print()
  return (
    <Stack>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,420px)_auto_1fr] sm:items-end">
        <SearchPicker<Lot>
          label={t('f.lot')}
          value={lot}
          onChange={(l) => { setLot(l); setSkip(new Set()) }}
          search={async (q) => (await stockApi.lots({ q, pageSize: 8 })).items}
          queryKey="label-lots"
          itemKey={(l) => l.id}
          itemLabel={(l) => `${l.lotNo} · ${l.crop.name} ${l.variety.name}`}
          renderItem={(l) => (<><span className="font-semibold">{l.lotNo}</span> · {l.crop.name} {l.variety.name}<Sub>{fmt.kg(l.bulkKg)} · {t('stock.arrivalsBags', { a: fmt.digits(l.arrivals), b: fmt.digits(l.bags) })}</Sub></>)}
        />
        <Button onClick={print} disabled={labels.length === 0}><Printer aria-hidden className="size-4" />{t('labels.print', { n: fmt.digits(labels.length) })}</Button>
      </div>
      {lot && bags.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {bags.map((b) => (
            <CheckboxField key={b.id} label={`${b.bagNo} · ${fmt.kg(b.kg)}`} checked={!skip.has(b.id)} onChange={(on) => setSkip((prev) => { const n = new Set(prev); if (on) n.delete(b.id); else n.add(b.id); return n })} />
          ))}
        </div>
      )}
      {lot && detail.data && bags.length === 0 && <Note tone="warn">{t('labels.noBags')}</Note>}
      {!lot && <Note>{t('labels.pickLot')}</Note>}
      <LabelSheet>{labels.map((l) => <BagLabelCard key={l.code} label={l} />)}</LabelSheet>
      <PrintPortal><div className="print-page"><LabelSheet print>{labels.map((l) => <BagLabelCard key={l.code} label={l} />)}</LabelSheet></div></PrintPortal>
    </Stack>
  )
}

function BatchLabels({ initialBatch }: { initialBatch: string | null }) {
  const { t, fmt } = useI18n()
  const [picked, setBatch] = useState<PackBatch | null | undefined>(undefined)
  const [copies, setCopies] = useState('12')
  const preset = useQuery({ queryKey: ['batch', initialBatch], queryFn: async () => (await stockApi.batches({ q: '', pageSize: 500 })).items.find((b) => b.id === initialBatch) ?? null, enabled: !!initialBatch && picked === undefined })
  const batch = picked === undefined ? (preset.data ?? null) : picked
  const items = useQuery({ queryKey: ['items', 'all'], queryFn: () => mastersApi.items({ pageSize: 500 }), staleTime: 300_000 })
  const n = Math.min(200, Math.max(0, Number.parseInt(copies, 10) || 0))
  const label: BatchLabel | null = batch && { code: batch.number, name: batch.item.name, packSize: batch.item.packSize, lotNo: batch.lot.lotNo, packedOn: batch.packedOn, germination: batch.germinationPct, testedOn: batch.testedOn, mrp: items.data?.items.find((i) => i.id === batch.item.id)?.mrp ?? batch.mrp }
  const labels = label ? Array.from({ length: n }, () => label) : []
  const print = () => window.print()
  return (
    <Stack>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,420px)_120px_auto_1fr] sm:items-end">
        <SearchPicker<PackBatch>
          label={t('f.batch')}
          value={batch}
          onChange={setBatch}
          search={async (q) => (await stockApi.batches({ q, pageSize: 8 })).items}
          queryKey="label-batches"
          itemKey={(b) => b.id}
          itemLabel={(b) => `${b.number} · ${b.item.name} ${fmt.packSize(b.item.packSize)}`}
          renderItem={(b) => (<><span className="font-semibold">{b.number}</span> · {b.item.name} {fmt.packSize(b.item.packSize)}<Sub>{t('f.lot')} {b.lot.lotNo} · {fmt.date(b.packedOn)}</Sub></>)}
        />
        <TextField label={t('labels.copies')} inputMode="numeric" value={copies} onChange={setCopies} />
        <Button onClick={print} disabled={labels.length === 0}><Printer aria-hidden className="size-4" />{t('labels.print', { n: fmt.digits(labels.length) })}</Button>
      </div>
      {!batch && <Note>{t('labels.pickBatch')}</Note>}
      <LabelSheet>{labels.slice(0, 6).map((l, i) => <BatchLabelCard key={i} label={l} />)}</LabelSheet>
      {labels.length > 6 && <p className="text-xs text-ink-3">{t('labels.previewNote', { n: fmt.digits(labels.length) })}</p>}
      <PrintPortal><div className="print-page"><LabelSheet print>{labels.map((l, i) => <BatchLabelCard key={i} label={l} />)}</LabelSheet></div></PrintPortal>
    </Stack>
  )
}

function LabelSheet({ children, print }: { children: ReactNode; print?: boolean }) {
  return <div className={print ? 'grid grid-cols-3 gap-2 p-4' : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'}>{children}</div>
}

function BagLabelCard({ label }: { label: BagLabel }) {
  const { t, fmt } = useI18n()
  return (
    <div className="flex break-inside-avoid flex-col gap-1 rounded-lg border border-ink/40 bg-white p-3 text-[12px] text-black">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[15px] font-bold">{label.code}</span>
        <span className="font-semibold">{fmt.kg(label.kg)}</span>
      </div>
      <Barcode value={label.code} height={38} className="w-full" />
      <p className="font-semibold">{label.crop} · {label.variety}</p>
      <p>{t('f.lot')} {label.lotNo} · {label.receipt} · {fmt.date(label.arrival)}</p>
      <p>{label.location}{label.germination !== null ? ` · ${t('f.germination')} ${fmt.percent(label.germination)}` : ''}</p>
    </div>
  )
}

function BatchLabelCard({ label }: { label: BatchLabel }) {
  const { t, fmt } = useI18n()
  return (
    <div className="flex break-inside-avoid flex-col gap-1 rounded-lg border border-ink/40 bg-white p-3 text-[12px] text-black">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[14px] font-bold">{label.name}</span>
        <span className="font-semibold">{fmt.packSize(label.packSize)}</span>
      </div>
      <Barcode value={label.code} height={32} className="w-full" />
      <p className="font-mono font-semibold">{label.code} · {t('f.lot')} {label.lotNo}</p>
      <p>{t('labels.packed')} {fmt.date(label.packedOn)}{label.germination !== null ? ` · ${t('f.germination')} ${fmt.percent(label.germination)}` : ''}</p>
      <p className="font-semibold">{t('f.mrp')} {fmt.money(label.mrp)}</p>
    </div>
  )
}
