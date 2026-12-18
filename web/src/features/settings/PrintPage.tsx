import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Eye, RotateCcw, Save } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { platformApi, salesApi } from '@/api/endpoints'
import type { CustomerCategory, PrintDefaults, PrintTicks } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { Card } from '@/components/Card'
import { QueryState } from '@/components/QueryState'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Skeleton } from '@/components/Skeleton'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { Note } from '../common/ui'
import { InvoicePrint } from '../sales/InvoicePrint'
import { useSettings } from './settings'

const CATEGORIES: readonly CustomerCategory[] = ['dealer', 'retailer', 'agent', 'farmer']
const TICKS: readonly (keyof PrintTicks)[] = ['code', 'description', 'batch', 'header', 'footer']
const KEY = ['print-defaults'] as const

/**
 * What each invoice shows when it is printed, per customer category (FR-PLT-10, FR-SAL-10).
 * The bulk print screen starts every invoice from these ticks and can still change one invoice.
 */
export function PrintPage() {
  const query = useQuery({ queryKey: KEY, queryFn: platformApi.printDefaults })
  return (
    <QueryState query={query} skeleton={<Skeleton className="h-[480px] rounded-2xl" />}>
      {(saved) => <PrintDefaultsForm saved={saved} />}
    </QueryState>
  )
}

