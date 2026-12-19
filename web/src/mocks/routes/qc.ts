/**
 * The dashboard's Seed Lots & QC panel for the pure demo (no backend). Same rules and shape as
 * the FastAPI backend's GET /api/qc/overview (backend/app/services/qc.py); with
 * VITE_LIVE_MODULES=lots-qc the backend answers instead (see ../live.ts).
 */
import type { QcAttentionItem, QcAttentionReason, QcOverview } from '@/api/types'
import { addDays, daysBetween } from '@/i18n/format'
import { bagMg, batchLeft, db, kg, latestTest, TODAY, variety } from '../db'
import { fail, route } from '../util'
import { cropName } from './masters'
import { lotRef } from './stock'

const RETEST_WARNING_DAYS = 7
const LOW_GERMINATION_PCT = 80
const ATTENTION_LIMIT = 8
const PRIORITY: Record<QcAttentionReason, number> = { recalled: 0, stopped: 1, overdue: 2, low_germination: 3, due_soon: 4, untested: 5 }

const average = (values: number[]) => Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10

export const qcRoutes = [
  route(
    'get',
    '/api/qc/overview',
    'stock',
    ({ session, lang }): QcOverview => {
      if (!session.can('stock.view') && !session.can('purchasing.view')) fail(403, 'FORBIDDEN', 'This needs the permission stock.view or purchasing.view.')
      const day = TODAY
      const horizon = addDays(day, RETEST_WARNING_DAYS)
      const counts = { open: 0, stopped: 0, recalled: 0 }
      let overdue = 0
      let dueSoon = 0
      let untested = 0
      let low = 0
      let withStock = 0
      let bulkMg = 0
      let packets = 0
      const germination: number[] = []
      const byCrop = new Map<string, { values: number[]; low: number }>()
      const attention: QcAttentionItem[] = []

      for (const lot of [...db.lots].sort((a, b) => a.lotNo.localeCompare(b.lotNo))) {
        counts[lot.status] += 1
        const lotMg = db.bags.filter((b) => b.lotId === lot.id).reduce((s, b) => s + bagMg(b.id), 0)
        const lotPackets = db.batches.filter((b) => b.lotId === lot.id).reduce((s, b) => s + batchLeft(b.id), 0)
        bulkMg += lotMg
        packets += lotPackets
        if (lotMg > 0 || lotPackets > 0) withStock += 1
        const test = latestTest(lot.id)
        let reason: QcAttentionReason | null = null
        if (lot.status !== 'open') {
          reason = lot.status
        } else {
          if (!test) {
            untested += 1
            reason = 'untested'
          } else {
            germination.push(test.germinationPct)
            const cropId = variety(lot.varietyId).cropId
            const crop = byCrop.get(cropId) ?? { values: [], low: 0 }
            byCrop.set(cropId, crop)
            crop.values.push(test.germinationPct)
            if (test.germinationPct < LOW_GERMINATION_PCT) {
              low += 1
              crop.low += 1
              reason = 'low_germination'
            }
          }
          if (test && test.retestOn < day) {
            overdue += 1
            reason = 'overdue'
          } else if (test && test.retestOn <= horizon) {
            dueSoon += 1
            reason ??= 'due_soon'
          }
        }
        if (reason) {
          attention.push({
            lot: lotRef(lot, lang),
            status: lot.status,
            reason,
            germinationPct: test?.germinationPct ?? null,
            retestOn: test?.retestOn ?? null,
            daysToRetest: test ? daysBetween(day, test.retestOn) : null,
          })
        }
      }

      attention.sort((a, b) => PRIORITY[a.reason] - PRIORITY[b.reason] || (a.daysToRetest ?? 9999) - (b.daysToRetest ?? 9999) || a.lot.lotNo.localeCompare(b.lot.lotNo))
      const tests = [...db.tests].filter((t) => t.testedOn <= day).sort((a, b) => b.testedOn.localeCompare(a.testedOn))
      const monthAgo = addDays(day, -30)

      return {
        asOf: day,
        lots: { total: db.lots.length, ...counts, withStock },
        retest: { overdue, dueSoon, untested, warningDays: RETEST_WARNING_DAYS },
        germination: { averagePct: germination.length ? average(germination) : null, low, thresholdPct: LOW_GERMINATION_PCT },
        bulkKg: kg(bulkMg),
        packetsLeft: packets,
        testsLast30Days: tests.filter((t) => t.testedOn > monthAgo).length,
        attention: attention.slice(0, ATTENTION_LIMIT),
        recentTests: tests.slice(0, 5).map((t) => {
          const lot = db.lots.find((l) => l.id === t.lotId)!
          return { id: t.id, lot: lotRef(lot, lang), germinationPct: t.germinationPct, testedOn: t.testedOn, tester: t.tester, low: t.germinationPct < LOW_GERMINATION_PCT }
        }),
        byCrop: [...byCrop.entries()]
          .map(([cropId, c]) => ({ crop: { id: cropId, name: cropName(cropId, lang) }, averagePct: average(c.values), lots: c.values.length, low: c.low }))
          .sort((a, b) => a.averagePct - b.averagePct || a.crop.name.localeCompare(b.crop.name)),
      }
    },
    { view: null },
  ),
]
