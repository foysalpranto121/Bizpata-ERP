import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, ArrowUpRight, CalendarClock, FlaskConical, Package, ShieldCheck, Sprout } from 'lucide-react'
import { Link } from 'react-router'
import { isLive } from '@/api/live'
import { qcApi } from '@/api/endpoints'
import type { QcAttentionItem, QcAttentionReason, QcOverview } from '@/api/types'
import { buttonClass } from '@/components/buttonClass'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { StatusBadge } from '@/components/StatusBadge'
import type { StatusTone } from '@/components/statusTones'
import { useI18n } from '@/i18n/context'
import type { IsoDate } from '@/i18n/format'
import type { MessageKey } from '@/i18n/messages'
import { KpiTile } from '../parts'

const REASON_TONE: Record<QcAttentionReason, StatusTone> = {
  recalled: 'bad',
  stopped: 'bad',
  overdue: 'warn',
  low_germination: 'bad',
  due_soon: 'warn',
  untested: 'neutral',
}
const reasonLabel = (reason: QcAttentionReason): MessageKey => `dash.qcReason.${reason}`

/**
 * Part 08: Seed Lots & QC (FR-PUR-05 to 07). Lot counts, retests due, germination, stock, the
 * lots that need someone today, germination by crop and the latest tests. With
 * VITE_LIVE_MODULES=lots-qc every figure comes from the FastAPI backend.
 */
export function SeedLotsQcPanel({ date, className }: { date: IsoDate; className?: string }) {
  const { t } = useI18n()
  const live = isLive('lots-qc')
  const query = useQuery({
    queryKey: ['dashboard', 'qc', date],
    queryFn: () => qcApi.overview(date),
  })

  return (
    <Panel
      part="08"
      title={t('dash.qc')}
      className={className}
      action={
        <div className="flex items-center gap-2">
          {live && <LiveBadge />}
          <Link to="/lots/lots" className={buttonClass('primary', 'sm')}>
            {t('common.seeAll')}
          </Link>
        </div>
      }
    >
      <QueryState
        query={query}
        skeleton={
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[118px]" />
              ))}
            </div>
            <Skeleton className="h-[220px]" />
          </div>
        }
      >
        {(d) => (
          <div className="grid gap-4">
            <Figures d={d} />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <Attention items={d.attention} />
              <div className="grid content-start gap-4">
                <ByCrop d={d} />
                <RecentTests d={d} />
              </div>
            </div>
          </div>
        )}
      </QueryState>
    </Panel>
  )
}

export function LiveBadge() {
  const { t } = useI18n()
  return (
    <span
      title={t('dash.qcLiveHint')}
      className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-primary"
    >
      <span aria-hidden className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60 motion-reduce:hidden" />
        <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
      </span>
      {t('app.liveBadge')}
      <span className="sr-only">: {t('dash.qcLiveHint')}</span>
    </span>
  )
}

function Figures({ d }: { d: QcOverview }) {
  const { t, fmt } = useI18n()
  const due = d.retest.overdue + d.retest.dueSoon
  return (
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
      <KpiTile
        tone="teal"
        icon={ShieldCheck}
        value={`${fmt.number(d.lots.open)} / ${fmt.number(d.lots.total)}`}
        label={t('dash.qcOpenLots')}
        footer={<span className={d.lots.stopped + d.lots.recalled > 0 ? 'font-semibold text-danger' : 'text-ink-2'}>{t('dash.qcLotsLine', { stopped: d.lots.stopped, recalled: d.lots.recalled })}</span>}
        to="/lots/lots?status=stopped"
        linkLabel={t('nav.lots.lots')}
      />
      <KpiTile
        tone="warm"
        icon={CalendarClock}
        value={fmt.number(due)}
        label={t('dash.qcRetest')}
        footer={<span className={d.retest.overdue > 0 ? 'font-semibold text-[#8a5a00]' : 'text-ink-2'}>{t('dash.qcRetestLine', { overdue: d.retest.overdue, soon: d.retest.dueSoon, days: d.retest.warningDays })}</span>}
        to="/lots/lots?status=retest_due"
        linkLabel={t('nav.lots.lots')}
      />
      <KpiTile
        tone="lilac"
        icon={Sprout}
        value={d.germination.averagePct === null ? '—' : fmt.percent(d.germination.averagePct)}
        label={t('dash.qcGermination')}
        footer={<span className={d.germination.low > 0 ? 'font-semibold text-danger' : 'text-ink-2'}>{t('dash.qcGermLine', { count: d.germination.low, pct: fmt.percent(d.germination.thresholdPct, 0) })}</span>}
        to="/lots/quality"
        linkLabel={t('nav.lots.quality')}
      />
      <KpiTile
        tone="teal"
        icon={Package}
        value={fmt.kg(d.bulkKg)}
        label={t('dash.qcStock')}
        footer={<span className="text-ink-2">{t('dash.qcStockLine', { packets: fmt.number(d.packetsLeft), count: d.testsLast30Days })}</span>}
        to="/lots/real-stock"
        linkLabel={t('nav.lots.realStock')}
      />
    </div>
  )
}