function PrintDefaultsForm({ saved }: { saved: PrintDefaults }) {
  const { t, tk } = useI18n()
  const { can } = useAuth()
  const toast = useToast()
  const queryClient = useQueryClient()
  const canEdit = can(PERM.editSettings)
  const [draft, setDraft] = useState<PrintDefaults>(saved)
  const [preview, setPreview] = useState<CustomerCategory>('dealer')
  const [confirming, setConfirming] = useState(false)
  const changed = CATEGORIES.filter((c) => TICKS.some((k) => draft[c][k] !== saved[c][k]))
  const toggle = (c: CustomerCategory, k: keyof PrintTicks) => setDraft((d) => ({ ...d, [c]: { ...d[c], [k]: !d[c][k] } }))
  const shows = (ticks: PrintTicks) => TICKS.filter((k) => ticks[k]).map((k) => tk(`print.tick.${k}`)).join(', ') || t('prt.nothing')

  const save = async (reason: string) => {
    const result = await platformApi.savePrintDefaults(draft, reason)
    queryClient.setQueryData(KEY, result)
    void queryClient.invalidateQueries({ queryKey: ['printable'] })
    void queryClient.invalidateQueries({ queryKey: ['changes'] })
    setDraft(result)
    toast.success(t('prt.saved', { count: changed.length }))
  }

  return (
    <div className="flex flex-col gap-4">
      {!canEdit && <Note>{t('prt.readOnly')}</Note>}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Card title={t('prt.title')} description={t('prt.hint')}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-[13px]">
              <caption className="sr-only">{t('nav.settings.print')}</caption>
              <thead>
                <tr className="border-b border-line text-xs text-ink-2">
                  <th scope="col" className="py-2 pr-3 pl-1.5 text-left font-semibold">
                    {t('print.customerType')}
                  </th>
                  {TICKS.map((k) => (
                    <th key={k} scope="col" className="px-1.5 py-2 text-center font-semibold">
                      {tk(`print.tick.${k}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((c) => (
                  <tr key={c} className={clsx('border-b border-line last:border-0', preview === c && 'bg-brand-soft/60')}>
                    <th scope="row" className="py-1.5 pr-3 text-left">
                      {/* The category name opens its preview on the right. */}
                      <button
                        type="button"
                        onClick={() => setPreview(c)}
                        aria-pressed={preview === c}
                        title={t('prt.preview')}
                        className={clsx('inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 font-semibold transition-colors hover:bg-inset', preview === c ? 'text-primary' : 'text-ink')}
                      >
                        {tk(`enum.category.${c}`)}
                        <Eye aria-hidden className={clsx('size-3.5', preview === c ? 'text-primary' : 'text-ink-3')} />
                      </button>
                      {changed.includes(c) && <span className="ml-1 rounded-full bg-warm px-1.5 py-0.5 text-[10.5px] font-semibold text-[#8a5a00]">{t('prt.changed')}</span>}
                    </th>
                    {TICKS.map((k) => (
                      <td key={k} className="px-1.5 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={draft[c][k]}
                          disabled={!canEdit}
                          onChange={() => toggle(c, k)}
                          aria-label={t('prt.tickLabel', { tick: tk(`print.tick.${k}`), category: tk(`enum.category.${c}`) })}
                          className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note className="mt-3">
            {t('prt.perInvoice')}{' '}
            <Link to="/settings/general" className="font-semibold text-primary underline-offset-2 hover:underline">
              {t('prt.editWords')}
            </Link>
          </Note>
        </Card>

        <Preview category={preview} ticks={draft[preview]} />
      </div>

      {canEdit && changed.length > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur">
          <p className="min-w-0 flex-1 text-[13px]">
            <span className="font-semibold">{t('prt.unsaved', { count: changed.length })}</span>
            <span className="text-ink-2"> · {changed.map((c) => tk(`enum.category.${c}`)).join(', ')}</span>
          </p>
          <Button variant="ghost" onClick={() => setDraft(saved)}>
            <RotateCcw aria-hidden className="size-4" />
            {t('set.undo')}
          </Button>
          <Button onClick={() => setConfirming(true)}>
            <Save aria-hidden className="size-4" />
            {t('set.save')}
          </Button>
        </div>
      )}

      <ReasonDialog open={confirming} onClose={() => setConfirming(false)} title={t('prt.saveTitle')} description={t('set.saveHint')} confirmLabel={t('set.save')} onConfirm={save}>
        <ul className="flex flex-col gap-2 text-[13px]">
          {changed.map((c) => (
            <li key={c} className="rounded-xl border border-line px-3 py-2">
              <p className="text-xs font-semibold text-ink-2">{tk(`enum.category.${c}`)}</p>
              <p className="mt-0.5 break-words">
                <span className="text-ink-3 line-through decoration-ink-3/60">{shows(saved[c])}</span>
                <span aria-hidden className="text-ink-3"> → </span>
                <span className="font-medium text-ink">{shows(draft[c])}</span>
              </p>
            </li>
          ))}
        </ul>
      </ReasonDialog>
    </div>
  )
}

/** A real confirmed invoice of that category, drawn with the ticks being edited. */
function Preview({ category, ticks }: { category: CustomerCategory; ticks: PrintTicks }) {
  const { t, tk } = useI18n()
  const { can } = useAuth()
  const settings = useSettings()
  const allowed = can('sales.view')
  const sample = useQuery({
    queryKey: ['printable', 'sample', category],
    queryFn: async () => {
      const own = await salesApi.printable({ category, pageSize: 1 })
      if (own.items[0]) return { invoice: own.items[0], own: true }
      const other = await salesApi.printable({ pageSize: 1 })
      return { invoice: other.items[0] ?? null, own: false }
    },
    enabled: allowed,
    staleTime: 60_000,
  })
  return (
    <Card title={t('prt.previewTitle', { category: tk(`enum.category.${category}`) })} description={t('prt.previewHint')}>
      {!allowed ? (
        <p className="text-xs text-ink-3">{t('prt.noPreview')}</p>
      ) : (
        <QueryState query={sample} skeleton={<Skeleton className="h-80" />}>
          {({ invoice, own }) =>
            invoice ? (
              <div className="flex flex-col gap-2">
                {!own && <Note tone="warn">{t('prt.otherCategory', { number: invoice.number })}</Note>}
                <div className="max-h-[560px] overflow-auto rounded-xl border border-line bg-white">
                  <div style={{ zoom: 0.8 }}>
                    <InvoicePrint invoice={{ ...invoice, ticks }} settings={settings.data} />
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-ink-3">{t('prt.noInvoices')}</p>
            )
          }
        </QueryState>
      )}
    </Card>
  )
}
