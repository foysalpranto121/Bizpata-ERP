import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { LoginPage } from '@/auth/LoginPage'
import { RequireAuth } from '@/auth/RequireAuth'
import { PageGate } from './PageGate'
import { NotFoundPage, PlannedPage } from '@/features/module/PlannedPage'
import { AppShell } from '@/layout/AppShell'
import { NAV } from '@/layout/navigation'

/**
 * Built screens, each loaded only when first opened (keeps the first page light).
 * Every other menu page shows PlannedPage until its screen is added here.
 */
const BUILT: Record<string, RouteObject['lazy']> = {
  '/dashboard': async () => ({ Component: (await import('@/features/dashboard/DashboardPage')).DashboardPage }),
  '/dashboard/approvals': async () => ({ Component: (await import('@/features/dashboard/ApprovalsPage')).ApprovalsPage }),
  '/dashboard/suggestions': async () => ({ Component: (await import('@/features/dashboard/SuggestionsPage')).SuggestionsPage }),
  '/crm/customers': async () => ({ Component: (await import('@/features/masters/CustomersPage')).CustomersPage }),
  '/crm/desk': async () => ({ Component: (await import('@/features/crm/DeskPage')).DeskPage }),
  '/crm/my-day': async () => ({ Component: (await import('@/features/crm/MyDayPage')).MyDayPage }),
  '/crm/leads': async () => ({ Component: (await import('@/features/crm/LeadsPage')).LeadsPage }),
  '/crm/lists': async () => ({ Component: (await import('@/features/crm/ListsPage')).ListsPage }),
  '/crm/campaigns': async () => ({ Component: (await import('@/features/crm/CampaignsPage')).CampaignsPage }),
  '/crm/reports': async () => ({ Component: (await import('@/features/crm/ReportsPage')).ReportsPage }),
  '/sowing/windows': async () => ({ Component: (await import('@/features/sowing/SowingWindowsPage')).SowingWindowsPage }),
  '/sowing/lookup': async () => ({ Component: (await import('@/features/sowing/SowingLookupPage')).SowingLookupPage }),
  '/hr/tasks': async () => ({ Component: (await import('@/features/hr/TasksPage')).TasksPage }),
  '/hr/targets': async () => ({ Component: (await import('@/features/hr/TargetsPage')).TargetsPage }),
  '/hr/attendance': async () => ({ Component: (await import('@/features/hr/AttendancePage')).AttendancePage }),
  '/hr/payroll': async () => ({ Component: (await import('@/features/hr/PayrollPage')).PayrollPage }),
  '/hr/claims': async () => ({ Component: (await import('@/features/hr/ClaimsPage')).ClaimsPage }),
  '/hr/assets': async () => ({ Component: (await import('@/features/hr/AssetsPage')).AssetsPage }),
  '/lots/products': async () => ({ Component: (await import('@/features/masters/ProductsPage')).ProductsPage }),
  '/settings/areas': async () => ({ Component: (await import('@/features/masters/AreasPage')).AreasPage }),
  '/settings/staff': async () => ({ Component: (await import('@/features/platform/StaffPage')).StaffPage }),
  '/settings/general': async () => ({ Component: (await import('@/features/settings/GeneralPage')).GeneralPage }),
  '/settings/print': async () => ({ Component: (await import('@/features/settings/PrintPage')).PrintPage }),
  '/settings/templates': async () => ({ Component: (await import('@/features/settings/TemplatesPage')).TemplatesPage }),
  '/settings/health': async () => ({ Component: (await import('@/features/settings/HealthPage')).HealthPage }),
  '/settings/activity': async () => ({ Component: (await import('@/features/settings/ActivityPage')).ActivityPage }),
  '/lots/real-stock': async () => ({ Component: (await import('@/features/stock/RealStockPage')).RealStockPage }),
  '/lots/lots': async () => ({ Component: (await import('@/features/stock/LotsPage')).LotsPage }),
  '/lots/shown-stock': async () => ({ Component: (await import('@/features/stock/ShownStockPage')).ShownStockPage }),
  '/lots/quality': async () => ({ Component: (await import('@/features/stock/QualityPage')).QualityPage }),
  '/lots/recall': async () => ({ Component: (await import('@/features/stock/RecallPage')).RecallPage }),
  '/packing/jobs': async () => ({ Component: (await import('@/features/stock/PackingJobsPage')).PackingJobsPage }),
  '/packing/repacking': async () => ({ Component: (await import('@/features/stock/RepackPage')).RepackPage }),
  '/packing/resticker': async () => ({ Component: (await import('@/features/stock/RestickerPage')).RestickerPage }),
  '/packing/labels': async () => ({ Component: (await import('@/features/stock/LabelsPage')).LabelsPage }),
  '/woo/import': async () => ({ Component: (await import('@/features/sales/WebImportPage')).WebImportPage }),
  '/woo/cod': async () => ({ Component: (await import('@/features/sales/CodPage')).CodPage }),
  '/sales/orders': async () => ({ Component: (await import('@/features/sales/OrdersPage')).OrdersPage }),
  '/sales/drafts': async () => ({ Component: (await import('@/features/sales/DraftsPage')).DraftsPage }),
  '/sales/bulk-print': async () => ({ Component: (await import('@/features/sales/BulkPrintPage')).BulkPrintPage }),
  '/sales/dispatch': async () => ({ Component: (await import('@/features/sales/DispatchPage')).DispatchPage }),
  '/sales/returns': async () => ({ Component: (await import('@/features/sales/ReturnsPage')).ReturnsPage }),
  '/accounts/day-book': async () => ({ Component: (await import('@/features/accounts/DayBookPage')).DayBookPage }),
  '/accounts/cash-bank': async () => ({ Component: (await import('@/features/accounts/CashBankPage')).CashBankPage }),
  '/accounts/reports': async () => ({ Component: (await import('@/features/accounts/ReportsPage')).ReportsPage }),
  '/accounts/month-close': async () => ({ Component: (await import('@/features/accounts/MonthClosePage')).MonthClosePage }),
  '/accounts/vouchers': async () => ({ Component: (await import('@/features/accounts/VouchersPage')).VouchersPage }),
  '/accounts/bank-reconciliation': async () => ({ Component: (await import('@/features/accounts/BankReconciliationPage')).BankReconciliationPage }),
  '/purchase/orders': async () => ({ Component: (await import('@/features/purchasing/PurchaseOrdersPage')).PurchaseOrdersPage }),
  '/purchase/import-board': async () => ({ Component: (await import('@/features/purchasing/ImportBoardPage')).ImportBoardPage }),
  '/purchase/costing': async () => ({ Component: (await import('@/features/purchasing/CostingPage')).CostingPage }),
  '/purchase/receipts': async () => ({ Component: (await import('@/features/purchasing/ReceiptsPage')).ReceiptsPage }),
}

const menuRoutes: RouteObject[] = NAV.flatMap((section) =>
  section.pages.map((page) => {
    const path = page.path.slice(1)
    const lazy = BUILT[page.path]
    const screen: RouteObject = lazy ? { index: true, lazy } : { index: true, element: <PlannedPage /> }
    return { path, element: <PageGate section={section} page={page} />, children: [screen] }
  }),
)

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      ...menuRoutes,
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
