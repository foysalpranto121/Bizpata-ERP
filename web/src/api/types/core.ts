/**
 * Shapes of what the API returns. Money is whole poisha (number or digit string);
 * weights are kg with up to 3 decimals; days are "YYYY-MM-DD" in Asia/Dhaka.
 */
import type { IsoDate, Poisha } from '@/i18n/format'

// ---------------------------------------------------------------- auth (FR-PLT-01, 02)

export interface Staff {
  id: string
  name: string
  /** e.g. "MD" */
  roleTitle: string
  /** e.g. "Kalyanpur HQ" */
  location: string
}

export interface Session {
  staff: Staff
  /** Union of the person's current assignments, named module.action (FR-PLT-02). */
  permissions: string[]
}

export interface LoginResponse extends Session {
  token: string
}

// ---------------------------------------------------------------- dashboard (FR-INS-01)

export type SeasonKey = 'rabi' | 'kharif1' | 'kharif2'

export interface DashboardStatus {
  qcAlerts: number
  season: { key: SeasonKey; daysLeft: number }
  notifications: number
}

export interface SalesOverview {
  season: SeasonKey
  revenueToday: Poisha
  revenueChangePct: number
  ordersSeason: number
  ordersChangePct: number
  /** Null for officers without stock.view: they see shown stock only (NFR-SEC-02). */
  realStockKg: string | null
  shownStockKg: string
  retestDue: number
  stoppedLots: number
}

export interface SalesCounts {
  season: SeasonKey
  total: number
  thisMonth: number
  today: number
  vsLastSeasonPct: number
}

export type ApprovalKind = 'dealer_credit' | 'no_advance' | 'lc' | 'ai_sowing' | 'new_customer' | 'sample' | 'claim'

export interface Approval {
  id: string
  kind: ApprovalKind
  /** Document or record reference, e.g. "#BP-D42". */
  ref: string
  /** Main figure: an amount in poisha, or a short text such as "+18% Rabi". */
  amount?: Poisha
  figure?: string
  /** Short lines of context, already in the officer's language. */
  notes: string[]
  /** The inbox (FR-TSK-06) also shows who asked, when, and where the record lives. */
  status?: 'pending' | 'approved' | 'declined'
  requestedBy?: string
  requestedAt?: string
  decidedBy?: string | null
  decidedAt?: string | null
  decisionNote?: string | null
  /** Screen that shows the record, e.g. "/sales/orders?open=ord-12". */
  link?: string | null
}

export type ApprovalDecision = 'approve' | 'decline'

export interface OrdersTrendPoint {
  /** "2026-01" */
  month: string
  orders: Poisha
  profit: Poisha
}

export type ChannelKey = 'dealers' | 'web' | 'field' | 'callCentre'

export interface SalesByChannel {
  total: Poisha
  settledPct: number
  channels: Array<{ key: ChannelKey; amount: Poisha; pct: number }>
}

export type LotStatus = 'open' | 'retestDue' | 'stopped' | 'recalled'

export interface TopVariety {
  id: string
  sellingName: string
  crop: string
  kgSold: string
  lotStatus: LotStatus
  /** The selling lot's newest test; null when that lot has not been tested. */
  germinationPct: number | null
  /** Pack batch / product code shown in the chip, e.g. "BP-C14". */
  code: string
}

export interface OperationsSummary {
  importLcs: Poisha
  importLeadDays: number
  packetsMade: number
  packetsRepacked: number
  receivablesDue: Poisha
}

export type AskTopic = 'whoToCall' | 'retest' | 'payments' | 'sowing'

export interface AskAnswer {
  answer: string
}

export interface DayQuery {
  date: IsoDate
}
