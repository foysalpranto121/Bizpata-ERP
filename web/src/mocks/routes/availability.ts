/** Shown stock, sowing windows, suitability and the AI assistant's sowing actions (FR-AVL, FR-INS-03). */
import type { AiChange, AudienceType, ShownStockCrop, ShownStockRow, SowingWindow, SuitabilityRow } from '@/api/types'
import { addDays, daysBetween, toAsciiDigits } from '@/i18n/format'
import {
  area,
  batchLeft,
  byId,
  crop,
  daysAgo,
  db,
  isoAt,
  item,
  itemCrop,
  itemName,
  logChange,
  lot,
  newId,
  nowIso,
  realStock,
  sellingBatches,
  TODAY,
  variety,
  YEAR,
} from '../db'
import { check, fail, list, requirePermission, route, type Lang, type MockSession } from '../util'
import { areaName, cropName } from './masters'

// ---------------------------------------------------------------- shown stock (FR-AVL-01 to 04, FR-ONE-01, 02)

const audienceName = (type: AudienceType, id: string) =>
  type === 'officer' ? byId(db.staff, id)?.name : type === 'team' ? byId(db.teams, id)?.name : type === 'customer' ? byId(db.customers, id)?.name : 'AI agent'

/** The rule that applies to an officer: their own, else their team's (FR-AVL-01). */
export function ruleFor(itemId: string, officerId: string | null, customerId: string | null) {
  const find = (type: AudienceType, id: string | null) => (id ? db.viewRules.find((r) => r.audienceType === type && r.audienceId === id && r.itemId === itemId) : undefined)
  if (customerId) {
    const rule = find('customer', customerId)
    if (rule) return rule
  }
  const own = find('officer', officerId)
  if (own) return own
  const team = db.assignments.find((a) => a.staffId === officerId && a.kind === 'team' && !a.to)
  return find('team', team?.refId ?? null)
}

/** Shown = real + the rule's offset, never below zero; hidden shows nothing (FR-AVL-02). */
export function shownFor(itemId: string, officerId: string | null, customerId: string | null = null): number {
  const real = realStock(itemId)
  const rule = ruleFor(itemId, officerId, customerId)
  if (!rule) return real
  return rule.hidden ? 0 : Math.max(0, real + rule.offset)
}

/** Other items selling the same packets (shared pool). */
export function sharedWith(itemId: string): string[] {
  const names = new Set<string>()
  for (const { batch } of sellingBatches(itemId)) {
    if (batch.itemId !== itemId) names.add(batch.itemId)
    for (const a of db.aliases.filter((x) => x.batchId === batch.id)) if (a.itemId !== itemId) names.add(a.itemId)
  }
  return [...names]
}

export const currentLot = (itemId: string) => {
  const next = sellingBatches(itemId).find(({ batch }) => batchLeft(batch.id) > 0)
  return next ? lot(next.batch.lotId).lotNo : null
}

/** Coming-soon packets from open purchase orders, estimated from the seed on order (FR-AVL-05). */
export const comingSoon = new Map<string, { packets: number; on: string }>()

function stockView(type: AudienceType, audienceId: string, lang: Lang): ShownStockCrop[] {
  const result: ShownStockCrop[] = []
  for (const c of db.crops) {
    const items = db.items.filter((it) => it.active && itemCrop(it.id).id === c.id)
    if (!items.length) continue
    const rows: ShownStockRow[] = items.map((it) => {
      const rule = db.viewRules.find((r) => r.audienceType === type && r.audienceId === audienceId && r.itemId === it.id)
      const real = realStock(it.id)
      const shown = rule ? (rule.hidden ? 0 : Math.max(0, real + rule.offset)) : real
      const soon = comingSoon.get(it.id)
      return {
        item: { id: it.id, name: itemName(it.id), packSize: it.packSize, code: it.code },
        real,
        shown,
        hidden: rule?.hidden ?? false,
        changed: !!rule,
        changedBy: rule?.changedBy ?? null,
        changedAt: rule?.changedAt ?? null,
        note: rule?.note ?? null,
        reviewOn: rule?.reviewOn ?? null,
        reviewPast: !!rule && rule.reviewOn < TODAY,
        sharedWith: sharedWith(it.id).map((id) => `${itemName(id)} ${item(id).packSize} g`),
        currentLot: currentLot(it.id),
        comingSoon: soon?.packets ?? 0,
        comingOn: soon?.on ?? null,
      }
    })
    // Each batch counted once, however many names it sells under (FR-ONE-01).
    const batchIds = new Set(items.flatMap((it) => sellingBatches(it.id).map(({ batch }) => batch.id)))
    const realTotal = [...batchIds].reduce((s, id) => s + batchLeft(id), 0)
    // The shown total starts from the same once-counted pool and moves only by each rule's
    // change, so with no rules it equals the real total.
    const shownTotal = Math.max(0, realTotal + rows.reduce((s, r) => s + (r.shown - r.real), 0))
    result.push({ crop: { id: c.id, name: cropName(c.id, lang) }, realTotal, shownTotal, rows })
  }
  return result
}

