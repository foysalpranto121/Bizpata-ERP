import { useAuth } from '@/auth/context'
import { ApprovalsPanel } from './panels/ApprovalsPanel'
import { OperationsPanel } from './panels/OperationsPanel'
import { OrdersOverviewPanel } from './panels/OrdersOverviewPanel'
import { SalesAnalyticsPanel } from './panels/SalesAnalyticsPanel'
import { SalesCountsPanel } from './panels/SalesCountsPanel'
import { SalesOverviewPanel } from './panels/SalesOverviewPanel'
import { SeedLotsQcPanel } from './panels/SeedLotsQcPanel'
import { TopVarietiesPanel } from './panels/TopVarietiesPanel'
import { useDashboardDate } from './useDashboardDate'

/**
 * The owner's home dashboard (Figma "Main Dashboard Design"; FR-INS-01, FR-INS-08).
 * Each panel shows only to officers who hold a permission in its module, loads on its
 * own, and shows an error card instead of breaking the page.
 *
 * Layout: a narrow left column (Parts 01–03) beside a wider right area (Parts 04–07)
 * from 1280px; below that the parts stack in two columns, then one on phones. Part 08
 * (Seed Lots & QC) runs the full width underneath.
 */
export function DashboardPage() {
  const { canModule } = useAuth()
  const [date, , today] = useDashboardDate()
  const isToday = date === today

  const show = {
    salesOverview: canModule('sales') || canModule('stock'),
    salesCounts: canModule('sales'),
    approvals: canModule('tasks'),
    ordersTrend: canModule('sales'),
    channels: canModule('sales'),
    varieties: canModule('stock'),
    operations: canModule('dispatch') || canModule('accounts') || canModule('insights'),
    qc: canModule('stock') || canModule('purchasing'),
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
        {show.salesOverview && <SalesOverviewPanel date={date} isToday={isToday} />}
        <div className="grid items-start gap-4">
          {show.salesCounts && <SalesCountsPanel date={date} isToday={isToday} />}
          {show.approvals && <ApprovalsPanel />}
        </div>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        {show.ordersTrend && <OrdersOverviewPanel date={date} className="md:col-span-2" />}
        {show.channels && <SalesAnalyticsPanel date={date} isToday={isToday} />}
        {show.varieties && <TopVarietiesPanel date={date} />}
        {show.operations && <OperationsPanel date={date} className="md:col-span-2" />}
      </div>

      {show.qc && <SeedLotsQcPanel date={date} className="xl:col-span-2" />}
    </div>
  )
}
