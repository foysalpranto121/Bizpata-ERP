import type { ChannelKey } from './core'
import type { Courier, CustomerCategory, HistoryEntry, IsoDate, Named, PaymentTerms, Poisha } from './common'

// ---------------------------------------------------------------- orders and invoices (FR-SAL-01 to 11, FR-ONE-02, 03)

export type OrderStatus = 'draft' | 'waiting_stock' | 'waiting_approval' | 'confirmed' | 'cancelled'

export interface OrderCustomer {
  id: string
  name: string
  phone: string
  category: CustomerCategory
  division: string
  district: string
  territory: string | null
}

export interface OrderLine {
  id: string
  item: { id: string; name: string; packSize: number; code: string; crop: string }
  qty: number
  price: Poisha
  amount: Poisha
  /** Filled when the order is confirmed: which batches the packets came from (FR-SAL-01). */
  batches: Array<{ number: string; lotNo: string; qty: number; viaAlias: boolean }>
  /** Packets already booked back by returns (FR-DSP-06). */
  returnedQty: number
}

export interface Order {
  id: string
  number: string
  date: IsoDate
  status: OrderStatus
  customer: OrderCustomer
  channel: ChannelKey
  terms: PaymentTerms
  courier: Courier
  deliveryOn: IsoDate | null
  lines: OrderLine[]
  total: Poisha
  advancePaid: Poisha
  note: string
  maker: string
  createdAt: string
  updatedAt: string
  /** Drafts (FR-SAL-02, 03). */
  draftReason: string | null
  stockEmpty: boolean
  stale: boolean
  ageDays: number
  /** Printing (FR-SAL-10). */
  printed: boolean
  printCount: number
  approval: { kind: string; status: 'pending' | 'approved' | 'declined' } | null
  history: HistoryEntry[]
}

export interface OrderInput {
  customerId: string
  channel: ChannelKey
  terms: PaymentTerms
  courier: Courier
  deliveryOn?: IsoDate | null
  advancePaid?: string
  note?: string
  draftReason?: string
  lines: Array<{ itemId: string; qty: number; price?: string }>
}

/** An item as the order screen offers it to this officer and customer (FR-FLD-02, FR-SAL-04). */
export interface CatalogItem {
  id: string
  code: string
  name: string
  crop: Named
  packSize: number
  /** Price for this customer: TP for dealers and agents, retail for others, or a policy price. */
  price: Poisha
  priceKind: 'tp' | 'retail' | 'policy'
  tp: Poisha
  retail: Poisha
  mrp: Poisha
  /** What this officer may see (shown stock), not real stock. */
  shown: number
  comingSoon: number
  comingOn: IsoDate | null
  currentLot: string | null
}

export interface ConfirmResult {
  order: Order
  /** Re-sticker jobs made for packets taken from aliased batches (FR-SAL-09). */
  restickerJobs: string[]
}

// ---------------------------------------------------------------- bulk print (FR-SAL-10, FR-ONE-04, 05)

export interface PrintTicks {
  code: boolean
  description: boolean
  batch: boolean
  header: boolean
  footer: boolean
}

export interface PrintableInvoice extends Order {
  ticks: PrintTicks
  customerAddress: string
  balanceDue: Poisha
}

// ---------------------------------------------------------------- dispatch (FR-DSP-01 to 05, FR-ONE-06)

export type ParcelStage = 'waiting' | 'printed' | 'packed' | 'sent' | 'delivered' | 'partial' | 'returned' | 'cancelled'
export type BookingStatus = 'none' | 'booking' | 'booked' | 'retrying' | 'failed'

export interface Parcel {
  id: string
  order: { id: string; number: string; date: IsoDate }
  customer: { id: string; name: string; phone: string; category: CustomerCategory }
  address: string
  division: string
  district: string
  territory: string | null
  courier: Courier
  deliveryOn: IsoDate | null
  stage: ParcelStage
  held: boolean
  holdReason: string | null
  booking: BookingStatus
  attempts: number
  nextTryAt: string | null
  consignmentNo: string | null
  terms: PaymentTerms
  /** What a cash sale still owes, in whole taka; nothing for credit sales (FR-DSP-04). */
  cashToCollect: Poisha
  codCollected: Poisha
  fee: Poisha
  packets: number
  total: Poisha
  events: HistoryEntry[]
}

export interface ParcelFix {
  address?: string
  courier?: Courier
  deliveryOn?: IsoDate | null
  reason: string
}

export interface BookingResult {
  booked: Array<{ parcelId: string; consignmentNo: string }>
  retrying: Array<{ parcelId: string; nextTryAt: string }>
}

// ---------------------------------------------------------------- returns (FR-DSP-06)

export type ReturnAction = 'resell' | 'rework'

export interface ReturnDoc {
  id: string
  number: string
  date: IsoDate
  order: { id: string; number: string }
  customer: Named
  lines: Array<{ item: string; packSize: number; batchNo: string; qty: number; action: ReturnAction; amount: Poisha; newBag: string | null }>
  total: Poisha
  reversedCharges: string[]
  /** Money already matched beyond what is now owed becomes advance. */
  advanceCreated: Poisha
  reworkLoss: Poisha | null
  note: string
  by: string
}

export interface ReturnInput {
  orderId: string
  lines: Array<{ lineId: string; qty: number; action: ReturnAction }>
  reverseCourierFee: boolean
  note: string
}

// ---------------------------------------------------------------- web orders and COD (FR-WEB-01, FR-DSP-05)

export interface WebOrder {
  id: string
  wooNumber: string
  date: string
  customer: { name: string; phone: string; matched: Named | null }
  district: string
  lines: Array<{ name: string; qty: number; price: Poisha; matchedItem: string | null }>
  total: Poisha
  payment: 'cod' | 'bkash'
  status: 'new' | 'imported' | 'duplicate'
  erpOrder: { id: string; number: string } | null
  note: string | null
}

export interface CodCourierSummary {
  courier: 'pathao' | 'sundarban'
  delivered: number
  collected: Poisha
  fees: Poisha
  net: Poisha
  unsettledParcels: number
  unsettledNet: Poisha
}

export interface CodParcel {
  id: string
  consignmentNo: string
  order: string
  customer: string
  deliveredOn: IsoDate
  collected: Poisha
  fee: Poisha
  net: Poisha
  settlement: string | null
}

export interface CodSettlement {
  id: string
  number: string
  courier: 'pathao' | 'sundarban'
  date: IsoDate
  parcels: number
  collected: Poisha
  fees: Poisha
  net: Poisha
  bankAccount: string
  by: string
}