// ---------------------------------------------------------------- sowing windows (FR-AVL-06 to 08)

interface WindowRec {
  id: string
  varietyId: string
  districtId: string
  start: string
  end: string
  marginDays: number
  openDaysBefore: number
  closeDaysBefore: number
  note: string
  override: 'none' | 'force_open' | 'force_closed'
  version: number
}

const windows: WindowRec[] = []

/** This year's or next year's occurrence of a month-day window that is still to close. */
function occurrence(w: WindowRec) {
  for (const year of [Number(YEAR) - 1, Number(YEAR), Number(YEAR) + 1]) {
    const start = `${year}-${w.start}`
    const end = w.end >= w.start ? `${year}-${w.end}` : `${year + 1}-${w.end}`
    const opensOn = addDays(start, -w.openDaysBefore)
    const closesOn = addDays(end, -w.closeDaysBefore)
    if (closesOn >= TODAY) return { start, end, opensOn, closesOn }
  }
  const start = `${Number(YEAR) + 1}-${w.start}`
  return { start, end: `${Number(YEAR) + 1}-${w.end}`, opensOn: addDays(start, -w.openDaysBefore), closesOn: addDays(`${Number(YEAR) + 1}-${w.end}`, -w.closeDaysBefore) }
}

function windowOut(w: WindowRec, lang: Lang): SowingWindow {
  const v = variety(w.varietyId)
  const o = occurrence(w)
  const orderable = w.override === 'force_open' ? true : w.override === 'force_closed' ? false : TODAY >= o.opensOn && TODAY <= o.closesOn
  return {
    id: w.id,
    crop: { id: v.cropId, name: cropName(v.cropId, lang) },
    variety: { id: v.id, name: v.name },
    district: { id: w.districtId, name: areaName(area(w.districtId), lang) },
    start: w.start,
    end: w.end,
    marginDays: w.marginDays,
    openDaysBefore: w.openDaysBefore,
    closeDaysBefore: w.closeDaysBefore,
    note: w.note,
    override: w.override,
    orderable,
    opensOn: o.opensOn,
    closesOn: o.closesOn,
  }
}

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

function seedWindows() {
  const districts = db.areas.filter((a) => a.level === 'district').map((a) => a.id)
  const plans: Array<[string, Array<[string, string]>]> = [
    ['v-cu1', [['10-15', '12-31'], ['02-01', '04-15']]],
    ['v-cu2', [['11-01', '01-15']]],
    ['v-ch1', [['09-01', '11-15'], ['01-15', '03-15']]],
    ['v-ch2', [['09-15', '11-30']]],
    ['v-bg1', [['08-15', '10-31'], ['01-01', '02-28']]],
    ['v-pu1', [['09-15', '11-30']]],
    ['v-me1', [['01-15', '03-31']]],
    ['v-to1', [['10-01', '11-30']]],
    ['v-to2', [['10-15', '12-15']]],
    ['v-bi1', [['02-01', '05-31']]],
    ['v-wa1', [['12-15', '02-15']]],
    ['v-ok1', [['03-01', '06-30']]],
    ['v-br1', [['07-01', '09-30'], ['11-01', '12-31']]],
    ['v-ra1', [['01-01', '12-31']]],
  ]
  let n = 0
  for (const [varietyId, spans] of plans) {
    for (const [start, end] of spans) {
      for (const districtId of districts.filter((_, i) => (i + n) % 2 === 0 || i < 3)) {
        windows.push({ id: `sw-${++n}`, varietyId, districtId, start, end, marginDays: 7, openDaysBefore: 30, closeDaysBefore: 10, note: '', override: 'none', version: 1 })
      }
    }
  }
}

