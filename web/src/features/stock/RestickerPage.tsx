import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Tags } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, mastersApi, stockApi } from '@/api/endpoints'
import type { PackBatch, RestickerJob } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { MoneyField, SelectField, TextField } from '@/components/form'
import { SearchPicker } from '@/components/SearchPicker'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { parseTakaInput, toAsciiDigits } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Money, Note, Sub } from '../common/ui'

/**
 * Re-sticker jobs (FR-STK-08): packets from one batch get another selling name of the same crop
 * and pack size, and move to a new batch of the same lot, so tracing still works. The sticker
 * cost is booked as a packing cost. A sale that takes packets from a batch shown under another
 * name makes a linked job by itself (FR-SAL-09). Costs stay hidden from officers (NFR-SEC-02).
 */
export function RestickerPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const seesCost = can(PERM.viewCosts)
  const { params, query } = usePagedList('resticker-jobs', stockApi.restickerJobs)
  const [adding, setAdding] = useState(false)

  const columns: Column<RestickerJob>[] = [
    { key: 'no', header: t('f.number'), nowrap: true, cell: (j) => (<><Code>{j.number}</Code><Sub>{fmt.date(j.date)}</Sub></>) },
    { key: 'from', header: t('rs.from'), cell: (j) => (<><span className="font-semibold">{j.from}</span><Sub>{t('f.batch')} {j.batch.number}</Sub></>) },
    { key: 'arrow', header: <span className="sr-only">{t('rs.becomes')}</span>, cell: () => <ArrowRight aria-hidden className="size-4 text-ink-3" /> },
    {
      key: 'to',
      header: t('rs.to'),
      cell: (j) => (
        <>
          <span className="font-semibold">{j.to}</span>
          <Sub>{j.newBatch ? `${t('rs.newBatch')} ${j.newBatch.number}` : t('rs.soldDirect')}</Sub>
        </>
      ),
    },
    { key: 'packets', header: t('f.packets'), align: 'right', cell: (j) => <span className="tabular font-semibold">{fmt.number(j.packets)}</span> },
    ...(seesCost ? [{ key: 'cost', header: t('f.cost'), align: 'right' as const, cell: (j: RestickerJob) => (j.cost && j.cost !== '0' ? <Money value={j.cost} /> : <span className="text-ink-3">—</span>) }] : []),
    {
      key: 'source',
      header: t('rs.source'),
      cell: (j) =>
        j.linkedOrder ? (
          <>
            <Link to={`/sales/orders?q=${encodeURIComponent(j.linkedOrder)}`} className="font-semibold text-primary hover:underline">{j.linkedOrder}</Link>
            <Sub>{t('rs.bySale')}</Sub>
          </>
        ) : (
          <>
            {j.by}
            <Sub>{t('rs.byHand')}</Sub>
          </>
        ),
    },
  ]

  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('rs.search')} />
        <FilterSelect
          label={t('rs.source')}
          value={params.get('kind')}
          onChange={(kind) => params.set({ kind })}
          allLabel=""
          options={[{ value: 'manual', label: t('rs.byHand') }, { value: 'sale', label: t('rs.bySale') }]}
        />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.restickerJobs} fileName="re-sticker" query={params.query} />
          {can(PERM.editStock) && (
            <Button onClick={() => setAdding(true)}>
              <Tags aria-hidden className="size-4" />
              {t('rs.new')}
            </Button>
          )}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('rs.note')}</Note>
      <DataTable
        label={t('nav.packing.resticker')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(j) => j.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        minWidth={880}
      />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <RestickerForm onClose={() => setAdding(false)} />}
    </section>
  )
}

