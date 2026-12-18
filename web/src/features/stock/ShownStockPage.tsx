import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronRight, Eye, EyeOff, Plus, RotateCcw, Undo2, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { availabilityApi, LIST, mastersApi, stockApi } from '@/api/endpoints'
import type { AudienceType, PackBatch, ShownStockCrop, ShownStockRow } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField, QtyStepper, SelectField, TextAreaField, TextField } from '@/components/form'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { useToast } from '@/components/toast'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { useCropOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

const TABS = ['control', 'aliases'] as const
const TYPES: readonly AudienceType[] = ['officer', 'team', 'customer', 'ai']
const WITH_STOCK = { withStock: '1' }

/** What the screen would set for one row before it is saved with a note. */
interface Draft {
  shown: number
  hidden: boolean
}

/**
 * Shown stock (FR-AVL-01 to 04): per officer, team, customer or the AI agent, crop rows open to
 * selling names with minus, number, plus, an eye to hide, and a reset per row and per person.
 * "Also show as" puts one pack batch under more selling names, one pool (FR-STK-07, FR-ONE-01).
 */
export function ShownStockPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'control')
  return (
    <Stack>
      <Note>{t('shown.note')}</Note>
      <section className="card p-4">
        <Tabs
          label={t('nav.lots.shownStock')}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'control', label: t('shown.control') },
            { id: 'aliases', label: t('shown.aliases') },
          ]}
        >
          {tab === 'control' ? <ControlTab /> : <AliasTab />}
        </Tabs>
      </section>
    </Stack>
  )
}

// ---------------------------------------------------------------- control

