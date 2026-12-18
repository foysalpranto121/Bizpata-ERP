import {
  Archive,
  CalendarDays,
  IdCard,
  LayoutGrid,
  Package,
  Phone,
  ReceiptText,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import type { MessageKey } from '@/i18n/messages'

export interface NavPage {
  id: string
  path: string
  label: MessageKey
  /** Requirement IDs from the SRS that this screen delivers. */
  srs: string[]
  /**
   * Build order from SRS 3.0: steps 1–6 are the first build module (***),
   * 7 is returns and 8 is basic accounts. Unset means "a later module".
   */
  step?: number
  /** Shown only to officers holding one of these; unset = everyone who sees the section. */
  perms?: string[]
}

export interface NavSection {
  id: string
  label: MessageKey
  icon: LucideIcon
  /** Shown when the officer holds any permission in one of these modules (empty = everyone). */
  modules: string[]
  pages: NavPage[]
}

/**
 * Pages narrower than their section, matched to the permission their data needs, so a
 * menu never offers a screen the server would refuse. Officers see shown stock only
 * through the order screen; the control screen shows real stock (NFR-SEC-02).
 */
const PAGE_PERMS: Record<string, string[]> = {
  '/dashboard/approvals': ['tasks.view'],
  '/dashboard/suggestions': ['insights.view'],
  '/woo/import': ['sales.view'],
  '/woo/cod': ['dispatch.view'],
  '/sales/orders': ['sales.view'],
  '/sales/drafts': ['sales.view'],
  '/sales/bulk-print': ['sales.view'],
  '/sales/dispatch': ['dispatch.view'],
  '/sales/returns': ['sales.view'],
  '/lots/real-stock': ['stock.view'],
  '/lots/shown-stock': ['availability.manage', 'stock.view'],
  '/lots/lots': ['stock.view'],
  '/lots/products': ['masters.view'],
  '/lots/quality': ['purchasing.view'],
  '/lots/recall': ['purchasing.view'],
  '/purchase/import-board': ['purchasing.view'],
  '/purchase/costing': ['purchasing.view_costs'],
  '/crm/desk': ['crm.view'],
  '/crm/my-day': ['crm.view'],
  '/crm/customers': ['masters.view'],
  '/crm/leads': ['crm.view'],
  '/crm/lists': ['crm.view'],
  '/crm/campaigns': ['crm.view'],
  '/crm/reports': ['crm.reports'],
  '/hr/tasks': ['tasks.view'],
  '/hr/targets': ['tasks.view'],
  '/hr/attendance': ['hr.view'],
  '/hr/payroll': ['hr.view'],
  '/hr/claims': ['hr.view'],
  '/hr/assets': ['hr.view'],
  '/settings/general': ['platform.settings'],
  '/settings/staff': ['platform.staff'],
  '/settings/print': ['platform.settings'],
  '/settings/templates': ['messaging.templates', 'platform.settings'],
  '/settings/health': ['platform.modules'],
  '/settings/activity': ['platform.logs'],
}

const page = (section: string, id: string, label: MessageKey, srs: string[], step?: number): NavPage => ({
  id,
  path: `/${section}/${id}`,
  label,
  srs,
  step,
  perms: PAGE_PERMS[`/${section}/${id}`],
})

/** May this officer open the page? The server still checks every request (NFR-SEC-01). */
export function pageAllowed(page: NavPage, can: (permission: string) => boolean): boolean {
  return !page.perms || page.perms.some(can)
}

/** The section's pages this officer may open; an empty list hides the section. */
export function allowedPages(section: NavSection, can: (permission: string) => boolean, canModule: (module: string) => boolean): NavPage[] {
  if (section.modules.length > 0 && !section.modules.some(canModule)) return []
  return section.pages.filter((p) => pageAllowed(p, can))
}

/** Sidebar order follows the Figma design; Settings sits at the bottom of the sidebar. */
export const NAV: NavSection[] = [
  {
    id: 'dashboard',
    label: 'nav.dashboard',
    icon: LayoutGrid,
    modules: [],
    pages: [
      { id: 'overview', path: '/dashboard', label: 'nav.dashboard.overview', srs: ['FR-INS-01', 'FR-INS-08'] },
      page('dashboard', 'approvals', 'nav.dashboard.approvals', ['FR-TSK-06', 'FR-INS-08']),
      page('dashboard', 'suggestions', 'nav.dashboard.suggestions', ['FR-INS-02', 'FR-INS-03']),
    ],
  },
  {
    id: 'woo',
    label: 'nav.woo',
    icon: Store,
    modules: ['sales'],
    pages: [
      page('woo', 'import', 'nav.woo.import', ['FR-WEB-01', 'INT-11']),
      page('woo', 'cod', 'nav.woo.cod', ['FR-DSP-05', 'FR-ACC-05']),
    ],
  },
  {
    id: 'sales',
    label: 'nav.sales',
    icon: Truck,
    modules: ['sales', 'dispatch'],
    pages: [
      page('sales', 'orders', 'nav.sales.orders', ['FR-SAL-01', 'FR-SAL-04', 'FR-SAL-07', 'FR-SAL-09', 'FR-SAL-11', 'FR-ONE-02', 'FR-ONE-03'], 4),
      page('sales', 'drafts', 'nav.sales.drafts', ['FR-SAL-02', 'FR-SAL-03']),
      page('sales', 'bulk-print', 'nav.sales.bulkPrint', ['FR-SAL-10', 'FR-ONE-04', 'FR-ONE-05'], 5),
      page('sales', 'dispatch', 'nav.sales.dispatch', ['FR-DSP-01', 'FR-DSP-02', 'FR-DSP-03', 'FR-DSP-04', 'FR-DSP-05', 'FR-DSP-09', 'FR-ONE-06'], 6),
      page('sales', 'returns', 'nav.sales.returns', ['FR-DSP-06'], 7),
    ],
  },
  {
    id: 'packing',
    label: 'nav.packing',
    icon: Package,
    modules: ['stock'],
    pages: [
      page('packing', 'jobs', 'nav.packing.jobs', ['FR-STK-04', 'FR-STK-05', 'FR-STK-06', 'FR-STK-10'], 2),
      page('packing', 'repacking', 'nav.packing.repacking', ['FR-STK-03', 'FR-STK-10'], 2),
      page('packing', 'resticker', 'nav.packing.resticker', ['FR-STK-08']),
      page('packing', 'labels', 'nav.packing.labels', ['FR-STK-10'], 2),
    ],
  },
  {
    id: 'lots',
    label: 'nav.lots',
    icon: Archive,
    modules: ['stock', 'availability', 'masters', 'purchasing'],
    pages: [
      page('lots', 'real-stock', 'nav.lots.realStock', ['FR-STK-01', 'FR-STK-02', 'FR-STK-09'], 2),
      page('lots', 'shown-stock', 'nav.lots.shownStock', ['FR-AVL-01', 'FR-AVL-02', 'FR-AVL-03', 'FR-AVL-04', 'FR-STK-07', 'FR-ONE-01'], 3),
      page('lots', 'lots', 'nav.lots.lots', ['FR-PUR-02', 'FR-STK-06', 'FR-STK-10'], 2),
      page('lots', 'products', 'nav.lots.products', ['FR-MST-04'], 1),
      page('lots', 'quality', 'nav.lots.quality', ['FR-PUR-05', 'FR-PUR-06']),
      page('lots', 'recall', 'nav.lots.recall', ['FR-PUR-07']),
    ],
  },
  {
    id: 'purchase',
    label: 'nav.purchase',
    icon: ShoppingCart,
    modules: ['purchasing'],
    pages: [
      page('purchase', 'orders', 'nav.purchase.orders', ['FR-PUR-01'], 2),
      page('purchase', 'import-board', 'nav.purchase.importBoard', ['FR-PUR-08']),
      page('purchase', 'receipts', 'nav.purchase.receipts', ['FR-PUR-01', 'FR-PUR-03'], 2),
      page('purchase', 'costing', 'nav.purchase.costing', ['FR-PUR-03', 'FR-PUR-04']),
    ],
  },
  {
    id: 'accounts',
    label: 'nav.accounts',
    icon: ReceiptText,
    modules: ['accounts'],
    pages: [
      page('accounts', 'day-book', 'nav.accounts.dayBook', ['FR-ACC-05', 'FR-ACC-10']),
      page('accounts', 'cash-bank', 'nav.accounts.cashBank', ['FR-ACC-05', 'FR-ACC-07']),
      page('accounts', 'vouchers', 'nav.accounts.vouchers', ['FR-ACC-01', 'FR-ACC-02', 'FR-ACC-04'], 8),
      page('accounts', 'bank-reconciliation', 'nav.accounts.bankRec', ['FR-ONE-07'], 8),
      page('accounts', 'reports', 'nav.accounts.reports', ['FR-ACC-05', 'FR-ACC-09']),
      page('accounts', 'month-close', 'nav.accounts.monthClose', ['FR-ACC-06']),
    ],
  },
  {
    id: 'crm',
    label: 'nav.crm',
    icon: Phone,
    modules: ['crm', 'masters'],
    pages: [
      page('crm', 'desk', 'nav.crm.desk', ['FR-CRM-01', 'FR-CRM-02', 'FR-CRM-03', 'FR-CRM-10']),
      page('crm', 'my-day', 'nav.crm.myDay', ['FR-CRM-08']),
      page('crm', 'customers', 'nav.crm.customers', ['FR-MST-01', 'FR-MST-02', 'FR-PLT-08'], 1),
      page('crm', 'leads', 'nav.crm.leads', ['FR-CRM-04', 'FR-CRM-05']),
      page('crm', 'lists', 'nav.crm.lists', ['FR-CRM-06']),
      page('crm', 'campaigns', 'nav.crm.campaigns', ['FR-CRM-07']),
      page('crm', 'reports', 'nav.crm.reports', ['FR-CRM-09']),
    ],
  },
  {
    id: 'sowing',
    label: 'nav.sowing',
    icon: CalendarDays,
    modules: ['availability'],
    pages: [
      page('sowing', 'windows', 'nav.sowing.windows', ['FR-AVL-06', 'FR-AVL-07']),
      page('sowing', 'lookup', 'nav.sowing.lookup', ['FR-AVL-08', 'FR-WEB-02']),
    ],
  },
  {
    id: 'hr',
    label: 'nav.hr',
    icon: IdCard,
    modules: ['hr', 'tasks'],
    pages: [
      page('hr', 'tasks', 'nav.hr.tasks', ['FR-TSK-01', 'FR-TSK-02', 'FR-TSK-03', 'FR-TSK-07']),
      page('hr', 'targets', 'nav.hr.targets', ['FR-TSK-04', 'FR-TSK-05']),
      page('hr', 'attendance', 'nav.hr.attendance', ['FR-HR-01']),
      page('hr', 'payroll', 'nav.hr.payroll', ['FR-HR-02', 'FR-HR-03', 'FR-HR-04']),
      page('hr', 'claims', 'nav.hr.claims', ['FR-HR-05']),
      page('hr', 'assets', 'nav.hr.assets', ['FR-HR-06', 'FR-HR-07', 'FR-HR-08']),
    ],
  },
  {
    id: 'settings',
    label: 'nav.settings',
    icon: Settings,
    // Message templates belong to seniors who hold messaging.templates without platform rights (FR-MSG-02).
    modules: ['platform', 'messaging'],
    pages: [
      page('settings', 'general', 'nav.settings.general', ['FR-PLT-10']),
      page('settings', 'staff', 'nav.settings.staff', ['FR-PLT-01', 'FR-PLT-02', 'FR-PLT-03'], 1),
      page('settings', 'areas', 'nav.settings.areas', ['FR-MST-03', 'FR-MST-05'], 1),
      page('settings', 'print', 'nav.settings.print', ['FR-PLT-10', 'FR-SAL-10']),
      page('settings', 'templates', 'nav.settings.templates', ['FR-MSG-02']),
      page('settings', 'health', 'nav.settings.health', ['FR-PLT-09']),
      page('settings', 'activity', 'nav.settings.activity', ['FR-PLT-04', 'FR-PLT-05', 'FR-PLT-06', 'FR-PLT-13']),
    ],
  },
]

/** Quick-jump icons in the narrow rail, in the Figma order. */
export const RAIL_SECTIONS = ['dashboard', 'lots', 'packing', 'purchase', 'sales', 'accounts', 'hr']

export function findSection(id: string): NavSection | undefined {
  return NAV.find((section) => section.id === id)
}

/** The section and page for a URL, so the sidebar can open and highlight it. */
export function locate(pathname: string): { section: NavSection; page: NavPage } | undefined {
  // Longest matching path wins, so /dashboard/approvals is not taken for /dashboard.
  let best: { section: NavSection; page: NavPage } | undefined
  for (const section of NAV) {
    for (const p of section.pages) {
      const matches = pathname === p.path || pathname.startsWith(`${p.path}/`)
      if (matches && (!best || p.path.length > best.page.path.length)) best = { section, page: p }
    }
  }
  return best
}
