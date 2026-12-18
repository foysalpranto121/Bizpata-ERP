import type { CustomerCategory, IsoDate, Named, Poisha } from './common'
import type { PrintTicks } from './sales'

// ---------------------------------------------------------------- staff, roles and teams (FR-PLT-01 to 03)

export interface Assignment {
  id: string
  kind: 'role' | 'team'
  ref: Named
  area: Named | null
  from: IsoDate
  to: IsoDate | null
  current: boolean
}

export interface StaffMember {
  id: string
  name: string
  login: string
  phone: string
  riseNovaId: string
  post: string
  active: boolean
  assignments: Assignment[]
  /** The union of current assignments (FR-PLT-02). */
  permissions: string[]
}

export interface StaffInput {
  name: string
  login: string
  phone: string
  riseNovaId: string
  post: string
}

export interface AssignmentInput {
  kind: 'role' | 'team'
  refId: string
  areaId?: string
  from: IsoDate
  to?: IsoDate
}

export interface Role {
  id: string
  name: string
  permissions: string[]
  people: number
}

export interface Team {
  id: string
  name: string
  parentId: string | null
  head: Named | null
  members: number
}

/** Permissions grouped by module, for the role editor. */
export type PermissionCatalog = Array<{ module: string; actions: string[] }>

// ---------------------------------------------------------------- settings (FR-PLT-10)

export interface Settings {
  advanceGoodHistory: Poisha
  advanceWeakMinimum: Poisha
  advanceTiers: Array<{ above: Poisha; minimum: Poisha }>
  staleDraftDays: number
  unlinkedAdvanceDays: number
  otpMinutes: number
  visitRadiusM: number
  invoiceLinkBase: string
  paymentLinks: { bkash: string; nagad: string; sslcommerz: string; banglaQr: string }
  companyName: string
  companyAddress: string
  invoiceFooter: string
}

export type PrintDefaults = Record<CustomerCategory, PrintTicks>

export interface MessageTemplate {
  id: string
  key: string
  name: string
  channel: 'sms' | 'email' | 'whatsapp'
  lang: 'en' | 'bn'
  body: string
  variables: string[]
  updatedBy: string
  updatedAt: string
}

// ---------------------------------------------------------------- health and logs (FR-PLT-04 to 06, 09)

export interface ModuleHealth {
  key: string
  kind: 'module' | 'worker'
  status: 'working' | 'down' | 'off'
  since: string
  note: string
  queue: number | null
}

export type ActivityAction = 'login' | 'open' | 'search' | 'edit' | 'print' | 'copy' | 'export' | 'ask'

export interface ActivityRow {
  id: string
  at: string
  officer: string
  action: ActivityAction
  target: string
  computer: string
  /** False for a computer the company has not registered (FR-PLT-13). */
  knownComputer: boolean
  refused: boolean
}

/** Figures for the activity list: everyone in the log (for the officer filter) and the refused count. */
export interface ActivitySummary {
  officers: string[]
  refused: number
}

export interface ChangeSummary {
  people: string[]
}

export interface ChangeRow {
  id: string
  at: string
  who: string
  record: string
  field: string
  before: string
  after: string
  why: string
}

// ---------------------------------------------------------------- suggestions and AI changes (FR-INS-02, 03)

export type SuggestionKind = 'import_now' | 'push_before_end' | 'retest_due' | 'remind_hype' | 'who_to_call'

export interface Suggestion {
  id: string
  kind: SuggestionKind
  title: string
  text: string
  facts: Array<{ label: string; value: string }>
  link: string | null
}

export interface AiChangeRow {
  key: string
  before: string
  after: string
}

export interface AiChange {
  id: string
  action: 'sowing.set' | 'sowing.change' | 'sowing.stop'
  summary: string
  status: 'previewed' | 'applied' | 'undone'
  rows: AiChangeRow[]
  effects: string[]
  warnings: string[]
  createdAt: string
  appliedAt: string | null
  by: string
}

export type StaffOption = Named & { post: string }
