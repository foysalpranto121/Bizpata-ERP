/** The dashboard's Seed Lots & QC panel (FR-INS-01, FR-PUR-05 to 07): GET /api/qc/overview. */
import type { IsoDate } from '@/i18n/format'
import type { Named } from './common'
import type { LotRef, LotSaleStatus } from './stock'

export type QcAttentionReason = 'recalled' | 'stopped' | 'overdue' | 'low_germination' | 'due_soon' | 'untested'

export interface QcAttentionItem {
  lot: LotRef
  status: LotSaleStatus
  reason: QcAttentionReason
  germinationPct: number | null
  retestOn: IsoDate | null
  /** Days until the retest; negative when overdue. */
  daysToRetest: number | null
}

export interface QcOverview {
  asOf: IsoDate
  lots: { total: number; open: number; stopped: number; recalled: number; withStock: number }
  /** Open lots only: overdue, due within `warningDays`, never tested. */
  retest: { overdue: number; dueSoon: number; untested: number; warningDays: number }
  /** Each open lot's newest result. */
  germination: { averagePct: number | null; low: number; thresholdPct: number }
  bulkKg: string
  packetsLeft: number
  testsLast30Days: number
  /** Most urgent first, at most 8. */
  attention: QcAttentionItem[]
  recentTests: Array<{ id: string; lot: LotRef; germinationPct: number; testedOn: IsoDate; tester: string; low: boolean }>
  /** Lowest average first. */
  byCrop: Array<{ crop: Named; averagePct: number; lots: number; low: number }>
}
