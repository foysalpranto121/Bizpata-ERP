import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { dashboardApi } from '@/api/endpoints'
import type { SalesByChannel } from '@/api/types'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import { poishaToChartTaka, type IsoDate } from '@/i18n/format'
import { CHANNEL_COLOR, CHART } from '../chartColors'
import { channelLabel } from '../labels'
import { Segmented } from '../parts'

type Range = 'today' | 'week'

/** Part 05: sales split by channel. The rows under the ring carry every number as text. */
export function SalesAnalyticsPanel({ date, isToday }: { date: IsoDate; isToday: boolean }) {
  const { t } = useI18n()
  const [range, setRange] = useState<Range>('today')
  const query = useQuery({
    queryKey: ['dashboard', 'salesByChannel', date, range],
    queryFn: () => dashboardApi.salesByChannel(date, range),
  })

  return (
    <Panel
      part="05"
      title={t('dash.salesAnalytics')}
      action={
        <Segmented
          value={range}
          onChange={setRange}
          label={t('dash.salesAnalytics')}
          options={[
            { value: 'today', label: t(isToday ? 'common.today' : 'common.day') },
            { value: 'week', label: t('common.weekly') },
          ]}
        />
      }
    >
      <QueryState
        query={query}
        skeleton={
          <div className="flex flex-col items-center gap-3">
            <Skeleton className="size-[180px] rounded-full!" />
            <Skeleton className="h-[150px] w-full" />
          </div>
        }
      >
        {(d) => <ChannelBreakdown data={d} />}
      </QueryState>
    </Panel>
  )
}

function ChannelBreakdown({ data }: { data: SalesByChannel }) {
  const { t, fmt } = useI18n()
  const slices = data.channels.map((c) => ({
    ...c,
    name: t(channelLabel(c.key)),
    value: poishaToChartTaka(c.amount),
    color: CHANNEL_COLOR[c.key],
  }))

  return (
    <div className="flex flex-col gap-3">
      <div className="relative mx-auto size-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius="64%"
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              stroke={CHART.surface}
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              isAnimationActive={false}
              content={({ active, payload }) => {
                const slice = payload?.[0]?.payload as (typeof slices)[number] | undefined
                if (!active || !slice) return null
                return (
                  <div className="rounded-lg bg-primary px-2.5 py-1.5 text-[11px] text-white shadow-lg">
                    <p className="font-semibold">{slice.name}</p>
                    <p className="tabular font-mono">
                      {fmt.money(slice.amount)} · {fmt.percent(slice.pct, 0)}
                    </p>
                  </div>
                )
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        {/* Centre label sits above the ring but lets hover reach the slices. */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-[9px] font-semibold tracking-[0.12em] text-ink-3 uppercase">{t('dash.allChannels')}</p>
            <p className="tabular font-display text-xl font-bold">{fmt.moneyCompact(data.total)}</p>
            <p className="text-[11px] font-semibold text-primary">{t('dash.settled', { pct: fmt.percent(data.settledPct, 0) })}</p>
          </div>
        </div>
      </div>

      <ul className="flex flex-col gap-2">
        {slices.map((s) => (
          <li key={s.key} className="tile bg-inset px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                <span className="truncate">{s.name}</span>
              </span>
              <span className="tabular shrink-0 font-semibold">
                {fmt.money(s.amount)} · {fmt.percent(s.pct, 0)}
              </span>
            </div>
            <div
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-divider"
              role="progressbar"
              aria-label={s.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={s.pct}
            >
              <div className="h-full rounded-full" style={{ width: `${Math.min(100, s.pct)}%`, backgroundColor: s.color }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
