import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Link } from 'react-router'
import { dashboardApi } from '@/api/endpoints'
import { buttonClass } from '@/components/buttonClass'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import type { IsoDate } from '@/i18n/format'
import { seasonLabel } from '../labels'
import { Trend } from '../parts'
import { toneTile, type Tone } from '../tones'

/** Part 02: invoice counts for the season, this month and today. */
export function SalesCountsPanel({ date, isToday }: { date: IsoDate; isToday: boolean }) {
  const { t, fmt } = useI18n()
  const query = useQuery({
    queryKey: ['dashboard', 'salesCounts', date],
    queryFn: () => dashboardApi.salesCounts(date),
  })

  return (
    <Panel
      part="02"
      title={t('dash.sales')}
      action={
        <Link to="/accounts/reports" className={buttonClass('primary', 'sm')}>
          {t('common.viewLedger')}
        </Link>
      }
    >
      <QueryState query={query} skeleton={<Skeleton className="h-[104px]" />}>
        {(d) => {
          const cells: Array<{ tone: Tone; label: string; value: number; strong?: boolean }> = [
            { tone: 'warm', label: t('dash.totalSales'), value: d.total },
            { tone: 'lilac', label: t('dash.thisMonth'), value: d.thisMonth },
            { tone: 'teal', label: isToday ? t('common.today') : fmt.date(date), value: d.today, strong: true },
          ]
          return (
            <>
              <dl className="grid grid-cols-3 gap-2">
                {cells.map((cell) => (
                  <div key={cell.label} className={clsx('tile flex flex-col justify-between gap-2 p-2.5', toneTile(cell.tone))}>
                    <dt className="text-[11px] leading-tight text-ink-2">{cell.label}</dt>
                    <dd
                      className={clsx(
                        'tabular font-display text-xl font-bold',
                        cell.strong ? 'text-primary' : 'text-ink',
                      )}
                    >
                      {fmt.number(cell.value)}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-xs">
                <Trend pct={d.vsLastSeasonPct} label={t('dash.vsLastSeason', { season: t(seasonLabel(d.season)) })} />
              </p>
            </>
          )
        }}
      </QueryState>
    </Panel>
  )
}
