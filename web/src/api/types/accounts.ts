import type { IsoDate, Named, Poisha } from './common'

// FR-ACC-01 to 10, FR-ONE-07. Every figure here is a sum of journal lines (NFR-INT-03).

export type AccountKind = 'asset' | 'liability' | 'equity' | 'income' | 'expense'
export type BookKind = 'cash' | 'bank' | 'bkash' | 'nagad'

export interface Account {
  code: string
  name: string
  nameBn: string
  kind: AccountKind
  book: BookKind | null
}

export interface DocRef {
  type: string
  number: string
}

export interface JournalLine {
  id: string
  date: IsoDate
  doc: DocRef
  account: { code: string; name: string }
  debit: Poisha
  credit: Poisha
  memo: string
  party: string | null
}

/** One document's lines together, as the day book shows them. */
export interface DayBookEntry {
  doc: DocRef
  date: IsoDate
  memo: string
  maker: string
  lines: JournalLine[]
  total: Poisha
}

export interface Voucher {
  id: string
  number: string
  type: 'journal' | 'contra'
  date: IsoDate
  reason: string
  maker: string
  status: 'posted' | 'reversed'
  reverses: string | null
  reversedBy: string | null
  lines: Array<{ account: { code: string; name: string }; debit: Poisha; credit: Poisha; memo: string }>
  total: Poisha
}

export interface VoucherInput {
  type: 'journal' | 'contra'
  date: IsoDate
  reason: string
  lines: Array<{ accountCode: string; debit: string; credit: string; memo: string }>
}

export interface BookLine {
  id: string
  date: IsoDate
  doc: DocRef
  memo: string
  moneyIn: Poisha
  moneyOut: Poisha
  balance: Poisha
  reconciled: boolean
}

export interface CashBook {
  account: Account
  opening: Poisha
  closing: Poisha
  totalIn: Poisha
  totalOut: Poisha
  lines: BookLine[]
}

export interface BookBalance {
  account: Account
  balance: Poisha
}

export interface ExpenseInput {
  date: IsoDate
  accountCode: string
  expenseCode: string
  amount: string
  note: string
  receiptName: string | null
}

export interface TransferInput {
  date: IsoDate
  fromCode: string
  toCode: string
  amount: string
  note: string
}

// ---------------------------------------------------------------- bank reconciliation (FR-ONE-07)

export interface StatementLine {
  id: string
  date: IsoDate
  description: string
  /** Money in is positive, money out negative. */
  amount: Poisha
  status: 'unreconciled' | 'reconciled'
  bookLineId: string | null
}

export interface BankReconciliation {
  account: Account
  statement: { id: string; name: string; uploadedAt: string; from: IsoDate; to: IsoDate; closingBalance: Poisha } | null
  bookBalance: Poisha
  statementBalance: Poisha
  unreconciledBook: Poisha
  unreconciledStatement: Poisha
  /** Statement balance minus book balance after reconciled items; zero when fully matched. */
  difference: Poisha
  statementLines: StatementLine[]
  bookLines: BookLine[]
  /** Same amount within 3 days: offered, never applied without the officer. */
  suggestions: Array<{ statementLineId: string; bookLineId: string }>
}

// ---------------------------------------------------------------- reports (FR-ACC-05, 09)

export type ReportKey =
  | 'trial_balance'
  | 'profit_loss'
  | 'balance_sheet'
  | 'receivables'
  | 'payables'
  | 'sales_register'
  | 'expenses'
  | 'stock_ledger'

/** One report line: column values by key, plus how to show it (_level indents, _strong is bold). */
export interface ReportRow {
  _level?: number
  _strong?: boolean
  [column: string]: string | number | boolean | null | undefined
}

export interface ReportColumn {
  key: string
  /** A messages.ts key for the column title. */
  label: string
  kind: 'text' | 'money' | 'number' | 'date'
}

export interface Report {
  key: ReportKey
  from: IsoDate
  to: IsoDate
  columns: ReportColumn[]
  rows: ReportRow[]
  totals: Record<string, string | number> | null
}

// ---------------------------------------------------------------- month close (FR-ACC-06)

export interface MonthCloseState {
  closedThrough: IsoDate | null
  months: Array<{ month: string; status: 'open' | 'closed'; lines: number; debit: Poisha; credit: Poisha }>
  history: Array<{ at: string; action: 'close' | 'reopen'; through: IsoDate | null; by: string; reason: string }>
}

export type AccountOption = Named & { code: string }
