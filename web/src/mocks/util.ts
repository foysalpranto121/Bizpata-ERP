/**
 * Plumbing shared by the demo routes: sessions and permissions, phone masking, paging,
 * CSV export and the error shape of SRS 6.1.
 */
import { delay, http, HttpResponse, type JsonBodyType } from 'msw'
import { byId, db, logActivity, RuleError, type StaffRec } from './db'

export type Lang = 'en' | 'bn'

export interface MockSession {
  staff: StaffRec
  permissions: string[]
  can: (permission: string) => boolean
}

export const langOf = (request: Request): Lang => (request.headers.get('Accept-Language')?.startsWith('bn') ? 'bn' : 'en')

export const apiError = (status: number, code: string, message: string, details: unknown = null) =>
  HttpResponse.json({ error: { code, message, details: details as JsonBodyType } }, { status })

/** Each answer comes after a short wait, so loading states are visible. */
export const network = () => (import.meta.env.MODE === 'test' ? Promise.resolve() : delay(120 + Math.floor(Math.random() * 300)))

// ---------------------------------------------------------------- sessions (FR-PLT-01, 02)

/** The union of the person's current role assignments (FR-PLT-02). */
export function permissionsOf(staffId: string): string[] {
  const today = new Date().toISOString().slice(0, 10)
  const roleIds = db.assignments
    .filter((a) => a.staffId === staffId && a.kind === 'role' && a.from <= today && (!a.to || a.to >= today))
    .map((a) => a.refId)
  const all = new Set<string>()
  for (const id of roleIds) for (const p of byId(db.roles, id)?.permissions ?? []) all.add(p)
  return [...all].sort()
}

export function sessionFor(staff: StaffRec): MockSession {
  const permissions = permissionsOf(staff.id)
  return { staff, permissions, can: (p) => permissions.includes('*') || permissions.includes(p) }
}

const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

