/**
 * The hybrid demo's pieces that run without a backend: reading VITE_LIVE_MODULES, spotting an
 * offline backend, copying a backend snapshot into the demo records, and the demo's own
 * /api/qc/overview (the dashboard's Seed Lots & QC panel), which must follow the backend's rules.
 */
import { setupServer } from 'msw/node'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { isLiveScreen, parseLiveModules } from '@/api/live'
import type { QcOverview } from '@/api/types'
import { addDays } from '@/i18n/format'
import { db, latestTest, TODAY } from './db'
import { handlers } from './handlers'
import { applySnapshot, isOfflineAnswer, liveHandlers, type LiveSnapshot } from './live'

vi.stubGlobal('location', new URL('http://localhost/'))
const server = setupServer(...handlers)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())

async function overview(login: string): Promise<{ status: number; body: QcOverview }> {
  const auth = (await (await fetch('http://localhost/api/auth/login', { method: 'POST', body: JSON.stringify({ login, password: 'demo' }) })).json()) as { token: string }
  const res = await fetch('http://localhost/api/qc/overview', { headers: { Authorization: `Bearer ${auth.token}` } })
  return { status: res.status, body: (await res.json()) as QcOverview }
}

describe('live module switch', () => {
  it('reads only known module names', () => {
    expect([...parseLiveModules('lots-qc')]).toEqual(['lots-qc'])
    expect([...parseLiveModules(' Lots-QC , unknown ')]).toEqual(['lots-qc'])
    expect(parseLiveModules('').size).toBe(0)
    expect(parseLiveModules(undefined).size).toBe(0)
  })

  it('stays out of the way in the pure demo', () => {
    expect(liveHandlers()).toEqual([])
    expect(isLiveScreen('/lots/lots')).toBe(false)
  })

  it('treats a bare 5xx from the dev proxy as offline, but not the backend’s own JSON errors', () => {
    expect(isOfflineAnswer(500, 'text/plain')).toBe(true)
    expect(isOfflineAnswer(502, null)).toBe(true)
    expect(isOfflineAnswer(500, 'application/json')).toBe(false)
    expect(isOfflineAnswer(422, 'application/json')).toBe(false)
    expect(isOfflineAnswer(200, 'text/csv; charset=utf-8')).toBe(false)
  })
})

describe('the demo’s QC overview', () => {
  it('agrees with the demo records', async () => {
    const { status, body } = await overview('tariqul')
    expect(status).toBe(200)
    const open = db.lots.filter((l) => l.status === 'open')
    expect(body.lots.total).toBe(db.lots.length)
    expect(body.lots.open).toBe(open.length)
    const horizon = addDays(TODAY, 7)
    const overdue = open.filter((l) => (latestTest(l.id)?.retestOn ?? '9999') < TODAY).length
    const dueSoon = open.filter((l) => {
      const retest = latestTest(l.id)?.retestOn
      return retest !== undefined && retest >= TODAY && retest <= horizon
    }).length
    expect(body.retest).toMatchObject({ overdue, dueSoon, warningDays: 7 })
    expect(body.bulkKg).toMatch(/^\d+\.\d{3}$/)
    expect(body.attention.length).toBeLessThanOrEqual(8)
    // Most urgent first: stopped and recalled lots before any retest.
    const rank = { recalled: 0, stopped: 1, overdue: 2, low_germination: 3, due_soon: 4, untested: 5 }
    const ranks = body.attention.map((a) => rank[a.reason])
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    expect(body.recentTests.length).toBeLessThanOrEqual(5)
    const averages = body.byCrop.map((c) => c.averagePct)
    expect(averages).toEqual([...averages].sort((a, b) => a - b))
  })

  it('is open to stock or purchasing viewers only', async () => {
    expect((await overview('karim')).status).toBe(200)
    expect((await overview('rubina')).status).toBe(200)
    expect((await overview('officer')).status).toBe(403)
  })
})

describe('copying the backend snapshot into the demo records', () => {
  it('takes lot statuses, tests and lot changes, and keeps every other change', () => {
    const lot = db.lots.find((l) => l.status === 'open')!
    const otherChange = db.changes.find((c) => !c.record.startsWith('Lot '))
    const snapshot: LiveSnapshot = {
      generatedAt: new Date().toISOString(),
      lots: db.lots.map((l) => ({ id: l.id, lotNo: l.lotNo, status: l.id === lot.id ? 'stopped' : l.status, statusNote: l.id === lot.id ? 'Held for retest' : l.statusNote })),
      tests: [
        ...db.tests,
        { id: 'qt-live1', lotId: lot.id, germinationPct: 93.5, purityPct: 98, moisturePct: 6, testedOn: TODAY, tester: 'Rubina Yasmin', retestOn: addDays(TODAY, 90), note: '' },
        { id: 'qt-ghost', lotId: 'lot-unknown', germinationPct: 90, purityPct: 98, moisturePct: 6, testedOn: TODAY, tester: 'X', retestOn: addDays(TODAY, 90), note: '' },
      ],
      changes: [
        { id: 'live-ch-1', at: '2030-01-01T06:00:00+00:00', who: 'Rubina Yasmin', record: `Lot ${lot.lotNo}`, field: 'status', before: 'open', after: 'stopped', why: 'Held for retest' },
      ],
    }

    applySnapshot(snapshot)

    expect(lot.status).toBe('stopped')
    expect(lot.statusNote).toBe('Held for retest')
    expect(latestTest(lot.id)?.id).toBe('qt-live1')
    expect(db.tests.some((t) => t.id === 'qt-ghost')).toBe(false)
    expect(db.changes[0]).toMatchObject({ id: 'live-ch-1', at: '2030-01-01T06:00:00.000Z' })
    // The demo's own lot changes are replaced by the backend's; other records keep theirs.
    expect(db.changes.filter((c) => c.record.startsWith('Lot ')).map((c) => c.id)).toEqual(['live-ch-1'])
    if (otherChange) expect(db.changes).toContainEqual(otherChange)
  })
})
