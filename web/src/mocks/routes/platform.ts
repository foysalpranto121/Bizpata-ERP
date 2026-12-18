/** Staff, roles, teams, settings, print defaults, templates, health, logs and the approvals inbox (FR-PLT, FR-MSG-02, FR-TSK-06). */
import type { ActivityRow, Approval, Assignment, PrintDefaults, Role, Settings, StaffMember, Team } from '@/api/types'
import { addDays, dhakaDay } from '@/i18n/format'
import { byId, db, logActivity, logChange, newId, nowIso, staffName, TODAY, type ApprovalRec, type AssignmentRec } from '../db'
import { PERMISSION_CATALOG } from '../seed'
import { health, printDefaults, settings, templates } from '../settingsStore'
import { check, fail, list, permissionsOf, phoneFor, requirePermission, route, takaText, type Lang, type MockSession } from '../util'
import { applyLatestPreview } from './availability'
import { decideClaim } from './work'

// ---------------------------------------------------------------- shapes

function assignmentOut(a: AssignmentRec): Assignment {
  const ref = a.kind === 'role' ? byId(db.roles, a.refId) : byId(db.teams, a.refId)
  const ar = byId(db.areas, a.areaId)
  return { id: a.id, kind: a.kind, ref: { id: a.refId, name: ref?.name ?? a.refId }, area: ar ? { id: ar.id, name: ar.name } : null, from: a.from, to: a.to, current: a.from <= TODAY && (!a.to || a.to >= TODAY) }
}

function staffOut(s: MockSession, id: string): StaffMember {
  const st = byId(db.staff, id)!
  return {
    id: st.id,
    name: st.name,
    login: st.login,
    phone: phoneFor(s, st.phone),
    riseNovaId: st.riseNovaId,
    post: st.post,
    active: st.active,
    assignments: db.assignments.filter((a) => a.staffId === st.id).sort((a, b) => b.from.localeCompare(a.from)).map(assignmentOut),
    permissions: permissionsOf(st.id),
  }
}

const isCurrent = (a: AssignmentRec) => a.from <= TODAY && (!a.to || a.to >= TODAY)
const roleOut = (id: string): Role => {
  const r = byId(db.roles, id)!
  return { id: r.id, name: r.name, permissions: r.permissions, people: db.assignments.filter((a) => a.kind === 'role' && a.refId === r.id && isCurrent(a)).length }
}
const teamOut = (id: string): Team => {
  const t = byId(db.teams, id)!
  return { id: t.id, name: t.name, parentId: t.parentId, head: t.headId ? { id: t.headId, name: staffName(t.headId) } : null, members: db.assignments.filter((a) => a.kind === 'team' && a.refId === t.id && isCurrent(a)).length }
}

const ALL_PERMISSIONS = new Set(PERMISSION_CATALOG.flatMap((m) => m.actions.map((a) => `${m.module}.${a}`)))

// ---------------------------------------------------------------- settings in words (FR-PLT-05, 10)

const PAY_LINKS = ['bkash', 'nagad', 'sslcommerz', 'banglaQr'] as const
type SettingField = Exclude<keyof Settings, 'paymentLinks'> | (typeof PAY_LINKS)[number]

/** The change log names each setting the way the settings screen does. */
const SETTING_LABEL: Array<[SettingField, string]> = [
  ['companyName', 'Company name'], ['companyAddress', 'Company address'], ['invoiceFooter', 'Invoice footer'],
  ['advanceGoodHistory', 'Advance for good history'], ['advanceWeakMinimum', 'Advance for weak or new customers'],
  ['advanceTiers', 'Advance steps by order size'], ['staleDraftDays', 'Stale draft days'], ['unlinkedAdvanceDays', 'Unlinked advance days'],
  ['otpMinutes', 'OTP minutes'], ['visitRadiusM', 'Visit radius'], ['invoiceLinkBase', 'Invoice link'],
  ['bkash', 'bKash link'], ['nagad', 'Nagad link'], ['sslcommerz', 'SSLCommerz link'], ['banglaQr', 'Bangla QR link'],
]

const isPoisha = (v: unknown) => /^\d+$/.test(String(v ?? ''))
const isLink = (v: unknown) => /^https?:\/\/[^\s/]+\S*$/.test(String(v ?? '').trim())
const bdt = (poisha: Settings['advanceGoodHistory']) => `BDT ${(Number(poisha) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`

