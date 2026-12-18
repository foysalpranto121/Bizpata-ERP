import type { CustomerCategory, IsoDate, Named, Poisha } from './common'

// ---------------------------------------------------------------- areas and warehouse (FR-MST-03, 05)

export type AreaLevel = 'division' | 'district' | 'area' | 'territory' | 'beat'

export interface Area {
  id: string
  level: AreaLevel
  name: string
  nameBn: string
  parentId: string | null
  /** Territories are run by one officer. */
  officer: Named | null
  customers: number
}

export interface WarehouseLocation {
  id: string
  code: string
  name: string
  kind: 'rack' | 'room' | 'cold'
  bags: number
  kg: string
  active: boolean
}

// ---------------------------------------------------------------- customers (FR-MST-01, 02, FR-PLT-08)

export type CustomerLevel = 'good' | 'weak' | 'new'
export type CustomerStatus = 'new' | 'approved' | 'blocked'

export interface Customer {
  id: string
  code: string
  name: string
  /** Masked as 017*****678 unless the officer holds masters.full_numbers. */
  phone: string
  category: CustomerCategory
  trade: 'retail' | 'wholesale'
  level: CustomerLevel
  status: CustomerStatus
  division: Named
  district: Named
  territory: Named | null
  officer: Named | null
  creditLimit: Poisha
  creditDays: number
  /** What the customer owes now, and the part past its credit days. */
  due: Poisha
  overdue: Poisha
  /** Money received but not yet matched to an invoice (FR-PAY-01). */
  advance: Poisha
  shopAddress: string
  deliveryAddress: string
  bestCallTimes: string
  addedBy: string
  createdAt: string
  lastOrderOn: IsoDate | null
}

export interface CustomerInput {
  name: string
  phone: string
  category: CustomerCategory
  trade: 'retail' | 'wholesale'
  districtId: string
  territoryId?: string
  creditLimit: string
  creditDays: number
  shopAddress: string
  deliveryAddress: string
  bestCallTimes: string
}

// ---------------------------------------------------------------- products and prices (FR-MST-04)

export interface Crop {
  id: string
  name: string
  nameBn: string
  varieties: number
  sellingNames: number
}

export interface Variety {
  id: string
  crop: Named
  name: string
  /** Supplier and supplier code are hidden from officers (NFR-SEC-02): null for them. */
  code: string | null
  supplier: Named | null
  lots: number
}

export interface SellingName {
  id: string
  crop: Named
  name: string
  items: number
}

export interface Item {
  id: string
  code: string
  sellingName: Named
  crop: Named
  /** Grams per packet. */
  packSize: number
  tp: Poisha
  retail: Poisha
  mrp: Poisha
  active: boolean
}

export interface ItemInput {
  sellingNameId: string
  packSize: number
  tp: string
  retail: string
  mrp: string
}