// ---------------------------------------------------------------- AI assistant (FR-INS-03, 04, 06)

interface ChangeRec extends Omit<AiChange, 'rows'> {
  rows: Array<{ windowId: string; key: string; before: WindowRec; after: WindowRec; versionAtPreview: number; versionAfter: number | null }>
}
const aiChanges: ChangeRec[] = []

const describe = (w: WindowRec) => `${w.start} → ${w.end} · opens ${w.openDaysBefore}d before · closes ${w.closeDaysBefore}d before${w.override === 'force_closed' ? ' · stopped' : ''}`

function preview(request: string, by: string, lang: Lang): ChangeRec {
  // Officers may type Bangla digits (১৫%); read them like English ones.
  const text = toAsciiDigits(request).toLowerCase()
  const cropHit = db.crops.find((c) => text.includes(c.name.toLowerCase()) || text.includes(c.nameBn))
  const districtHit = db.areas.find((a) => a.level === 'district' && (text.includes(a.name.toLowerCase()) || text.includes(a.nameBn)))
  const pct = Number(/(\d{1,2})\s*%/.exec(text)?.[1] ?? 18)
  const stop = /\bstop\b|বন্ধ/.test(text)
  const districtId = districtHit?.id ?? 'dist-rajshahi-d'
  const targets = windows.filter((w) => w.districtId === districtId && (!cropHit || variety(w.varietyId).cropId === cropHit.id)).slice(0, 6)
  if (!targets.length) fail(502, 'AI_BAD_ANSWER', 'The assistant found no sowing windows for that request.')
  const action: AiChange['action'] = stop ? 'sowing.stop' : 'sowing.change'
  const rows = targets.map((w) => {
    const after: WindowRec = stop ? { ...w, override: 'force_closed' } : { ...w, openDaysBefore: Math.round(w.openDaysBefore * (1 + pct / 100)) }
    return { windowId: w.id, key: `${variety(w.varietyId).name} · ${areaName(area(w.districtId), lang)}`, before: { ...w }, after, versionAtPreview: w.version, versionAfter: null }
  })
  const change: ChangeRec = {
    id: newId('ai'),
    action,
    summary: stop
      ? `Stop orders for ${cropHit?.name ?? 'all crops'} in ${area(districtId)?.name}`
      : `Open ${cropHit?.name ?? 'Rabi'} orders ${pct}% earlier in ${area(districtId)?.name}`,
    status: 'previewed',
    rows,
    effects: stop
      ? [`${rows.length} windows stop taking orders today`, 'Officers and customers in this district stop seeing these varieties']
      : [`${rows.length} windows open ${pct}% earlier`, 'Officers see these varieties sooner in the order screen'],
    warnings: rows.some((r) => r.before.override !== 'none') ? ['Some windows have an admin override; it stays as it is.'] : [],
    createdAt: nowIso(),
    appliedAt: null,
    by,
  }
  aiChanges.unshift(change)
  return change
}

const changeOut = ({ rows, ...rest }: ChangeRec): AiChange => ({ ...rest, rows: rows.map((r) => ({ key: r.key, before: describe(r.before), after: describe(r.after) })) })