/** Steps go up by order size, and no step asks more than its order. */
function tiersOk(tiers: unknown): boolean {
  if (!Array.isArray(tiers) || tiers.length > 5) return false
  return tiers.every((x: { above?: unknown; minimum?: unknown }, i) => {
    if (!isPoisha(x?.above) || !isPoisha(x?.minimum) || Number(x.above) <= 0 || Number(x.minimum) <= 0) return false
    if (Number(x.minimum) > Number(x.above)) return false
    return i === 0 || Number(x.above) > Number((tiers[i - 1] as { above: unknown }).above)
  })
}

function settingText(s: Settings, field: SettingField): string {
  switch (field) {
    case 'advanceGoodHistory':
    case 'advanceWeakMinimum':
      return bdt(s[field])
    case 'advanceTiers':
      return s.advanceTiers.map((x) => `above ${bdt(x.above)}: ${bdt(x.minimum)}`).join('; ') || 'none'
    case 'staleDraftDays':
    case 'unlinkedAdvanceDays':
      return `${s[field]} days`
    case 'otpMinutes':
      return `${s.otpMinutes} minutes`
    case 'visitRadiusM':
      return `${s.visitRadiusM} m`
    case 'bkash':
    case 'nagad':
    case 'sslcommerz':
    case 'banglaQr':
      return s.paymentLinks[field] || '—'
    default:
      return s[field] || '—'
  }
}

/** Office computers and phones the company has registered; anything else is flagged (FR-PLT-13). */
export const KNOWN_COMPUTERS = new Set(['PC-HQ-03', 'PC-HQ-05', 'PC-HQ-07', 'PC-STORE-01', 'PHONE-SFA-11'])

const TICK_WORDS = ['code', 'description', 'batch', 'header', 'footer'] as const
const ticksText = (t: PrintDefaults[keyof PrintDefaults]) => TICK_WORDS.filter((k) => t[k]).join(', ') || 'nothing'

export function approvalOut(a: ApprovalRec, lang: Lang): Approval {
  return {
    id: a.id,
    kind: a.kind,
    ref: a.ref,
    ...(a.amount !== undefined ? { amount: a.amount } : {}),
    ...(a.figure ? { figure: a.figure[lang] } : {}),
    notes: a.notes[lang],
    status: a.status,
    requestedBy: a.requestedBy,
    requestedAt: a.requestedAt,
    decidedBy: a.decidedBy,
    decidedAt: a.decidedAt,
    decisionNote: a.decisionNote,
    link: a.link,
  }
}

/** Who may decide each kind of request (FR-TSK-06). */
const DECIDER: Record<ApprovalRec['kind'], string> = {
  dealer_credit: 'tasks.approve',
  no_advance: 'tasks.approve',
  lc: 'tasks.approve',
  sample: 'tasks.approve',
  new_customer: 'masters.approve_customer',
  claim: 'hr.approve',
  ai_sowing: 'availability.sowing',
}

/** Approving or declining acts on the record behind the request. */
function decide(a: ApprovalRec, decision: 'approve' | 'decline', note: string, s: MockSession) {
  const by = s.staff.name
  if (a.kind === 'claim' && a.targetId) {
    decideClaim(a.targetId, decision, s, note)
  }
  Object.assign(a, { status: decision === 'approve' ? 'approved' : 'declined', decidedBy: by, decidedAt: nowIso(), decisionNote: note || null })
  const order = byId(db.orders, a.targetId)
  if (order && (a.kind === 'no_advance' || a.kind === 'dealer_credit')) {
    if (order.status === 'waiting_approval') order.status = 'draft'
    order.updatedAt = nowIso()
    order.history.push({ at: nowIso(), by, text: decision === 'approve' ? `Approved by ${by}${note ? `: ${note}` : ''}; the office can confirm` : `Declined by ${by}${note ? `: ${note}` : ''}` })
  }
  const customer = byId(db.customers, a.targetId)
  if (customer && a.kind === 'new_customer') {
    const next = decision === 'approve' ? 'approved' : 'blocked'
    logChange(by, `Customer ${customer.code}`, 'status', customer.status, next, note || (decision === 'approve' ? 'Customer approved' : 'Customer declined'))
    customer.status = next
  }
  if (customer && a.kind === 'dealer_credit' && decision === 'approve' && a.amount) {
    const needed = Math.max(customer.creditLimit, a.amount)
    if (needed !== customer.creditLimit) {
      logChange(by, `Customer ${customer.code}`, 'credit limit', takaText(customer.creditLimit), takaText(needed), note || `Approved request ${a.ref}`)
      customer.creditLimit = needed
    }
  }
  if (a.kind === 'ai_sowing' && decision === 'approve') applyLatestPreview(by)
}