/** An unsigned token with a 12-hour expiry, shaped like the real JWT (FR-PLT-01). */
export function demoToken(staffId: string): string {
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: staffId, exp })}.demo`
}

export function sessionOf(request: Request): MockSession | null {
  const header = request.headers.get('Authorization') ?? ''
  if (!header.startsWith('Bearer ')) return null
  try {
    const payload = header.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const { sub } = JSON.parse(atob(payload)) as { sub?: string }
    const staff = byId(db.staff, sub)
    return staff?.active ? sessionFor(staff) : null
  } catch {
    return null
  }
}

export const publicSession = (s: MockSession) => ({
  staff: { id: s.staff.id, name: s.staff.name, roleTitle: s.staff.post, location: s.staff.location },
  permissions: s.permissions,
})

export function requirePermission(session: MockSession, permission: string) {
  if (!session.can(permission)) {
    logActivity(session.staff.name, 'edit', `Refused: needs ${permission}`, true)
    throw new RuleError(403, 'FORBIDDEN', `This needs the permission ${permission}.`)
  }
}

// ---------------------------------------------------------------- privacy (FR-PLT-08, NFR-SEC-02)

export const maskPhone = (phone: string) => (phone.length >= 7 ? `${phone.slice(0, 3)}*****${phone.slice(-3)}` : '*****')
export const phoneFor = (s: MockSession, phone: string) => (s.can('masters.full_numbers') ? phone : maskPhone(phone))
export const costFor = <T>(s: MockSession, value: T): T | null => (s.can('purchasing.view_costs') ? value : null)
export const supplierFor = <T>(s: MockSession, value: T): T | null => (s.can('purchasing.view_suppliers') ? value : null)

// ---------------------------------------------------------------- routes

export interface Ctx {
  request: Request
  params: Record<string, string>
  session: MockSession
  url: URL
  q: (name: string) => string
  lang: Lang
  body: <T>() => Promise<T>
}

type Method = 'get' | 'post' | 'put'

interface RouteOptions {
  /** Permission needed for every call (any one of a list); null for any logged-in person. Defaults to module.view. */
  view?: string | readonly string[] | null
}

/**
 * One demo route. A module switched off answers 503 MODULE_OFF (FR-PLT-09); a rule broken
 * answers its code (422 OVER_REAL_STOCK, 409 CUSTOMER_EXISTS…) in the SRS 6.1 shape.
 */
export function route(method: Method, path: string, module: string, handler: (ctx: Ctx) => unknown, options: RouteOptions = {}) {
  // Reading a module needs its view permission, unless the route says otherwise.
  const view = options.view === undefined ? (module === 'platform' ? null : `${module}.view`) : options.view
  const anyOf = view === null ? [] : typeof view === 'string' ? [view] : view
  return http[method](path, async ({ request, params }) => {
    await network()
    const session = sessionOf(request)
    if (!session) return apiError(401, 'UNAUTHORIZED', 'Please log in.')
    try {
      if (db.modulesOff.has(module)) throw new RuleError(503, 'MODULE_OFF', `The ${module} module is switched off for repair.`)
      const url = new URL(request.url)
      if (anyOf.length > 0 && !anyOf.some((permission) => session.can(permission))) {
        const needed = anyOf.join(' or ')
        logActivity(session.staff.name, 'open', `Refused: ${url.pathname} needs ${needed}`, true)
        throw new RuleError(403, 'FORBIDDEN', `This needs the permission ${needed}.`)
      }
      const result = await handler({
        request,
        params: params as Record<string, string>,
        session,
        url,
        q: (name) => url.searchParams.get(name) ?? '',
        lang: langOf(request),
        body: async <T,>() => (await request.json().catch(() => ({}))) as T,
      })
      if (result instanceof Response) return result
      if (result === undefined) return new HttpResponse(null, { status: 204 })
      return HttpResponse.json(result as JsonBodyType)
    } catch (error) {
      if (error instanceof RuleError) return apiError(error.status, error.code, error.message, error.details)
      throw error
    }
  })
}

export function fail(status: number, code: string, message: string, details: unknown = null): never {
  throw new RuleError(status, code, message, details)
}

/** Field problems for a 422 VALIDATION answer: { fields: { phone: "…" } }. */
export function check(fields: Record<string, string | false | null | undefined>) {
  const problems = Object.fromEntries(Object.entries(fields).filter(([, v]) => !!v)) as Record<string, string>
  if (Object.keys(problems).length) fail(422, 'VALIDATION', 'Some details are missing or wrong.', { fields: problems })
}

// ---------------------------------------------------------------- lists, paging and CSV

export interface ListOptions<T, U> {
  /** Turns a stored record into what the API sends (after masking). Search and filters see the stored record. */
  map?: (row: T) => U
  /** Text the ?q= search looks in. */
  search?: (row: T) => string
  /** ?name=value filters. */
  filters?: Record<string, (row: T, value: string) => boolean>
  /** Day used by ?from= and ?to=. */
  date?: (row: T) => string
  /** CSV columns (FR-ACC-09: UTF-8 with BOM, money in taka). */
  csv?: Array<[string, (row: U) => string | number | null | undefined]>
  /** Figures for the whole filtered list. */
  summary?: (rows: T[]) => unknown
  /** What the activity log calls this list. */
  name: string
}

export const takaText = (poisha: number) => (poisha / 100).toFixed(2)

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Filters, searches and pages a list, or answers CSV when ?format=csv (FR-PLT-11). */
export function list<T, U = T>(ctx: Ctx, rows: T[], options: ListOptions<T, U>) {
  const map = options.map ?? ((row: T) => row as unknown as U)
  const { url, session } = ctx
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
  let result = rows
  if (q && options.search) {
    const digits = q.replace(/[^0-9]/g, '')
    result = result.filter((row) => {
      const text = options.search!(row).toLowerCase()
      return text.includes(q) || (digits.length >= 4 && text.replace(/[^0-9]/g, '').includes(digits))
    })
  }
  for (const [name, test] of Object.entries(options.filters ?? {})) {
    const value = url.searchParams.get(name)
    if (value) result = result.filter((row) => test(row, value))
  }
  const from = url.searchParams.get('from')
  const to = url.searchParams.get('to')
  if (options.date && (from || to)) {
    result = result.filter((row) => {
      const day = options.date!(row).slice(0, 10)
      return (!from || day >= from) && (!to || day <= to)
    })
  }

  if (url.searchParams.get('format') === 'csv') {
    if (!session.can('reports.export')) {
      logActivity(session.staff.name, 'export', `${options.name} CSV`, true)
      fail(403, 'FORBIDDEN', 'Exports need the permission reports.export.')
    }
    logActivity(session.staff.name, 'export', `${options.name} CSV (${result.length} rows)`)
    const columns = options.csv ?? []
    const lines = [columns.map(([header]) => csvCell(header)).join(','), ...result.map((row) => {
      const mapped = map(row)
      return columns.map(([, get]) => csvCell(get(mapped))).join(',')
    })]
    return new HttpResponse(`\uFEFF${lines.join('\r\n')}\r\n`, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } })
  }

  if (q) logActivity(session.staff.name, 'search', `${options.name} “${q}”`)
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
  const pageSize = Math.min(500, Math.max(1, Number(url.searchParams.get('pageSize')) || 25))
  return {
    items: result.slice((page - 1) * pageSize, page * pageSize).map(map),
    total: result.length,
    summary: options.summary?.(result),
  }
}

export const contains = (haystack: string, needle: string) => haystack.toLowerCase().includes(needle.toLowerCase())
