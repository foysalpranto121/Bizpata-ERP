import type { HistoryEntry, IsoDate, Kg, Named, Poisha } from './common'

// FR-PUR-01 to 04, FR-PUR-08. Supplier names, codes and costs are null for officers (NFR-SEC-02).

export interface PurchaseOrderLine {
  variety: { id: string; name: string; code: string | null }
  crop: string
  kg: Kg
  /** Price per kg in the order's currency, as text with 2 decimals. */
  rate: string | null
  receivedKg: Kg
}

export interface PurchaseOrder {
  id: string
  number: string
  date: IsoDate
  supplier: Named | null
  status: 'draft' | 'ordered' | 'partly_received' | 'received' | 'closed'
  currency: string
  lines: PurchaseOrderLine[]
  totalForeign: string | null
  expectedOn: IsoDate
  shipments: number
  history: HistoryEntry[]
}

export interface PurchaseOrderInput {
  supplierId: string
  currency: string
  expectedOn: IsoDate
  lines: Array<{ varietyId: string; kg: string; rate: string }>
}

export type ShipmentStage = 'ordered' | 'lc_opened' | 'shipped' | 'at_port' | 'released' | 'received'

export interface Shipment {
  id: string
  number: string
  po: { id: string; number: string }
  supplier: Named | null
  stage: ShipmentStage
  currency: string
  /** Taka per unit of currency, as text. */
  exchangeRate: string | null
  lcNo: string
  blNo: string
  carrier: string
  port: string
  etd: IsoDate | null
  eta: IsoDate | null
  cnfAgent: string
  lines: Array<{ variety: string; crop: string; kg: Kg }>
  /** Days since the purchase order. */
  daysOpen: number
  history: HistoryEntry[]
}

export interface ShipmentInput {
  poId: string
  lcNo: string
  blNo: string
  carrier: string
  port: string
  etd: IsoDate
  eta: IsoDate
  cnfAgent: string
  exchangeRate: string
}

export interface GoodsReceipt {
  id: string
  number: string
  date: IsoDate
  shipment: { id: string; number: string } | null
  supplier: Named | null
  lots: Array<{ lotNo: string; variety: string; kg: Kg; bags: number }>
  /** Booked Dr 1310 / Cr 2150 at estimated landed cost (FR-PUR-03). */
  estimatedCost: Poisha | null
  by: string
}

export interface GoodsReceiptInput {
  shipmentId: string
  date: IsoDate
  lots: Array<{ varietyId: string; lotNo: string; bags: Array<{ kg: string; locationId: string }> }>
}

export type CostHead = 'goods' | 'freight' | 'insurance' | 'duty' | 'cnf' | 'transport' | 'bank' | 'other'

export interface Bill {
  id: string
  number: string
  date: IsoDate
  party: Named | null
  shipment: { id: string; number: string } | null
  heads: Array<{ head: CostHead; amount: Poisha }>
  total: Poisha
  status: 'unpaid' | 'paid'
}

export interface BillInput {
  partyName: string
  shipmentId: string
  date: IsoDate
  heads: Array<{ head: CostHead; amount: string }>
}

export interface CostingRun {
  id: string
  number: string
  shipment: { id: string; number: string }
  method: 'weight' | 'value'
  date: IsoDate
  billsTotal: Poisha
  estimated: Poisha
  difference: Poisha
  lots: Array<{ lotNo: string; variety: string; kg: Kg; share: Poisha; perKg: Poisha; stillInBulkKg: Kg }>
  /** Part of the difference for seed already packed or sold, sent to 5110. */
  toCostOfSales: Poisha
  /** The earlier run this one adds to, after a late bill (FR-PUR-04). */
  previous: string | null
  by: string
}

/** no_bills: nothing to cost yet; ready: bills in, not costed; blocked: an open packing job holds its seed; late_bill: costed, then a bill came; done. */
export type CostingState = 'no_bills' | 'ready' | 'blocked' | 'late_bill' | 'done'

/** A received shipment and where it stands in landed costing (FR-PUR-04). */
export interface CostingQueueRow {
  shipment: { id: string; number: string }
  po: { id: string; number: string }
  supplier: Named | null
  receivedOn: IsoDate | null
  lots: Array<{ lotNo: string; variety: string; kg: Kg }>
  estimated: Poisha
  billsTotal: Poisha
  /** What earlier runs already spread. */
  costed: Poisha
  /** Bills not yet spread: bills − estimate − earlier runs. */
  pending: Poisha
  runs: number
  lastRun: string | null
  state: CostingState
  /** Open packing jobs that hold seed from these lots. */
  blockedBy: string[]
}