function Attention({ items }: { items: QcAttentionItem[] }) {
  const { t } = useI18n()
  return (
    <div className="min-w-0">
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <AlertTriangle aria-hidden className="size-4 text-[#9a5b12]" />
        {t('dash.qcAttention')}
      </h3>
      {items.length === 0 ? (
        <p className="tile bg-inset p-3 text-[13px] text-ink-2">{t('dash.qcAllClear')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => (
            <AttentionRow key={item.lot.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}

function AttentionRow({ item }: { item: QcAttentionItem }) {
  const { t, fmt } = useI18n()
  const stoppedOrRecalled = item.reason === 'stopped' || item.reason === 'recalled'
  // Recalled and stopped lots go to the buyers list; the rest to the lot's tests, ready for a retest.
  const to = stoppedOrRecalled ? `/lots/recall?lotId=${encodeURIComponent(item.lot.id)}` : `/lots/quality?lotId=${encodeURIComponent(item.lot.id)}&latest=0`
  const days = item.daysToRetest
  const when =
    days === null ? null : days < 0 ? t('dash.qcDaysLate', { n: -days }) : days === 0 ? t('dash.qcDueToday') : t('dash.qcDaysLeft', { n: days })
  return (
    <li>
      <Link to={to} className="tile group flex items-center gap-3 bg-inset p-2.5 hover:border-primary/40 hover:bg-surface">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-[12px] font-semibold">{item.lot.lotNo}</span>
            <StatusBadge status={item.reason} tone={REASON_TONE[item.reason]} label={t(reasonLabel(item.reason))} />
          </p>
          <p className="mt-0.5 truncate text-[11.5px] text-ink-2">
            {item.lot.crop} · {item.lot.variety}
            {item.germinationPct !== null && (
              <>
                {' · '}
                <span className={clsx(item.reason === 'low_germination' && 'font-semibold text-danger')}>{fmt.percent(item.germinationPct)}</span>
              </>
            )}
            {item.retestOn && when && (
              <>
                {' · '}
                {fmt.date(item.retestOn)} ({when})
              </>
            )}
          </p>
        </div>
        {stoppedOrRecalled && <span className="hidden text-[11px] font-semibold text-primary sm:inline">{t('dash.qcRecall')}</span>}
        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-ink-3 group-hover:text-primary" />
      </Link>
    </li>
  )
}

/**
 * One series (average germination per crop), so one hue and no legend. Averages sit close
 * together (most between 80 and 95%), so they are dots on a shortened scale rather than bars,
 * which would need a zero baseline and would all look the same length. A crop under the
 * threshold switches to the reserved danger colour and also says "Low" with an icon.
 */
function ByCrop({ d }: { d: QcOverview }) {
  const { t, fmt } = useI18n()
  const threshold = d.germination.thresholdPct
  if (d.byCrop.length === 0) return null
  const lowest = Math.min(...d.byCrop.map((c) => c.averagePct), threshold)
  const from = Math.max(0, Math.min(60, Math.floor((lowest - 5) / 10) * 10))
  const at = (pct: number) => `${((Math.min(100, Math.max(from, pct)) - from) / (100 - from)) * 100}%`
  return (
    <div>
      <h3 className="text-[13px] font-semibold text-ink">{t('dash.qcByCrop')}</h3>
      <p className="mb-2 text-[11px] text-ink-3">
        {t('dash.qcByCropNote', { from: fmt.percent(from, 0), to: fmt.percent(100, 0), pct: fmt.percent(threshold, 0) })}
      </p>
      <ul className="flex flex-col">
        {d.byCrop.map((row) => {
          const low = row.averagePct < threshold
          const tip = t('dash.qcCropTip', { crop: row.crop.name, pct: fmt.percent(row.averagePct), n: row.lots, low: row.low })
          return (
            <li
              key={row.crop.id}
              tabIndex={0}
              aria-label={tip}
              className="group relative grid grid-cols-[minmax(72px,30%)_1fr_auto] items-center gap-2 rounded-md px-1 py-[3px] outline-none hover:bg-inset focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="truncate text-[12px] text-ink-2">{row.crop.name}</span>
              {/* Hit area is the whole row; the dot itself is 10px with a 2px surface ring. */}
              <span aria-hidden className="relative h-3">
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line" />
                <span className="absolute -inset-y-0.5 w-px bg-ink-3/70" style={{ left: at(threshold) }} />
                <span
                  className={clsx('absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface', low ? 'bg-danger' : 'bg-primary')}
                  style={{ left: at(row.averagePct) }}
                />
              </span>
              <span className={clsx('tabular w-[76px] text-right text-[12px] font-semibold', low ? 'text-danger' : 'text-ink')}>
                {low && <AlertTriangle aria-hidden className="mr-1 inline size-3 align-[-1px]" />}
                {fmt.percent(row.averagePct)}
                {low && <span className="sr-only"> {t('dash.qcLow')}</span>}
              </span>
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-full left-1/3 z-10 mb-1 hidden rounded-lg border border-line bg-surface px-2 py-1 text-[11px] whitespace-nowrap text-ink shadow-md group-hover:block group-focus-visible:block"
              >
                {tip}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function RecentTests({ d }: { d: QcOverview }) {
  const { t, fmt } = useI18n()
  if (d.recentTests.length === 0) return null
  return (
    <div>
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <FlaskConical aria-hidden className="size-4 text-ink-2" />
        {t('dash.qcRecent')}
      </h3>
      <ul className="divide-y divide-line rounded-xl border border-line bg-inset">
        {d.recentTests.map((test) => (
          <li key={test.id}>
            <Link to={`/lots/quality?lotId=${encodeURIComponent(test.lot.id)}&latest=0`} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] hover:bg-surface">
              <span className="font-mono font-semibold">{test.lot.lotNo}</span>
              <span className="min-w-0 flex-1 truncate text-ink-2">
                {test.lot.variety} · {fmt.date(test.testedOn)}
              </span>
              <span className={clsx('tabular font-semibold', test.low ? 'text-danger' : 'text-ink')}>
                {test.low && <AlertTriangle aria-hidden className="mr-1 inline size-3 align-[-1px]" />}
                {fmt.percent(test.germinationPct)}
                {test.low && <span className="sr-only"> {t('dash.qcLow')}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
