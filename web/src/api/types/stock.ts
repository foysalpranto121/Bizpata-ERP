import type { HistoryEntry, IsoDate, Kg, Named, Poisha } from './common'

// ---------------------------------------------------------------- lots, arrivals and bags (FR-PUR-02, FR-STK-01, 06)

export type LotSaleStatus = 'open' | 'stopped' | 'recalled'

export interface LotRef {
  id: string
  lotNo: string
  variety: string
  crop: string
}

export interface Lot {
  id: string
  lotNo: string
  crop: Named
  /** Variety code is null for officers (NFR-SEC-02). */
  variety: Named & { code: string | null }
  supplier: Named | null
  status: LotSaleStatus
  statusNote: string
  germinationPct: number | null
  testedOn: IsoDate | null
  retestOn: IsoDate | null
  /** Retest date is within 7 days or past (FR-PUR-06). */
  retestDue: boolean
  /** Seed still in bulk bags. */
  bulkKg: Kg
  packetsLeft: number
  arrivals: number
  bags: number
  firstArrival: IsoDate
}

export interface Arrival {
  id: string
  receiptNo: string
  date: IsoDate
  receivedKg: Kg
  leftKg: Kg
  bags: number
}

export interface Bag {
  id: string
  bagNo: string
  lot: LotRef
  arrival: { id: string; date: IsoDate; receiptNo: string }
  location: Named
  kg: Kg
  receivedKg: Kg
  /** Set when the bag came from repacking a bigger one (FR-STK-03). */
  parentBagNo: string | null
  /** 1 = the next bag FIFO takes for this variety (FR-STK-02). */
  fifoRank: number
}

export interface LotDetail extends Lot {
  arrivalsList: Arrival[]
  bagsList: Bag[]
  tests: QualityTest[]
  batches: Array<{ id: string; number: string; item: string; packedOn: IsoDate; made: number; left: number }>
  history: HistoryEntry[]
}

// ---------------------------------------------------------------- quality (FR-PUR-05, 06)

export interface QualityTest {
  id: string
  lot: LotRef
  germinationPct: number
  purityPct: number
  moisturePct: number
  testedOn: IsoDate
  tester: string
  retestOn: IsoDate
  note: string
  /** The lot's newest test; only its retest date still counts (FR-PUR-06). */
  latest?: boolean
}

export interface QualityTestInput {
  lotId: string
  germinationPct: number
  purityPct: number
  moisturePct: number
  testedOn: IsoDate
  tester: string
  retestOn: IsoDate
  note: string
}

/** One invoice line that took packets from the lot or batch being recalled (FR-PUR-07). */
export interface RecallRow {
  customer: Named
  /** Masked unless the officer may see full numbers (FR-PLT-08). */
  phone: string
  district: string
  orderId: string
  invoice: string
  date: IsoDate
  batch: string
  packets: number
  officer: string
}

export interface RecallSummary {
  customers: number
  districts: number
  invoices: number
  packets: number
}

// ---------------------------------------------------------------- packets (FR-STK-04 to 07)

export interface PackBatch {
  id: string
  number: string
  item: { id: string; name: string; packSize: number; code: string }
  crop: Named
  lot: LotRef
  packedOn: IsoDate
  made: number
  left: number
  /** Fixed when the packing job finishes; null for officers (NFR-SEC-02). */
  costPerKg: Poisha | null
  /** "Also show as": other selling names sharing this batch's packets (FR-STK-07). */
  aliases: Named[]
  germinationPct: number | null
  testedOn: IsoDate | null
  mrp: Poisha
}

/** Real stock of one item: its own batches plus batches shown under it as an alias. */
export interface RealStockRow {
  item: { id: string; name: string; packSize: number; code: string }
  crop: Named
  own: number
  viaAlias: number
  total: number
  /** Oldest first: the order confirming takes them in (FR-SAL-09). */
  batches: Array<{ id: string; number: string; lotNo: string; packedOn: IsoDate; left: number; aliasOf: string | null }>
}

export interface BulkStockRow {
  lot: LotRef
  status: LotSaleStatus
  kg: Kg
  bags: number
  oldestArrival: IsoDate
}

