/**
 * Every backend route the web app calls, in one place, grouped by module.
 *
 * The authoritative route list is docs/DEVELOPER_GUIDE.md in bizpata/bizpata-erp (SRS R6).
 * Auth follows SRS 6.1 exactly. The other routes are this app's working names: check each
 * against the developer guide and change only this file. Any GET list also answers CSV with
 * ?format=csv (see downloadCsv in client.ts).
 */
import { apiRequest } from './client'
import type * as T from './types'
import type { IsoDate } from '@/i18n/format'

type Q = T.ListQuery
const get = <R>(path: string, query?: Q) => apiRequest<R>(path, { query })
const post = <R = void>(path: string, body?: unknown) => apiRequest<R>(path, { method: 'POST', body: body ?? {} })
const put = <R = void>(path: string, body: unknown) => apiRequest<R>(path, { method: 'PUT', body })
const id = (value: string) => encodeURIComponent(value)

/** List routes, kept as paths so CSV export can call the same route. */
export const LIST = {
  customers: '/api/masters/customers',
  items: '/api/masters/items',
  varieties: '/api/masters/varieties',
  lots: '/api/stock/lots',
  bags: '/api/stock/bags',
  batches: '/api/stock/batches',
  realStock: '/api/stock/real',
  bulkStock: '/api/stock/bulk',
  adjustments: '/api/stock/adjustments',
  packingJobs: '/api/stock/packing-jobs',
  repackJobs: '/api/stock/repack-jobs',
  restickerJobs: '/api/stock/resticker-jobs',
  qualityTests: '/api/purchasing/quality-tests',
  recall: '/api/purchasing/recall',
  orders: '/api/sales/orders',
  printable: '/api/sales/printable',
  parcels: '/api/dispatch/parcels',
  returns: '/api/sales/returns',
  webOrders: '/api/web/orders',
  codParcels: '/api/dispatch/cod/parcels',
  codSettlements: '/api/dispatch/cod/settlements',
  purchaseOrders: '/api/purchasing/orders',
  shipments: '/api/purchasing/shipments',
  receipts: '/api/purchasing/receipts',
  bills: '/api/purchasing/bills',
  costings: '/api/purchasing/costings',
  dayBook: '/api/accounts/day-book',
  vouchers: '/api/accounts/vouchers',
  leads: '/api/crm/leads',
  calls: '/api/crm/calls',
  sowingWindows: '/api/availability/sowing-windows',
  tasks: '/api/tasks',
  claims: '/api/hr/claims',
  loans: '/api/hr/loans',
  assets: '/api/hr/assets',
  staff: '/api/platform/staff',
  activity: '/api/platform/activity',
  changes: '/api/platform/changes',
  approvals: '/api/tasks/approvals',
} as const

// ---------------------------------------------------------------- auth (SRS 6.1)

export const authApi = {
  login: (login: string, password: string) =>
    apiRequest<T.LoginResponse>('/api/auth/login', { method: 'POST', body: { login, password } }),
  me: () => apiRequest<T.Session>('/api/auth/me'),
}

// ---------------------------------------------------------------- dashboard (FR-INS-01)

const day = (date: IsoDate) => ({ date })

export const dashboardApi = {
  status: (date: IsoDate) => get<T.DashboardStatus>('/api/insights/dashboard/status', day(date)),
  salesOverview: (date: IsoDate) => get<T.SalesOverview>('/api/insights/dashboard/sales-overview', day(date)),
  salesCounts: (date: IsoDate) => get<T.SalesCounts>('/api/insights/dashboard/sales-counts', day(date)),
  ordersTrend: (date: IsoDate) => get<T.OrdersTrendPoint[]>('/api/insights/dashboard/orders-trend', day(date)),
  salesByChannel: (date: IsoDate, range: 'today' | 'week') =>
    get<T.SalesByChannel>('/api/insights/dashboard/sales-by-channel', { date, range }),
  topVarieties: (date: IsoDate) => get<T.TopVariety[]>('/api/insights/dashboard/top-varieties', day(date)),
  operations: (date: IsoDate) => get<T.OperationsSummary>('/api/insights/dashboard/operations', day(date)),
}

