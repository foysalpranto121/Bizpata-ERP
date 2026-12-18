import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheck, PackagePlus, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { fieldErrors } from '@/api/errorMessage'
import { LIST, mastersApi, stockApi } from '@/api/endpoints'
import type { PackingEntryKind, PackingJob } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { FormError, FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { kgToMg, mgToKg, parseKgInput } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const KINDS: PackingEntryKind[] = ['issue_seed', 'top_up', 'return_seed', 'issue_packets', 'return_packets']
const SEED_KINDS = new Set<PackingEntryKind>(['issue_seed', 'top_up', 'return_seed'])

/** Seed in by weight, empty packets in by count, returns and top-ups, then packets made and the wastage (FR-STK-04, 05, 06). */
export function PackingJobsPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('packing-jobs', stockApi.packingJobs)
  const [open, setOpen] = useOpenParam()
  const [starting, setStarting] = useState(false)
  const columns: Column<PackingJob>[] = [
    { key: 'no', header: t('f.number'), cell: (j) => <Code>{j.number}</Code>, nowrap: true },
    { key: 'item', header: t('f.item'), cell: (j) => (<><span className="font-semibold">{j.item.name}</span><Sub>{fmt.packSize(j.item.packSize)} · {t('f.lot')} {j.lot.lotNo}</Sub></>) },
    { key: 'status', header: t('f.status'), cell: (j) => <StatusBadge status={j.status === 'open' ? 'running' : 'finished'} /> },
    { key: 'dates', header: t('f.date'), nowrap: true, cell: (j) => (<>{fmt.date(j.startedOn)}<Sub>{j.officer}</Sub></>) },
    { key: 'issued', header: t('pack.seedIssued'), align: 'right', cell: (j) => <span className="tabular">{fmt.kg(j.issuedKg)}</span> },
    { key: 'made', header: t('f.made'), align: 'right', cell: (j) => (j.status === 'finished' ? <span className="tabular font-semibold">{fmt.number(j.made)}</span> : '—') },
    { key: 'waste', header: t('f.wastage'), align: 'right', cell: (j) => (j.status === 'finished' ? <><span className="tabular">{fmt.kg(j.seedWastedKg)}</span><Sub>{t('pack.packetsWasted', { n: fmt.number(j.packetsWasted) })}</Sub></> : '—') },
    { key: 'batch', header: t('f.batch'), cell: (j) => (j.batch ? <Code>{j.batch.number}</Code> : '—') },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={[{ value: 'open', label: t('status.running') }, { value: 'finished', label: t('status.finished') }]} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.packingJobs} fileName="packing-jobs" query={params.query} />
          {can(PERM.editStock) && <Button onClick={() => setStarting(true)}><PackagePlus aria-hidden className="size-4" />{t('pack.start')}</Button>}
        </div>
      </Toolbar>
      <DataTable label={t('nav.packing.jobs')} columns={columns} rows={query.data?.items} rowKey={(j) => j.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} onRowClick={(j) => setOpen(j.id)} minWidth={980} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {open && <JobDrawer id={open} onClose={() => setOpen(null)} />}
      {starting && <StartForm onClose={() => setStarting(false)} onDone={(j) => setOpen(j.id)} />}
    </section>
  )
}

function StartForm({ onClose, onDone }: { onClose: () => void; onDone: (j: PackingJob) => void }) {
  const { t, fmt } = useI18n()
  const lots = useQuery({ queryKey: ['lots', 'packable'], queryFn: () => stockApi.lots({ status: 'open', pageSize: 200 }) })
  const [lotId, setLotId] = useState('')
  const [itemId, setItemId] = useState('')
  const lot = lots.data?.items.find((l) => l.id === lotId)
  const items = useQuery({ queryKey: ['items', 'crop', lot?.crop.id], queryFn: () => mastersApi.items({ cropId: lot!.crop.id, pageSize: 200 }), enabled: !!lot })
  return (
    <FormModal onClose={onClose} title={t('pack.start')} description={t('pack.startNote')} submitLabel={t('pack.start')} onSubmit={() => stockApi.startPacking({ lotId, itemId })} success={(j: PackingJob) => t('pack.started', { number: j.number })} invalidate={[['packing-jobs']]} onDone={onDone}>
      {({ errors }) => (
        <>
          <SelectField label={t('f.lot')} value={lotId} onChange={(v) => { setLotId(v); setItemId('') }} placeholder={t('common.choose')} error={errors.lotId} required options={(lots.data?.items ?? []).filter((l) => Number(l.bulkKg) > 0).map((l) => ({ value: l.id, label: `${l.lotNo} · ${l.crop.name} ${l.variety.name} · ${fmt.kg(l.bulkKg)}${l.retestDue ? ` · ${t('status.retest_due')}` : ''}` }))} />
          {lot && lot.germinationPct !== null && <Note tone={lot.germinationPct < 80 || lot.retestDue ? 'warn' : 'info'}>{t('pack.lotTest', { pct: fmt.percent(lot.germinationPct), date: lot.testedOn ? fmt.date(lot.testedOn) : '—' })}</Note>}
          <SelectField label={t('pack.sticker')} value={itemId} onChange={setItemId} placeholder={t('common.choose')} error={errors.itemId} required disabled={!lot} options={(items.data?.items ?? []).map((i) => ({ value: i.id, label: `${i.sellingName.name} · ${fmt.packSize(i.packSize)} · ${i.code}` }))} />
        </>
      )}
    </FormModal>
  )
}

function JobDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { data: job, error } = useQuery({ queryKey: ['packing-job', id], queryFn: () => stockApi.packingJob(id) })
  const [finishing, setFinishing] = useState(false)
  const editable = can(PERM.editStock) && job?.status === 'open'
  const inHand = job ? mgToKg(kgToMg(job.issuedKg) - kgToMg(job.returnedKg)) : '0.000'
  return (
    <Modal open side onClose={onClose} title={job ? `${t('pack.job')} ${job.number}` : t('common.loading')} description={job && `${job.item.name} · ${fmt.packSize(job.item.packSize)} · ${t('f.lot')} ${job.lot.lotNo}`}>
      {error ? <Note tone="bad">{t('error.generic')}</Note> : !job ? <p className="text-sm text-ink-3">{t('common.loading')}</p> : (
        <Stack>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={job.status === 'open' ? 'running' : 'finished'} />
            <span className="text-xs text-ink-2">{job.officer} · {fmt.date(job.startedOn)}{job.finishedOn ? ` – ${fmt.date(job.finishedOn)}` : ''}</span>
          </div>
          <DetailList
            cols={3}
            items={[
              { label: t('pack.seedIssued'), value: fmt.kg(job.issuedKg) },
              { label: t('pack.seedReturned'), value: fmt.kg(job.returnedKg) },
              job.status === 'open' ? { label: t('pack.seedInHand'), value: <span className="font-semibold">{fmt.kg(inHand)}</span> } : { label: t('pack.seedWasted'), value: <span className="font-semibold">{fmt.kg(job.seedWastedKg)}</span> },
              { label: t('pack.packetsIssued'), value: fmt.number(job.packetsIssued) },
              { label: t('pack.packetsReturned'), value: fmt.number(job.packetsReturned) },
              job.status === 'finished' && { label: t('f.made'), value: <span className="font-semibold">{fmt.number(job.made)}</span> },
              job.status === 'finished' && { label: t('pack.packetsWastedLabel'), value: fmt.number(job.packetsWasted) },
              job.batch && { label: t('f.batch'), value: <Code>{job.batch.number}</Code> },
              job.costPerKg !== null && { label: t('f.costPerKg'), value: <Money value={job.costPerKg} /> },
            ]}
          />
          {job.batch && (
            <div className="flex flex-wrap gap-2">
              <Link to={`/packing/labels?batch=${job.batch.id}`} className={buttonClass('outline', 'sm')}><Printer aria-hidden className="size-3.5" />{t('pack.printBatchLabels')}</Link>
            </div>
          )}
          {editable && <EntryForm job={job} />}
          <div>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('pack.entries')}</h3>
            <ol className="divide-y divide-divider rounded-xl border border-line text-[13px]">
              {job.entries.length === 0 && <li className="px-3 py-4 text-center text-ink-3">{t('pack.noEntries')}</li>}
              {job.entries.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="font-semibold">{tk(`pack.kind.${e.kind}`)}</span>
                  {e.bag && <Code>{e.bag}</Code>}
                  <span className="tabular ml-auto font-semibold">{e.kg !== null ? fmt.kg(e.kg) : t('pack.nPackets', { n: fmt.number(e.packets ?? 0) })}</span>
                  <Sub>{e.by} · {fmt.dateTime(e.at)}</Sub>
                </li>
              ))}
            </ol>
          </div>
          {editable && (
            <div className="flex justify-end">
              <Button onClick={() => setFinishing(true)}><CheckCheck aria-hidden className="size-4" />{t('pack.finish')}</Button>
            </div>
          )}
        </Stack>
      )}
      {finishing && job && <FinishForm job={job} onClose={() => setFinishing(false)} />}
    </Modal>
  )
}

