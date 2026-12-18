import { useQuery } from '@tanstack/react-query'
import { FlaskConical, Users, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LIST, purchasingApi, stockApi } from '@/api/endpoints'
import type { Lot, QualityTest } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField, TextAreaField, TextField } from '@/components/form'
import { SearchPicker } from '@/components/SearchPicker'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, todayInDhaka, toAsciiDigits } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useMe } from '../common/lookups'
import { Code, ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'

/** Below this germination a lot shows in red, as on the lots screen. */
const LOW_GERMINATION = 80
/** The newest test per lot by default; a lot's own page shows all its tests. */
const DEFAULTS = { latest: '1' }

type RetestState = 'overdue' | 'soon' | 'ok'
function retestState(retestOn: string | null, today: string): RetestState {
  if (!retestOn) return 'ok'
  if (retestOn < today) return 'overdue'
  return retestOn <= addDays(today, 7) ? 'soon' : 'ok'
}

/**
 * Quality tests per lot (FR-PUR-05): germination, purity, moisture, date, tester and the
 * retest date. A retest due within 7 days or overdue is flagged (FR-PUR-06). ?lotId= shows
 * one lot's history; ?open=new opens the form for it.
 */
export function QualityPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const canEdit = can(PERM.editPurchasing)
  const today = todayInDhaka()
  const { params, query } = usePagedList('quality-tests', purchasingApi.qualityTests, DEFAULTS)
  const [open, setOpen] = useOpenParam()
  const [formLot, setFormLot] = useState<Lot | null>(null)
  const lotId = params.get('lotId')
  const lot = useQuery({ queryKey: ['lot', lotId], queryFn: () => stockApi.lot(lotId), enabled: !!lotId })

  const showLot = (id: string) => params.set({ lotId: id, latest: '0', q: '' })
  const record = (l: Lot | null) => {
    setFormLot(l)
    setOpen('new')
  }

  const columns: Column<QualityTest>[] = [
    {
      key: 'lot',
      header: t('f.lot'),
      cell: (q) => (
        <>
          <button type="button" className="text-left hover:underline" onClick={() => showLot(q.lot.id)}>
            <Code>{q.lot.lotNo}</Code>
          </button>
          <Sub>{q.lot.crop} · {q.lot.variety}</Sub>
        </>
      ),
    },
    { key: 'germ', header: t('f.germination'), align: 'right', cell: (q) => <Pct value={q.germinationPct} low={q.germinationPct < LOW_GERMINATION} /> },
    { key: 'purity', header: t('f.purity'), align: 'right', cell: (q) => <Pct value={q.purityPct} /> },
    { key: 'moisture', header: t('f.moisture'), align: 'right', cell: (q) => <Pct value={q.moisturePct} /> },
    { key: 'tested', header: t('f.testedOn'), nowrap: true, cell: (q) => (<>{fmt.date(q.testedOn)}<Sub>{q.tester}</Sub></>) },
    {
      key: 'retest',
      header: t('f.retestOn'),
      nowrap: true,
      cell: (q) => {
        const state = q.latest ? retestState(q.retestOn, today) : 'ok'
        return (
          <>
            <span className={state === 'overdue' ? 'font-semibold text-danger' : state === 'soon' ? 'font-semibold text-[#8a5a00]' : undefined}>{fmt.date(q.retestOn)}</span>
            {!q.latest ? <Sub>{t('qt.replaced')}</Sub> : state !== 'ok' && <Sub>{state === 'overdue' ? t('qt.overdue') : t('qt.dueSoon')}</Sub>}
          </>
        )
      },
    },
    { key: 'note', header: t('f.note'), cell: (q) => (q.note ? <span className="line-clamp-2 max-w-[260px] text-xs">{q.note}</span> : <span className="text-ink-3">—</span>) },
  ]

  return (
    <Stack>
      {lotId ? (
        <LotSummary lot={lot.data} loading={lot.isLoading} onClear={() => params.set({ lotId: '', latest: '' })} onRecord={canEdit && lot.data ? () => record(lot.data) : undefined} />
      ) : (
        <RetestDue onShow={showLot} onRecord={canEdit ? record : undefined} />
      )}
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('qt.search')} />
            <CheckboxField label={t('qt.latestOnly')} checked={params.get('latest') === '1'} onChange={(on) => params.set({ latest: on ? '1' : '0' })} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <div className="ml-auto flex gap-2">
              <ExportButton path={LIST.qualityTests} fileName="quality-tests" query={params.query} />
              {canEdit && (
                <Button onClick={() => record(lotId && lot.data ? lot.data : null)}>
                  <FlaskConical aria-hidden className="size-4" />
                  {t('stock.addTest')}
                </Button>
              )}
            </div>
          </Toolbar>
          <DataTable
            label={t('nav.lots.quality')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(q) => q.id}
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
            rowClassName={(q) => (q.latest && retestState(q.retestOn, today) === 'overdue' ? 'bg-danger/[0.03]' : undefined)}
            minWidth={920}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>
      {open === 'new' && canEdit && (!lotId || !lot.isLoading) && (
        <TestForm
          lot={formLot ?? lot.data ?? null}
          onClose={() => {
            setFormLot(null)
            setOpen(null)
          }}
        />
      )}
    </Stack>
  )
}