/** Applies a previewed change after a person confirms it; refused if the windows moved since (FR-INS-03). */
function applyChange(change: ChangeRec, by: string): ChangeRec {
  if (change.status !== 'previewed') fail(409, 'BAD_STATUS', 'Only a previewed change can be applied.')
  for (const row of change.rows) {
    const w = byId(windows, row.windowId)!
    if (w.version !== row.versionAtPreview) fail(409, 'CHANGE_STALE', 'The windows changed since the preview. Preview again.')
  }
  for (const row of change.rows) {
    const w = byId(windows, row.windowId)!
    Object.assign(w, { openDaysBefore: row.after.openDaysBefore, override: row.after.override, version: w.version + 1 })
    row.versionAfter = w.version
    logChange(by, `Sowing window ${row.key}`, change.action, describe(row.before), describe(w), `AI change ${change.id}, confirmed by ${by}`)
  }
  change.status = 'applied'
  change.appliedAt = nowIso()
  const approval = db.approvals.find((a) => a.kind === 'ai_sowing' && a.status === 'pending')
  if (approval) Object.assign(approval, { status: 'approved', decidedBy: by, decidedAt: nowIso() })
  return change
}

/** The approvals inbox applies the newest previewed AI change when the ai_sowing request is approved. */
export function applyLatestPreview(by: string): boolean {
  const change = aiChanges.find((c) => c.status === 'previewed')
  if (!change) return false
  applyChange(change, by)
  return true
}

// ---------------------------------------------------------------- routes

export function seedAvailability() {
  seedWindows()
  // Rules from the story: retail desk sees less Chili Ulka; one past its review date.
  const rules: Array<[AudienceType, string, string, number, boolean, string, number]> = [
    ['team', 'team-cc-retail', 'it-ch1-10', -120, false, 'Keep Ulka for dealers this week', 5],
    ['team', 'team-cc-retail', 'it-me1-10', 0, true, 'Honey Gold only through dealers', 20],
    ['officer', 'staff-3', 'it-cu1-25', -40, false, 'Hold back for the Bogura dealer order', -3],
    ['ai', 'ai', 'it-to1-10', -50, false, 'AI agent offers less until the retest', 9],
    ['customer', 'cus-2', 'it-pu1-50', 30, false, 'Coming from the open packing job', 2],
  ]
  for (const [audienceType, audienceId, itemId, offset, hidden, note, reviewIn] of rules) {
    db.viewRules.push({ audienceType, audienceId, itemId, offset, hidden, note, reviewOn: addDays(TODAY, reviewIn), changedBy: 'Ibrahim Khalil', changedAt: isoAt(daysAgo(Math.abs(reviewIn) % 6 + 1), 12) })
  }
  // The AI suggestion waiting on the dashboard (approval apr-4), previewed but not applied.
  const seeded = preview('Open Rabi cucumber orders 18% earlier in Rajshahi', 'AI assistant', 'en')
  seeded.createdAt = isoAt(TODAY, 8)
}

/** The control screen shows real stock beside shown, so plain officers may not open it (NFR-SEC-02). */
function controlScreen(session: MockSession) {
  if (!session.can('stock.view')) requirePermission(session, 'availability.manage')
}