function EntryForm({ job }: { job: PackingJob }) {
  const { t, tk, fmt } = useI18n()
  const toast = useToast()
  const queryClient = useQueryClient()
  const bags = useQuery({ queryKey: ['bags', 'lot', job.lot.id], queryFn: () => stockApi.bags({ lotId: job.lot.id, withStock: '1', pageSize: 100 }) })
  const [kind, setKind] = useState<PackingEntryKind>('issue_seed')
  const [kg, setKg] = useState('')
  const [packets, setPackets] = useState('')
  const [bagId, setBagId] = useState('')
  const [fifoReason, setFifoReason] = useState('')
  const [needReason, setNeedReason] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const seed = SEED_KINDS.has(kind)
  const bagList = bags.data?.items ?? []
  const oldest = bagList.find((b) => b.fifoRank === 1)
  const chosenBag = bagId || (kind !== 'return_seed' ? oldest?.id ?? '' : '')
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const kgText = parseKgInput(kg)
      await stockApi.addPackingEntry(job.id, seed ? { kind, kg: kgText ?? kg, bagId: chosenBag, fifoReason: fifoReason.trim() || undefined } : { kind, packets: Number(packets) })
      toast.success(t('common.recorded'))
      setKg('')
      setPackets('')
      setFifoReason('')
      setNeedReason(null)
      for (const key of [['packing-job', job.id], ['packing-jobs'], ['bags'], ['bulk-stock']]) void queryClient.invalidateQueries({ queryKey: key })
    } catch (e) {
      if (e instanceof ApiError && e.code === 'FIFO_REASON') setNeedReason((e.details as { oldestBag?: string } | null)?.oldestBag ?? '')
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const errors = fieldErrors(error)
  return (
    <div className="rounded-xl border border-line bg-inset/60 p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('pack.addEntry')}</h3>
      <FormGrid>
        <SelectField label={t('f.type')} value={kind} onChange={(v) => { setKind(v as PackingEntryKind); setError(null); setNeedReason(null) }} options={KINDS.map((k) => ({ value: k, label: tk(`pack.kind.${k}`) }))} />
        {seed ? (
          <TextField label={t('f.kg')} inputMode="decimal" value={kg} onChange={setKg} suffix="kg" error={errors.kg} placeholder="0.000" />
        ) : (
          <TextField label={t('f.packets')} inputMode="numeric" value={packets} onChange={setPackets} error={errors.packets} />
        )}
        {seed && (
          <SelectField
            label={t('f.bag')}
            value={chosenBag}
            onChange={(v) => { setBagId(v); setNeedReason(null) }}
            placeholder={t('common.choose')}
            error={errors.bagId}
            className="sm:col-span-2"
            options={bagList.map((b) => ({ value: b.id, label: `${b.bagNo} · ${fmt.kg(b.kg)} · ${fmt.date(b.arrival.date)}${b.fifoRank === 1 ? ` · ${t('stock.nextOut')}` : ''}` }))}
            hint={kind !== 'return_seed' ? t('pack.fifoHint') : undefined}
          />
        )}
      </FormGrid>
      {needReason !== null && (
        <div className="mt-3 flex flex-col gap-2">
          <Note tone="warn">{t('pack.fifoNeedsReason', { bag: needReason })}</Note>
          <TextAreaField label={t('pack.fifoReason')} value={fifoReason} onChange={setFifoReason} rows={2} required />
        </div>
      )}
      {error && !(error instanceof ApiError && error.code === 'FIFO_REASON') ? <FormError error={error} className="mt-3" /> : null}
      <div className="mt-3 flex justify-end">
        <Button onClick={() => void save()} disabled={busy}>{busy ? t('common.saving') : t('common.recordIt')}</Button>
      </div>
    </div>
  )
}

function FinishForm({ job, onClose }: { job: PackingJob; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [made, setMade] = useState('')
  const n = Number(made)
  const valid = Number.isInteger(n) && n > 0
  const seedWaste = valid ? mgToKg(kgToMg(job.issuedKg) - kgToMg(job.returnedKg) - BigInt(n * job.item.packSize * 1000)) : null
  const packetWaste = valid ? job.packetsIssued - job.packetsReturned - n : null
  return (
    <FormModal onClose={onClose} title={t('pack.finish')} description={`${job.number} · ${job.item.name} · ${fmt.packSize(job.item.packSize)}`} submitLabel={t('pack.finish')} onSubmit={() => stockApi.finishPacking(job.id, n)} success={(j: PackingJob) => t('pack.finished', { batch: j.batch?.number ?? '' })} invalidate={[['packing-job', job.id], ['packing-jobs'], ['real-stock'], ['lots']]}>
      {({ errors }) => (
        <>
          <TextField label={t('pack.madeCount')} inputMode="numeric" value={made} onChange={setMade} error={errors.made} required autoFocus />
          <Note>{t('pack.wasteRule')}</Note>
          {seedWaste !== null && (
            <DetailList
              items={[
                { label: t('pack.seedWasted'), value: <span className={seedWaste.startsWith('-') ? 'font-semibold text-danger' : 'font-semibold'}>{fmt.kg(seedWaste)}</span> },
                { label: t('pack.packetsWastedLabel'), value: <span className={packetWaste! < 0 ? 'font-semibold text-danger' : 'font-semibold'}>{fmt.number(packetWaste!)}</span> },
              ]}
            />
          )}
        </>
      )}
    </FormModal>
  )
}