function Pct({ value, low = false }: { value: number; low?: boolean }) {
  const { fmt } = useI18n()
  return <span className={low ? 'tabular font-semibold text-danger' : 'tabular font-semibold'}>{fmt.percent(value)}</span>
}

/** Lots whose retest is overdue or due within 7 days, newest worry first (FR-PUR-06). */
function RetestDue({ onShow, onRecord }: { onShow: (lotId: string) => void; onRecord?: (lot: Lot) => void }) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  const due = useQuery({ queryKey: ['lots', 'retest-due'], queryFn: () => stockApi.lots({ status: 'retest_due', pageSize: 50 }) })
  const lots = [...(due.data?.items ?? [])].sort((a, b) => (a.retestOn ?? '').localeCompare(b.retestOn ?? ''))
  return (
    <section className="card p-4" aria-labelledby="retest-due">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="retest-due" className="font-display text-base font-bold">
          {t('qt.dueTitle')}
          {due.data && <span className="ml-2 text-sm font-semibold text-ink-3">{fmt.number(lots.length)}</span>}
        </h2>
        <p className="text-xs text-ink-3">{t('qt.dueRule')}</p>
      </div>
      {due.isLoading ? (
        <Skeleton className="h-16" />
      ) : lots.length === 0 ? (
        <Note>{t('qt.noneDue')}</Note>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {lots.map((l) => {
            const state = retestState(l.retestOn, today)
            return (
              <li key={l.id} className="tile flex items-start justify-between gap-3 border-line p-3">
                <div className="min-w-0">
                  <button type="button" className="hover:underline" onClick={() => onShow(l.id)}>
                    <Code>{l.lotNo}</Code>
                  </button>
                  <span className="ml-2 text-sm font-semibold">{l.variety.name}</span>
                  <Sub>
                    {l.crop.name} · {t('f.germination')} {l.germinationPct === null ? '—' : fmt.percent(l.germinationPct)}
                  </Sub>
                  <p className={state === 'overdue' ? 'mt-1 text-xs font-semibold text-danger' : 'mt-1 text-xs font-semibold text-[#8a5a00]'}>
                    {state === 'overdue' ? t('qt.overdueOn', { date: fmt.date(l.retestOn!) }) : t('qt.dueOn', { date: fmt.date(l.retestOn!) })}
                  </p>
                  {l.status !== 'open' && <StatusBadge status={l.status} className="mt-1" />}
                </div>
                {onRecord && (
                  <Button size="sm" variant="outline" onClick={() => onRecord(l)} aria-label={t('qt.recordFor', { lot: l.lotNo })}>
                    <FlaskConical aria-hidden className="size-3.5" />
                    {t('qt.record')}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** The lot being looked at, with its sale status and a way back to all lots. */
function LotSummary({ lot, loading, onClear, onRecord }: { lot?: Lot; loading: boolean; onClear: () => void; onRecord?: () => void }) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  if (loading || !lot) return <section className="card p-4">{loading ? <Skeleton className="h-16" /> : <Note tone="warn">{t('qt.noLot')}</Note>}</section>
  const state = retestState(lot.retestOn, today)
  return (
    <section className="card flex flex-wrap items-start gap-4 p-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Code>{lot.lotNo}</Code>
          <h2 className="font-display text-lg font-bold">{lot.variety.name}</h2>
          <StatusBadge status={lot.status} />
          {lot.retestDue && lot.status === 'open' && <StatusBadge status="retest_due" />}
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {lot.crop.name} · {t('f.germination')} {lot.germinationPct === null ? '—' : fmt.percent(lot.germinationPct)} · {t('f.retestOn')}{' '}
          <span className={state === 'overdue' ? 'font-semibold text-danger' : state === 'soon' ? 'font-semibold text-[#8a5a00]' : undefined}>{lot.retestOn ? fmt.date(lot.retestOn) : '—'}</span> ·{' '}
          {t('stock.packetsLeft')} {fmt.number(lot.packetsLeft)} · {t('stock.bulkKg')} {fmt.kg(lot.bulkKg)}
        </p>
        {lot.statusNote && <p className="mt-1 text-xs text-ink-3">{lot.statusNote}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {onRecord && (
          <Button onClick={onRecord}>
            <FlaskConical aria-hidden className="size-4" />
            {t('stock.addTest')}
          </Button>
        )}
        <Link to={`/lots/recall?lotId=${lot.id}`} className={buttonClass('outline', 'md')}>
          <Users aria-hidden className="size-4" />
          {t('stock.whoBought')}
        </Link>
        <Link to={`/lots/lots?open=${lot.id}`} className={buttonClass('outline', 'md')}>
          {t('qt.openLot')}
        </Link>
        <Button variant="ghost" onClick={onClear}>
          <X aria-hidden className="size-4" />
          {t('qt.allLots')}
        </Button>
      </div>
    </section>
  )
}

const pctOf = (text: string) => {
  const clean = toAsciiDigits(text.trim()).replace(/%$/, '')
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null
  const n = Number(clean)
  return n >= 0 && n <= 100 ? n : null
}

function TestForm({ lot: start, onClose }: { lot: Lot | null; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const me = useMe()
  const today = todayInDhaka()
  const [lot, setLot] = useState<Lot | null>(start)
  const [germ, setGerm] = useState('')
  const [purity, setPurity] = useState('')
  const [moisture, setMoisture] = useState('')
  const [testedOn, setTestedOn] = useState(today)
  const [retestOn, setRetestOn] = useState(addDays(today, 90))
  const [tester, setTester] = useState(me?.name ?? '')
  const [note, setNote] = useState('')
  const values = { germ: pctOf(germ), purity: pctOf(purity), moisture: pctOf(moisture) }
  const bad = (text: string, value: number | null) => (text.trim() && value === null ? t('qt.badPct') : undefined)
  const retestBad = !!retestOn && !!testedOn && retestOn <= testedOn
  const ready = !!lot && values.germ !== null && values.purity !== null && values.moisture !== null && !!testedOn && !!retestOn && !retestBad && tester.trim().length >= 2

  const changeTested = (value: string) => {
    setTestedOn(value)
    if (value && retestOn <= value) setRetestOn(addDays(value, 90))
  }

  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={lot ? t('qt.formTitleFor', { lot: lot.lotNo }) : t('stock.addTest')}
      description={t('qt.formBody')}
      submitLabel={t('qt.save')}
      disabled={!ready}
      onSubmit={() =>
        purchasingApi.addTest({
          lotId: lot?.id ?? '',
          germinationPct: values.germ ?? -1,
          purityPct: values.purity ?? -1,
          moisturePct: values.moisture ?? -1,
          testedOn,
          retestOn,
          tester: tester.trim(),
          note: note.trim(),
        })
      }
      success={(q: QualityTest) => t('qt.done', { lot: q.lot.lotNo, pct: fmt.percent(q.germinationPct), date: fmt.date(q.retestOn) })}
      invalidate={[['quality-tests'], ['lots'], ['lot'], ['dashboard'], ['suggestions'], ['real-stock']]}
    >
      {({ errors }) => (
        <>
          <SearchPicker<Lot>
            label={t('f.lot')}
            value={lot}
            onChange={setLot}
            search={async (q) => (await stockApi.lots({ q, pageSize: 8 })).items}
            queryKey="test-lots"
            itemKey={(l) => l.id}
            itemLabel={(l) => `${l.lotNo} · ${l.variety.name}`}
            renderItem={(l) => (
              <>
                <span className="font-semibold">{l.lotNo}</span> · {l.crop.name} {l.variety.name}
                <Sub>
                  {t('f.germination')} {l.germinationPct === null ? '—' : fmt.percent(l.germinationPct)} · {t('f.retestOn')} {l.retestOn ? fmt.date(l.retestOn) : '—'}
                </Sub>
              </>
            )}
            error={errors.lotId}
            autoFocus={!start}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('f.germination')} inputMode="decimal" suffix="%" value={germ} onChange={setGerm} required autoFocus={!!start} error={errors.germinationPct ?? bad(germ, values.germ)} />
            <TextField label={t('f.purity')} inputMode="decimal" suffix="%" value={purity} onChange={setPurity} required error={errors.purityPct ?? bad(purity, values.purity)} />
            <TextField label={t('f.moisture')} inputMode="decimal" suffix="%" value={moisture} onChange={setMoisture} required error={errors.moisturePct ?? bad(moisture, values.moisture)} />
          </div>
          {values.germ !== null && values.germ < LOW_GERMINATION && <Note tone="warn">{t('qt.lowWarn', { pct: fmt.percent(values.germ) })}</Note>}
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField label={t('f.testedOn')} type="date" max={today} value={testedOn} onChange={changeTested} required error={errors.testedOn} />
            <TextField label={t('f.retestOn')} type="date" min={testedOn ? addDays(testedOn, 1) : undefined} value={retestOn} onChange={setRetestOn} required error={errors.retestOn ?? (retestBad ? t('qt.retestAfter') : undefined)} />
            <TextField label={t('f.tester')} value={tester} onChange={setTester} required error={errors.tester} />
          </div>
          <TextAreaField label={t('f.note')} value={note} onChange={setNote} rows={2} placeholder={t('qt.notePh')} />
        </>
      )}
    </FormModal>
  )
}
