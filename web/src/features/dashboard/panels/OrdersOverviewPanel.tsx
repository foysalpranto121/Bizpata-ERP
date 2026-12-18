import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { dashboardApi } from '@/api/endpoints'
import type { OrdersTrendPoint } from '@/api/types'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import { poishaToChartTaka, type IsoDate } from '@/i18n/format'
import { CHART } from '../chartColors'
import { Segmented } from '../parts'

type View = 'chart' | 'table'

/**
 * Part 04: order value and profit by month. Both are taka, so they share one axis.
 * Hovering shows a crosshair with both values; the table view lists every number.
 */
export function OrdersOverviewPanel({ date, className }: { date: IsoDate; className?: string }) {
  const { t } = useI18n()
  const [view, setView] = useState<View>('chart')
  const query = useQuery({
    queryKey: ['dashboard', 'ordersTrend', date],
    queryFn: () => dashboardApi.ordersTrend(date),
  })

  return (
    <Panel
      part="04"
      title={t('dash.ordersOverview')}
      className={className}
      action={
        <div className="flex items-center gap-3">
          <Legend />
          <Segmented
            value={view}
            onChange={setView}
            label={t('dash.ordersTableCaption')}
            options={[
              { value: 'chart', label: t('common.chart') },
              { value: 'table', label: t('common.table') },
            ]}
          />
        </div>
      }
    >
      <QueryState query={query} skeleton={<Skeleton className="h-[240px]" />}>
        {(points) => (view === 'chart' ? <TrendChart points={points} /> : <TrendTable points={points} />)}
      </QueryState>
    </Panel>
  )
}

function Legend() {
  const { t } = useI18n()
  const items = [
    { label: t('dash.orders'), color: CHART.orders },
    { label: t('dash.profit'), color: CHART.profit },
  ]
  return (
    <ul className="hidden items-center gap-3 text-xs text-ink-2 sm:flex">
      {items.map((item) => (
        <li key={item.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

function TrendChart({ points }: { points: OrdersTrendPoint[] }) {
  const { t, fmt } = useI18n()
  const data = points.map((p) => ({
    ...p,
    label: fmt.monthShort(p.month),
    ordersTaka: poishaToChartTaka(p.orders),
    profitTaka: poishaToChartTaka(p.profit),
  }))

  return (
    <figure className="h-[240px]" aria-label={t('dash.ordersTableCaption')}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid vertical horizontal={false} stroke={CHART.grid} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: CHART.axis, fontSize: 11 }}
            dy={6}
            interval="preserveStartEnd"
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: CHART.axis, fontSize: 11 }}
            tickFormatter={(v: number) => fmt.number(v, { notation: 'compact' })}
            width={44}
          />
          <Tooltip
            cursor={{ stroke: CHART.cursor, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as (typeof data)[number] | undefined
              if (!active || !point) return null
              return (
                <div className="rounded-lg bg-primary px-2.5 py-1.5 font-mono text-[11px] text-white shadow-lg">
                  <p className="mb-0.5 font-sans font-semibold">{point.label}</p>
                  <p className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: CHART.orders }} />
                    {t('dash.orders')} {fmt.money(point.orders)}
                  </p>
                  <p className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: CHART.profit }} />
                    {t('dash.profit')} {fmt.money(point.profit)}
                  </p>
                </div>
              )
            }}
          />
          {(
            [
              ['ordersTaka', CHART.orders, t('dash.orders')],
              ['profitTaka', CHART.profit, t('dash.profit')],
            ] as const
          ).map(([key, color, name]) => (
            <Line
              key={key}
              type="monotone"
              dataKey={key}
              name={name}
              stroke={color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: CHART.surface, fill: color }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}

function TrendTable({ points }: { points: OrdersTrendPoint[] }) {
  const { t, fmt } = useI18n()
  return (
    // Tables keep their columns on phones and scroll sideways (NFR-USE-02).
    <div className="max-h-[240px] overflow-auto rounded-xl border border-line">
      <table className="w-full min-w-[360px] text-left text-[13px]">
        <caption className="sr-only">{t('dash.ordersTableCaption')}</caption>
        <thead className="sticky top-0 bg-inset text-xs text-ink-2">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">{t('common.month')}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{t('dash.orders')}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{t('dash.profit')}</th>
          </tr>
        </thead>
        <tbody className="tabular divide-y divide-divider font-mono">
          {points.map((p) => (
            <tr key={p.month}>
              <th scope="row" className="px-3 py-1.5 font-sans font-medium">{fmt.monthShort(p.month)}</th>
              <td className="px-3 py-1.5 text-right">{fmt.money(p.orders)}</td>
              <td className="px-3 py-1.5 text-right">{fmt.money(p.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