/** One list for credit, new customers, samples, no-advance orders and claims (FR-TSK-06). */
export const approvalsApi = {
  pending: () => get<T.Approval[]>(LIST.approvals, { status: 'pending' }),
  list: (query: Q) => get<T.Page<T.Approval>>(LIST.approvals, { ...query, paged: true }),
  decide: (approvalId: string, decision: T.ApprovalDecision, note?: string) =>
    post(`${LIST.approvals}/${id(approvalId)}/${decision}`, { note }),
}

/** Read-only questions (FR-INS-05). Answers 503 AI_OFF when the AI computer is off (FR-INS-06). */
export const askApi = {
  ask: (question: { topic?: T.AskTopic; text?: string }) => post<T.AskAnswer>('/api/insights/ask', question),
}

/**
 * The MD's floating agent (FR-INS-05, 06, 09). Review works from records alone; ask needs the
 * AI computer (503 AI_OFF without it). Every question is kept in the activity log. listen
 * sends recorded speech to the office AI computer's speech-to-text, never to a cloud service.
 */
export const agentApi = {
  review: () => get<T.AgentReview>('/api/insights/agent/review'),
  ask: (question: T.AgentQuestion) => post<T.AgentReply>('/api/insights/agent/ask', question),
  listen: (speech: Blob) => apiRequest<T.AgentHeard>('/api/insights/agent/listen', { method: 'POST', body: speech }),
}

/** Suggestions corner and the AI assistant's set actions (FR-INS-02, 03). */
export const insightsApi = {
  suggestions: () => get<T.Suggestion[]>('/api/insights/suggestions'),
  aiChanges: () => get<T.AiChange[]>('/api/insights/ai/changes'),
  preview: (request: string) => post<T.AiChange>('/api/insights/ai/preview', { request }),
  apply: (changeId: string) => post<T.AiChange>(`/api/insights/ai/changes/${id(changeId)}/apply`),
  undo: (changeId: string) => post<T.AiChange>(`/api/insights/ai/changes/${id(changeId)}/undo`),
}

// ---------------------------------------------------------------- seed lots & QC (FR-PUR-05 to 07)

/** The dashboard's Seed Lots & QC panel. Served by the FastAPI backend when VITE_LIVE_MODULES has lots-qc. */
export const qcApi = {
  overview: (asOf?: IsoDate) => get<T.QcOverview>('/api/qc/overview', asOf ? { date: asOf } : undefined),
}

// ---------------------------------------------------------------- masters (FR-MST-01 to 05)

export const mastersApi = {
  customers: (query: Q) => get<T.Page<T.Customer>>(LIST.customers, query),
  customer: (customerId: string) => get<T.Customer>(`${LIST.customers}/${id(customerId)}`),
  searchCustomers: (text: string) => get<T.Customer[]>(`${LIST.customers}/search`, { q: text }),
  addCustomer: (input: T.CustomerInput) => post<T.Customer>(LIST.customers, input),
  updateCustomer: (customerId: string, input: Partial<T.CustomerInput> & { reason: string }) =>
    put<T.Customer>(`${LIST.customers}/${id(customerId)}`, input),
  approveCustomer: (customerId: string) => post<T.Customer>(`${LIST.customers}/${id(customerId)}/approve`),

  areas: () => get<T.Area[]>('/api/masters/areas'),
  addArea: (input: { level: T.AreaLevel; name: string; nameBn: string; parentId: string | null }) => post<T.Area>('/api/masters/areas', input),
  assignTerritory: (areaId: string, officerId: string | null) => post<T.Area>(`/api/masters/areas/${id(areaId)}/officer`, { officerId }),
  locations: () => get<T.WarehouseLocation[]>('/api/masters/locations'),
  addLocation: (input: { code: string; name: string; kind: T.WarehouseLocation['kind'] }) => post<T.WarehouseLocation>('/api/masters/locations', input),

  crops: () => get<T.Crop[]>('/api/masters/crops'),
  addCrop: (input: { name: string; nameBn: string }) => post<T.Crop>('/api/masters/crops', input),
  varieties: (query: Q) => get<T.Page<T.Variety>>(LIST.varieties, query),
  addVariety: (input: { cropId: string; name: string; code: string; supplierId: string }) => post<T.Variety>(LIST.varieties, input),
  sellingNames: () => get<T.SellingName[]>('/api/masters/selling-names'),
  addSellingName: (input: { cropId: string; name: string }) => post<T.SellingName>('/api/masters/selling-names', input),
  items: (query: Q) => get<T.Page<T.Item>>(LIST.items, query),
  addItem: (input: T.ItemInput) => post<T.Item>(LIST.items, input),
  updatePrices: (itemId: string, input: { tp: string; retail: string; mrp: string; reason: string }) =>
    put<T.Item>(`${LIST.items}/${id(itemId)}/prices`, input),
  suppliers: () => get<T.Named[]>('/api/masters/suppliers'),
}

