/**
 * The demo backend's records, kept in memory for one browser session. They follow the
 * SRS data rules so the screens can be tried for real:
 * - stock is the sum of moves, never a stored total, and can never go below zero (FR-STK-01)
 * - every journal balances or is refused, and closed months refuse postings (FR-ACC-02, 06)
 * - nothing is deleted; every change is logged with who, when and why (FR-PLT-05)
 */
import type { ChannelKey, Courier, CustomerCategory, PaymentTerms } from '@/api/types'
import { addDays, kgToMg, mgToKg, todayInDhaka } from '@/i18n/format'

export const TODAY = todayInDhaka()
export const YEAR = TODAY.slice(0, 4)
export const kg = (mg: number) => mgToKg(BigInt(mg))
export const mg = (kgText: string | number) => Number(kgToMg(kgText))
export const daysAgo = (n: number) => addDays(TODAY, -n)
export const isoAt = (day: string, hour = 11, minute = 0) =>
  new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+06:00`).toISOString()
export const nowIso = () => new Date().toISOString()

// ---------------------------------------------------------------- records

export interface StaffRec {
  id: string
  name: string
  login: string
  phone: string
  riseNovaId: string
  post: string
  location: string
  active: boolean
}
export interface RoleRec {
  id: string
  name: string
  permissions: string[]
}
export interface TeamRec {
  id: string
  name: string
  parentId: string | null
  headId: string | null
}
export interface AssignmentRec {
  id: string
  staffId: string
  kind: 'role' | 'team'
  refId: string
  areaId: string | null
  from: string
  to: string | null
}
export interface AreaRec {
  id: string
  level: 'division' | 'district' | 'area' | 'territory' | 'beat'
  name: string
  nameBn: string
  parentId: string | null
  officerId: string | null
}
export interface LocationRec {
  id: string
  code: string
  name: string
  kind: 'rack' | 'room' | 'cold'
  active: boolean
}
export interface SupplierRec {
  id: string
  name: string
}
export interface CropRec {
  id: string
  name: string
  nameBn: string
}
export interface VarietyRec {
  id: string
  cropId: string
  name: string
  code: string
  supplierId: string
}
export interface SellingNameRec {
  id: string
  cropId: string
  name: string
}
export interface ItemRec {
  id: string
  code: string
  sellingNameId: string
  packSize: number
  tp: number
  retail: number
  mrp: number
  active: boolean
}
export interface LotRec {
  id: string
  lotNo: string
  varietyId: string
  status: 'open' | 'stopped' | 'recalled'
  statusNote: string
}
export interface ArrivalRec {
  id: string
  lotId: string
  receiptId: string
  receiptNo: string
  date: string
}
export interface BagRec {
  id: string
  bagNo: string
  lotId: string
  arrivalId: string
  locationId: string
  receivedMg: number
  parentBagId: string | null
}
export interface BulkMove {
  bagId: string
  mg: number
  doc: string
  date: string
}
export interface BatchRec {
  id: string
  number: string
  itemId: string
  lotId: string
  packedOn: string
  made: number
  costPerKg: number
}
export interface AliasRec {
  batchId: string
  itemId: string
  addedBy: string
  addedAt: string
}
export interface ItemMove {
  batchId: string
  packets: number
  doc: string
  date: string
}
export interface TestRec {
  id: string
  lotId: string
  germinationPct: number
  purityPct: number
  moisturePct: number
  testedOn: string
  tester: string
  retestOn: string
  note: string
}
export interface EntryRec {
  id: string
  at: string
  kind: 'issue_seed' | 'return_seed' | 'issue_packets' | 'return_packets' | 'top_up'
  mg: number | null
  packets: number | null
  bagId: string | null
  by: string
}
export interface PackingJobRec {
  id: string
  number: string
  lotId: string
  itemId: string
  status: 'open' | 'finished'
  startedOn: string
  finishedOn: string | null
  officer: string
  entries: EntryRec[]
  made: number
  batchId: string | null
}
export interface RepackRec {
  id: string
  number: string
  date: string
  fromBagId: string
  newBagIds: string[]
  by: string
}
export interface RestickerRec {
  id: string
  number: string
  date: string
  batchId: string
  fromItemId: string
  toItemId: string
  packets: number
  cost: number
  /** The batch the packets moved to; null when a sale took them straight from an aliased batch. */
  newBatchId: string | null
  linkedOrder: string | null
  by: string
}
export interface AdjustmentRec {
  id: string
  number: string
  date: string
  kind: 'bag' | 'batch'
  targetId: string
  before: string
  after: string
  difference: string
  reason: string
  by: string
}
export interface ViewRuleRec {
  audienceType: 'officer' | 'team' | 'customer' | 'ai'
  audienceId: string
  itemId: string
  /** Shown = real + offset, so a sale lowers shown stock too (FR-ONE-02). */
  offset: number
  hidden: boolean
  note: string
  reviewOn: string
  changedBy: string
  changedAt: string
}
export interface CustomerRec {
  id: string
  code: string
  name: string
  phone: string
  category: CustomerCategory
  trade: 'retail' | 'wholesale'
  level: 'good' | 'weak' | 'new'
  status: 'new' | 'approved' | 'blocked'
  districtId: string
  territoryId: string | null
  officerId: string | null
  creditLimit: number
  creditDays: number
  shopAddress: string
  deliveryAddress: string
  bestCallTimes: string
  addedBy: string
  createdAt: string
}
export interface OrderLineRec {
  id: string
  itemId: string
  qty: number
  price: number
  batches: Array<{ batchId: string; qty: number; viaAlias: boolean }>
}
export interface HistoryRec {
  at: string
  by: string
  text: string
}
export interface OrderRec {
  id: string
  number: string
  date: string
  status: 'draft' | 'waiting_stock' | 'waiting_approval' | 'confirmed' | 'cancelled'
  customerId: string
  channel: ChannelKey
  terms: PaymentTerms
  courier: Courier
  deliveryOn: string | null
  lines: OrderLineRec[]
  advancePaid: number
  note: string
  maker: string
  makerId: string
  createdAt: string
  updatedAt: string
  draftReason: string | null
  stockEmpty: boolean
  printCount: number
  approvalId: string | null
  history: HistoryRec[]
}
export interface ParcelRec {
  id: string
  orderId: string
  stage: 'waiting' | 'printed' | 'packed' | 'sent' | 'delivered' | 'partial' | 'returned' | 'cancelled'
  held: boolean
  holdReason: string | null
  booking: 'none' | 'booking' | 'booked' | 'retrying' | 'failed'
  attempts: number
  nextTryAt: string | null
  consignmentNo: string | null
  courier: Courier
  address: string
  deliveryOn: string | null
  codCollected: number
  fee: number
  deliveredOn: string | null
  settlementId: string | null
  events: HistoryRec[]
}
export interface PaymentRec {
  id: string
  customerId: string
  orderId: string | null
  date: string
  amount: number
  method: 'cash' | 'bank' | 'bkash' | 'nagad' | 'cod'
}
export interface ReturnRec {
  id: string
  number: string
  date: string
  orderId: string
  lines: Array<{ lineId: string; itemId: string; batchId: string; qty: number; action: 'resell' | 'rework'; amount: number; newBagId: string | null }>
  total: number
  reversedCharges: string[]
  advanceCreated: number
  reworkLoss: number | null
  note: string
  by: string
}
export interface ApprovalRec {
  id: string
  kind: 'dealer_credit' | 'no_advance' | 'lc' | 'ai_sowing' | 'new_customer' | 'sample' | 'claim'
  ref: string
  amount?: number
  figure?: { en: string; bn: string }
  notes: { en: string[]; bn: string[] }
  status: 'pending' | 'approved' | 'declined'
  requestedBy: string
  requestedById: string
  requestedAt: string
  decidedBy: string | null
  decidedAt: string | null
  decisionNote: string | null
  link: string | null
  targetId: string | null
}
export interface JournalRec {
  id: string
  date: string
  docType: string
  docNo: string
  account: string
  debit: number
  credit: number
  memo: string
  party: string | null
  maker: string
}
export interface ActivityRec {
  id: string
  at: string
  officer: string
  action: 'login' | 'open' | 'search' | 'edit' | 'print' | 'copy' | 'export' | 'ask'
  target: string
  computer: string
  refused: boolean
}
export interface ChangeRec {
  id: string
  at: string
  who: string
  record: string
  field: string
  before: string
  after: string
  why: string
}

// ---------------------------------------------------------------- the store

export const db = {
  staff: [] as StaffRec[],
  roles: [] as RoleRec[],
  teams: [] as TeamRec[],
  assignments: [] as AssignmentRec[],
  areas: [] as AreaRec[],
  locations: [] as LocationRec[],
  suppliers: [] as SupplierRec[],
  crops: [] as CropRec[],
  varieties: [] as VarietyRec[],
  sellingNames: [] as SellingNameRec[],
  items: [] as ItemRec[],
  lots: [] as LotRec[],
  arrivals: [] as ArrivalRec[],
  bags: [] as BagRec[],
  bulkMoves: [] as BulkMove[],
  batches: [] as BatchRec[],
  aliases: [] as AliasRec[],
  itemMoves: [] as ItemMove[],
  tests: [] as TestRec[],
  packingJobs: [] as PackingJobRec[],
  repackJobs: [] as RepackRec[],
  restickerJobs: [] as RestickerRec[],
  adjustments: [] as AdjustmentRec[],
  viewRules: [] as ViewRuleRec[],
  customers: [] as CustomerRec[],
  orders: [] as OrderRec[],
  parcels: [] as ParcelRec[],
  payments: [] as PaymentRec[],
  returns: [] as ReturnRec[],
  approvals: [] as ApprovalRec[],
  journal: [] as JournalRec[],
  activity: [] as ActivityRec[],
  changes: [] as ChangeRec[],
  closedThrough: null as string | null,
  closeHistory: [] as Array<{ at: string; action: 'close' | 'reopen'; through: string | null; by: string; reason: string }>,
  /** Modules switched off for repair (FR-PLT-09). */
  modulesOff: new Set<string>(),
}

// ---------------------------------------------------------------- numbering (FR-PLT-04)

const counters = new Map<string, number>()
let seq = 1

/** Short internal IDs, like the real database's own keys. */
export const newId = (prefix: string) => `${prefix}-${seq++}`

/** Document numbers such as INV-2026-00042. */
export function docNo(prefix: string, width = 5): string {
  const n = (counters.get(prefix) ?? 0) + 1
  counters.set(prefix, n)
  return `${prefix}-${YEAR}-${String(n).padStart(width, '0')}`
}

/** Moves each numbering counter past the numbers seeded documents already use. */
export function syncCounters(numbers: string[]) {
  for (const n of numbers) {
    const m = /^([A-Z]+)-\d{4}-(\d+)$/.exec(n)
    if (m) counters.set(m[1], Math.max(counters.get(m[1]) ?? 0, Number(m[2])))
  }
}

// ---------------------------------------------------------------- lookups

export function byId<T extends { id: string }>(list: T[], id: string | null | undefined): T | undefined {
  return id ? list.find((r) => r.id === id) : undefined
}

export const staffName = (id: string | null | undefined) => byId(db.staff, id)?.name ?? '—'
export const crop = (id: string) => byId(db.crops, id)!
export const variety = (id: string) => byId(db.varieties, id)!
export const sellingName = (id: string) => byId(db.sellingNames, id)!
export const item = (id: string) => byId(db.items, id)!
export const lot = (id: string) => byId(db.lots, id)!
export const area = (id: string | null | undefined) => byId(db.areas, id)
export const itemName = (id: string) => sellingName(item(id).sellingNameId).name
export const itemCrop = (id: string) => crop(sellingName(item(id).sellingNameId).cropId)

/** Walks up the area tree to the given level (district → division, territory → district). */
export function areaUp(id: string | null | undefined, level: AreaRec['level']): AreaRec | undefined {
  let current = area(id)
  while (current && current.level !== level) current = area(current.parentId)
  return current
}

// ---------------------------------------------------------------- stock is the sum of moves (FR-STK-01)

export const bagMg = (bagId: string) => db.bulkMoves.reduce((sum, m) => (m.bagId === bagId ? sum + m.mg : sum), 0)
export const batchLeft = (batchId: string) => db.itemMoves.reduce((sum, m) => (m.batchId === batchId ? sum + m.packets : sum), 0)
export const lotBulkMg = (lotId: string) => db.bags.reduce((sum, b) => (b.lotId === lotId ? sum + bagMg(b.id) : sum), 0)
export const lotPacketsLeft = (lotId: string) => db.batches.reduce((sum, b) => (b.lotId === lotId ? sum + batchLeft(b.id) : sum), 0)

/** A retest due within this many days (or overdue) is flagged (FR-PUR-06); the backend's RETEST_WARNING_DAYS. */
export const RETEST_WARNING_DAYS = 7
/** Germination below this shows in red and counts as a QC alert; the backend's LOW_GERMINATION_PCT. */
export const LOW_GERMINATION_PCT = 80

export class RuleError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function moveBulk(bagId: string, deltaMg: number, doc: string, date = TODAY) {
  if (bagMg(bagId) + deltaMg < 0) throw new RuleError(422, 'NEGATIVE_STOCK', 'That would take the bag below zero.')
  db.bulkMoves.push({ bagId, mg: deltaMg, doc, date })
}

export function moveItem(batchId: string, packets: number, doc: string, date = TODAY) {
  if (batchLeft(batchId) + packets < 0) throw new RuleError(422, 'NEGATIVE_STOCK', 'That would take the batch below zero.')
  db.itemMoves.push({ batchId, packets, doc, date })
}

/** Batches whose packets an item sells: its own first, then batches aliased to it (FR-STK-07, FR-SAL-09). */
export function sellingBatches(itemId: string): Array<{ batch: BatchRec; viaAlias: boolean }> {
  const oldestFirst = (a: BatchRec, b: BatchRec) => a.packedOn.localeCompare(b.packedOn) || a.number.localeCompare(b.number)
  const sellable = (b: BatchRec) => lot(b.lotId).status === 'open'
  const own = db.batches.filter((b) => b.itemId === itemId && sellable(b)).sort(oldestFirst)
  const aliased = db.aliases
    .filter((a) => a.itemId === itemId)
    .map((a) => byId(db.batches, a.batchId)!)
    .filter(sellable)
    .sort(oldestFirst)
  return [...own.map((batch) => ({ batch, viaAlias: false })), ...aliased.map((batch) => ({ batch, viaAlias: true }))]
}

/** Real packets an item can sell now: own plus aliased batches, from open lots only. */
export const realStock = (itemId: string) => sellingBatches(itemId).reduce((sum, { batch }) => sum + batchLeft(batch.id), 0)

/** Bags of one variety in FIFO order: oldest arrival first (FR-STK-02). */
export function fifoBags(varietyId: string): BagRec[] {
  return db.bags
    .filter((b) => lot(b.lotId).varietyId === varietyId && bagMg(b.id) > 0)
    .sort((a, b) => {
      const da = byId(db.arrivals, a.arrivalId)!.date
      const dbb = byId(db.arrivals, b.arrivalId)!.date
      return da.localeCompare(dbb) || a.bagNo.localeCompare(b.bagNo)
    })
}

export function latestTest(lotId: string): TestRec | undefined {
  return db.tests.filter((t) => t.lotId === lotId).sort((a, b) => b.testedOn.localeCompare(a.testedOn))[0]
}

// ---------------------------------------------------------------- money owed

export const orderTotal = (o: OrderRec) => o.lines.reduce((sum, l) => sum + l.qty * l.price, 0)

export function orderPaid(orderId: string): number {
  return db.payments.reduce((sum, p) => (p.orderId === orderId ? sum + p.amount : sum), 0)
}

export function orderReturned(orderId: string): number {
  return db.returns.reduce((sum, r) => (r.orderId === orderId ? sum + r.total : sum), 0)
}

/** What a cash sale still owes in whole taka, never more than owed; nothing on credit (FR-DSP-04). */
export function cashToCollect(o: OrderRec): number {
  if (o.terms === 'credit') return 0
  const owed = orderTotal(o) - o.advancePaid - orderPaid(o.id) - orderReturned(o.id)
  return owed <= 0 ? 0 : Math.floor(owed / 100) * 100
}

export function customerMoney(customerId: string) {
  const c = byId(db.customers, customerId)!
  const invoices = db.orders
    .filter((o) => o.customerId === customerId && o.status === 'confirmed')
    .sort((a, b) => a.date.localeCompare(b.date))
  const invoiced = invoices.reduce((s, o) => s + orderTotal(o) - orderReturned(o.id), 0)
  const paid =
    db.payments.reduce((s, p) => (p.customerId === customerId ? s + p.amount : s), 0) +
    invoices.reduce((s, o) => s + o.advancePaid, 0)
  // Payments settle the oldest invoices first; what is left on invoices past their days is overdue.
  let pool = paid
  let overdue = 0
  for (const o of invoices) {
    const value = orderTotal(o) - orderReturned(o.id)
    const settled = Math.min(pool, value)
    pool -= settled
    const ageDays = (Date.parse(`${TODAY}T00:00:00Z`) - Date.parse(`${o.date}T00:00:00Z`)) / 86_400_000
    if (ageDays > c.creditDays) overdue += value - settled
  }
  return { due: Math.max(0, invoiced - paid), advance: Math.max(0, paid - invoiced), overdue }
}

// ---------------------------------------------------------------- books (FR-ACC-02, 04, 06)

export interface PostLine {
  account: string
  debit?: number
  credit?: number
  memo?: string
  party?: string | null
}

/** Posts one document's journal lines: balanced, and never into a closed month. */
export function postJournal(date: string, docType: string, docNo: string, lines: PostLine[], maker: string) {
  const debit = lines.reduce((s, l) => s + (l.debit ?? 0), 0)
  const credit = lines.reduce((s, l) => s + (l.credit ?? 0), 0)
  if (debit !== credit || debit === 0) throw new RuleError(422, 'JOURNAL_UNBALANCED', 'Debits and credits must be equal.', { debit, credit })
  if (db.closedThrough && date <= db.closedThrough) throw new RuleError(422, 'MONTH_CLOSED', `The books are closed through ${db.closedThrough}.`)
  for (const l of lines) {
    db.journal.push({
      id: newId('jl'),
      date,
      docType,
      docNo,
      account: l.account,
      debit: l.debit ?? 0,
      credit: l.credit ?? 0,
      memo: l.memo ?? '',
      party: l.party ?? null,
      maker,
    })
  }
}

// ---------------------------------------------------------------- logs (FR-PLT-05, 06)

export function logChange(who: string, record: string, field: string, before: unknown, after: unknown, why: string) {
  db.changes.unshift({ id: newId('ch'), at: nowIso(), who, record, field, before: String(before ?? '—'), after: String(after ?? '—'), why })
}

export function logActivity(officer: string, action: ActivityRec['action'], target: string, refused = false) {
  db.activity.unshift({ id: newId('ac'), at: nowIso(), officer, action, target, computer: 'PC-HQ-07', refused })
  if (db.activity.length > 2000) db.activity.length = 2000
}
