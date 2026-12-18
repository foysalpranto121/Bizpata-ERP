import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { LIST, platformApi, salesApi } from '@/api/endpoints'
import type { PrintableInvoice, PrintTicks } from '@/api/types'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { PrintPortal } from '@/components/PrintPortal'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addPoisha } from '@/i18n/format'
import { usePagedList } from '../common/hooks'
import { useAreaOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'
import { GroupCover, InvoicePrint } from './InvoicePrint'

const PAGE = 100
const DEFAULTS = { printed: 'no', pageSize: String(PAGE) }
const TICKS: readonly (keyof PrintTicks)[] = ['code', 'description', 'batch', 'header', 'footer']
const CATEGORIES = ['dealer', 'retailer', 'agent', 'farmer'] as const
type GroupBy = 'none' | 'category' | 'division' | 'district'

/**
 * Bulk print (FR-SAL-10, FR-ONE-04, 05): filter confirmed invoices by date, customer type, area,
 * courier and printed or not; tick which to print and what each shows; print them in one go,
 * grouped and split by customer type or area.
 */
export function BulkPrintPage() {
  const { t, tk, fmt } = useI18n()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { params, query } = usePagedList('printable', salesApi.printable, DEFAULTS)
  const settings = useQuery({ queryKey: ['settings'], queryFn: platformApi.settings, staleTime: 300_000 })
  const divisions = useAreaOptions('division')
  const districts = useAreaOptions('district', params.get('divisionId') || undefined)
  const territories = useAreaOptions('territory', params.get('districtId') || params.get('divisionId') || undefined)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [overrides, setOverrides] = useState<Record<string, Partial<PrintTicks>>>({})
  const [groupBy, setGroupBy] = useState<GroupBy>('category')
  const [printing, setPrinting] = useState<PrintableInvoice[] | null>(null)
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => query.data?.items ?? [], [query.data])
  const ticksOf = (inv: PrintableInvoice): PrintTicks => ({ ...inv.ticks, ...overrides[inv.id] })
  const groupOf = (inv: PrintableInvoice) =>
    groupBy === 'category' ? tk(`enum.category.${inv.customer.category}`) : groupBy === 'division' ? inv.customer.division : groupBy === 'district' ? inv.customer.district : ''
  // Rows grouped, so each group prints together and can be ticked on its own.
  const grouped = groupPages(rows, groupOf).sort(([a], [b]) => a.localeCompare(b))
  const sortedRows = grouped.flatMap(([, list]) => list)
  const chosen = sortedRows.filter((r) => selected.has(r.id))
  const chosenTotal = addPoisha(...chosen.map((r) => r.total))

  const setTick = (ids: string[], tick: keyof PrintTicks, on: boolean) =>
    setOverrides((prev) => {
      const next = { ...prev }
      for (const id of ids) next[id] = { ...next[id], [tick]: on }
      return next
    })
  const tickGroup = (list: PrintableInvoice[]) =>
    setSelected((prev) => {
      const n = new Set(prev)
      const all = list.every((r) => n.has(r.id))
      for (const r of list) {
        if (all) n.delete(r.id)
        else n.add(r.id)
      }
      return n
    })

  async function printChosen() {
    if (chosen.length === 0) return
    setBusy(true)
    try {
      const ticks = Object.fromEntries(chosen.map((r) => [r.id, ticksOf(r)]))
      const result = await salesApi.print(chosen.map((r) => r.id), ticks)
      // Same order as on screen, group by group.
      const rank = new Map(chosen.map((r, i) => [r.id, i]))
      const pages = [...result.invoices].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
      flushSync(() => setPrinting(pages))
      window.print()
      toast.success(t('print.done', { count: fmt.number(result.printed) }))
      setSelected(new Set())
      void queryClient.invalidateQueries({ queryKey: ['printable'] })
      void queryClient.invalidateQueries({ queryKey: ['orders'] })
      void queryClient.invalidateQueries({ queryKey: ['parcels'] })
    } catch (error) {
      toast.error(error)
    } finally {
      setBusy(false)
    }
  }

  const tickColumn = (tick: keyof PrintTicks): Column<PrintableInvoice> => {
    const allOn = rows.length > 0 && rows.every((r) => ticksOf(r)[tick])
    return {
      key: tick,
      align: 'center',
      header: (
        <label className="inline-flex flex-col items-center gap-0.5">
          <span>{t(`print.tick.${tick}`)}</span>
          <input type="checkbox" className="size-3.5 accent-[var(--color-primary)]" checked={allOn} onChange={() => setTick(rows.map((r) => r.id), tick, !allOn)} aria-label={t('print.tickAll', { tick: t(`print.tick.${tick}`) })} />
        </label>
      ),
      cell: (r) => (
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-primary)]"
          checked={ticksOf(r)[tick]}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setTick([r.id], tick, e.target.checked)}
          aria-label={t('print.tickOne', { tick: t(`print.tick.${tick}`), number: r.number })}
        />
      ),
    }
  }

  const columns: Column<PrintableInvoice>[] = [
    { key: 'number', header: t('f.invoice'), cell: (r) => <><Code>{r.number}</Code><Sub>{fmt.date(r.date)}</Sub></> },
    { key: 'customer', header: t('f.customer'), cell: (r) => <><span className="font-semibold">{r.customer.name}</span><Sub>{tk(`enum.category.${r.customer.category}`)} · {r.customer.district}{r.customer.territory ? ` · ${r.customer.territory}` : ''}</Sub></> },
    { key: 'courier', header: t('f.courier'), cell: (r) => tk(`enum.courier.${r.courier}`) },
    { key: 'total', header: t('f.total'), align: 'right', cell: (r) => <Money value={r.total} strong /> },
    { key: 'printed', header: t('print.printed'), cell: (r) => (r.printCount > 0 ? <StatusBadge status="printed" label={t('order.printedN', { n: fmt.digits(r.printCount) })} /> : <span className="text-ink-3">—</span>) },
    ...TICKS.map(tickColumn),
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('print.search')} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <FilterSelect label={t('print.customerType')} value={params.get('category')} onChange={(category) => params.set({ category })} allLabel="" options={CATEGORIES.map((c) => ({ value: c, label: tk(`enum.category.${c}`) }))} />
            <FilterSelect label={t('enum.areaLevel.division')} value={params.get('divisionId')} onChange={(divisionId) => params.set({ divisionId, districtId: '', territoryId: '' })} allLabel="" options={divisions} />
            <FilterSelect label={t('enum.areaLevel.district')} value={params.get('districtId')} onChange={(districtId) => params.set({ districtId, territoryId: '' })} allLabel="" options={districts} />
            <FilterSelect label={t('enum.areaLevel.territory')} value={params.get('territoryId')} onChange={(territoryId) => params.set({ territoryId })} allLabel="" options={territories} />
            <FilterSelect label={t('f.courier')} value={params.get('courier')} onChange={(courier) => params.set({ courier })} allLabel="" options={(['pathao', 'sundarban', 'hand'] as const).map((c) => ({ value: c, label: tk(`enum.courier.${c}`) }))} />
            <FilterSelect
              label={t('print.printed')}
              value={params.get('printed')}
              onChange={(printed) => params.set({ printed: printed || 'all' })}
              options={[
                { value: 'no', label: t('print.notYet') },
                { value: 'yes', label: t('print.already') },
                { value: 'all', label: t('order.allStatuses') },
              ]}
            />
            <FilterSelect
              label={t('print.groupBy')}
              value={groupBy}
              onChange={(v) => setGroupBy((v || 'none') as GroupBy)}
              options={[
                { value: 'category', label: t('print.customerType') },
                { value: 'division', label: t('enum.areaLevel.division') },
                { value: 'district', label: t('enum.areaLevel.district') },
                { value: 'none', label: t('print.noGroups') },
              ]}
            />
            <div className="ml-auto self-end">
              <ExportButton path={LIST.printable} fileName="invoices-to-print" query={params.query} />
            </div>
          </Toolbar>

          {groupBy !== 'none' && grouped.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-ink-3">{t('print.groups')}</span>
              {grouped.map(([name, list]) => {
                const all = list.every((r) => selected.has(r.id))
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => tickGroup(list)}
                    aria-pressed={all}
                    className={`rounded-full border px-2.5 py-1 font-semibold ${all ? 'border-primary bg-brand-soft text-primary' : 'border-line bg-surface text-ink-2 hover:bg-inset'}`}
                  >
                    {name} · {fmt.number(list.length)}
                  </button>
                )
              })}
            </div>
          )}

          <DataTable
            label={t('nav.sales.bulkPrint')}
            columns={columns}
            rows={query.data ? sortedRows : undefined}
            rowKey={(r) => r.id}
            loading={query.isLoading}
            error={query.error}
            selected={selected}
            onSelectedChange={setSelected}
            empty={t('print.empty')}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} pageSize={PAGE} />
        </Stack>
      </section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
        <span className="text-[13px]">
          {chosen.length > 0 ? t('print.chosen', { count: fmt.number(chosen.length), total: fmt.money(chosenTotal) }) : t('print.tickSome')}
        </span>
        {groupBy !== 'none' && chosen.length > 0 && <Note className="py-1 text-xs">{t('print.splitNote')}</Note>}
        <Button className="ml-auto" onClick={printChosen} disabled={chosen.length === 0 || busy}>
          <Printer aria-hidden className="size-4" />
          {busy ? t('common.saving') : t('print.printN', { count: fmt.number(chosen.length) })}
        </Button>
      </div>

      {printing && (
        <PrintPortal>
          {groupBy === 'none'
            ? printing.map((inv) => <InvoicePrint key={inv.id} invoice={inv} settings={settings.data} />)
            : groupPages(printing, groupOf).map(([name, list]) => (
                <Fragment key={name}>
                  <GroupCover name={name} count={list.length} />
                  {list.map((inv) => <InvoicePrint key={inv.id} invoice={inv} settings={settings.data} />)}
                </Fragment>
              ))}
        </PrintPortal>
      )}
    </Stack>
  )
}

function groupPages(list: PrintableInvoice[], groupOf: (inv: PrintableInvoice) => string): Array<[string, PrintableInvoice[]]> {
  const out = new Map<string, PrintableInvoice[]>()
  for (const inv of list) out.set(groupOf(inv), [...(out.get(groupOf(inv)) ?? []), inv])
  return [...out.entries()]
}