export interface StockAdjustment {
  id: string
  number: string
  date: IsoDate
  target: { kind: 'bag' | 'batch'; code: string; name: string }
  before: string
  after: string
  difference: string
  reason: string
  by: string
}

export interface AdjustmentInput {
  kind: 'bag' | 'batch'
  targetId: string
  /** Counted packets for a batch, or counted kg for a bag. */
  counted: string
  reason: string
}

// ---------------------------------------------------------------- packing, repacking, re-sticker (FR-STK-03 to 05, 08)

export type PackingEntryKind = 'issue_seed' | 'return_seed' | 'issue_packets' | 'return_packets' | 'top_up'

export interface PackingEntry {
  id: string
  at: string
  kind: PackingEntryKind
  kg: Kg | null
  packets: number | null
  bag: string | null
  by: string
}

export interface PackingJob {
  id: string
  number: string
  lot: LotRef
  item: { id: string; name: string; packSize: number }
  status: 'open' | 'finished'
  startedOn: IsoDate
  finishedOn: IsoDate | null
  officer: string
  issuedKg: Kg
  returnedKg: Kg
  packetsIssued: number
  packetsReturned: number
  made: number
  /** issued − returned − packets × pack weight (FR-STK-05). */
  seedWastedKg: Kg
  packetsWasted: number
  batch: { id: string; number: string } | null
  costPerKg: Poisha | null
  entries: PackingEntry[]
}

export interface PackingJobInput {
  lotId: string
  itemId: string
}

export interface PackingEntryInput {
  kind: PackingEntryKind
  kg?: string
  packets?: number
  bagId?: string
  /** Needed when the bag is not the oldest arrival (FR-STK-02). */
  fifoReason?: string
}

export interface RepackJob {
  id: string
  number: string
  date: IsoDate
  fromBag: { bagNo: string; lotNo: string }
  takenKg: Kg
  newBags: Array<{ bagNo: string; kg: Kg; location: string }>
  by: string
}

export interface RepackInput {
  bagId: string
  newBags: Array<{ kg: string; locationId: string }>
}

export interface RestickerJob {
  id: string
  number: string
  date: IsoDate
  batch: { id: string; number: string }
  /** Selling name and pack size before and after, e.g. "Ulka 10 g". */
  from: string
  to: string
  /** Where the packets went; null when a sale took them under the new name (FR-SAL-09). */
  newBatch: { id: string; number: string } | null
  packets: number
  /** Sticker and labour cost; null for officers who may not see costs (NFR-SEC-02). */
  cost: Poisha | null
  linkedOrder: string | null
  by: string
}

export interface RestickerInput {
  batchId: string
  toItemId: string
  packets: number
  cost: string
}

// ---------------------------------------------------------------- shown stock (FR-AVL-01 to 05, FR-ONE-01)

export type AudienceType = 'officer' | 'team' | 'customer' | 'ai'

export interface ShownStockRow {
  item: { id: string; name: string; packSize: number; code: string }
  real: number
  shown: number
  hidden: boolean
  /** A rule changes this row for this person. */
  changed: boolean
  changedBy: string | null
  changedAt: string | null
  note: string | null
  reviewOn: IsoDate | null
  /** The review date has passed (FR-AVL-02). */
  reviewPast: boolean
  /** Other names that sell the same packets; counted once in the crop total. */
  sharedWith: string[]
  /** The lot the next sale takes from, shown in brackets. */
  currentLot: string | null
  comingSoon: number
  comingOn: IsoDate | null
}

export interface ShownStockCrop {
  crop: Named
  /** Each shared pool counted once (FR-ONE-01). */
  realTotal: number
  shownTotal: number
  rows: ShownStockRow[]
}

export interface ShownStockView {
  audience: { type: AudienceType; id: string; name: string }
  crops: ShownStockCrop[]
}

export interface ViewRuleInput {
  audienceType: AudienceType
  audienceId: string
  itemId: string
  shown?: number
  hidden?: boolean
  note: string
  reviewOn: IsoDate
}