// ---------------------------------------------------------------- stock and packing (FR-STK, FR-PUR-02)

export const stockApi = {
  lots: (query: Q) => get<T.Page<T.Lot>>(LIST.lots, query),
  lot: (lotId: string) => get<T.LotDetail>(`${LIST.lots}/${id(lotId)}`),
  setLotStatus: (lotId: string, status: T.LotSaleStatus, note: string) => post<T.Lot>(`${LIST.lots}/${id(lotId)}/status`, { status, note }),
  bags: (query: Q) => get<T.Page<T.Bag>>(LIST.bags, query),
  batches: (query: Q) => get<T.Page<T.PackBatch>>(LIST.batches, query),
  addAlias: (batchId: string, sellingNameId: string) => post<T.PackBatch>(`${LIST.batches}/${id(batchId)}/aliases`, { sellingNameId }),
  removeAlias: (batchId: string, sellingNameId: string, reason: string) =>
    post<T.PackBatch>(`${LIST.batches}/${id(batchId)}/aliases/${id(sellingNameId)}/remove`, { reason }),
  realStock: (query: Q) => get<T.Page<T.RealStockRow, { packets: number; bulkKg: string; items: number }>>(LIST.realStock, query),
  bulkStock: (query: Q) => get<T.Page<T.BulkStockRow>>(LIST.bulkStock, query),
  adjustments: (query: Q) => get<T.Page<T.StockAdjustment>>(LIST.adjustments, query),
  adjust: (input: T.AdjustmentInput) => post<T.StockAdjustment>(LIST.adjustments, input),

  packingJobs: (query: Q) => get<T.Page<T.PackingJob>>(LIST.packingJobs, query),
  packingJob: (jobId: string) => get<T.PackingJob>(`${LIST.packingJobs}/${id(jobId)}`),
  startPacking: (input: T.PackingJobInput) => post<T.PackingJob>(LIST.packingJobs, input),
  addPackingEntry: (jobId: string, input: T.PackingEntryInput) => post<T.PackingJob>(`${LIST.packingJobs}/${id(jobId)}/entries`, input),
  finishPacking: (jobId: string, made: number) => post<T.PackingJob>(`${LIST.packingJobs}/${id(jobId)}/finish`, { made }),

  repackJobs: (query: Q) => get<T.Page<T.RepackJob>>(LIST.repackJobs, query),
  repack: (input: T.RepackInput) => post<T.RepackJob>(LIST.repackJobs, input),
  restickerJobs: (query: Q) => get<T.Page<T.RestickerJob>>(LIST.restickerJobs, query),
  resticker: (input: T.RestickerInput) => post<T.RestickerJob>(LIST.restickerJobs, input),
}

// ---------------------------------------------------------------- shown stock and sowing (FR-AVL)

export const availabilityApi = {
  audiences: (type: T.AudienceType) => get<T.Named[]>('/api/availability/audiences', { type }),
  shownStock: (type: T.AudienceType, audienceId: string) => get<T.ShownStockView>('/api/availability/shown-stock', { type, audienceId }),
  setRule: (input: T.ViewRuleInput) => post('/api/availability/rules', input),
  resetRow: (type: T.AudienceType, audienceId: string, itemId: string) =>
    post('/api/availability/rules/reset', { audienceType: type, audienceId, itemId }),
  resetAll: (type: T.AudienceType, audienceId: string) => post('/api/availability/rules/reset', { audienceType: type, audienceId }),

  sowingWindows: (query: Q) => get<T.Page<T.SowingWindow>>(LIST.sowingWindows, query),
  saveWindow: (input: T.SowingWindowInput & { id?: string }) => post<T.SowingWindow>(LIST.sowingWindows, input),
  overrideWindow: (windowId: string, override: T.SowingWindow['override'], reason: string) =>
    post<T.SowingWindow>(`${LIST.sowingWindows}/${id(windowId)}/override`, { override, reason }),
  uploadWindows: (csv: string) => post<{ added: number; updated: number; rejected: Array<{ row: number; reason: string }> }>(`${LIST.sowingWindows}/upload`, { csv }),
  suitability: (query: { districtId: string; date: IsoDate; range: string }) => get<T.SuitabilityRow[]>('/api/availability/suitability', query),
}

