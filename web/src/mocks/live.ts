/**
 * The hybrid demo's bridge to the real backend.
 *
 * With VITE_LIVE_MODULES=lots-qc the Seed Lots & QC calls (lots, bags, quality tests, recall and
 * the dashboard's QC panel) leave the browser and go to the FastAPI backend through the dev
 * server's /api proxy; every other screen keeps the in-browser demo data. Sign-in goes to the
 * backend too, so its signed token is the one every call carries: the demo routes read only the
 * person's ID from it (staff-N, the same IDs in both).
 *
 * The other demo screens still read lots and tests from the demo records (the dashboard alerts,
 * packing, sales), so after sign-in and after every change the bridge copies the backend's lot
 * statuses, tests and lot change log into those records. Lot data then agrees everywhere.
 */
import { bypass, http, HttpResponse, type HttpHandler } from 'msw'
import { anyLive, isLive } from '@/api/live'
import { byId, db, type ChangeRec, type LotRec, type TestRec } from './db'
import { apiError } from './util'

type Method = 'get' | 'post'

/** What GET /api/qc/snapshot returns (backend/app/schemas/qc.py, QcSnapshot). */
export interface LiveSnapshot {
  generatedAt: string
  lots: Array<{ id: string; lotNo: string; status: LotRec['status']; statusNote: string }>
  tests: TestRec[]
  changes: ChangeRec[]
}

/** The routes the backend serves for Seed Lots & QC, as MSW path patterns. */
export const LOTS_QC_ROUTES: ReadonlyArray<readonly [Method, string]> = [
  ['get', '/api/stock/lots'],
  ['get', '/api/stock/lots/:id'],
  ['post', '/api/stock/lots/:id/status'],
  ['get', '/api/stock/lots/:id/status-history'],
  ['get', '/api/stock/bags'],
  ['get', '/api/purchasing/quality-tests'],
  ['post', '/api/purchasing/quality-tests'],
  ['get', '/api/purchasing/recall'],
  ['get', '/api/qc/overview'],
  ['get', '/api/qc/snapshot'],
]

const OFFLINE_MESSAGE = 'The Seed Lots & QC server is not answering. Start it with: cd backend, then uv run python -m app.cli serve'

/** The backend's answer, or 503 LIVE_OFFLINE when it cannot be reached. */
async function forward(request: Request): Promise<Response> {
  let response: Response
  try {
    response = await fetch(bypass(request))
  } catch {
    return apiError(503, 'LIVE_OFFLINE', OFFLINE_MESSAGE)
  }
  // The dev proxy answers a bare 5xx (no JSON error) when nothing listens on the backend port.
  if (isOfflineAnswer(response.status, response.headers.get('Content-Type'))) return apiError(503, 'LIVE_OFFLINE', OFFLINE_MESSAGE)
  // Copy the body so the browser does not try to decode it a second time.
  const headers = new Headers(response.headers)
  headers.delete('Content-Encoding')
  headers.delete('Content-Length')
  return new HttpResponse(await response.arrayBuffer(), { status: response.status, headers })
}

export function isOfflineAnswer(status: number, contentType: string | null): boolean {
  return status >= 500 && !(contentType ?? '').includes('application/json')
}

// ---------------------------------------------------------------- keeping the demo records in step

/** Copies the backend's lot statuses, tests and lot change log into the demo records. */
export function applySnapshot(snapshot: LiveSnapshot): void {
  for (const lot of snapshot.lots) {
    const record = byId(db.lots, lot.id)
    if (record) {
      record.status = lot.status
      record.statusNote = lot.statusNote
    }
  }
  const known = (lotId: string) => byId(db.lots, lotId) !== undefined
  db.tests = snapshot.tests
    .filter((t) => known(t.lotId))
    .map((t) => ({
      id: t.id,
      lotId: t.lotId,
      germinationPct: t.germinationPct,
      purityPct: t.purityPct,
      moisturePct: t.moisturePct,
      testedOn: t.testedOn,
      tester: t.tester,
      retestOn: t.retestOn,
      note: t.note,
    }))
  // Lot changes now belong to the backend; every other change stays as the demo made it.
  const lotNos = new Set(db.lots.map((l) => `Lot ${l.lotNo}`))
  const others = db.changes.filter((c) => !c.record.startsWith('Lot ') || !lotNos.has(c.record))
  const live = snapshot.changes.filter((c) => lotNos.has(c.record)).map((c) => ({ ...c, at: new Date(c.at).toISOString() }))
  db.changes = [...live, ...others].sort((a, b) => b.at.localeCompare(a.at))
}

let syncing: Promise<void> | null = null

/** Fetches the snapshot with this token and applies it; a failure leaves the demo records as they were. */
export function syncFromBackend(token: string): Promise<void> {
  syncing ??= (async () => {
    try {
      const url = new URL('/api/qc/snapshot', globalThis.location.origin)
      const response = await fetch(bypass(url, { headers: { Authorization: `Bearer ${token}` } }))
      if (response.ok) applySnapshot((await response.json()) as LiveSnapshot)
    } catch {
      // Offline: the screens served by the backend say so themselves.
    } finally {
      syncing = null
    }
  })()
  return syncing
}

const bearer = (request: Request) => (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '')

// ---------------------------------------------------------------- handlers

function authHandlers(): HttpHandler[] {
  return [
    http.post('/api/auth/login', async ({ request }) => {
      const response = await forward(request)
      if (response.ok) {
        const body = (await response.clone().json()) as { token?: string }
        if (body.token) await syncFromBackend(body.token)
      }
      return response
    }),
    http.get('/api/auth/me', async ({ request }) => {
      const response = await forward(request)
      if (response.ok) await syncFromBackend(bearer(request))
      return response
    }),
  ]
}

function moduleHandlers(routes: ReadonlyArray<readonly [Method, string]>): HttpHandler[] {
  return routes.map(([method, path]) =>
    http[method](path, async ({ request }) => {
      const response = await forward(request)
      // A change made on the backend shows at once on the demo screens that read lots too.
      if (method === 'post' && response.ok) await syncFromBackend(bearer(request))
      return response
    }),
  )
}

/** Handlers to put before the demo ones; empty when no module is live. */
export function liveHandlers(): HttpHandler[] {
  if (!anyLive()) return []
  return [...authHandlers(), ...(isLive('lots-qc') ? moduleHandlers(LOTS_QC_ROUTES) : [])]
}