function RestickerForm({ onClose }: { onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [batch, setBatch] = useState<PackBatch | null>(null)
  const [toItemId, setToItemId] = useState('')
  const [packetsText, setPacketsText] = useState('')
  const [costText, setCostText] = useState('')
  const items = useQuery({ queryKey: ['items', 'all'], queryFn: () => mastersApi.items({ pageSize: 500 }), staleTime: 300_000 })
  // Another selling name of the same crop in the same pack size (the same rule as "also show as").
  const options = batch
    ? (items.data?.items ?? [])
        .filter((i) => i.active && i.crop.id === batch.crop.id && i.packSize === batch.item.packSize && i.id !== batch.item.id)
        .map((i) => ({ value: i.id, label: `${i.sellingName.name} ${fmt.packSize(i.packSize)} · ${i.code}` }))
    : []
  const target = options.find((o) => o.value === toItemId)
  const packets = /^\d+$/.test(toAsciiDigits(packetsText.trim())) ? Number(toAsciiDigits(packetsText.trim())) : null
  const tooMany = !!batch && packets !== null && packets > batch.left
  const cost = costText.trim() ? parseTakaInput(costText) : '0'
  const badCost = cost === null || cost.startsWith('-')

  const pickBatch = (b: PackBatch | null) => {
    setBatch(b)
    setToItemId('')
  }

  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('rs.new')}
      description={t('rs.newBody')}
      submitLabel={t('rs.save')}
      disabled={!batch || !toItemId || !packets || tooMany || badCost}
      onSubmit={() => stockApi.resticker({ batchId: batch?.id ?? '', toItemId, packets: packets ?? 0, cost: cost ?? '' })}
      success={(j: RestickerJob) => t('rs.done', { number: j.number, n: fmt.number(j.packets), to: j.to, batch: j.newBatch?.number ?? '' })}
      invalidate={[['resticker-jobs'], ['batches'], ['real-stock'], ['shown-stock'], ['day-book'], ['books'], ['book']]}
    >
      {({ errors }) => (
        <>
          <SearchPicker<PackBatch>
            label={t('rs.fromBatch')}
            value={batch}
            onChange={pickBatch}
            search={async (q) => (await stockApi.batches({ q, withStock: '1', pageSize: 8 })).items}
            queryKey="resticker-batches"
            itemKey={(b) => b.id}
            itemLabel={(b) => `${b.number} · ${b.item.name} ${fmt.packSize(b.item.packSize)} · ${fmt.number(b.left)}`}
            renderItem={(b) => (
              <>
                <span className="font-semibold">{b.number}</span> · {b.item.name} {fmt.packSize(b.item.packSize)}
                <Sub>{t('f.lot')} {b.lot.lotNo} · {t('rs.leftN', { n: fmt.number(b.left) })}</Sub>
              </>
            )}
            error={errors.batchId}
            autoFocus
          />
          {batch &&
            (items.data && options.length === 0 ? (
              <Note tone="warn">{t('rs.noMatch', { crop: batch.crop.name, size: fmt.packSize(batch.item.packSize) })}</Note>
            ) : (
              <>
                <SelectField label={t('rs.newName')} value={toItemId} onChange={setToItemId} options={options} placeholder={t('common.choose')} required error={errors.toItemId} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label={t('f.packets')}
                    inputMode="numeric"
                    value={packetsText}
                    onChange={setPacketsText}
                    required
                    hint={t('rs.leftN', { n: fmt.number(batch.left) })}
                    error={errors.packets ?? (tooMany ? t('rs.tooMany', { n: fmt.number(batch.left) }) : undefined)}
                  />
                  <MoneyField label={t('rs.cost')} value={costText} onChange={setCostText} hint={t('rs.costHint')} error={errors.cost ?? (badCost ? t('rs.badCost') : undefined)} />
                </div>
                {target && packets && !tooMany && (
                  <Note>{t('rs.preview', { n: fmt.number(packets), from: `${batch.item.name} ${fmt.packSize(batch.item.packSize)}`, batch: batch.number, to: target.label.split(' · ')[0] })}</Note>
                )}
              </>
            ))}
        </>
      )}
    </FormModal>
  )
}