// ---------------------------------------------------------------- sales, print, dispatch, returns (FR-SAL, FR-DSP, FR-ONE)

export const salesApi = {
  orders: (query: Q) => get<T.Page<T.Order, { total: string; count: number }>>(LIST.orders, query),
  order: (orderId: string) => get<T.Order>(`${LIST.orders}/${id(orderId)}`),
  catalog: (customerId: string, q: string) => get<T.CatalogItem[]>('/api/sales/catalog', { customerId, q }),
  saveDraft: (input: T.OrderInput & { id?: string }) => post<T.Order>(`${LIST.orders}/drafts`, input),
  confirm: (orderId: string) => post<T.ConfirmResult>(`${LIST.orders}/${id(orderId)}/confirm`),
  requestApproval: (orderId: string, kind: 'no_advance' | 'dealer_credit', note: string) =>
    post<T.Order>(`${LIST.orders}/${id(orderId)}/request-approval`, { kind, note }),
  cancel: (orderId: string, reason: string) => post<T.Order>(`${LIST.orders}/${id(orderId)}/cancel`, { reason }),
  flagStockEmpty: (orderId: string) => post<T.Order>(`${LIST.orders}/${id(orderId)}/stock-empty`),
  /** A stock-empty draft goes to the lead section as an urgent follow-up (FR-SAL-03). */
  followUp: (orderId: string, ownerId: string, note: string) => post<T.Lead>(`${LIST.orders}/${id(orderId)}/follow-up`, { ownerId, note }),

  printable: (query: Q) => get<T.Page<T.PrintableInvoice>>(LIST.printable, query),
  print: (orderIds: string[], ticks: Record<string, T.PrintTicks>) =>
    post<{ printed: number; invoices: T.PrintableInvoice[] }>('/api/sales/print-batches', { orderIds, ticks }),

  returns: (query: Q) => get<T.Page<T.ReturnDoc, { count: number; packets: number; rework: number; total: string }>>(LIST.returns, query),
  addReturn: (input: T.ReturnInput) => post<T.ReturnDoc>(LIST.returns, input),
}

export const dispatchApi = {
  parcels: (query: Q) => get<T.Page<T.Parcel, Record<string, number>>>(LIST.parcels, query),
  bookPathao: (parcelIds: string[]) => post<T.BookingResult>(`${LIST.parcels}/book-pathao`, { parcelIds }),
  markSundarban: (parcelIds: string[], consignmentNos: Record<string, string>) =>
    post(`${LIST.parcels}/mark-sundarban`, { parcelIds, consignmentNos }),
  advance: (parcelIds: string[], stage: 'packed' | 'sent') => post<{ moved: number }>(`${LIST.parcels}/stage`, { parcelIds, stage }),
  hold: (parcelId: string, reason: string) => post<T.Parcel>(`${LIST.parcels}/${id(parcelId)}/hold`, { reason }),
  release: (parcelId: string, reason: string) => post<T.Parcel>(`${LIST.parcels}/${id(parcelId)}/release`, { reason }),
  cancel: (parcelId: string, reason: string) => post<T.Parcel>(`${LIST.parcels}/${id(parcelId)}/cancel`, { reason }),
  rebook: (parcelId: string) => post<T.Parcel>(`${LIST.parcels}/${id(parcelId)}/rebook`),
  fix: (parcelId: string, input: T.ParcelFix) => post<T.Parcel>(`${LIST.parcels}/${id(parcelId)}/fix`, input),
  refreshStatuses: () => post<{ updated: number }>(`${LIST.parcels}/refresh-statuses`),

  codSummary: () => get<T.CodCourierSummary[]>('/api/dispatch/cod/summary'),
  codParcels: (query: Q) => get<T.Page<T.CodParcel>>(LIST.codParcels, query),
  codSettlements: (query: Q) => get<T.Page<T.CodSettlement>>(LIST.codSettlements, query),
  settle: (courier: string, parcelIds: string[], bankCode: string) =>
    post<T.CodSettlement>(LIST.codSettlements, { courier, parcelIds, bankCode }),
}

