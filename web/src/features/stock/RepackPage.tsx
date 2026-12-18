import { Plus, Scissors, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LIST, stockApi } from '@/api/endpoints'
import type { Bag, RepackJob } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { SelectField, TextField } from '@/components/form'
import { SearchPicker } from '@/components/SearchPicker'
import { SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { kgToMg, mgToKg, parseKgInput } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList } from '../common/hooks'
import { useLocations } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Sub } from '../common/ui'

/** Splits a bulk bag into smaller own bags with new numbers and places; same lot and arrival (FR-STK-03, FR-STK-10). */
export function RepackPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('repack-jobs', stockApi.repackJobs)
  const [adding, setAdding] = useState(false)
  const columns: Column<RepackJob>[] = [
    { key: 'no', header: t('f.number'), cell: (j) => <Code>{j.number}</Code>, nowrap: true },
    { key: 'date', header: t('f.date'), nowrap: true, cell: (j) => (<>{fmt.date(j.date)}<Sub>{j.by}</Sub></>) },
    { key: 'from', header: t('repack.fromBag'), cell: (j) => (<><Code>{j.fromBag.bagNo}</Code><Sub>{t('f.lot')} {j.fromBag.lotNo}</Sub></>) },
    { key: 'taken', header: t('repack.taken'), align: 'right', cell: (j) => <span className="tabular font-semibold">{fmt.kg(j.takenKg)}</span> },
    { key: 'new', header: t('repack.newBags'), cell: (j) => (<ul className="flex flex-wrap gap-1">{j.newBags.map((b) => <li key={b.bagNo}><Code>{b.bagNo}</Code> <span className="text-xs text-ink-2">{fmt.kg(b.kg)} · {b.location}</span></li>)}</ul>) },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('stock.bagSearch')} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.repackJobs} fileName="repacking" query={params.query} />
          {can(PERM.editStock) && <Button onClick={() => setAdding(true)}><Scissors aria-hidden className="size-4" />{t('repack.new')}</Button>}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('repack.note')}</Note>
      <DataTable label={t('nav.packing.repacking')} columns={columns} rows={query.data?.items} rowKey={(j) => j.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} minWidth={860} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <RepackForm onClose={() => setAdding(false)} />}
    </section>
  )
}

function RepackForm({ onClose }: { onClose: () => void }) {
  const { t, fmt } = useI18n()
  const locations = useLocations()
  const [bag, setBag] = useState<Bag | null>(null)
  const [rows, setRows] = useState([{ kg: '', locationId: '' }, { kg: '', locationId: '' }])
  const update = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const total = rows.reduce((sum, r) => sum + (parseKgInput(r.kg) ? kgToMg(parseKgInput(r.kg)!) : 0n), 0n)
  const left = bag ? kgToMg(bag.kg) - total : 0n
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={t('repack.new')}
      submitLabel={t('repack.split')}
      disabled={!bag || left < 0n}
      onSubmit={() => stockApi.repack({ bagId: bag?.id ?? '', newBags: rows.filter((r) => r.kg.trim()).map((r) => ({ kg: parseKgInput(r.kg) ?? r.kg, locationId: r.locationId })) })}
      success={(j: RepackJob) => t('repack.done', { number: j.number, count: fmt.digits(j.newBags.length) })}
      invalidate={[['repack-jobs'], ['bags'], ['bulk-stock'], ['lots']]}
    >
      {({ errors }) => (
        <>
          <SearchPicker<Bag>
            label={t('repack.fromBag')}
            value={bag}
            onChange={setBag}
            search={async (q) => (await stockApi.bags({ q, withStock: '1', pageSize: 8 })).items}
            queryKey="repack-bags"
            itemKey={(b) => b.id}
            itemLabel={(b) => `${b.bagNo} · ${b.lot.lotNo} · ${fmt.kg(b.kg)}`}
            renderItem={(b) => (<><span className="font-semibold">{b.bagNo}</span> · {b.lot.crop} {b.lot.variety}<Sub>{t('f.lot')} {b.lot.lotNo} · {fmt.kg(b.kg)} · {b.location.name}</Sub></>)}
            error={errors.bagId}
            autoFocus
          />
          {bag && <Note tone={left < 0n ? 'bad' : 'info'}>{t('repack.balance', { total: fmt.kg(bag.kg), split: fmt.kg(mgToKg(total)), left: fmt.kg(mgToKg(left)) })}</Note>}
          <div className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-end gap-2">
                <TextField label={t('repack.newBagKg', { n: fmt.digits(i + 1) })} inputMode="decimal" value={r.kg} onChange={(kg) => update(i, { kg })} suffix="kg" />
                <SelectField label={t('f.location')} value={r.locationId} onChange={(locationId) => update(i, { locationId })} placeholder={t('common.choose')} options={(locations.data ?? []).filter((l) => l.active).map((l) => ({ value: l.id, label: `${l.code} · ${l.name}` }))} />
                <Button variant="ghost" aria-label={t('common.remove')} disabled={rows.length <= 1} onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}><Trash2 aria-hidden className="size-4" /></Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="self-start" onClick={() => setRows((prev) => [...prev, { kg: '', locationId: '' }])}><Plus aria-hidden className="size-3.5" />{t('repack.addBag')}</Button>
          </div>
        </>
      )}
    </FormModal>
  )
}
