/**
 * Shapes shared by every module. Money is whole poisha (number or digit string); weights
 * are kg strings with 3 decimals; days are "YYYY-MM-DD" and moments ISO timestamps.
 */
import type { IsoDate, Poisha } from '@/i18n/format'

export type { IsoDate, Poisha }

/** One page of a list, with the total for "1–25 of 312" and optional figures for the whole list. */
export interface Page<T, S = Record<string, never>> {
  items: T[]
  total: number
  summary?: S
}

export type ListQuery = Record<string, string | number | boolean | undefined>

/** A link to another record, with the name to show. */
export interface Named {
  id: string
  name: string
}

/** "12.500": kg with 3 decimals (NFR-INT-04). */
export type Kg = string

export type CustomerCategory = 'dealer' | 'retailer' | 'agent' | 'farmer'
export type Courier = 'pathao' | 'sundarban' | 'hand'
export type PaymentTerms = 'cash' | 'credit'

/** One entry of a record's own history (FR-PLT-05). */
export interface HistoryEntry {
  at: string
  by: string
  text: string
}