export const availabilityRoutes = [
  route('get', '/api/availability/audiences', 'availability', ({ q, session }) => {
    controlScreen(session)
    const type = q('type') as AudienceType
    if (type === 'officer') return db.staff.filter((s) => ['Call Centre Officer', 'Field Officer', 'Call Centre Head', 'Sales Coordinator'].includes(s.post)).map((s) => ({ id: s.id, name: s.name }))
    if (type === 'team') return db.teams.filter((t) => t.parentId).map((t) => ({ id: t.id, name: t.name }))
    if (type === 'customer') return db.customers.filter((c) => c.status === 'approved' && (c.category === 'dealer' || c.category === 'agent')).slice(0, 40).map((c) => ({ id: c.id, name: c.name }))
    return [{ id: 'ai', name: 'AI agent' }]
  }),

  route('get', '/api/availability/shown-stock', 'availability', ({ q, lang, session }) => {
    controlScreen(session)
    const type = q('type') as AudienceType
    const audienceId = q('audienceId')
    const name = audienceName(type, audienceId) ?? fail(404, 'NOT_FOUND', 'No such person, team or customer.')
    return { audience: { type, id: audienceId, name }, crops: stockView(type, audienceId, lang) }
  }),

  route('post', '/api/availability/rules', 'availability', async ({ session, body }) => {
    requirePermission(session, 'availability.manage')
    const input = await body<{ audienceType: AudienceType; audienceId: string; itemId: string; shown?: number; hidden?: boolean; note: string; reviewOn: string }>()
    check({
      note: (input.note ?? '').trim().length < 3 && 'Every change needs a note.',
      reviewOn: (!input.reviewOn || input.reviewOn < TODAY) && 'Pick a review date from today on.',
      shown: input.shown !== undefined && (!Number.isInteger(input.shown) || input.shown < 0) && 'Never below zero.',
    })
    const it = byId(db.items, input.itemId) ?? fail(404, 'NOT_FOUND', 'No such item.')
    const real = realStock(it.id)
    const existing = db.viewRules.find((r) => r.audienceType === input.audienceType && r.audienceId === input.audienceId && r.itemId === it.id)
    const beforeShown = existing ? (existing.hidden ? 'hidden' : String(Math.max(0, real + existing.offset))) : String(real)
    const rule = existing ?? { audienceType: input.audienceType, audienceId: input.audienceId, itemId: it.id, offset: 0, hidden: false, note: '', reviewOn: input.reviewOn, changedBy: '', changedAt: '' }
    if (input.hidden !== undefined) rule.hidden = input.hidden
    if (input.shown !== undefined) rule.offset = input.shown - real
    Object.assign(rule, { note: input.note.trim(), reviewOn: input.reviewOn, changedBy: session.staff.name, changedAt: nowIso() })
    if (!existing) db.viewRules.push(rule)
    const afterShown = rule.hidden ? 'hidden' : String(Math.max(0, real + rule.offset))
    logChange(session.staff.name, `Shown stock · ${audienceName(input.audienceType, input.audienceId)} · ${itemName(it.id)} ${it.packSize} g`, 'shown', beforeShown, afterShown, input.note)
  }),

  route('post', '/api/availability/rules/reset', 'availability', async ({ session, body }) => {
    requirePermission(session, 'availability.manage')
    const input = await body<{ audienceType: AudienceType; audienceId: string; itemId?: string }>()
    const matches = db.viewRules.filter((r) => r.audienceType === input.audienceType && r.audienceId === input.audienceId && (!input.itemId || r.itemId === input.itemId))
    for (const rule of matches) {
      db.viewRules.splice(db.viewRules.indexOf(rule), 1)
      logChange(session.staff.name, `Shown stock · ${audienceName(rule.audienceType, rule.audienceId)} · ${itemName(rule.itemId)}`, 'shown', rule.hidden ? 'hidden' : `real ${rule.offset >= 0 ? '+' : ''}${rule.offset}`, 'same as real', input.itemId ? 'Row reset' : 'Whole person reset')
    }
  }),

  // ---------------------------------------------------------------- sowing windows
  route('get', '/api/availability/sowing-windows', 'availability', (ctx) =>
    list(ctx, windows, {
      name: 'Sowing windows',
      map: (w) => windowOut(w, ctx.lang),
      search: (w) => `${variety(w.varietyId).name} ${crop(variety(w.varietyId).cropId).name} ${crop(variety(w.varietyId).cropId).nameBn} ${area(w.districtId)?.name}`,
      filters: {
        cropId: (w, v) => variety(w.varietyId).cropId === v,
        districtId: (w, v) => w.districtId === v,
        orderable: (w, v) => String(windowOut(w, 'en').orderable) === (v === '1' ? 'true' : 'false'),
      },
      csv: [['variety', (w) => w.variety.name], ['district', (w) => w.district.name], ['start', (w) => w.start], ['end', (w) => w.end], ['margin_days', (w) => w.marginDays], ['open_days', (w) => w.openDaysBefore], ['close_days', (w) => w.closeDaysBefore], ['note', (w) => w.note]],
    }),
  ),

  route('post', '/api/availability/sowing-windows', 'availability', async ({ session, body, lang }) => {
    requirePermission(session, 'availability.sowing')
    const input = await body<Omit<WindowRec, 'override' | 'version' | 'id'> & { id?: string }>()
    check({
      varietyId: !byId(db.varieties, input.varietyId) && 'Choose the variety.',
      districtId: !byId(db.areas, input.districtId) && 'Choose the district.',
      start: !MD.test(input.start ?? '') && 'Month-day like 10-15.',
      end: !MD.test(input.end ?? '') && 'Month-day like 12-31.',
      marginDays: !(input.marginDays >= 0 && input.marginDays <= 60) && '0 to 60 days.',
      openDaysBefore: !(input.openDaysBefore >= 0 && input.openDaysBefore <= 120) && '0 to 120 days.',
      closeDaysBefore: !(input.closeDaysBefore >= 0 && input.closeDaysBefore <= 60) && '0 to 60 days.',
    })
    const existing = byId(windows, input.id)
    if (existing) {
      logChange(session.staff.name, `Sowing window ${variety(existing.varietyId).name} · ${area(existing.districtId)?.name}`, 'window', describe(existing), describe({ ...existing, ...input }), 'Edited by hand')
      Object.assign(existing, input, { version: existing.version + 1 })
      return windowOut(existing, lang)
    }
    const w: WindowRec = { ...input, id: newId('sw'), note: input.note ?? '', override: 'none', version: 1 }
    windows.push(w)
    logChange(session.staff.name, `Sowing window ${variety(w.varietyId).name} · ${area(w.districtId)?.name}`, 'window', '—', describe(w), 'Added by hand')
    return windowOut(w, lang)
  }),

  route('post', '/api/availability/sowing-windows/:id/override', 'availability', async ({ session, params, body, lang }) => {
    requirePermission(session, 'availability.sowing')
    const w = byId(windows, params.id) ?? fail(404, 'NOT_FOUND', 'No such window.')
    const input = await body<{ override: WindowRec['override']; reason: string }>()
    check({ reason: (input.reason ?? '').trim().length < 3 && 'An override needs a reason.' })
    logChange(session.staff.name, `Sowing window ${variety(w.varietyId).name} · ${area(w.districtId)?.name}`, 'override', w.override, input.override, input.reason)
    w.override = input.override
    w.version++
    return windowOut(w, lang)
  }),

  route('post', '/api/availability/sowing-windows/upload', 'availability', async ({ session, body }) => {
    requirePermission(session, 'availability.sowing')
    const { csv } = await body<{ csv: string }>()
    const lines = (csv ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
    const header = (lines.shift() ?? '').toLowerCase().split(',').map((h) => h.trim())
    const col = (name: string) => header.indexOf(name)
    if (col('variety') < 0 || col('district') < 0 || col('start') < 0 || col('end') < 0) fail(422, 'STATEMENT_FORMAT', 'The file needs columns variety, district, start, end.')
    let added = 0
    let updated = 0
    const rejected: Array<{ row: number; reason: string }> = []
    lines.forEach((line, i) => {
      const cells = line.split(',').map((c) => c.trim())
      const v = db.varieties.find((x) => x.name.toLowerCase() === (cells[col('variety')] ?? '').toLowerCase())
      const d = db.areas.find((a) => a.level === 'district' && a.name.toLowerCase() === (cells[col('district')] ?? '').toLowerCase())
      const start = cells[col('start')]
      const end = cells[col('end')]
      if (!v) return rejected.push({ row: i + 2, reason: `Unknown variety “${cells[col('variety')]}”` })
      if (!d) return rejected.push({ row: i + 2, reason: `Unknown district “${cells[col('district')]}”` })
      if (!MD.test(start) || !MD.test(end)) return rejected.push({ row: i + 2, reason: 'Dates must be month-day like 10-15' })
      const num = (name: string, fallback: number) => (col(name) >= 0 && cells[col(name)] ? Number(cells[col(name)]) : fallback)
      const existing = windows.find((w) => w.varietyId === v.id && w.districtId === d.id && w.start === start)
      const values = { end, marginDays: num('margin_days', 7), openDaysBefore: num('open_days', 30), closeDaysBefore: num('close_days', 10), note: col('note') >= 0 ? cells[col('note')] ?? '' : '' }
      if (existing) {
        Object.assign(existing, values, { version: existing.version + 1 })
        updated++
      } else {
        windows.push({ id: newId('sw'), varietyId: v.id, districtId: d.id, start, ...values, override: 'none', version: 1 })
        added++
      }
    })
    logChange(session.staff.name, 'Sowing windows', 'bulk upload', '—', `${added} added, ${updated} updated`, `${rejected.length} rows rejected`)
    return { added, updated, rejected }
  }),

  route('get', '/api/availability/suitability', 'availability', ({ q, lang }) => {
    const districtId = q('districtId')
    const date = q('date') || TODAY
    const range = q('range') || '15'
    const reach = range === 'month' ? 30 : Number(range) || 15
    const rows: SuitabilityRow[] = []
    for (const w of windows.filter((x) => x.districtId === districtId)) {
      const year = Number(date.slice(0, 4))
      for (const y of [year - 1, year]) {
        const start = addDays(`${y}-${w.start}`, -w.marginDays)
        const end = addDays(w.end >= w.start ? `${y}-${w.end}` : `${y + 1}-${w.end}`, w.marginDays)
        const before = daysBetween(date, start)
        const after = daysBetween(end, date)
        const fit = date >= start && date <= end ? 'in_season' : before > 0 && before <= reach ? 'upcoming' : after > 0 && after <= reach ? 'late' : null
        if (!fit) continue
        const v = variety(w.varietyId)
        rows.push({ crop: { id: v.cropId, name: cropName(v.cropId, lang) }, variety: { id: v.id, name: v.name }, window: { start: w.start, end: w.end, marginDays: w.marginDays }, fit, daysAway: fit === 'in_season' ? 0 : fit === 'upcoming' ? before : -after })
        break
      }
    }
    const order = { in_season: 0, upcoming: 1, late: 2 }
    return rows.sort((a, b) => order[a.fit] - order[b.fit] || a.crop.name.localeCompare(b.crop.name))
  }),

  // ---------------------------------------------------------------- AI assistant: preview, apply, undo (FR-INS-03)
  route('get', '/api/insights/ai/changes', 'insights', () => aiChanges.map(changeOut)),

  route('post', '/api/insights/ai/preview', 'insights', async ({ session, body, lang, request }) => {
    requirePermission(session, 'availability.sowing')
    const { request: text } = await body<{ request: string }>()
    if (/ai\s*off/i.test(text ?? '') || request.headers.get('X-Demo-AI') === 'off') fail(503, 'AI_OFF', 'The AI computer is not connected.')
    // Preview writes nothing (FR-INS-03).
    return changeOut(preview(text ?? '', session.staff.name, lang))
  }),

  route('post', '/api/insights/ai/changes/:id/apply', 'insights', ({ session, params }) => {
    requirePermission(session, 'availability.sowing')
    const change = byId(aiChanges, params.id) ?? fail(404, 'NOT_FOUND', 'No such change.')
    return changeOut(applyChange(change, session.staff.name))
  }),

  route('post', '/api/insights/ai/changes/:id/undo', 'insights', ({ session, params }) => {
    requirePermission(session, 'availability.sowing')
    const change = byId(aiChanges, params.id) ?? fail(404, 'NOT_FOUND', 'No such change.')
    if (change.status !== 'applied') fail(409, 'BAD_STATUS', 'Only an applied change can be undone.')
    for (const row of change.rows) {
      if (byId(windows, row.windowId)!.version !== row.versionAfter) fail(409, 'CHANGED_SINCE', 'Someone edited these windows since; undo is not possible.')
    }
    for (const row of change.rows) {
      const w = byId(windows, row.windowId)!
      Object.assign(w, { openDaysBefore: row.before.openDaysBefore, override: row.before.override, version: w.version + 1 })
      logChange(session.staff.name, `Sowing window ${row.key}`, 'undo', describe(row.after), describe(w), `Undo of AI change ${change.id}`)
    }
    change.status = 'undone'
    return changeOut(change)
  }),
]

export { windows as sowingWindows, windowOut }