export const webApi = {
  orders: (query: Q) => get<T.Page<T.WebOrder>>(LIST.webOrders, query),
  fetchNew: () => post<{ fetched: number }>(`${LIST.webOrders}/fetch`),
  importOrders: (ids: string[]) =>
    post<{ imported: number; duplicates: number; customersCreated: number }>(`${LIST.webOrders}/import`, { ids }),
}

// ---------------------------------------------------------------- purchasing and quality (FR-PUR)

export const purchasingApi = {
  orders: (query: Q) => get<T.Page<T.PurchaseOrder>>(LIST.purchaseOrders, query),
  addOrder: (input: T.PurchaseOrderInput) => post<T.PurchaseOrder>(LIST.purchaseOrders, input),
  shipments: (query: Q) => get<T.Page<T.Shipment>>(LIST.shipments, query),
  addShipment: (input: T.ShipmentInput) => post<T.Shipment>(LIST.shipments, input),
  moveShipment: (shipmentId: string, stage: T.ShipmentStage) => post<T.Shipment>(`${LIST.shipments}/${id(shipmentId)}/stage`, { stage }),
  receipts: (query: Q) => get<T.Page<T.GoodsReceipt>>(LIST.receipts, query),
  receive: (input: T.GoodsReceiptInput) => post<T.GoodsReceipt>(LIST.receipts, input),
  bills: (query: Q) => get<T.Page<T.Bill>>(LIST.bills, query),
  addBill: (input: T.BillInput) => post<T.Bill>(LIST.bills, input),
  costings: (query: Q) => get<T.Page<T.CostingRun>>(LIST.costings, query),
  costingQueue: (query: Q) => get<T.Page<T.CostingQueueRow>>('/api/purchasing/costing-queue', query),
  runCosting: (shipmentId: string, method: 'weight' | 'value') => post<T.CostingRun>(LIST.costings, { shipmentId, method }),

  qualityTests: (query: Q) => get<T.Page<T.QualityTest>>(LIST.qualityTests, query),
  addTest: (input: T.QualityTestInput) => post<T.QualityTest>(LIST.qualityTests, input),
  recall: (query: Q) => get<T.Page<T.RecallRow, T.RecallSummary>>(LIST.recall, query),
}

// ---------------------------------------------------------------- accounts (FR-ACC, FR-ONE-07)

export const accountsApi = {
  accounts: () => get<T.Account[]>('/api/accounts/chart'),
  dayBook: (query: Q) => get<T.Page<T.DayBookEntry, { debit: string; credit: string }>>(LIST.dayBook, query),
  books: () => get<T.BookBalance[]>('/api/accounts/books'),
  cashBook: (code: string, query: Q) => get<T.CashBook>(`/api/accounts/books/${id(code)}`, query),
  addExpense: (input: T.ExpenseInput) => post('/api/accounts/expenses', input),
  transfer: (input: T.TransferInput) => post('/api/accounts/transfers', input),
  vouchers: (query: Q) => get<T.Page<T.Voucher>>(LIST.vouchers, query),
  postVoucher: (input: T.VoucherInput) => post<T.Voucher>(LIST.vouchers, input),
  reverseVoucher: (voucherId: string, reason: string) => post<T.Voucher>(`${LIST.vouchers}/${id(voucherId)}/reverse`, { reason }),
  reconciliation: (code: string) => get<T.BankReconciliation>(`/api/accounts/reconciliation/${id(code)}`),
  uploadStatement: (code: string, fileName: string, content: string) =>
    post<T.BankReconciliation>(`/api/accounts/reconciliation/${id(code)}/statements`, { fileName, content }),
  reconcile: (code: string, pairs: Array<{ statementLineId: string; bookLineId: string }>) =>
    post<T.BankReconciliation>(`/api/accounts/reconciliation/${id(code)}/match`, { pairs }),
  unmatch: (code: string, statementLineId: string) =>
    post<T.BankReconciliation>(`/api/accounts/reconciliation/${id(code)}/unmatch`, { statementLineId }),
  report: (key: T.ReportKey, query: Q) => get<T.Report>(`/api/accounts/reports/${key}`, query),
  monthClose: () => get<T.MonthCloseState>('/api/accounts/month-close'),
  closeThrough: (through: IsoDate, reason: string) => post<T.MonthCloseState>('/api/accounts/month-close', { through, reason }),
  reopen: (through: IsoDate | null, reason: string) => post<T.MonthCloseState>('/api/accounts/month-close/reopen', { through, reason }),
}

