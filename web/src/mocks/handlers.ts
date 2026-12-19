/**
 * A stand-in backend that answers in the browser, following the API contract in SRS 6.1
 * (Bearer token, { error: { code, message, details } } on failure). It keeps one set of demo
 * records in memory, so a sale made on one screen shows up in stock, dispatch and the books.
 * Never part of a production build: main.tsx loads it only when VITE_USE_MOCKS is true.
 */
import { delay, http, HttpResponse } from 'msw'
import { db, logActivity, syncCounters } from './db'
import { accountsRoutes, seedAccounts, seedBankStatement } from './routes/accounts'
import { agentRoutes } from './routes/agent'
import { availabilityRoutes, seedAvailability } from './routes/availability'
import { crmRoutes, seedCrm } from './routes/crm'
import { dispatchRoutes, seedDispatch } from './routes/dispatch'
import { insightsRoutes, seedHistory } from './routes/insights'
import { mastersRoutes } from './routes/masters'
import { platformRoutes } from './routes/platform'
import { purchasingRoutes, seedPurchasing } from './routes/purchasing'
import { qcRoutes } from './routes/qc'
import { salesRoutes, seedReturns } from './routes/sales'
import { seedResticker, stockRoutes } from './routes/stock'
import { seedWork, taskByIdRoutes, workRoutes } from './routes/work'
import { liveHandlers } from './live'
import { seed } from './seed'
import { apiError, demoToken, publicSession, sessionFor, sessionOf } from './util'

/** Every document number already used, so new ones continue after them (FR-PLT-04). */
function usedNumbers(): string[] {
  return [
    ...db.arrivals.map((a) => a.receiptNo),
    ...db.batches.map((b) => b.number),
    ...db.packingJobs.map((j) => j.number),
    ...db.repackJobs.map((j) => j.number),
    ...db.restickerJobs.map((j) => j.number),
    ...db.adjustments.map((a) => a.number),
    ...db.orders.map((o) => o.number),
    ...db.returns.map((r) => r.number),
    ...db.journal.map((j) => j.docNo),
  ]
}

// The order matters: later parts read what earlier ones made.
seed()
syncCounters(usedNumbers())
seedAvailability()
seedPurchasing()
seedReturns()
seedDispatch()
seedAccounts()
seedResticker()
seedCrm()
seedWork()
seedHistory()
seedBankStatement()
syncCounters(usedNumbers())

export const handlers = [
  // Hybrid demo: modules in VITE_LIVE_MODULES (and sign-in) go to the real backend first.
  ...liveHandlers(),

  // ---------------------------------------------------------------- auth (FR-PLT-01)
  // Demo sign-in: any password; the login picks the person ("officer" is a call-centre officer).
  // An unknown login signs in as the MD, so the demo always opens.
  http.post('/api/auth/login', async ({ request }) => {
    await delay(350)
    const body = (await request.json().catch(() => ({}))) as { login?: string; password?: string }
    const login = (body.login ?? '').trim().toLowerCase()
    if (!login || !body.password) return apiError(401, 'UNAUTHORIZED', 'Login or password is wrong.')
    const staff = db.staff.find((s) => s.login === login && s.active) ?? db.staff[0]
    logActivity(staff.name, 'login', 'Signed in')
    return HttpResponse.json({ token: demoToken(staff.id), ...publicSession(sessionFor(staff)) })
  }),

  http.get('/api/auth/me', ({ request }) => {
    const session = sessionOf(request)
    return session ? HttpResponse.json(publicSession(session)) : apiError(401, 'UNAUTHORIZED', 'Please log in.')
  }),

  ...mastersRoutes,
  ...stockRoutes,
  ...qcRoutes,
  ...availabilityRoutes,
  ...salesRoutes,
  ...dispatchRoutes,
  ...purchasingRoutes,
  ...accountsRoutes,
  ...crmRoutes,
  ...workRoutes,
  ...platformRoutes,
  ...insightsRoutes,
  ...agentRoutes,
  ...taskByIdRoutes,

  // Anything else under /api: 401 without a login, else 404 like the real backend.
  http.all('/api/*', ({ request }) =>
    sessionOf(request) ? apiError(404, 'NOT_FOUND', 'There is no such address.') : apiError(401, 'UNAUTHORIZED', 'Please log in.'),
  ),
]
