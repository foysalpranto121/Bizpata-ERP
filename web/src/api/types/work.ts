import type { HistoryEntry, IsoDate, Named, Poisha } from './common'

// ---------------------------------------------------------------- sowing calendar (FR-AVL-06 to 08)

export interface SowingWindow {
  id: string
  crop: Named
  variety: Named
  district: Named
  /** Month-day, e.g. "10-15", so a window repeats every year. */
  start: string
  end: string
  marginDays: number
  /** Orders open this many days before the window starts, and close this many before it ends. */
  openDaysBefore: number
  closeDaysBefore: number
  note: string
  override: 'none' | 'force_open' | 'force_closed'
  /** Whether officers and customers can order it today in this district (FR-AVL-07). */
  orderable: boolean
  opensOn: IsoDate
  closesOn: IsoDate
}

export interface SowingWindowInput {
  varietyId: string
  districtId: string
  start: string
  end: string
  marginDays: number
  openDaysBefore: number
  closeDaysBefore: number
  note: string
}

export interface SuitabilityRow {
  crop: Named
  variety: Named
  window: { start: string; end: string; marginDays: number }
  fit: 'in_season' | 'upcoming' | 'late'
  /** Days from the asked date to the window (0 inside it). */
  daysAway: number
}

// ---------------------------------------------------------------- tasks and targets (FR-TSK-01 to 05)

export type TaskStatus = 'todo' | 'in_progress' | 'submitted' | 'done'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'

export interface Task {
  id: string
  title: string
  owner: Named
  team: Named | null
  givenBy: Named
  due: IsoDate
  priority: Priority
  status: TaskStatus
  subtasks: Array<{ id: string; title: string; done: boolean }>
  notes: HistoryEntry[]
  attachments: Array<{ name: string; kind: 'photo' | 'voice' | 'file' }>
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly' | 'every_n'
  everyDays: number | null
  overdue: boolean
  createdAt: string
}

export interface TaskInput {
  title: string
  ownerId: string
  teamId?: string
  due: IsoDate
  priority: Priority
  subtasks: string[]
  recurrence: Task['recurrence']
  everyDays?: number
  note?: string
}

export type Measure = 'sales' | 'packets' | 'collected' | 'calls' | 'visits' | 'new_customers' | 'manual'

export interface Target {
  id: string
  parentId: string | null
  owner: { type: 'company' | 'team' | 'officer'; id: string; name: string }
  measure: Measure
  /** Weeks run Saturday to Friday (FR-TSK-04). */
  period: { from: IsoDate; to: IsoDate }
  target: string
  achieved: string
  hidden: boolean
  history: HistoryEntry[]
}

export interface TargetInput {
  parentId: string | null
  ownerType: 'team' | 'officer'
  ownerId: string
  measure: Measure
  from: IsoDate
  to: IsoDate
  target: string
}

// ---------------------------------------------------------------- HR, payroll, assets (FR-HR-01 to 08)

export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'missing'

export interface AttendanceDay {
  date: IsoDate
  status: AttendanceStatus
  in: string | null
  out: string | null
  lateMin: number
  otMin: number
  typed: boolean
}

export interface AttendancePerson {
  staff: Named
  riseNovaId: string
  days: AttendanceDay[]
  present: number
  absent: number
  leave: number
  missing: number
  lateMin: number
  otMin: number
}

export interface AttendanceMonth {
  month: string
  approved: boolean
  days: IsoDate[]
  people: AttendancePerson[]
}

export interface AttendanceImportResult {
  rows: number
  matched: number
  unknownIds: string[]
  columns: Record<string, string>
}

export interface PayRecord {
  staff: Named
  post: string
  joinedOn: IsoDate
  leftOn: IsoDate | null
  basic: Poisha
  allowances: Poisha
  otRatePerHour: Poisha
  workingDays: number
  method: 'bank' | 'bkash' | 'cash'
}

export interface SalaryLine {
  staff: Named
  gross: Poisha
  unpaidDays: number
  unpaidCut: Poisha
  otPay: Poisha
  loanCut: Poisha
  otherCut: Poisha
  net: Poisha
  /** Days with no record are flagged, not cut (FR-HR-03). */
  missingDays: number
}

export interface SalarySheet {
  month: string
  status: 'draft' | 'approved'
  maker: string
  approvedBy: string | null
  lines: SalaryLine[]
  totalNet: Poisha
}

export interface Claim {
  id: string
  number: string
  staff: Named
  date: IsoDate
  lines: Array<{ head: string; amount: Poisha; receipt: boolean }>
  total: Poisha
  status: 'pending' | 'approved' | 'declined' | 'paid'
  approver: string | null
  /** The approver's note; always set on a declined claim. */
  note: string | null
}

export interface ClaimInput {
  staffId: string
  date: IsoDate
  lines: Array<{ head: string; amount: string; receipt: boolean }>
}

export interface Loan {
  id: string
  number: string
  staff: Named
  kind: 'loan' | 'advance'
  amount: Poisha
  monthlyCut: Poisha
  paid: Poisha
  left: Poisha
  startedOn: IsoDate
  status: 'running' | 'settled'
}

export interface LoanInput {
  staffId: string
  kind: 'loan' | 'advance'
  amount: string
  monthlyCut: string
  startedOn: IsoDate
}

export interface Asset {
  id: string
  number: string
  category: string
  name: string
  purchasedOn: IsoDate
  cost: Poisha
  lifeMonths: number
  monthlyDepreciation: Poisha
  bookValue: Poisha
  holder: Named | null
  status: 'in_use' | 'in_store' | 'sold' | 'scrapped'
  parts: Array<{ name: string; serial: string; warrantyEnd: IsoDate; underWarranty: boolean }>
  /** null: in the store. */
  holders: Array<{ name: string | null; from: IsoDate; to: IsoDate | null }>
  attachments: string[]
  /** Set once the asset is sold or scrapped; result is the gain (+) or loss (−) against book value. */
  disposal: { kind: 'sold' | 'scrapped'; on: IsoDate; price: Poisha; result: Poisha } | null
}

export interface AssetInput {
  category: string
  name: string
  purchasedOn: IsoDate
  cost: string
  lifeMonths: number
  holderId: string
  parts: Array<{ name: string; serial: string; warrantyEnd: IsoDate }>
}

export interface Consumable {
  id: string
  name: string
  unit: string
  inStock: number
  issuedThisMonth: number
  costEach: Poisha
}