// ---------------------------------------------------------------- CRM and calls (FR-CRM)

export const crmApi = {
  screen: (customerId: string) => get<T.CustomerScreen>(`/api/crm/customers/${id(customerId)}/screen`),
  lookupPhone: (phone: string) => get<{ customer: T.Named | null; lead: T.Named | null }>('/api/crm/lookup', { phone }),
  wrapUp: (input: T.WrapUpInput) => post<T.Call>('/api/crm/calls', input),
  calls: (query: Q) => get<T.Page<T.Call>>(LIST.calls, query),
  myDay: () => get<T.MyDayItem[]>('/api/crm/my-day'),
  markMyDay: (itemId: string, status: T.MyDayItem['status']) => post(`/api/crm/my-day/${id(itemId)}`, { status }),
  leads: (query: Q) => get<T.Page<T.Lead, Record<string, number>>>(LIST.leads, query),
  lead: (leadId: string) => get<T.Lead>(`${LIST.leads}/${id(leadId)}`),
  addLead: (input: T.LeadInput) => post<T.Lead>(LIST.leads, input),
  moveLead: (leadId: string, stage: T.LeadStage, input: { lostReason?: string; nextOn?: IsoDate }) =>
    post<T.Lead>(`${LIST.leads}/${id(leadId)}/stage`, { stage, ...input }),
  lists: () => get<T.CallingList[]>('/api/crm/lists'),
  previewList: (input: T.CallingListInput) => post<{ count: number; sample: string[] }>('/api/crm/lists/preview', input),
  addList: (input: T.CallingListInput) => post<T.CallingList>('/api/crm/lists', input),
  campaigns: () => get<T.Campaign[]>('/api/crm/campaigns'),
  addCampaign: (input: T.CampaignInput) => post<T.Campaign>('/api/crm/campaigns', input),
  report: (date: IsoDate) => get<T.CallReport>('/api/crm/reports', { date }),
}

// ---------------------------------------------------------------- tasks, targets, HR (FR-TSK, FR-HR)

export const tasksApi = {
  tasks: (query: Q) => get<T.Page<T.Task>>(LIST.tasks, query),
  task: (taskId: string) => get<T.Task>(`${LIST.tasks}/${id(taskId)}`),
  addTask: (input: T.TaskInput) => post<T.Task>(LIST.tasks, input),
  move: (taskId: string, status: T.TaskStatus, note?: string) => post<T.Task>(`${LIST.tasks}/${id(taskId)}/status`, { status, note }),
  toggleSubtask: (taskId: string, subtaskId: string) => post<T.Task>(`${LIST.tasks}/${id(taskId)}/subtasks/${id(subtaskId)}`),
  addNote: (taskId: string, text: string) => post<T.Task>(`${LIST.tasks}/${id(taskId)}/notes`, { text }),
  targets: (query: Q) => get<T.Target[]>('/api/tasks/targets', query),
  addTarget: (input: T.TargetInput) => post<T.Target>('/api/tasks/targets', input),
  changeTarget: (targetId: string, input: { target?: string; hidden?: boolean; removed?: boolean; reason: string }) =>
    post<T.Target>(`/api/tasks/targets/${id(targetId)}`, input),
  staffOptions: () => get<T.StaffOption[]>('/api/platform/staff/options'),
}

