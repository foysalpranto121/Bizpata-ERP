/**
 * Permission names the screens check, named module.action (FR-PLT-02).
 *
 * The server is the real gate: it checks every route (NFR-SEC-01) and reloads permissions
 * on every request. Screens only hide what an officer cannot use. Names marked "SRS" are
 * spelled in the SRS; the others are this app's working names, to be matched against
 * docs/DEVELOPER_GUIDE.md and changed only here.
 */
export const PERM = {
  /** SRS FR-PLT-11: exports, bulk lists and printing customer lists. */
  export: 'reports.export',
  /** SRS FR-PLT-08: see whole phone numbers instead of 017*****678. */
  fullNumbers: 'masters.full_numbers',
  /** SRS FR-MST-06: see R&D sample source companies (owner). */
  viewSource: 'masters.view_source',
  /** SRS FR-MST-02: approve a new customer. */
  approveCustomer: 'masters.approve_customer',
  /** SRS FR-SAL-07: office confirms an order. */
  confirmSale: 'sales.confirm',
  /** SRS FR-MSG-02: edit message templates. */
  templates: 'messaging.templates',
  /** SRS FR-CRM-09: everyone's call recordings and the head's reports. */
  crmReports: 'crm.reports',

  editMasters: 'masters.edit',
  createSale: 'sales.create',
  approve: 'tasks.approve',
  /** NFR-SEC-02: officers never see supplier names, supplier codes or costs. */
  viewSuppliers: 'purchasing.view_suppliers',
  viewCosts: 'purchasing.view_costs',
  editPurchasing: 'purchasing.edit',
  editStock: 'stock.edit',
  manageShownStock: 'availability.manage',
  manageSowing: 'availability.sowing',
  dispatch: 'dispatch.edit',
  postVoucher: 'accounts.post',
  reconcile: 'accounts.reconcile',
  closeMonth: 'accounts.close_month',
  editCrm: 'crm.edit',
  assignLists: 'crm.lists',
  editTasks: 'tasks.edit',
  manageTargets: 'tasks.targets',
  editHr: 'hr.edit',
  approvePayroll: 'hr.approve',
  editSettings: 'platform.settings',
  manageStaff: 'platform.staff',
  switchModules: 'platform.modules',
  viewLogs: 'platform.logs',
  useAi: 'insights.ai',
  /** The floating AI agent: the MD's read-only review, diagram and chat (FR-INS-09). */
  useAgent: 'insights.agent',
} as const

export type Permission = (typeof PERM)[keyof typeof PERM]
