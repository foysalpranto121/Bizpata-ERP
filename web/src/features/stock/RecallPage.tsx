import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Boxes, Package } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, purchasingApi, stockApi } from '@/api/endpoints'
import type { Lot, PackBatch, RecallRow } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { buttonClass } from '@/components/buttonClass'
import { DataTable, type Column } from '@/components/DataTable'
import { SearchPicker } from '@/components/SearchPicker'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { usePagedList } from '../common/hooks'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

type Mode = 'lot' | 'batch'

/**
 * Recall view (FR-PUR-07): every customer who bought from a lot or a pack batch, from
 * confirmed invoices. Phones stay masked for officers without full numbers (FR-PLT-08),
 * in the export too, because the server masks them before the file is made.
 */
export function RecallPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('recall', purchasingApi.recall)
  const lotId = params.get('lotId')
  const batchId = params.get('batchId')
  const [mode, setMode] = useState<Mode>(batchId ? 'batch' : 'lot')
  const lot = useQuery({ queryKey: ['lot', lotId], queryFn: () => stockApi.lot(lotId), enabled: !!lotId })
  const batch = useQuery({ queryKey: ['batches', 'one', batchId], queryFn: async () => (await stockApi.batches({ id: batchId, pageSize: 1 })).items[0] ?? null, enabled: !!batchId })
  const chosen = !!(lotId || batchId)
  const summary = query.data?.summary

  const columns: Column<RecallRow>[] = [
    { key: 'customer', header: t('f.customer'), cell: (r) => (<><Link to={`/crm/customers?open=${r.customer.id}`} className="font-semibold hover:underline">{r.customer.name}</Link><Sub>{r.district}</Sub></>) },
    { key: 'phone', header: t('f.phone'), nowrap: true, cell: (r) => <span className="tabular">{r.phone}</span> },
    { key: 'invoice', header: t('f.invoice'), nowrap: true, cell: (r) => (<><Link to={`/sales/orders?open=${r.orderId}`} className="hover:underline"><Code>{r.invoice}</Code></Link><Sub>{fmt.date(r.date)}</Sub></>) },
    { key: 'batch', header: t('f.batch'), nowrap: true, cell: (r) => <Code>{r.batch}</Code> },
    { key: 'packets', header: t('f.packets'), align: 'right', cell: (r) => <span className="tabular font-semibold">{fmt.number(r.packets)}</span> },
    { key: 'officer', header: t('f.officer'), cell: (r) => r.officer },
  ]

  const switchMode = (next: Mode) => {
    setMode(next)
    params.set({ lotId: '', batchId: '', q: '' })
  }

  return (
    <Stack>
      <section className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label={t('recall.findBy')} className="flex rounded-full border border-line bg-inset p-0.5">
            {(['lot', 'batch'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchMode(m)}
                className={clsx('inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold', mode === m ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink')}
              >
                {m === 'lot' ? <Boxes aria-hidden className="size-3.5" /> : <Package aria-hidden className="size-3.5" />}
                {t(m === 'lot' ? 'recall.byLot' : 'recall.byBatch')}
              </button>
            ))}
          </div>
          <div className="min-w-[280px] flex-1">
            {mode === 'lot' ? (
              <SearchPicker<Lot>
                label={t('f.lot')}
                value={lot.data ?? null}
                onChange={(l) => params.set({ lotId: l?.id ?? '', batchId: '' })}
                search={async (q) => (await stockApi.lots({ q, pageSize: 8 })).items}
                queryKey="recall-lots"
                itemKey={(l) => l.id}
                itemLabel={(l) => `${l.lotNo} · ${l.crop.name} ${l.variety.name}`}
                renderItem={(l) => (<><span className="font-semibold">{l.lotNo}</span> · {l.crop.name} {l.variety.name}<Sub>{t(`status.${l.status}`)}</Sub></>)}
                autoFocus={!chosen}
              />
            ) : (
              <SearchPicker<PackBatch>
                label={t('f.batch')}
                value={batch.data ?? null}
                onChange={(b) => params.set({ batchId: b?.id ?? '', lotId: '' })}
                search={async (q) => (await stockApi.batches({ q, pageSize: 8 })).items}
                queryKey="recall-batches"
                itemKey={(b) => b.id}
                itemLabel={(b) => `${b.number} · ${b.item.name} ${fmt.packSize(b.item.packSize)}`}
                renderItem={(b) => (<><span className="font-semibold">{b.number}</span> · {b.item.name} {fmt.packSize(b.item.packSize)}<Sub>{t('f.lot')} {b.lot.lotNo} · {fmt.date(b.packedOn)}</Sub></>)}
                autoFocus={!chosen}
              />
            )}
          </div>
        </div>
        {lotId && lot.data && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge status={lot.data.status} />
            <span className="text-ink-2">{lot.data.statusNote || t('recall.noNote')}</span>
            <Link to={`/lots/lots?open=${lot.data.id}`} className={buttonClass('ghost', 'sm', 'ml-auto')}>{t('qt.openLot')}</Link>
          </div>
        )}
        {batchId && batch.data && (
          <p className="mt-3 text-sm text-ink-2">
            {t('recall.batchOf', { lot: batch.data.lot.lotNo, date: fmt.date(batch.data.packedOn), made: fmt.number(batch.data.made), left: fmt.number(batch.data.left) })}
          </p>
        )}
      </section>

      {!chosen ? (
        <Note>{t('recall.choose')}</Note>
      ) : (
        <>
          <StatGrid>
            <Stat label={t('recall.customers')} value={summary ? fmt.number(summary.customers) : '…'} />
            <Stat label={t('recall.districts')} value={summary ? fmt.number(summary.districts) : '…'} />
            <Stat label={t('recall.invoices')} value={summary ? fmt.number(summary.invoices) : '…'} />
            <Stat label={t('recall.packets')} value={summary ? fmt.number(summary.packets) : '…'} />
          </StatGrid>
          <section className="card p-4">
            <Stack>
              <Toolbar>
                <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('recall.search')} />
                <div className="ml-auto">
                  <ExportButton path={LIST.recall} fileName={`recall-${lot.data?.lotNo ?? batch.data?.number ?? 'list'}`} query={params.query} />
                </div>
              </Toolbar>
              {!can(PERM.fullNumbers) && <p className="text-xs text-ink-3">{t('recall.masked')}</p>}
              <DataTable
                label={t('nav.lots.recall')}
                columns={columns}
                rows={query.data?.items}
                rowKey={(r) => `${r.orderId}-${r.batch}-${r.packets}`}
                loading={query.isLoading}
                error={query.error}
                onRetry={() => void query.refetch()}
                empty={t('recall.none')}
                minWidth={860}
              />
              <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
            </Stack>
          </section>
        </>
      )}
    </Stack>
  )
}