export const hrApi = {
  attendance: (month: string) => get<T.AttendanceMonth>('/api/hr/attendance', { month }),
  importAttendance: (month: string, fileName: string, content: string) =>
    post<T.AttendanceImportResult>('/api/hr/attendance/import', { month, fileName, content }),
  typeAttendance: (input: { staffId: string; date: IsoDate; status: T.AttendanceStatus; in?: string; out?: string; reason: string }) =>
    post('/api/hr/attendance/day', input),
  payRecords: () => get<T.PayRecord[]>('/api/hr/pay-records'),
  salarySheet: (month: string) => get<T.SalarySheet>('/api/hr/salary-sheets', { month }),
  approveSheet: (month: string) => post<T.SalarySheet>('/api/hr/salary-sheets/approve', { month }),
  claims: (query: Q) => get<T.Page<T.Claim>>(LIST.claims, query),
  addClaim: (input: T.ClaimInput) => post<T.Claim>(LIST.claims, input),
  /** A decline needs a note: the person sees why. */
  decideClaim: (claimId: string, decision: 'approve' | 'decline' | 'pay', note?: string) => post<T.Claim>(`${LIST.claims}/${id(claimId)}/${decision}`, note ? { note } : undefined),
  loans: (query: Q) => get<T.Page<T.Loan>>(LIST.loans, query),
  addLoan: (input: T.LoanInput) => post<T.Loan>(LIST.loans, input),
  assets: (query: Q) => get<T.Page<T.Asset>>(LIST.assets, query),
  asset: (assetId: string) => get<T.Asset>(`${LIST.assets}/${id(assetId)}`),
  addAsset: (input: T.AssetInput) => post<T.Asset>(LIST.assets, input),
  moveAsset: (assetId: string, input: { holderId: string | null; reason: string }) => post<T.Asset>(`${LIST.assets}/${id(assetId)}/move`, input),
  disposeAsset: (assetId: string, input: { kind: 'sold' | 'scrapped'; price: string; reason: string }) => post<T.Asset>(`${LIST.assets}/${id(assetId)}/dispose`, input),
  /** content: the file as base64. */
  attachAssetFile: (assetId: string, file: { name: string; type: string; content: string }) => post<T.Asset>(`${LIST.assets}/${id(assetId)}/files`, file),
  warrantyQuestion: (question: string) => post<{ answer: string; asset: string | null; assetId: string | null }>(`${LIST.assets}/warranty`, { question }),
  consumables: () => get<T.Consumable[]>('/api/hr/consumables'),
  issueConsumable: (consumableId: string, qty: number, toStaffId: string) =>
    post<T.Consumable>(`/api/hr/consumables/${id(consumableId)}/issue`, { qty, toStaffId }),
}

// ---------------------------------------------------------------- platform and settings (FR-PLT, FR-MSG-02)

export const platformApi = {
  staff: (query: Q) => get<T.Page<T.StaffMember>>(LIST.staff, query),
  addStaff: (input: T.StaffInput) => post<T.StaffMember>(LIST.staff, input),
  setActive: (staffId: string, active: boolean, reason: string) => post<T.StaffMember>(`${LIST.staff}/${id(staffId)}/active`, { active, reason }),
  addAssignment: (staffId: string, input: T.AssignmentInput) => post<T.StaffMember>(`${LIST.staff}/${id(staffId)}/assignments`, input),
  endAssignment: (staffId: string, assignmentId: string, reason: string) =>
    post<T.StaffMember>(`${LIST.staff}/${id(staffId)}/assignments/${id(assignmentId)}/end`, { reason }),
  roles: () => get<T.Role[]>('/api/platform/roles'),
  saveRole: (input: { id?: string; name: string; permissions: string[]; reason: string }) => post<T.Role>('/api/platform/roles', input),
  permissionCatalog: () => get<T.PermissionCatalog>('/api/platform/permissions'),
  teams: () => get<T.Team[]>('/api/platform/teams'),
  saveTeam: (input: { id?: string; name: string; parentId: string | null; headId: string | null; reason: string }) =>
    post<T.Team>('/api/platform/teams', input),

  settings: () => get<T.Settings>('/api/platform/settings'),
  saveSettings: (input: T.Settings & { reason: string }) => put<T.Settings>('/api/platform/settings', input),
  printDefaults: () => get<T.PrintDefaults>('/api/platform/print-defaults'),
  savePrintDefaults: (input: T.PrintDefaults, reason: string) => put<T.PrintDefaults>('/api/platform/print-defaults', { ...input, reason }),
  templates: () => get<T.MessageTemplate[]>('/api/messaging/templates'),
  saveTemplate: (templateId: string, body: string) => put<T.MessageTemplate>(`/api/messaging/templates/${id(templateId)}`, { body }),

  health: () => get<T.ModuleHealth[]>('/api/platform/health'),
  switchModule: (key: string, on: boolean, reason: string) => post<T.ModuleHealth[]>(`/api/platform/health/${id(key)}`, { on, reason }),
  activity: (query: Q) => get<T.Page<T.ActivityRow, T.ActivitySummary>>(LIST.activity, query),
  changes: (query: Q) => get<T.Page<T.ChangeRow, T.ChangeSummary>>(LIST.changes, query),
}