function ControlTab() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const manage = can(PERM.manageShownStock)
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const rawType = params.get('type') as AudienceType | null
  const type: AudienceType = rawType && TYPES.includes(rawType) ? rawType : 'officer'
  const audiences = useQuery({ queryKey: ['audiences', type], queryFn: () => availabilityApi.audiences(type), staleTime: 300_000 })
  const who = params.get('who') ?? audiences.data?.[0]?.id ?? ''
  const viewKey = ['shown-stock', type, who]
  const view = useQuery({ queryKey: viewKey, queryFn: () => availabilityApi.shownStock(type, who), enabled: !!who })
  const name = view.data?.audience.name ?? audiences.data?.find((a) => a.id === who)?.name ?? ''

  const [q, setQ] = useState('')
  const [changedOnly, setChangedOnly] = useState(false)
  const [opened, setOpened] = useState<Set<string> | null>(null)
  // Drafts belong to one person; picking someone else starts clean.
  const audienceKey = `${type}:${who}`
  const [draftState, setDraftState] = useState<{ key: string; rows: Record<string, Draft> }>({ key: '', rows: {} })
  const drafts = draftState.key === audienceKey ? draftState.rows : {}
  const setDraft = (itemId: string, draft: Draft | null) =>
    setDraftState((s) => {
      const rows = { ...(s.key === audienceKey ? s.rows : {}) }
      if (draft) rows[itemId] = draft
      else delete rows[itemId]
      return { key: audienceKey, rows }
    })
  const [saving, setSaving] = useState<ShownStockRow | null>(null)
  const [resetting, setResetting] = useState<ShownStockRow | null>(null)
  const [resetAll, setResetAll] = useState(false)

  const pick = (next: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(next)) {
          if (v) p.set(k, v)
          else p.delete(k)
        }
        return p
      },
      { replace: true },
    )

  const crops = useMemo(() => filterCrops(view.data?.crops ?? [], q, changedOnly), [view.data, q, changedOnly])
  const allRows = (view.data?.crops ?? []).flatMap((c) => c.rows)
  const changedCount = allRows.filter((r) => r.changed).length
  const pastCount = allRows.filter((r) => r.reviewPast).length
  // Crops with changes start open; a search opens every crop that matches.
  const isOpen = (cropId: string, crop: ShownStockCrop) => (q.trim() ? true : opened ? opened.has(cropId) : crop.rows.some((r) => r.changed))
  const toggle = (crop: ShownStockCrop) =>
    setOpened((prev) => {
      const base = prev ?? new Set((view.data?.crops ?? []).filter((c) => c.rows.some((r) => r.changed)).map((c) => c.crop.id))
      const n = new Set(base)
      if (n.has(crop.crop.id)) n.delete(crop.crop.id)
      else n.add(crop.crop.id)
      return n
    })
  const everyOpen = (view.data?.crops ?? []).every((c) => isOpen(c.crop.id, c))
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['shown-stock'] })

  return (
    <Stack>
      <Toolbar>
        <div role="radiogroup" aria-label={t('shown.audienceType')} className="flex self-end rounded-full border border-line bg-inset p-0.5">
          {TYPES.map((ty) => (
            <button
              key={ty}
              type="button"
              role="radio"
              aria-checked={type === ty}
              onClick={() => pick({ type: ty === 'officer' ? null : ty, who: null })}
              className={clsx('h-7 rounded-full px-3 text-xs font-semibold', type === ty ? 'bg-primary text-white' : 'text-ink-2 hover:text-ink')}
            >
              {tk(`shown.type.${ty}`)}
            </button>
          ))}
        </div>
        {type !== 'ai' && (
          <SelectField
            label={t('shown.audience')}
            value={who}
            onChange={(id) => pick({ who: id })}
            options={(audiences.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
            className="min-w-[220px]"
          />
        )}
        <SearchBox value={q} onChange={setQ} placeholder={t('prod.search')} />
        <CheckboxField label={t('shown.changedOnly')} checked={changedOnly} onChange={setChangedOnly} className="self-center" />
        <div className="ml-auto flex items-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setOpened(everyOpen ? new Set() : new Set((view.data?.crops ?? []).map((c) => c.crop.id)))}>
            {everyOpen ? t('shown.closeAll') : t('shown.openAll')}
          </Button>
          {manage && (
            <Button variant="outline" size="sm" disabled={changedCount === 0} onClick={() => setResetAll(true)}>
              <RotateCcw aria-hidden className="size-3.5" />
              {t('shown.resetAll')}
            </Button>
          )}
        </div>
      </Toolbar>

      {view.data && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
          <span className="font-semibold text-ink">{name}</span>
          <StatusBadge status="changed" tone={changedCount ? 'warn' : 'neutral'} label={t('shown.changedCount', { count: fmt.digits(changedCount) })} />
          {pastCount > 0 && <StatusBadge status="review_due" tone="bad" label={t('shown.pastCount', { count: fmt.digits(pastCount) })} />}
          {!manage && <span>{t('shown.viewOnly')}</span>}
        </div>
      )}

      <div className="overflow-x-auto rounded-[var(--radius-tile)] border border-line">
        <table className="w-full min-w-[980px] border-collapse text-[13px]" aria-label={t('shown.control')} aria-busy={view.isFetching}>
          <thead className="bg-inset text-[11px] font-semibold tracking-wide text-ink-2 uppercase">
            <tr>
              <th className="px-3 py-2 text-left">{t('f.sellingName')}</th>
              <th className="px-3 py-2 text-right">{t('stock.real')}</th>
              <th className="px-3 py-2 text-center">{t('shown.shown')}</th>
              <th className="px-3 py-2 text-right">{t('shown.diff')}</th>
              <th className="px-3 py-2 text-left">{t('shown.changed')}</th>
              <th className="px-3 py-2 text-right">
                <span className="sr-only">{t('common.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.error ? (
              <tr><td colSpan={6} className="p-3"><Note tone="bad">{t('error.generic')}</Note></td></tr>
            ) : !view.data ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-ink-3">{t('common.loading')}</td></tr>
            ) : crops.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-ink-3">{t('common.noRows')}</td></tr>
            ) : (
              crops.map((crop) => {
                const open = isOpen(crop.crop.id, crop)
                const changed = crop.rows.filter((r) => r.changed).length
                return (
                  <Fragment key={crop.crop.id}>
                    <tr className="cursor-pointer border-t border-line bg-surface hover:bg-inset" onClick={() => toggle(crop)}>
                      <td className="px-3 py-2">
                        <button type="button" aria-expanded={open} className="flex items-center gap-1.5 text-left">
                          <ChevronRight aria-hidden className={clsx('size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-90')} />
                          <span className="font-semibold">{crop.crop.name}</span>
                          <span className="text-xs text-ink-3">
                            {t('shown.names', { count: fmt.digits(crop.rows.length) })}
                            {changed > 0 && ` · ${t('shown.changedCount', { count: fmt.digits(changed) })}`}
                          </span>
                        </button>
                      </td>
                      <td className="tabular px-3 py-2 text-right font-semibold">{fmt.number(crop.realTotal)}</td>
                      <td className="tabular px-3 py-2 text-center font-semibold">{fmt.number(crop.shownTotal)}</td>
                      <td className="px-3 py-2 text-right"><Diff value={crop.shownTotal - crop.realTotal} /></td>
                      <td colSpan={2} className="px-3 py-2">{crop.rows.some((r) => r.sharedWith.length > 0) && <span title={t('shown.sharedOnce')}><StatusBadge status="ai" tone="info" label={t('shown.sharedBadge')} /></span>}</td>
                    </tr>
                    {open &&
                      crop.rows.map((row) => (
                        <ItemRow
                          key={row.item.id}
                          row={row}
                          draft={drafts[row.item.id]}
                          manage={manage}
                          onDraft={(d) => setDraft(row.item.id, d)}
                          onSave={() => setSaving(row)}
                          onReset={() => setResetting(row)}
                        />
                      ))}
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {saving && drafts[saving.item.id] && (
        <SaveRuleForm
          row={saving}
          draft={drafts[saving.item.id]}
          type={type}
          who={who}
          name={name}
          onClose={() => setSaving(null)}
          onDone={() => {
            setDraft(saving.item.id, null)
            void refresh()
          }}
        />
      )}
      <ConfirmDialog
        open={!!resetting}
        onClose={() => setResetting(null)}
        title={resetting ? t('shown.resetRowTitle', { item: `${resetting.item.name} ${fmt.packSize(resetting.item.packSize)}`, name }) : ''}
        description={resetting ? t('shown.resetRowBody', { real: fmt.number(resetting.real) }) : undefined}
        confirmLabel={t('common.reset')}
        onConfirm={async () => {
          await availabilityApi.resetRow(type, who, resetting!.item.id)
          setDraft(resetting!.item.id, null)
          toast.success(t('shown.resetDone'))
          await refresh()
        }}
      />
      <ConfirmDialog
        open={resetAll}
        onClose={() => setResetAll(false)}
        title={t('shown.resetAllTitle', { name })}
        description={t('shown.resetAllBody', { count: fmt.digits(changedCount) })}
        confirmLabel={t('shown.resetAll')}
        variant="danger"
        onConfirm={async () => {
          await availabilityApi.resetAll(type, who)
          setDraftState({ key: '', rows: {} })
          toast.success(t('shown.resetDone'))
          await refresh()
        }}
      />
    </Stack>
  )
}

/** Rows matching the search (and changed ones only, if asked); crops with no match drop out. */
function filterCrops(crops: ShownStockCrop[], q: string, changedOnly: boolean): ShownStockCrop[] {
  const needle = q.trim().toLowerCase()
  return crops
    .map((c) => ({
      ...c,
      rows: c.rows.filter(
        (r) =>
          (!changedOnly || r.changed) &&
          (!needle || `${r.item.name} ${r.item.code} ${c.crop.name}`.toLowerCase().includes(needle)),
      ),
    }))
    .filter((c) => c.rows.length > 0)
}

function Diff({ value }: { value: number }) {
  const { fmt } = useI18n()
  if (value === 0) return <span className="tabular text-ink-3">0</span>
  return (
    <span className={clsx('tabular font-semibold', value > 0 ? 'text-[#8a5a00]' : 'text-[#4c3bb0]')}>
      {value > 0 ? '+' : '−'}
      {fmt.number(Math.abs(value))}
    </span>
  )
}

interface ItemRowProps {
  row: ShownStockRow
  draft: Draft | undefined
  manage: boolean
  onDraft: (draft: Draft | null) => void
  onSave: () => void
  onReset: () => void
}

function ItemRow({ row, draft, manage, onDraft, onSave, onReset }: ItemRowProps) {
  const { t, fmt } = useI18n()
  const shown = draft?.shown ?? row.shown
  const hidden = draft?.hidden ?? row.hidden
  const dirty = !!draft && (draft.shown !== row.shown || draft.hidden !== row.hidden)
  const label = `${row.item.name} ${fmt.packSize(row.item.packSize)}`
  const change = (next: Draft) => onDraft(next.shown === row.shown && next.hidden === row.hidden ? null : next)
  return (
    <tr className={clsx('border-t border-divider', dirty ? 'bg-lilac/60' : row.changed ? 'bg-warm/60' : 'bg-inset/30')}>
      <td className="py-2 pr-3 pl-9">
        <div className="flex flex-wrap items-center gap-x-1.5">
          <span className="font-semibold">{row.item.name}</span>
          <span className="text-ink-2">{fmt.packSize(row.item.packSize)}</span>
          {row.currentLot && (
            <span className="tabular text-xs text-ink-3" title={t('shown.lotTitle')}>
              ({row.currentLot})
            </span>
          )}
        </div>
        <Sub>
          {row.item.code}
          {row.comingSoon > 0 && row.comingOn && ` · ${t('shown.coming', { n: fmt.number(row.comingSoon), date: fmt.date(row.comingOn) })}`}
        </Sub>
        {row.sharedWith.length > 0 && (
          <StatusBadge status="ai" tone="info" className="mt-1" label={t('shown.sharedWith', { names: row.sharedWith.join(', ') })} />
        )}
      </td>
      <td className="tabular px-3 py-2 text-right">{fmt.number(row.real)}</td>
      <td className="px-3 py-2">
        <div className="flex items-center justify-center gap-2">
          {hidden ? (
            <StatusBadge status="hidden" />
          ) : manage ? (
            <QtyStepper size="sm" value={shown} onChange={(n) => change({ shown: n, hidden })} label={t('shown.shownFor', { item: label })} />
          ) : (
            <span className="tabular font-semibold">{fmt.number(shown)}</span>
          )}
          {manage && (
            <button
              type="button"
              onClick={() => change({ shown, hidden: !hidden })}
              aria-pressed={hidden}
              aria-label={hidden ? t('shown.unhide', { item: label }) : t('shown.hide', { item: label })}
              title={hidden ? t('common.show') : t('common.hide')}
              className="grid size-6 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink"
            >
              {hidden ? <EyeOff aria-hidden className="size-3.5" /> : <Eye aria-hidden className="size-3.5" />}
            </button>
          )}
        </div>
        {!hidden && shown > row.real && <p className="mt-0.5 text-center text-[11px] text-[#8a5a00]">{t('shown.aboveReal')}</p>}
      </td>
      <td className="px-3 py-2 text-right">{hidden ? <span className="text-ink-3">—</span> : <Diff value={shown - row.real} />}</td>
      <td className="max-w-[280px] px-3 py-2 text-xs">
        {row.changed ? (
          <>
            <span className="text-ink-2">
              {row.changedBy}
              {row.changedAt && ` · ${fmt.date(row.changedAt.slice(0, 10))}`}
            </span>
            {row.note && <p className="truncate text-ink" title={row.note}>{row.note}</p>}
            {row.reviewOn && (
              <p className={clsx(row.reviewPast ? 'font-semibold text-danger' : 'text-ink-3')}>
                {row.reviewPast ? t('shown.reviewPast', { date: fmt.date(row.reviewOn) }) : t('shown.review', { date: fmt.date(row.reviewOn) })}
              </p>
            )}
          </>
        ) : (
          <span className="text-ink-3">{t('shown.sameAsReal')}</span>
        )}
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        {manage && dirty ? (
          <span className="inline-flex gap-1">
            <Button size="sm" onClick={onSave}>{t('common.save')}</Button>
            <Button size="sm" variant="ghost" onClick={() => onDraft(null)} aria-label={t('common.undo')} title={t('common.undo')}>
              <Undo2 aria-hidden className="size-3.5" />
            </Button>
          </span>
        ) : manage && row.changed ? (
          <Button size="sm" variant="ghost" onClick={onReset}>
            <RotateCcw aria-hidden className="size-3.5" />
            {t('common.reset')}
          </Button>
        ) : null}
      </td>
    </tr>
  )
}

interface SaveRuleFormProps {
  row: ShownStockRow
  draft: Draft
  type: AudienceType
  who: string
  name: string
  onClose: () => void
  onDone: () => void
}

/** Every change needs a note and a review date (FR-AVL-02). */
function SaveRuleForm({ row, draft, type, who, name, onClose, onDone }: SaveRuleFormProps) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  const [note, setNote] = useState('')
  const [reviewOn, setReviewOn] = useState(addDays(today, 14))
  const from = row.hidden ? t('status.hidden') : fmt.number(row.shown)
  const to = draft.hidden ? t('status.hidden') : fmt.number(draft.shown)
  return (
    <FormModal
      onClose={onClose}
      title={t('shown.saveTitle', { name })}
      submitLabel={t('common.save')}
      success={t('shown.saved')}
      onSubmit={() =>
        availabilityApi.setRule({
          audienceType: type,
          audienceId: who,
          itemId: row.item.id,
          ...(draft.hidden !== row.hidden ? { hidden: draft.hidden } : {}),
          ...(!draft.hidden ? { shown: draft.shown } : {}),
          note,
          reviewOn,
        })
      }
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <div className="rounded-[var(--radius-tile)] border border-line bg-inset px-3 py-2 text-[13px]">
            <p className="font-semibold">
              {row.item.name} {fmt.packSize(row.item.packSize)}
            </p>
            <p className="text-ink-2">{t('shown.saveSummary', { real: fmt.number(row.real), from, to })}</p>
          </div>
          {!draft.hidden && draft.shown > row.real && <Note tone="warn">{t('shown.aboveRealNote')}</Note>}
          <TextAreaField label={t('f.note')} value={note} onChange={setNote} required error={errors.note} hint={t('shown.noteHint')} />
          <TextField label={t('shown.reviewOn')} type="date" min={today} value={reviewOn} onChange={setReviewOn} required error={errors.reviewOn} />
          {errors.shown && <Note tone="bad">{errors.shown}</Note>}
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- also show as

function AliasTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const manage = can(PERM.manageShownStock)
  const crops = useCropOptions()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { params, query } = usePagedList('batches', stockApi.batches, WITH_STOCK)
  const [adding, setAdding] = useState<PackBatch | null>(null)
  const [removing, setRemoving] = useState<{ batch: PackBatch; alias: { id: string; name: string } } | null>(null)
  const invalidate = [['batches'], ['real-stock'], ['shown-stock']]
  const columns: Column<PackBatch>[] = [
    { key: 'number', header: t('f.batch'), cell: (b) => <Code>{b.number}</Code> },
    { key: 'item', header: t('f.sellingName'), cell: (b) => <><span className="font-semibold">{b.item.name}</span> <span className="text-ink-2">{fmt.packSize(b.item.packSize)}</span><Sub>{b.crop.name} · {t('f.lot')} {b.lot.lotNo} · {fmt.date(b.packedOn)}</Sub></> },
    { key: 'left', header: t('f.left'), align: 'right', cell: (b) => <span className="tabular font-semibold">{fmt.number(b.left)}</span> },
    {
      key: 'aliases',
      header: t('shown.alsoShowAs'),
      cell: (b) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {b.aliases.length === 0 && !manage && <span className="text-ink-3">—</span>}
          {b.aliases.map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-violet/25 bg-lilac py-0.5 pr-1 pl-2 text-[11px] font-semibold text-[#4c3bb0]">
              {a.name}
              {manage && (
                <button type="button" onClick={() => setRemoving({ batch: b, alias: a })} aria-label={t('shown.removeAlias', { name: a.name })} className="grid size-4 place-items-center rounded-full hover:bg-violet/15">
                  <X aria-hidden className="size-3" />
                </button>
              )}
            </span>
          ))}
          {manage && (
            <Button size="sm" variant="ghost" onClick={() => setAdding(b)}>
              <Plus aria-hidden className="size-3.5" />
              {t('shown.addName')}
            </Button>
          )}
        </div>
      ),
    },
  ]
  return (
    <Stack>
      <Note>{t('shown.aliasNote')}</Note>
      <Toolbar>
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('shown.batchSearch')} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <FilterSelect label={t('stock.show')} value={params.get('withStock')} onChange={(withStock) => params.set({ withStock: withStock || 'all' })} options={[{ value: '1', label: t('stock.withStock') }, { value: 'all', label: t('stock.allItems') }]} />
        <div className="ml-auto"><ExportButton path={LIST.batches} fileName="pack-batches" query={params.query} /></div>
      </Toolbar>
      <DataTable label={t('shown.aliases')} columns={columns} rows={query.data?.items} rowKey={(b) => b.id} loading={query.isLoading} error={query.error} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <AddAliasForm batch={adding} onClose={() => setAdding(null)} invalidate={invalidate} />}
      <ReasonDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing ? t('shown.removeAliasTitle', { batch: removing.batch.number, name: removing.alias.name }) : ''}
        description={t('shown.removeAliasBody')}
        confirmLabel={t('shown.removeAliasConfirm')}
        variant="danger"
        onConfirm={async (reason) => {
          await stockApi.removeAlias(removing!.batch.id, removing!.alias.id, reason)
          toast.success(t('shown.aliasRemoved'))
          await Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })))
        }}
      />
    </Stack>
  )
}