// ---------------------------------------------------------------- routes

export const platformRoutes = [
  // ---------------------------------------------------------------- staff
  route('get', '/api/platform/staff', 'platform', (ctx) =>
    list(ctx, db.staff, {
      name: 'Staff',
      map: (st) => staffOut(ctx.session, st.id),
      search: (st) => `${st.name} ${st.login} ${st.post} ${st.riseNovaId} ${st.phone}`,
      filters: {
        active: (st, v) => (v === '1' ? st.active : v === '0' ? !st.active : true),
        roleId: (st, v) => db.assignments.some((a) => a.staffId === st.id && a.kind === 'role' && a.refId === v && isCurrent(a)),
        teamId: (st, v) => db.assignments.some((a) => a.staffId === st.id && a.kind === 'team' && a.refId === v && isCurrent(a)),
      },
      csv: [['Name', (st) => st.name], ['Login', (st) => st.login], ['Post', (st) => st.post], ['RiseNova ID', (st) => st.riseNovaId], ['Phone', (st) => st.phone], ['Active', (st) => (st.active ? 'yes' : 'no')]],
    }),
  { view: 'platform.staff' }),

  route('get', '/api/platform/staff/options', 'platform', () => db.staff.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, post: s.post }))),

  route('post', '/api/platform/staff', 'platform', async ({ session, body }) => {
    requirePermission(session, 'platform.staff')
    const input = await body<{ name: string; login: string; phone: string; riseNovaId: string; post: string }>()
    const login = (input.login ?? '').trim().toLowerCase()
    check({
      name: (input.name ?? '').trim().length < 3 && 'Write the full name.',
      login: !/^[a-z][a-z0-9._-]{2,}$/.test(login) && 'Login in small letters, at least 3.',
      phone: !/^01[3-9]\d{8}$/.test((input.phone ?? '').trim()) && 'A mobile number has 11 digits and starts with 01.',
      riseNovaId: (input.riseNovaId ?? '').trim().length < 3 && 'The ID on the attendance machine.',
      post: (input.post ?? '').trim().length < 2 && 'Write the post.',
    })
    if (db.staff.some((s) => s.login === login)) fail(409, 'DUPLICATE', `The login ${login} is taken.`)
    if (db.staff.some((s) => s.riseNovaId.toLowerCase() === input.riseNovaId.trim().toLowerCase())) fail(409, 'DUPLICATE', 'That RiseNova ID belongs to someone else.')
    const st = { id: newId('staff'), name: input.name.trim(), login, phone: input.phone.trim(), riseNovaId: input.riseNovaId.trim().toUpperCase(), post: input.post.trim(), location: 'Kalyanpur HQ', active: true }
    db.staff.push(st)
    logChange(session.staff.name, `Staff ${st.name}`, 'created', '—', st.post, 'New staff member')
    return staffOut(session, st.id)
  }),

  route('post', '/api/platform/staff/:id/active', 'platform', async ({ session, params, body }) => {
    requirePermission(session, 'platform.staff')
    const st = byId(db.staff, params.id) ?? fail(404, 'NOT_FOUND', 'No such person.')
    const { active, reason } = await body<{ active: boolean; reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why.' })
    if (st.id === session.staff.id && !active) fail(409, 'BAD_STATUS', 'You cannot switch off your own login.')
    logChange(session.staff.name, `Staff ${st.name}`, 'active', st.active ? 'yes' : 'no', active ? 'yes' : 'no', reason.trim())
    st.active = !!active
    return staffOut(session, st.id)
  }),

  route('post', '/api/platform/staff/:id/assignments', 'platform', async ({ session, params, body }) => {
    requirePermission(session, 'platform.staff')
    const st = byId(db.staff, params.id) ?? fail(404, 'NOT_FOUND', 'No such person.')
    const input = await body<{ kind: 'role' | 'team'; refId: string; areaId?: string; from: string; to?: string }>()
    const ref = input.kind === 'role' ? byId(db.roles, input.refId) : byId(db.teams, input.refId)
    check({
      refId: !ref && (input.kind === 'role' ? 'Choose the role.' : 'Choose the team.'),
      from: !input.from && 'Start day.',
      to: !!input.to && input.to < input.from && 'End after the start.',
      areaId: !!input.areaId && !byId(db.areas, input.areaId) && 'Choose an area.',
    })
    if (db.assignments.some((a) => a.staffId === st.id && a.kind === input.kind && a.refId === input.refId && isCurrent(a))) fail(409, 'DUPLICATE', `${st.name} already has this ${input.kind}.`)
    const a: AssignmentRec = { id: newId('as'), staffId: st.id, kind: input.kind, refId: input.refId, areaId: input.areaId || null, from: input.from, to: input.to || null }
    db.assignments.push(a)
    logChange(session.staff.name, `Staff ${st.name}`, input.kind, '—', ref!.name, `From ${a.from}${a.to ? ` to ${a.to}` : ''}`)
    return staffOut(session, st.id)
  }),

  // Assignments end; nothing is deleted (FR-PLT-02, 05).
  route('post', '/api/platform/staff/:id/assignments/:aid/end', 'platform', async ({ session, params, body }) => {
    requirePermission(session, 'platform.staff')
    const st = byId(db.staff, params.id) ?? fail(404, 'NOT_FOUND', 'No such person.')
    const a = db.assignments.find((x) => x.id === params.aid && x.staffId === st.id) ?? fail(404, 'NOT_FOUND', 'No such assignment.')
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why it ends.' })
    if (!isCurrent(a)) fail(409, 'BAD_STATUS', 'This assignment has already ended.')
    if (st.id === session.staff.id && a.kind === 'role' && byId(db.roles, a.refId)?.permissions.includes('*')) fail(409, 'BAD_STATUS', 'You cannot end your own owner role.')
    const yesterday = addDays(TODAY, -1)
    a.to = a.from > yesterday ? a.from : yesterday
    if (a.from > yesterday) a.from = yesterday
    logChange(session.staff.name, `Staff ${st.name}`, a.kind, (a.kind === 'role' ? byId(db.roles, a.refId)?.name : byId(db.teams, a.refId)?.name), `ended ${a.to}`, reason.trim())
    return staffOut(session, st.id)
  }),

  // ---------------------------------------------------------------- roles, permissions, teams
  route('get', '/api/platform/roles', 'platform', () => db.roles.map((r) => roleOut(r.id)), { view: 'platform.staff' }),

  route('post', '/api/platform/roles', 'platform', async ({ session, body }) => {
    requirePermission(session, 'platform.staff')
    const input = await body<{ id?: string; name: string; permissions: string[]; reason: string }>()
    check({ name: (input.name ?? '').trim().length < 3 && 'Name the role.', reason: (input.reason ?? '').trim().length < 3 && 'Write why it changed.' })
    const unknown = (input.permissions ?? []).filter((p) => !ALL_PERMISSIONS.has(p))
    if (unknown.length) fail(422, 'VALIDATION', `Unknown permissions: ${unknown.join(', ')}.`)
    if (input.id) {
      const r = byId(db.roles, input.id) ?? fail(404, 'NOT_FOUND', 'No such role.')
      if (r.permissions.includes('*')) fail(409, 'BAD_STATUS', 'The owner role always has every permission.')
      const added = input.permissions.filter((p) => !r.permissions.includes(p))
      const removed = r.permissions.filter((p) => !input.permissions.includes(p))
      if (added.length || removed.length) logChange(session.staff.name, `Role ${r.name}`, 'permissions', removed.length ? `−${removed.join(', ')}` : '—', added.length ? `+${added.join(', ')}` : '—', input.reason.trim())
      if (r.name !== input.name.trim()) logChange(session.staff.name, `Role ${r.name}`, 'name', r.name, input.name.trim(), input.reason.trim())
      r.name = input.name.trim()
      r.permissions = [...new Set(input.permissions)].sort()
      return roleOut(r.id)
    }
    if (db.roles.some((r) => r.name.toLowerCase() === input.name.trim().toLowerCase())) fail(409, 'DUPLICATE', 'A role with this name exists.')
    const r = { id: newId('role'), name: input.name.trim(), permissions: [...new Set(input.permissions)].sort() }
    db.roles.push(r)
    logChange(session.staff.name, `Role ${r.name}`, 'created', '—', `${r.permissions.length} permissions`, input.reason.trim())
    return roleOut(r.id)
  }),

  route('get', '/api/platform/permissions', 'platform', () => PERMISSION_CATALOG, { view: 'platform.staff' }),

  route('get', '/api/platform/teams', 'platform', () => db.teams.map((t) => teamOut(t.id))),

  route('post', '/api/platform/teams', 'platform', async ({ session, body }) => {
    requirePermission(session, 'platform.staff')
    const input = await body<{ id?: string; name: string; parentId: string | null; headId: string | null; reason: string }>()
    check({ name: (input.name ?? '').trim().length < 2 && 'Name the team.', reason: (input.reason ?? '').trim().length < 3 && 'Write why.' })
    if (input.parentId && !byId(db.teams, input.parentId)) fail(422, 'VALIDATION', 'Choose the parent team.')
    if (input.headId && !byId(db.staff, input.headId)) fail(422, 'VALIDATION', 'Choose the head.')
    if (input.id) {
      const t = byId(db.teams, input.id) ?? fail(404, 'NOT_FOUND', 'No such team.')
      // A team never sits under itself.
      for (let p = input.parentId; p; p = byId(db.teams, p)?.parentId ?? null) if (p === t.id) fail(422, 'VALIDATION', 'A team cannot sit under itself.')
      for (const [field, before, after] of [['name', t.name, input.name.trim()], ['parent', byId(db.teams, t.parentId)?.name, byId(db.teams, input.parentId)?.name], ['head', staffName(t.headId), staffName(input.headId)]] as const) {
        if ((before ?? '—') !== (after ?? '—')) logChange(session.staff.name, `Team ${t.name}`, field, before, after, input.reason.trim())
      }
      Object.assign(t, { name: input.name.trim(), parentId: input.parentId, headId: input.headId })
      return teamOut(t.id)
    }
    const t = { id: newId('team'), name: input.name.trim(), parentId: input.parentId, headId: input.headId }
    db.teams.push(t)
    logChange(session.staff.name, `Team ${t.name}`, 'created', '—', t.name, input.reason.trim())
    return teamOut(t.id)
  }),

  // ---------------------------------------------------------------- settings (FR-PLT-10)
  route('get', '/api/platform/settings', 'platform', () => settings),

  route('put', '/api/platform/settings', 'platform', async ({ session, body }) => {
    requirePermission(session, 'platform.settings')
    const input = await body<Settings & { reason: string }>()
    const whole = (v: unknown, min: number, max: number) => Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max
    const links = input.paymentLinks ?? ({} as Partial<Settings['paymentLinks']>)
    check({
      reason: (input.reason ?? '').trim().length < 3 && 'Write why the settings changed.',
      companyName: (input.companyName ?? '').trim().length < 3 && 'Company name for invoices.',
      advanceGoodHistory: !isPoisha(input.advanceGoodHistory) && 'An amount in taka.',
      advanceWeakMinimum: !isPoisha(input.advanceWeakMinimum) && 'An amount in taka.',
      advanceTiers: !tiersOk(input.advanceTiers) && 'Each step needs a bigger order than the step before, and an advance no bigger than its order.',
      staleDraftDays: !whole(input.staleDraftDays, 1, 30) && '1 to 30 days.',
      unlinkedAdvanceDays: !whole(input.unlinkedAdvanceDays, 1, 60) && '1 to 60 days.',
      otpMinutes: !whole(input.otpMinutes, 1, 30) && '1 to 30 minutes.',
      visitRadiusM: !whole(input.visitRadiusM, 20, 2000) && '20 to 2,000 metres.',
      invoiceLinkBase: !isLink(input.invoiceLinkBase) && 'A web address starting with https://.',
      paymentLinks: !PAY_LINKS.every((k) => !(links[k] ?? '').trim() || isLink(links[k])) && 'Each payment link is a web address, or empty.',
    })
    const next: Settings = {
      companyName: input.companyName.trim(),
      companyAddress: (input.companyAddress ?? '').trim(),
      invoiceFooter: (input.invoiceFooter ?? '').trim(),
      advanceGoodHistory: Number(input.advanceGoodHistory),
      advanceWeakMinimum: Number(input.advanceWeakMinimum),
      advanceTiers: input.advanceTiers.map((x) => ({ above: Number(x.above), minimum: Number(x.minimum) })),
      staleDraftDays: Number(input.staleDraftDays),
      unlinkedAdvanceDays: Number(input.unlinkedAdvanceDays),
      otpMinutes: Number(input.otpMinutes),
      visitRadiusM: Number(input.visitRadiusM),
      invoiceLinkBase: input.invoiceLinkBase.trim(),
      paymentLinks: { bkash: (links.bkash ?? '').trim(), nagad: (links.nagad ?? '').trim(), sslcommerz: (links.sslcommerz ?? '').trim(), banglaQr: (links.banglaQr ?? '').trim() },
    }
    // One change-log line per setting, in words a person reads (FR-PLT-05).
    for (const [field, label] of SETTING_LABEL) {
      const before = settingText(settings, field)
      const after = settingText(next, field)
      if (before !== after) logChange(session.staff.name, 'Settings', label, before, after, input.reason.trim())
    }
    Object.assign(settings, next)
    return settings
  }),

  route('get', '/api/platform/print-defaults', 'platform', () => printDefaults),

  route('put', '/api/platform/print-defaults', 'platform', async ({ session, body }) => {
    requirePermission(session, 'platform.settings')
    const { reason, ...input } = await body<PrintDefaults & { reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why the print defaults changed.' })
    for (const category of Object.keys(printDefaults) as Array<keyof PrintDefaults>) {
      const next = input[category]
      if (!next) continue
      const ticks = { code: !!next.code, description: !!next.description, batch: !!next.batch, header: !!next.header, footer: !!next.footer }
      const before = ticksText(printDefaults[category])
      const after = ticksText(ticks)
      if (before !== after) logChange(session.staff.name, `Print defaults · ${category[0].toUpperCase()}${category.slice(1)}`, 'shows', before, after, reason.trim())
      printDefaults[category] = ticks
    }
    return printDefaults
  }),

  route('get', '/api/messaging/templates', 'platform', () => templates),

  route('put', '/api/messaging/templates/:id', 'platform', async ({ session, params, body }) => {
    requirePermission(session, 'messaging.templates')
    const t = byId(templates, params.id) ?? fail(404, 'NOT_FOUND', 'No such template.')
    const { body: text } = await body<{ body: string }>()
    check({ body: (text ?? '').trim().length < 5 && 'Write the message.' })
    const used = [...(text ?? '').matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1])
    const unknown = used.filter((v) => !t.variables.includes(v))
    if (unknown.length) fail(422, 'VALIDATION', `Unknown variables: ${unknown.map((v) => `{${v}}`).join(', ')}.`, { fields: { body: unknown.join(', ') } })
    if (t.channel === 'sms' && text.length > 320) fail(422, 'VALIDATION', 'An SMS template stays within 320 characters.', { fields: { body: 'Too long' } })
    logChange(session.staff.name, `Template ${t.name}`, 'body', t.body, text.trim(), 'Template edited')
    Object.assign(t, { body: text.trim(), updatedBy: session.staff.name, updatedAt: nowIso() })
    return t
  }),

  // ---------------------------------------------------------------- health and module switches (FR-PLT-09)
  route('get', '/api/platform/health', 'platform', () => health, { view: 'platform.modules' }),

  route('post', '/api/platform/health/:key', 'platform', async ({ session, params, body }) => {
    requirePermission(session, 'platform.modules')
    const h = byId(health.map((x) => ({ ...x, id: x.key })), params.key) ?? fail(404, 'NOT_FOUND', 'No such module.')
    const { on, reason } = await body<{ on: boolean; reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why it is switched.' })
    if (h.key === 'platform' && !on) fail(409, 'BAD_STATUS', 'The platform module stays on; it holds the switches.')
    const entry = health.find((x) => x.key === h.key)!
    if (entry.kind === 'module') {
      if (on) db.modulesOff.delete(entry.key)
      else db.modulesOff.add(entry.key)
    }
    logChange(session.staff.name, `Module ${entry.key}`, 'status', entry.status, on ? 'working' : 'off', reason.trim())
    Object.assign(entry, { status: on ? 'working' : 'off', since: nowIso(), note: on ? '' : reason.trim() })
    return health
  }),

  // ---------------------------------------------------------------- logs (FR-PLT-05, 06)
  route('get', '/api/platform/activity', 'platform', (ctx) =>
    list(ctx, db.activity, {
      name: 'Activity log',
      map: (a): ActivityRow => ({ ...a, knownComputer: KNOWN_COMPUTERS.has(a.computer) }),
      search: (a) => `${a.officer} ${a.target} ${a.computer}`,
      filters: {
        action: (a, v) => a.action === v,
        officer: (a, v) => a.officer === v,
        refused: (a, v) => v !== '1' || a.refused,
        // Worth a look (FR-PLT-13): refused, or from a computer the company does not know.
        flagged: (a, v) => v !== '1' || a.refused || !KNOWN_COMPUTERS.has(a.computer),
      },
      date: (a) => dhakaDay(a.at),
      csv: [['Time', (a) => a.at], ['Officer', (a) => a.officer], ['Action', (a) => a.action], ['Target', (a) => a.target], ['Computer', (a) => a.computer], ['Known computer', (a) => (a.knownComputer ? 'yes' : 'no')], ['Refused', (a) => (a.refused ? 'yes' : 'no')]],
      summary: (rows) => ({ officers: [...new Set(db.activity.map((a) => a.officer))].sort(), refused: rows.filter((a) => a.refused).length }),
    }),
  { view: 'platform.logs' }),

  route('get', '/api/platform/changes', 'platform', (ctx) =>
    list(ctx, db.changes, {
      name: 'Change log',
      search: (c) => `${c.who} ${c.record} ${c.field} ${c.why}`,
      filters: { who: (c, v) => c.who === v, record: (c, v) => c.record === v },
      date: (c) => dhakaDay(c.at),
      csv: [['Time', (c) => c.at], ['Who', (c) => c.who], ['Record', (c) => c.record], ['Field', (c) => c.field], ['Before', (c) => c.before], ['After', (c) => c.after], ['Why', (c) => c.why]],
      summary: () => ({ people: [...new Set(db.changes.map((c) => c.who))].sort() }),
    }),
  { view: 'platform.logs' }),

  // ---------------------------------------------------------------- approvals inbox (FR-TSK-06)
  route('get', '/api/tasks/approvals', 'tasks', (ctx) => {
    const { session, lang, q } = ctx
    const approver = session.can('tasks.approve')
    const mine = (a: ApprovalRec) => approver || a.requestedById === session.staff.id || session.can(DECIDER[a.kind])
    const rows = [...db.approvals].filter(mine).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.requestedAt.localeCompare(a.requestedAt))
    if (q('paged') !== 'true') return rows.filter((a) => a.status === (q('status') || 'pending')).map((a) => approvalOut(a, lang))
    return list(ctx, rows, {
      name: 'Approvals',
      map: (a) => approvalOut(a, lang),
      search: (a) => `${a.ref} ${a.requestedBy} ${a.notes.en.join(' ')} ${a.notes.bn.join(' ')}`,
      filters: { status: (a, v) => v === 'all' || a.status === v, kind: (a, v) => a.kind === v, mine: (a, v) => v !== '1' || a.requestedById === session.staff.id },
      date: (a) => dhakaDay(a.requestedAt),
      csv: [['Ref', (a) => a.ref], ['Kind', (a) => a.kind], ['Status', (a) => a.status ?? ''], ['Asked by', (a) => a.requestedBy ?? ''], ['Asked at', (a) => a.requestedAt ?? ''], ['Decided by', (a) => a.decidedBy ?? '']],
    })
  }),

  // Never one's own request; a second decision is refused (FR-SAL-07, FR-TSK-06).
  route('post', '/api/tasks/approvals/:id/:decision', 'tasks', async ({ session, params, body }) => {
    const a = byId(db.approvals, params.id) ?? fail(404, 'NOT_FOUND', 'No such request.')
    const decision = params.decision
    if (decision !== 'approve' && decision !== 'decline') fail(404, 'NOT_FOUND', 'Unknown decision.')
    requirePermission(session, DECIDER[a.kind])
    if (a.status !== 'pending') fail(409, 'ALREADY_DECIDED', `${a.decidedBy ?? 'Someone'} has already decided this request.`)
    if (a.requestedById === session.staff.id) fail(403, 'SELF_APPROVAL', 'Nobody approves their own request.')
    const { note } = await body<{ note?: string }>()
    decide(a, decision as 'approve' | 'decline', (note ?? '').trim(), session)
    logActivity(session.staff.name, 'edit', `${decision === 'approve' ? 'Approved' : 'Declined'} ${a.kind} ${a.ref}`)
  }),
]
