import { useQuery } from '@tanstack/react-query'
import { Archive, Banknote, ClipboardCheck } from 'lucide-react'
import { dashboardApi } from '@/api/endpoints'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import type { IsoDate } from '@/i18n/format'
import { seasonLabel } from '../labels'
import { KpiTile, Trend } from '../parts'

/** Part 01: today's revenue, season orders, and real against shown stock. */
export function SalesOverviewPanel({ date, isToday }: { date: IsoDate; isToday: boolean }) {
  const { t, fmt } = useI18n()
  const query = useQuery({
    queryKey: ['dashboard', 'salesOverview', date],
    queryFn: () => dashboardApi.salesOverview(date),
  })

  return (
    <Panel part="01" title={t('dash.salesOverview')}>
      <QueryState
        query={query}
        skeleton={
          <div className="flex flex-col gap-3">
            <Skeleton className="h-[118px]" />
            <Skeleton className="h-[118px]" />
            <Skeleton className="h-[118px]" />
          </div>
        }
      >
        {(d) => (
          <div className="flex flex-col gap-3">
            <KpiTile
              tone="warm"
              icon={Banknote}
              value={fmt.money(d.revenueToday)}
              label={isToday ? t('dash.revenueToday') : t('dash.revenueOnDay', { date: fmt.date(date) })}
              footer={<Trend pct={d.revenueChangePct} label={t('common.fromLastDay')} />}
              to="/accounts/day-book"
              linkLabel={t('nav.accounts.dayBook')}
            />
            <KpiTile
              tone="lilac"
              icon={ClipboardCheck}
              value={fmt.number(d.ordersSeason)}
              label={t('dash.ordersSeason', { season: t(seasonLabel(d.season)) })}
              footer={<Trend pct={d.ordersChangePct} label={t('common.fromLastDay')} />}
              to="/sales/orders"
              linkLabel={t('nav.sales.orders')}
            />
            <KpiTile
              tone="teal"
              icon={Archive}
              value={fmt.kg(d.realStockKg ?? d.shownStockKg)}
              label={d.realStockKg ? t('dash.stockLine', { shown: fmt.kg(d.shownStockKg) }) : t('dash.shownOnly')}
              footer={
                <>
                  <span className="font-semibold text-primary">{t('dash.fifoRetest', { count: d.retestDue })}</span>
                  <span className="text-ink-2">{t('dash.stoppedHold', { count: d.stoppedLots })}</span>
                </>
              }
              to={d.realStockKg ? '/lots/real-stock' : '/sales/orders'}
              linkLabel={d.realStockKg ? t('nav.lots.realStock') : t('nav.sales.orders')}
            />
          </div>
        )}
      </QueryState>
    </Panel>
  )
}