function AddAliasForm({ batch, onClose, invalidate }: { batch: PackBatch; onClose: () => void; invalidate: string[][] }) {
  const { t, fmt } = useI18n()
  const items = useQuery({ queryKey: ['items', 'all'], queryFn: () => mastersApi.items({ pageSize: 500 }), staleTime: 300_000 })
  // Another selling name of the same crop with the same pack size, not already on this batch.
  const options = (items.data?.items ?? [])
    .filter((i) => i.active && i.crop.id === batch.crop.id && i.packSize === batch.item.packSize && i.id !== batch.item.id && !batch.aliases.some((a) => a.id === i.id))
    .map((i) => ({ value: i.sellingName.id, label: `${i.sellingName.name} ${fmt.packSize(i.packSize)} · ${i.code}` }))
  const [sellingNameId, setSellingNameId] = useState('')
  const chosen = options.find((o) => o.value === sellingNameId)
  return (
    <FormModal
      onClose={onClose}
      title={t('shown.addNameTitle', { batch: batch.number })}
      description={`${batch.item.name} ${fmt.packSize(batch.item.packSize)} · ${fmt.number(batch.left)} ${t('f.left').toLowerCase()}`}
      submitLabel={t('shown.addName')}
      disabled={!sellingNameId}
      success={t('shown.aliasAdded', { name: chosen?.label ?? '' })}
      invalidate={invalidate}
      onSubmit={() => stockApi.addAlias(batch.id, sellingNameId)}
    >
      {({ errors }) =>
        items.data && options.length === 0 ? (
          <Note tone="warn">{t('shown.noMatch', { size: fmt.packSize(batch.item.packSize) })}</Note>
        ) : (
          <>
            <SelectField label={t('f.sellingName')} value={sellingNameId} onChange={setSellingNameId} options={options} placeholder={t('common.choose')} required error={errors.sellingNameId} />
            <Note>{t('shown.onePool')}</Note>
          </>
        )
      }
    </FormModal>
  )
}
