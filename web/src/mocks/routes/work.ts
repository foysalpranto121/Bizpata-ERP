/** Tasks, targets, attendance, payroll, claims, loans, assets and consumables (FR-TSK-01 to 05, FR-HR-01 to 08). */
import type { Asset, AttendanceDay, AttendanceImportResult, AttendanceMonth, AttendanceStatus, Claim, Consumable, Loan, Measure, PayRecord, Priority, SalarySheet, Target, Task, TaskStatus } from '@/api/types'
import { addDays, daysBetween, formatDate, toAsciiDigits } from '@/i18n/format'
import { byId, daysAgo, db, docNo, isoAt, logActivity, logChange, newId, nowIso, orderTotal, postJournal, staffName, TODAY, type HistoryRec, type PostLine } from '../db'
import { seeded } from '../rng'
import { check, fail, list, requirePermission, route, takaText, type MockSession } from '../util'
import { crmFacts } from './crm'

const r = seeded(31337)
const T = (taka: number) => taka * 100

// ---------------------------------------------------------------- tasks (FR-TSK-01 to 03)

interface TaskRec {
  id: string
  title: string
  ownerId: string
  teamId: string | null
  givenById: string
  due: string
  priority: Priority
  status: TaskStatus
  subtasks: Array<{ id: string; title: string; done: boolean }>
  notes: HistoryRec[]
  attachments: Array<{ name: string; kind: 'photo' | 'voice' | 'file' }>
  recurrence: Task['recurrence']
  everyDays: number | null
  createdAt: string
}
const tasks: TaskRec[] = []

const taskOut = (t: TaskRec): Task => {
  const team = byId(db.teams, t.teamId)
  return {
    id: t.id,
    title: t.title,
    owner: { id: t.ownerId, name: staffName(t.ownerId) },
    team: team ? { id: team.id, name: team.name } : null,
    givenBy: { id: t.givenById, name: staffName(t.givenById) },
    due: t.due,
    priority: t.priority,
    status: t.status,
    subtasks: t.subtasks,
    notes: t.notes,
    attachments: t.attachments,
    recurrence: t.recurrence,
    everyDays: t.everyDays,
    overdue: t.status !== 'done' && t.due < TODAY,
    createdAt: t.createdAt,
  }
}

const nextDue = (t: TaskRec) =>
  t.recurrence === 'daily' ? addDays(t.due, 1) : t.recurrence === 'weekly' ? addDays(t.due, 7) : t.recurrence === 'monthly' ? addDays(t.due, 30) : addDays(t.due, t.everyDays ?? 7)

/** Team ids under a team, itself included. */
function teamTree(teamId: string): Set<string> {
  const out = new Set([teamId])
  let grew = true
  while (grew) {
    grew = false
    for (const t of db.teams) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) {
      out.add(t.id)
      grew = true
    }
  }
  return out
}

const teamMembers = (teamId: string) => {
  const tree = teamTree(teamId)
  return new Set(db.assignments.filter((a) => a.kind === 'team' && !a.to && tree.has(a.refId)).map((a) => a.staffId))
}

// ---------------------------------------------------------------- targets (FR-TSK-04, 05)

interface TargetRec {
  id: string
  parentId: string | null
  ownerType: 'company' | 'team' | 'officer'
  ownerId: string
  measure: Measure
  from: string
  to: string
  target: number
  manual: number
  hidden: boolean
  removed: boolean
  history: HistoryRec[]
}
const targets: TargetRec[] = []

function ownerSet(t: TargetRec): Set<string> | null {
  if (t.ownerType === 'company') return null
  return t.ownerType === 'team' ? teamMembers(t.ownerId) : new Set([t.ownerId])
}

function achieved(t: TargetRec): number {
  const who = ownerSet(t)
  const mine = (staffId: string) => !who || who.has(staffId)
  const orders = db.orders.filter((o) => o.status === 'confirmed' && o.date >= t.from && o.date <= t.to && mine(o.makerId))
  switch (t.measure) {
    case 'sales':
      return orders.reduce((s, o) => s + orderTotal(o), 0)
    case 'packets':
      return orders.reduce((s, o) => s + o.lines.reduce((x, l) => x + l.qty, 0), 0)
    case 'collected':
      return db.payments.filter((p) => p.date >= t.from && p.date <= t.to && (!who || (p.orderId && who.has(byId(db.orders, p.orderId)?.makerId ?? '')))).reduce((s, p) => s + p.amount, 0)
    case 'calls':
      return crmFacts.callCount(who, t.from, t.to)
    case 'new_customers':
      return db.customers.filter((c) => c.createdAt.slice(0, 10) >= t.from && c.createdAt.slice(0, 10) <= t.to && (!who || [...who].some((id) => staffName(id) === c.addedBy))).length
    case 'visits': {
      const elapsed = Math.max(0, Math.min(1, (daysBetween(t.from, TODAY) + 1) / (daysBetween(t.from, t.to) + 1)))
      return Math.round(t.target * elapsed * 0.82)
    }
    case 'manual':
      return t.manual
  }
}

function targetOut(t: TargetRec): Target {
  const name = t.ownerType === 'company' ? 'Bizpata' : t.ownerType === 'team' ? byId(db.teams, t.ownerId)?.name ?? '—' : staffName(t.ownerId)
  return {
    id: t.id,
    parentId: t.parentId,
    owner: { type: t.ownerType, id: t.ownerId, name },
    measure: t.measure,
    period: { from: t.from, to: t.to },
    target: String(t.target),
    achieved: String(achieved(t)),
    hidden: t.hidden,
    history: t.history,
  }
}

/** Children of one target never add up to more than it (FR-TSK-04). */
function checkSplit(parentId: string | null, measure: Measure, extra: number, except?: string) {
  if (!parentId) return
  const parent = byId(targets, parentId) ?? fail(422, 'VALIDATION', 'The parent target does not exist.')
  if (parent.measure !== measure) fail(422, 'TARGET_SPLIT', 'A child target measures the same thing as its parent.')
  const used = targets.filter((x) => x.parentId === parentId && !x.removed && x.id !== except).reduce((s, x) => s + x.target, 0)
  if (used + extra > parent.target) fail(422, 'TARGET_SPLIT', `Split targets would reach ${used + extra}, above the parent’s ${parent.target}.`, { parent: parent.target, used, asked: extra })
}

/** The Saturday that starts this week (weeks run Saturday to Friday). */
function weekStart(day: string) {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay()
  return addDays(day, -((dow + 1) % 7))
}

// ---------------------------------------------------------------- attendance and payroll (FR-HR-01 to 04)

interface DayRec {
  status: AttendanceStatus
  in: string | null
  out: string | null
  typed: boolean
}
const dayOverrides = new Map<string, DayRec>()
const approvedMonths = new Set<string>()
const sheetState = new Map<string, { status: 'draft' | 'approved'; maker: string; approvedBy: string | null }>()

const hash = (text: string) => [...text].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const toMin = (text: string | null) => (text && /^\d{1,2}:\d{2}$/.test(text) ? Number(text.split(':')[0]) * 60 + Number(text.split(':')[1]) : null)

/** Working days of a month up to today; Friday is the weekly holiday. */
function monthDays(month: string): string[] {
  const out: string[] = []
  for (let d = `${month}-01`; d.startsWith(month) && d <= TODAY; d = addDays(d, 1)) if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 5) out.push(d)
  return out
}

function dayRecord(staffId: string, date: string): DayRec {
  const typed = dayOverrides.get(`${staffId}|${date}`)
  if (typed) return typed
  const h = hash(`${staffId}${date}`)
  const roll = h % 100
  if (date === TODAY) return { status: 'present', in: hhmm(8 * 60 + 50 + (h % 40)), out: null, typed: false }
  if (roll < 3) return { status: 'absent', in: null, out: null, typed: false }
  if (roll < 7) return { status: 'leave', in: null, out: null, typed: false }
  if (roll < 11) return { status: 'missing', in: null, out: null, typed: false }
  return { status: 'present', in: hhmm(8 * 60 + 45 + (h % 65)), out: hhmm(17 * 60 + 30 + ((h >> 3) % 120)), typed: false }
}

function attendanceDay(staffId: string, date: string): AttendanceDay {
  const d = dayRecord(staffId, date)
  const inMin = toMin(d.in)
  const outMin = toMin(d.out)
  return { date, status: d.status, in: d.in, out: d.out, lateMin: inMin !== null ? Math.max(0, inMin - (9 * 60 + 30)) : 0, otMin: outMin !== null ? Math.max(0, outMin - 18 * 60) : 0, typed: d.typed }
}

function attendanceMonth(month: string): AttendanceMonth {
  const days = monthDays(month)
  const people = db.staff.filter((s) => s.active).map((s) => {
    const list = days.map((d) => attendanceDay(s.id, d))
    const count = (st: AttendanceStatus) => list.filter((x) => x.status === st).length
    return { staff: { id: s.id, name: s.name }, riseNovaId: s.riseNovaId, days: list, present: count('present'), absent: count('absent'), leave: count('leave'), missing: count('missing'), lateMin: list.reduce((t, x) => t + x.lateMin, 0), otMin: list.reduce((t, x) => t + x.otMin, 0) }
  })
  return { month, approved: approvedMonths.has(month), days, people }
}

const BASIC: Record<string, number> = {
  MD: 150000, 'Operations Head': 85000, 'Call Centre Head': 55000, 'Sales Coordinator': 50000, 'Accounts Officer': 42000, 'Dispatch Officer': 30000,
  'Packing Supervisor': 28000, 'Call Centre Officer': 22000, 'Field Officer': 26000, 'QC Officer': 32000, 'Purchase Officer': 38000, 'HR & Admin Officer': 36000, 'Store Keeper': 20000,
}

function payRecord(staffId: string): PayRecord {
  const s = byId(db.staff, staffId)!
  const basic = T(BASIC[s.post] ?? 25000)
  const joined = db.assignments.filter((a) => a.staffId === staffId).map((a) => a.from).sort()[0] ?? daysAgo(400)
  return {
    staff: { id: s.id, name: s.name },
    post: s.post,
    joinedOn: joined,
    leftOn: s.active ? null : TODAY,
    basic,
    allowances: Math.round(basic * 0.2),
    otRatePerHour: Math.round((basic / 26 / 8) * 1.5 / 100) * 100,
    workingDays: 26,
    method: ['Field Officer', 'Store Keeper', 'Packing Supervisor'].includes(s.post) ? 'bkash' : 'bank',
  }
}

function salarySheet(month: string): SalarySheet {
  const state = sheetState.get(month) ?? (month < TODAY.slice(0, 7) ? { status: 'approved' as const, maker: 'Selina Parvin', approvedBy: 'Tariqul Islam' } : { status: 'draft' as const, maker: 'Selina Parvin', approvedBy: null })
  const att = attendanceMonth(month)
  const lines = att.people.map((p) => {
    const pay = payRecord(p.staff.id)
    const gross = Number(pay.basic) + Number(pay.allowances)
    const unpaidCut = Math.round(gross / pay.workingDays / 100) * 100 * p.absent
    const otPay = Math.round(((p.otMin / 60) * Number(pay.otRatePerHour)) / 100) * 100
    const loanCut = loans.filter((l) => l.staffId === p.staff.id && l.amount - l.paid > 0 && l.startedOn.slice(0, 7) <= month).reduce((s, l) => s + Math.min(l.monthlyCut, l.amount - l.paid), 0)
    return { staff: p.staff, gross, unpaidDays: p.absent, unpaidCut, otPay, loanCut, otherCut: 0, net: gross - unpaidCut + otPay - loanCut, missingDays: p.missing }
  })
  return { month, status: state.status, maker: state.maker, approvedBy: state.approvedBy, lines, totalNet: lines.reduce((s, l) => s + l.net, 0) }
}

// ---------------------------------------------------------------- claims, loans, assets (FR-HR-05 to 08)

interface ClaimRec {
  id: string
  number: string
  staffId: string
  date: string
  lines: Array<{ head: string; amount: number; receipt: boolean }>
  status: Claim['status']
  approver: string | null
  note: string | null
}
interface LoanRec {
  id: string
  number: string
  staffId: string
  kind: 'loan' | 'advance'
  amount: number
  monthlyCut: number
  paid: number
  startedOn: string
}
interface AssetRec {
  id: string
  number: string
  category: string
  name: string
  purchasedOn: string
  cost: number
  lifeMonths: number
  holderId: string | null
  status: Asset['status']
  parts: Array<{ name: string; serial: string; warrantyEnd: string }>
  holders: Array<{ staffId: string | null; from: string; to: string | null }>
  attachments: string[]
  disposal: { kind: 'sold' | 'scrapped'; on: string; price: number; result: number } | null
}
const claims: ClaimRec[] = []
const loans: LoanRec[] = []
const assets: AssetRec[] = []
const consumables: Array<Consumable & { issued: Array<{ staffId: string; qty: number; date: string }> }> = []

const ASSET_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
/** 10 MB as base64. */
const ASSET_FILE_MAX_BASE64 = Math.ceil((10 * 1024 * 1024) / 3) * 4
/** Words a warranty question carries that say nothing about which asset. */
const WARRANTY_STOP = new Set(['the', 'our', 'office', 'still', 'under', 'warranty', 'failed', 'broken', 'broke', 'not', 'working', 'stopped', 'has', 'have', 'and', 'for', 'with', 'its', 'any', 'does', 'did', 'was', 'are', 'there', 'this', 'that', 'what', 'about'])

/** Assets are numbered by category prefix: PC-0001, PR-0001 (FR-HR-06). */
const ASSET_PREFIX: Record<string, string> = { Computer: 'PC', Printer: 'PR', Phone: 'PH', Vehicle: 'VH', Packing: 'PK', Store: 'ST', Office: 'OF' }
function assetNo(category: string) {
  const prefix = ASSET_PREFIX[category] ?? category.replace(/[^a-z]/gi, '').slice(0, 2).toUpperCase()
  const used = assets.filter((a) => a.number.startsWith(`${prefix}-`)).length
  return `${prefix}-${String(used + 1).padStart(4, '0')}`
}

const claimTotal = (c: ClaimRec) => c.lines.reduce((s, l) => s + l.amount, 0)
const claimOut = (c: ClaimRec): Claim => ({ id: c.id, number: c.number, staff: { id: c.staffId, name: staffName(c.staffId) }, date: c.date, lines: c.lines, total: claimTotal(c), status: c.status, approver: c.approver, note: c.note })

/** Where each kind of claimed cost is booked; anything else is a travel and field cost. */
const CLAIM_ACCOUNT: Record<string, string> = { 'Mobile bill': '5800', 'Courier for samples': '5300', 'Office supplies': '5850' }

/** An approved claim is a cost owed to the person until accounts pays it (FR-HR-05). */
function postClaimApproved(c: ClaimRec, date: string, maker: string) {
  const byAccount = new Map<string, number>()
  for (const l of c.lines) {
    const account = CLAIM_ACCOUNT[l.head] ?? '5600'
    byAccount.set(account, (byAccount.get(account) ?? 0) + l.amount)
  }
  const lines: PostLine[] = [...byAccount].map(([account, debit]) => ({ account, debit, memo: `${staffName(c.staffId)} · ${c.lines.filter((l) => (CLAIM_ACCOUNT[l.head] ?? '5600') === account).map((l) => l.head).join(', ')}` }))
  postJournal(date, 'Claim approved', c.number, [...lines, { account: '2400', credit: claimTotal(c), memo: staffName(c.staffId) }], maker)
}

function postClaimPaid(c: ClaimRec, date: string, maker: string) {
  postJournal(date, 'Claim paid', c.number, [{ account: '2400', debit: claimTotal(c), memo: staffName(c.staffId) }, { account: '1100', credit: claimTotal(c), memo: `Claim ${c.number}` }], maker)
}
const loanOut = (l: LoanRec): Loan => ({ id: l.id, number: l.number, staff: { id: l.staffId, name: staffName(l.staffId) }, kind: l.kind, amount: l.amount, monthlyCut: l.monthlyCut, paid: l.paid, left: l.amount - l.paid, startedOn: l.startedOn, status: l.amount - l.paid > 0 ? 'running' : 'settled' })

const monthNo = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1
const monthlyOf = (a: AssetRec) => Math.round(a.cost / a.lifeMonths / 100) * 100

/**
 * Straight line from the month after purchase, each month counted once it has ended
 * (FR-HR-07). A sold or scrapped asset stops at the month it left.
 */
function bookValueOf(a: AssetRec) {
  const months = Math.min(a.lifeMonths, Math.max(0, monthNo(a.disposal?.on ?? TODAY) - monthNo(a.purchasedOn) - 1))
  return months >= a.lifeMonths ? 0 : Math.max(0, a.cost - monthlyOf(a) * months)
}

function assetOut(a: AssetRec): Asset {
  return {
    id: a.id,
    number: a.number,
    category: a.category,
    name: a.name,
    purchasedOn: a.purchasedOn,
    cost: a.cost,
    lifeMonths: a.lifeMonths,
    monthlyDepreciation: monthlyOf(a),
    bookValue: a.disposal ? 0 : bookValueOf(a),
    holder: a.holderId ? { id: a.holderId, name: staffName(a.holderId) } : null,
    status: a.status,
    parts: a.parts.map((p) => ({ ...p, underWarranty: p.warrantyEnd >= TODAY })),
    holders: a.holders.map((h) => ({ name: h.staffId ? staffName(h.staffId) : null, from: h.from, to: h.to })),
    attachments: a.attachments,
    disposal: a.disposal,
  }
}

/** Decides a claim; used by the HR screen and by the approvals inbox. */
export function decideClaim(claimId: string, decision: 'approve' | 'decline', s: MockSession, note = '') {
  const c = byId(claims, claimId) ?? fail(404, 'NOT_FOUND', 'No such claim.')
  if (c.status !== 'pending') fail(409, 'ALREADY_DECIDED', `Claim ${c.number} is already ${c.status}.`)
  if (c.staffId === s.staff.id) fail(403, 'SELF_APPROVAL', 'Nobody approves their own claim.')
  // The person sees why their claim was turned down.
  if (decision === 'decline') check({ note: (note ?? '').trim().length < 3 && 'Say why it is declined.' })
  if (decision === 'approve') postClaimApproved(c, TODAY, s.staff.name)
  c.status = decision === 'approve' ? 'approved' : 'declined'
  c.approver = s.staff.name
  c.note = (note ?? '').trim() || null
  const approval = db.approvals.find((a) => a.kind === 'claim' && a.targetId === c.id && a.status === 'pending')
  if (approval) Object.assign(approval, { status: c.status === 'approved' ? 'approved' : 'declined', decidedBy: s.staff.name, decidedAt: nowIso(), decisionNote: c.note })
  return c
}

// ---------------------------------------------------------------- figures for the MD's agent

/** Team figures the floating agent reads (FR-INS-09); nothing here writes. */
export const workFacts = {
  attendanceOn: (day: string) => {
    const days = db.staff.filter((s) => s.active).map((s) => attendanceDay(s.id, day))
    const count = (st: AttendanceStatus) => days.filter((d) => d.status === st).length
    return { people: days.length, present: count('present'), absent: count('absent'), leave: count('leave'), missing: count('missing'), late: days.filter((d) => d.lateMin > 0).length }
  },
  tasks: () => {
    const open = tasks.filter((t) => t.status !== 'done')
    return {
      open: open.length,
      overdue: open.filter((t) => t.due < TODAY).map((t) => ({ title: t.title, owner: staffName(t.ownerId), due: t.due })),
      byStatus: (['todo', 'in_progress', 'submitted', 'done'] as const).map((status) => ({ status, count: tasks.filter((t) => t.status === status).length })),
    }
  },
  pendingClaims: () => claims.filter((c) => c.status === 'pending').map((c) => ({ number: c.number, staff: staffName(c.staffId), total: claimTotal(c) })),
}

// ---------------------------------------------------------------- seed

export function seedWork() {
  const people = db.staff.map((s) => s.id)
  const titles: Array<[string, string[]]> = [
    ['Call all Rajshahi dealers about the cucumber push', ['Make the list', 'Call 12 dealers', 'Report orders']],
    ['Retest Chili Ulka lot before more packing', ['Take 3 samples', 'Germination test', 'Enter result']],
    ['Count Cold room 1 bags', ['Weigh each bag', 'Enter differences']],
    ['Prepare Rabi price list for dealers', []],
    ['Follow up Bogura complaint about Bijli', ['Visit farmer', 'Photos of the field', 'Write report']],
    ['Settle Pathao COD for last week', []],
    ['Train new officers on the order screen', ['Book the room', 'Run the session']],
    ['Send payment reminders to weak customers', []],
    ['Clean the packing area before the new lot', []],
    ['Fix the address list for Sylhet customers', []],
    ['Reply to website reviews', []],
    ['Check the invoice printer toner', []],
  ]
  for (let i = 0; i < 30; i++) {
    const [title, subs] = titles[i % titles.length]
    const ownerId = i % 5 === 0 ? 'staff-3' : r.pick(people.slice(1))
    const givenById = i % 7 === 0 ? ownerId : r.pick(['staff-1', 'staff-2', 'staff-4', 'staff-5'])
    const status: TaskStatus = (['todo', 'todo', 'in_progress', 'submitted', 'done'] as TaskStatus[])[i % 5]
    const created = isoAt(daysAgo(r.int(1, 20)), r.int(9, 16))
    tasks.push({
      id: `task-${i + 1}`,
      title: i < titles.length ? title : `${title} (${i})`,
      ownerId,
      teamId: db.assignments.find((a) => a.staffId === ownerId && a.kind === 'team' && !a.to)?.refId ?? null,
      givenById,
      due: addDays(TODAY, r.int(-5, 10)),
      priority: (['low', 'normal', 'normal', 'high', 'urgent'] as Priority[])[r.int(0, 4)],
      status,
      subtasks: subs.map((s, k) => ({ id: `st-${i}-${k}`, title: s, done: status === 'done' || (status !== 'todo' && k === 0) })),
      notes: status === 'todo' ? [] : [{ at: created, by: staffName(ownerId), text: status === 'submitted' ? 'Done, please check' : 'Started' }],
      attachments: i % 4 === 0 ? [{ name: 'field-photo.jpg', kind: 'photo' }] : i % 6 === 0 ? [{ name: 'voice-note.m4a', kind: 'voice' }] : [],
      recurrence: i % 9 === 0 ? 'weekly' : i % 11 === 0 ? 'daily' : 'none',
      everyDays: null,
      createdAt: created,
    })
  }

  // Targets: company → teams → officers, month and week.
  const monthFrom = `${TODAY.slice(0, 7)}-01`
  const monthTo = addDays(`${addDays(monthFrom, 32).slice(0, 7)}-01`, -1)
  const wFrom = weekStart(TODAY)
  const wTo = addDays(wFrom, 6)
  const add = (parentId: string | null, ownerType: TargetRec['ownerType'], ownerId: string, measure: Measure, from: string, to: string, target: number, hidden = false) => {
    const t: TargetRec = { id: newId('tg'), parentId, ownerType, ownerId, measure, from, to, target, manual: 0, hidden, removed: false, history: [{ at: isoAt(from, 9), by: 'Tariqul Islam', text: `Set to ${measure === 'sales' || measure === 'collected' ? `৳${takaText(target)}` : target}` }] }
    targets.push(t)
    return t.id
  }
  // Sized to the demo's order volume, so some targets are met, some on track and some behind.
  const company = add(null, 'company', 'company', 'sales', monthFrom, monthTo, T(600000))
  const cc = add(company, 'team', 'team-cc', 'sales', monthFrom, monthTo, T(240000))
  const field = add(company, 'team', 'team-field', 'sales', monthFrom, monthTo, T(180000))
  add(company, 'team', 'team-sales', 'sales', monthFrom, monthTo, T(120000))
  for (const [id, amount] of [['staff-9', 60000], ['staff-10', 60000], ['staff-18', 50000], ['staff-3', 45000]] as const) add(cc, 'officer', id, 'sales', monthFrom, monthTo, T(amount))
  for (const id of ['staff-11', 'staff-12', 'staff-16']) add(field, 'officer', id, 'sales', monthFrom, monthTo, T(55000))
  const calls = add(null, 'team', 'team-cc', 'calls', wFrom, wTo, 170)
  for (const id of ['staff-3', 'staff-9', 'staff-10', 'staff-18']) add(calls, 'officer', id, 'calls', wFrom, wTo, 40)
  add(null, 'company', 'company', 'collected', monthFrom, monthTo, T(250000))
  add(null, 'team', 'team-field', 'visits', wFrom, wTo, 60)
  add(null, 'officer', 'staff-3', 'new_customers', monthFrom, monthTo, 8, true)

  // Months before this one are approved; this month's attendance is open.
  for (let m = 1; m <= 6; m++) {
    const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - m)
    approvedMonths.add(d.toISOString().slice(0, 7))
  }

  // Claims, loans, assets, consumables.
  const heads = ['Travel', 'Fuel', 'Mobile bill', 'Meals on field visit', 'Courier for samples']
  for (let i = 0; i < 12; i++) {
    const staffId = r.pick(['staff-11', 'staff-12', 'staff-16', 'staff-5', 'staff-3', 'staff-7'])
    const status: Claim['status'] = i < 4 ? 'pending' : i < 9 ? 'paid' : i < 11 ? 'approved' : 'declined'
    const c: ClaimRec = { id: `clm-${i + 1}`, number: docNo('CL', 4), staffId, date: daysAgo(r.int(1, 25)), lines: Array.from({ length: r.int(1, 3) }, () => ({ head: r.pick(heads), amount: T(r.int(2, 30) * 50), receipt: r.chance(0.7) })), status, approver: status === 'pending' ? null : 'Ibrahim Khalil', note: status === 'declined' ? 'The same trip is on an earlier claim.' : null }
    claims.push(c)
    if (status === 'approved' || status === 'paid') postClaimApproved(c, c.date, 'Ibrahim Khalil')
    if (status === 'paid') postClaimPaid(c, addDays(c.date, 1) > TODAY ? TODAY : addDays(c.date, 1), 'Mahmuda Khatun')
    if (status === 'pending') {
      db.approvals.push({ id: newId('apr'), kind: 'claim', ref: c.number, amount: claimTotal(c), notes: { en: [`${staffName(staffId)} · ${c.lines.map((l) => l.head).join(', ')}`], bn: [`${staffName(staffId)} · ${c.lines.length}টি খরচ`] }, status: 'pending', requestedBy: staffName(staffId), requestedById: staffId, requestedAt: isoAt(c.date, 17), decidedBy: null, decidedAt: null, decisionNote: null, link: '/hr/claims', targetId: c.id })
    }
  }
  const loanPlan: Array<[string, 'loan' | 'advance', number, number, number]> = [['staff-17', 'loan', 60000, 5000, 4], ['staff-9', 'advance', 10000, 5000, 1], ['staff-12', 'loan', 120000, 10000, 7], ['staff-7', 'advance', 8000, 8000, 2]]
  for (const [staffId, kind, amount, cut, monthsAgo] of loanPlan) {
    const paid = Math.min(amount, cut * Math.max(0, monthsAgo - 1))
    loans.push({ id: newId('ln'), number: docNo('LN', 4), staffId, kind, amount: T(amount), monthlyCut: T(cut), paid: T(paid), startedOn: daysAgo(monthsAgo * 30) })
  }
  const assetPlan: Array<[string, string, number, number, number, string | null, Array<[string, string, number]>]> = [
    ['Computer', 'Dell Latitude 5440 laptop', 128000, 36, 280, 'staff-6', [['Battery', 'DL-BT-55102', 380], ['Charger', 'DL-CH-1180', 85]]],
    ['Computer', 'HP ProDesk 400 (call desk 1)', 78000, 48, 410, 'staff-3', [['Monitor', 'HP-MN-77341', 650], ['SSD 512 GB', 'SS-870-51209', 1095]]],
    ['Printer', 'Epson LQ-310 invoice printer', 32000, 36, 190, 'staff-7', [['Print head', 'EP-PH-30981', 540]]],
    ['Printer', 'HP LaserJet M211 office printer', 26500, 36, 120, 'staff-15', [['Fuser', 'HP-FS-21177', 610], ['Toner drum', 'HP-DR-118', 30]]],
    ['Phone', 'Samsung A15 (field)', 22000, 24, 300, 'staff-11', [['Screen', 'SM-SC-1501', 65]]],
    ['Phone', 'Samsung A15 (field)', 22000, 24, 300, 'staff-12', [['Screen', 'SM-SC-1502', 65]]],
    ['Vehicle', 'Honda Livo 110 motorbike', 162000, 60, 520, 'staff-16', [['Battery', 'HN-BT-44120', 160]]],
    ['Packing', 'Band sealer machine', 46000, 60, 600, 'staff-8', [['Heating element', 'BS-HE-0910', 95]]],
    ['Packing', 'Digital scale 30 kg', 18500, 48, 700, 'staff-17', [['Load cell', 'DS-LC-3007', 240]]],
    ['Store', 'Cold room compressor', 385000, 96, 900, 'staff-17', [['Compressor', 'CR-CP-88211', 1200]]],
    ['Office', 'Air conditioner 1.5 ton', 72000, 72, 450, 'staff-15', [['Compressor', 'AC-CP-55190', 1350]]],
    ['Computer', 'Old desktop (spare)', 42000, 36, 1300, null, []],
  ]
  assetPlan.forEach(([category, name, cost, life, age, holderId, parts], i) => {
    const purchasedOn = daysAgo(age)
    const number = assetNo(category)
    // The spare desktop served call desk 1 until the HP ProDesk replaced it.
    const holders = i === 11 ? [{ staffId: 'staff-3', from: purchasedOn, to: daysAgo(410) }, { staffId: null, from: daysAgo(410), to: null }] : [{ staffId: holderId, from: purchasedOn, to: null }]
    assets.push({
      id: `ast-${i + 1}`, number, category, name, purchasedOn, cost: T(cost), lifeMonths: life, holderId, status: holderId ? 'in_use' : 'in_store',
      parts: parts.map(([pn, serial, warrantyDays]) => ({ name: pn, serial, warrantyEnd: addDays(purchasedOn, warrantyDays) })),
      holders, attachments: [`${number}-invoice.pdf`, ...(parts.length ? [`${number}-warranty-card.jpg`] : [])], disposal: null,
    })
  })
  const cons: Array<[string, string, number, number, number]> = [['A4 paper (ream)', 'ream', 38, 12, 52000], ['Invoice printer ribbon', 'piece', 9, 4, 45000], ['Sealing tape roll', 'roll', 64, 30, 8500], ['Packet stickers (1,000)', 'roll', 22, 9, 65000], ['Toner cartridge', 'piece', 2, 1, 580000]]
  cons.forEach(([name, unit, inStock, issuedThisMonth, costEach], i) => consumables.push({ id: `cs-${i + 1}`, name, unit, inStock, issuedThisMonth, costEach, issued: [] }))
}

// ---------------------------------------------------------------- routes

const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent']
const MEASURES: Measure[] = ['sales', 'packets', 'collected', 'calls', 'visits', 'new_customers', 'manual']
const parsePoisha = (text: unknown) => {
  const v = toAsciiDigits(String(text ?? '')).trim()
  return /^\d+$/.test(v) ? Number(v) : NaN
}
const getTask = (id: string) => byId(tasks, id) ?? fail(404, 'NOT_FOUND', 'No such task.')
const STATUS_WORDS: Record<'en' | 'bn', Record<TaskStatus, string>> = {
  en: { todo: 'To do', in_progress: 'In progress', submitted: 'Submitted', done: 'Done' },
  bn: { todo: 'করতে হবে', in_progress: 'চলছে', submitted: 'জমা দেওয়া হয়েছে', done: 'সম্পন্ন' },
}

export const workRoutes = [
  // ---------------------------------------------------------------- tasks
  route('get', '/api/tasks', 'tasks', (ctx) => {
    const me = ctx.session.staff.id
    const seesAll = ctx.session.can('tasks.approve')
    const rows = tasks.filter((t) => seesAll || t.ownerId === me || t.givenById === me).sort((a, b) => a.due.localeCompare(b.due))
    return list(ctx, rows, {
      name: 'Tasks',
      map: taskOut,
      search: (t) => `${t.title} ${staffName(t.ownerId)}`,
      filters: {
        status: (t, v) => v === 'all' || (v === 'open' ? t.status !== 'done' : t.status === v),
        owner: (t, v) => (v === 'me' ? t.ownerId === me : t.ownerId === v),
        givenBy: (t, v) => (v === 'me' ? t.givenById === me : t.givenById === v),
        priority: (t, v) => t.priority === v,
        overdue: (t, v) => v !== '1' || (t.status !== 'done' && t.due < TODAY),
        // A team's tasks include its sub-teams' (FR-TSK-02).
        teamId: (t, v) => !!t.teamId && teamTree(v).has(t.teamId),
      },
      csv: [['Task', (t) => t.title], ['Owner', (t) => t.owner.name], ['Given by', (t) => t.givenBy.name], ['Due', (t) => t.due], ['Priority', (t) => t.priority], ['Status', (t) => t.status]],
    })
  }),

  route('post', '/api/tasks', 'tasks', async ({ session, body }) => {
    requirePermission(session, 'tasks.edit')
    const input = await body<{ title: string; ownerId: string; teamId?: string; due: string; priority: Priority; subtasks: string[]; recurrence: Task['recurrence']; everyDays?: number; note?: string }>()
    check({
      title: (input.title ?? '').trim().length < 4 && 'Say what needs doing.',
      ownerId: !byId(db.staff, input.ownerId) && 'Who does it?',
      due: (!input.due || input.due < TODAY) && 'Due from today on.',
      priority: !PRIORITIES.includes(input.priority) && 'Choose a priority.',
      everyDays: input.recurrence === 'every_n' && !(Number(input.everyDays) >= 2) && 'Every how many days?',
    })
    if (input.ownerId !== session.staff.id && !session.can('tasks.approve')) fail(403, 'FORBIDDEN', 'Officers give tasks only to themselves.')
    const t: TaskRec = {
      id: newId('task'), title: input.title.trim(), ownerId: input.ownerId, teamId: input.teamId || (db.assignments.find((a) => a.staffId === input.ownerId && a.kind === 'team' && !a.to)?.refId ?? null),
      givenById: session.staff.id, due: input.due, priority: input.priority, status: 'todo',
      subtasks: (input.subtasks ?? []).map((s) => s.trim()).filter(Boolean).map((s) => ({ id: newId('st'), title: s, done: false })),
      notes: input.note?.trim() ? [{ at: nowIso(), by: session.staff.name, text: input.note.trim() }] : [], attachments: [],
      recurrence: input.recurrence ?? 'none', everyDays: input.recurrence === 'every_n' ? Number(input.everyDays) : null, createdAt: nowIso(),
    }
    tasks.unshift(t)
    return taskOut(t)
  }),

  // The owner works and submits; the giver (or a senior) marks it done, never the owner alone (FR-TSK-02).
  route('post', '/api/tasks/:id/status', 'tasks', async ({ session, params, body, lang }) => {
    requirePermission(session, 'tasks.edit')
    const t = getTask(params.id)
    const { status, note } = await body<{ status: TaskStatus; note?: string }>()
    const me = session.staff.id
    if (!['todo', 'in_progress', 'submitted', 'done'].includes(status)) fail(422, 'VALIDATION', 'Unknown status.')
    if (t.status === 'done') fail(409, 'ALREADY_DECIDED', 'This task is already done.')
    if (status === 'done') {
      const mayClose = t.givenById === me || (session.can('tasks.approve') && t.ownerId !== me)
      if (!mayClose) fail(403, 'SELF_APPROVAL', 'The person who gave the task marks it done.')
    } else if (t.ownerId !== me && t.givenById !== me && !session.can('tasks.approve')) {
      fail(403, 'FORBIDDEN', 'Only the owner moves this task.')
    }
    const word = STATUS_WORDS[lang === 'bn' ? 'bn' : 'en'][status]
    t.notes.push({ at: nowIso(), by: session.staff.name, text: note?.trim() ? `${word}: ${note.trim()}` : lang === 'bn' ? `অবস্থা এখন ${word}` : `Moved to ${word}` })
    t.status = status
    if (status === 'done' && t.recurrence !== 'none') {
      const next: TaskRec = { ...t, id: newId('task'), due: nextDue(t), status: 'todo', notes: [], subtasks: t.subtasks.map((s) => ({ ...s, id: newId('st'), done: false })), createdAt: nowIso() }
      tasks.unshift(next)
    }
    return taskOut(t)
  }),

  route('post', '/api/tasks/:id/subtasks/:sid', 'tasks', ({ session, params }) => {
    requirePermission(session, 'tasks.edit')
    const t = getTask(params.id)
    const s = t.subtasks.find((x) => x.id === params.sid) ?? fail(404, 'NOT_FOUND', 'No such step.')
    if (t.status === 'done') fail(409, 'ALREADY_DECIDED', 'This task is already done.')
    s.done = !s.done
    return taskOut(t)
  }),

  route('post', '/api/tasks/:id/notes', 'tasks', async ({ session, params, body }) => {
    requirePermission(session, 'tasks.edit')
    const t = getTask(params.id)
    const { text } = await body<{ text: string }>()
    check({ text: (text ?? '').trim().length < 2 && 'Write the note.' })
    t.notes.push({ at: nowIso(), by: session.staff.name, text: text.trim() })
    return taskOut(t)
  }),

  // ---------------------------------------------------------------- targets
  route('get', '/api/tasks/targets', 'tasks', ({ session, q }) => {
    const period = q('period')
    const me = session.staff.id
    const manager = session.can('tasks.targets')
    const myTeams = new Set(db.assignments.filter((a) => a.staffId === me && a.kind === 'team' && !a.to).map((a) => a.refId))
    return targets
      .filter((t) => !t.removed)
      .filter((t) => !period || (period === 'week' ? daysBetween(t.from, t.to) <= 7 : daysBetween(t.from, t.to) > 7))
      .filter((t) => manager || (!t.hidden && (t.ownerType === 'company' || (t.ownerType === 'officer' && t.ownerId === me) || (t.ownerType === 'team' && myTeams.has(t.ownerId)))))
      .map(targetOut)
  }),

  route('post', '/api/tasks/targets', 'tasks', async ({ session, body }) => {
    requirePermission(session, 'tasks.targets')
    const input = await body<{ parentId: string | null; ownerType: 'team' | 'officer'; ownerId: string; measure: Measure; from: string; to: string; target: string }>()
    const value = parsePoisha(input.target)
    check({
      ownerId: !(input.ownerType === 'team' ? byId(db.teams, input.ownerId) : byId(db.staff, input.ownerId)) && 'Choose who it is for.',
      measure: !MEASURES.includes(input.measure) && 'What is measured?',
      from: !input.from && 'Start day.',
      to: (!input.to || input.to < input.from) && 'End after the start.',
      target: !(value > 0) && 'Write the target.',
    })
    checkSplit(input.parentId, input.measure, value)
    const twin = targets.find((x) => !x.removed && x.ownerType === input.ownerType && x.ownerId === input.ownerId && x.measure === input.measure && x.from <= input.to && input.from <= x.to)
    if (twin) fail(409, 'DUPLICATE', 'They already have a target for this measure in that period; change it instead.')
    const t: TargetRec = { id: newId('tg'), parentId: input.parentId, ownerType: input.ownerType, ownerId: input.ownerId, measure: input.measure, from: input.from, to: input.to, target: value, manual: 0, hidden: false, removed: false, history: [{ at: nowIso(), by: session.staff.name, text: `Set to ${value}` }] }
    targets.push(t)
    return targetOut(t)
  }),

  route('post', '/api/tasks/targets/:id', 'tasks', async ({ session, params, body }) => {
    requirePermission(session, 'tasks.targets')
    const t = byId(targets, params.id) ?? fail(404, 'NOT_FOUND', 'No such target.')
    const input = await body<{ target?: string; hidden?: boolean; removed?: boolean; reason: string }>()
    check({ reason: (input.reason ?? '').trim().length < 3 && 'Write why it changed.' })
    if (input.target !== undefined) {
      const value = parsePoisha(input.target)
      if (!(value > 0)) fail(422, 'VALIDATION', 'Write the target.', { fields: { target: 'Amount' } })
      checkSplit(t.parentId, t.measure, value, t.id)
      const children = targets.filter((x) => x.parentId === t.id && !x.removed).reduce((s, x) => s + x.target, 0)
      if (children > value) fail(422, 'TARGET_SPLIT', `Its split targets already add up to ${children}.`, { used: children })
      t.history.push({ at: nowIso(), by: session.staff.name, text: `Target ${t.target} → ${value}: ${input.reason.trim()}` })
      t.target = value
    }
    if (input.hidden !== undefined && input.hidden !== t.hidden) {
      t.hidden = input.hidden
      t.history.push({ at: nowIso(), by: session.staff.name, text: `${input.hidden ? 'Hidden from' : 'Shown to'} the officer: ${input.reason.trim()}` })
    }
    if (input.removed) {
      t.removed = true
      t.history.push({ at: nowIso(), by: session.staff.name, text: `Removed: ${input.reason.trim()}` })
    }
    return targetOut(t)
  }),

  // ---------------------------------------------------------------- attendance and payroll
  route('get', '/api/hr/attendance', 'hr', ({ q }) => {
    const month = /^\d{4}-\d{2}$/.test(q('month')) ? q('month') : TODAY.slice(0, 7)
    return attendanceMonth(month)
  }),

  // A RiseNova export: ID, date, in, out (FR-HR-01).
  route('post', '/api/hr/attendance/import', 'hr', async ({ session, body }): Promise<AttendanceImportResult> => {
    requirePermission(session, 'hr.edit')
    const { month, fileName, content } = await body<{ month: string; fileName: string; content: string }>()
    if (approvedMonths.has(month)) fail(409, 'APPROVED_MONTH', `Attendance for ${month} is approved and cannot change.`)
    const rows = (content ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
    const header = (rows.shift() ?? '').split(',').map((h) => h.trim())
    const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h.toLowerCase().includes(n)))
    const iId = find('id', 'employee', 'risenova')
    const iDate = find('date')
    const iIn = find('in', 'first')
    const iOut = find('out', 'last')
    if (iId < 0 || iDate < 0) fail(422, 'STATEMENT_FORMAT', 'The file needs an ID column and a date column.')
    const unknown = new Set<string>()
    let matched = 0
    for (const row of rows) {
      const cells = row.split(',').map((c) => c.trim())
      const staff = db.staff.find((s) => s.riseNovaId.toLowerCase() === (cells[iId] ?? '').toLowerCase())
      const date = toAsciiDigits(cells[iDate] ?? '')
      if (!staff) {
        if (cells[iId]) unknown.add(cells[iId])
        continue
      }
      if (!date.startsWith(month)) continue
      // A day typed by hand is a correction; a later machine file does not undo it.
      if (dayOverrides.get(`${staff.id}|${date}`)?.typed) continue
      const inT = iIn >= 0 ? cells[iIn] || null : null
      const outT = iOut >= 0 ? cells[iOut] || null : null
      dayOverrides.set(`${staff.id}|${date}`, { status: inT || outT ? 'present' : 'missing', in: inT, out: outT, typed: false })
      matched++
    }
    logActivity(session.staff.name, 'edit', `Attendance import ${fileName}: ${matched} rows matched`)
    return { rows: rows.length, matched, unknownIds: [...unknown], columns: { id: header[iId], date: header[iDate], ...(iIn >= 0 ? { in: header[iIn] } : {}), ...(iOut >= 0 ? { out: header[iOut] } : {}) } }
  }),

  route('post', '/api/hr/attendance/day', 'hr', async ({ session, body }) => {
    requirePermission(session, 'hr.edit')
    const input = await body<{ staffId: string; date: string; status: AttendanceStatus; in?: string; out?: string; reason: string }>()
    check({
      staffId: !byId(db.staff, input.staffId) && 'Choose the person.',
      date: (!input.date || input.date > TODAY) && 'Pick a day up to today.',
      reason: (input.reason ?? '').trim().length < 3 && 'Typed attendance needs a reason.',
      in: !!input.in && toMin(input.in) === null && 'Time like 09:05.',
      out: !!input.out && toMin(input.out) === null && 'Time like 18:10.',
    })
    if (approvedMonths.has(input.date.slice(0, 7))) fail(409, 'APPROVED_MONTH', `Attendance for ${input.date.slice(0, 7)} is approved and cannot change.`)
    const before = dayRecord(input.staffId, input.date)
    dayOverrides.set(`${input.staffId}|${input.date}`, { status: input.status, in: input.in || null, out: input.out || null, typed: true })
    logChange(session.staff.name, `Attendance ${staffName(input.staffId)} ${input.date}`, 'status', `${before.status} ${before.in ?? ''}-${before.out ?? ''}`, `${input.status} ${input.in ?? ''}-${input.out ?? ''}`, input.reason.trim())
  }),

  route('get', '/api/hr/pay-records', 'hr', () => db.staff.filter((s) => s.active).map((s) => payRecord(s.id))),

  route('get', '/api/hr/salary-sheets', 'hr', ({ q }) => salarySheet(/^\d{4}-\d{2}$/.test(q('month')) ? q('month') : TODAY.slice(0, 7))),

  // Maker and approver are different people (FR-HR-03).
  route('post', '/api/hr/salary-sheets/approve', 'hr', async ({ session, body }) => {
    requirePermission(session, 'hr.approve')
    const { month } = await body<{ month: string }>()
    const sheet = salarySheet(month)
    if (sheet.status === 'approved') fail(409, 'ALREADY_DECIDED', `The ${month} sheet is already approved.`)
    if (sheet.maker === session.staff.name) fail(403, 'SELF_APPROVAL', 'The maker of a salary sheet cannot approve it.')
    const gross = sheet.lines.reduce((s, l) => s + Number(l.gross) - Number(l.unpaidCut) + Number(l.otPay), 0)
    const loanCuts = sheet.lines.reduce((s, l) => s + Number(l.loanCut), 0)
    const lines: PostLine[] = [{ account: '5400', debit: gross, memo: `Salaries ${month}` }, { account: '2400', credit: gross - loanCuts }]
    if (loanCuts > 0) lines.push({ account: '1220', credit: loanCuts, memo: 'Loan cuts' })
    postJournal(TODAY, 'Salary sheet', `SS-${month}`, lines, session.staff.name)
    for (const l of sheet.lines) {
      let cut = Number(l.loanCut)
      for (const loan of loans.filter((x) => x.staffId === l.staff.id && x.amount - x.paid > 0)) {
        const take = Math.min(cut, loan.monthlyCut, loan.amount - loan.paid)
        loan.paid += take
        cut -= take
      }
    }
    sheetState.set(month, { status: 'approved', maker: sheet.maker, approvedBy: session.staff.name })
    approvedMonths.add(month)
    logChange(session.staff.name, `Salary sheet ${month}`, 'status', 'draft', 'approved', `Net ৳${takaText(Number(sheet.totalNet))}`)
    return salarySheet(month)
  }),

  // ---------------------------------------------------------------- claims
  route('get', '/api/hr/claims', 'hr', (ctx) =>
    list(ctx, [...claims].sort((a, b) => b.date.localeCompare(a.date)), {
      name: 'Claims',
      map: claimOut,
      search: (c) => `${c.number} ${staffName(c.staffId)} ${c.lines.map((l) => l.head).join(' ')}`,
      filters: { status: (c, v) => c.status === v, staffId: (c, v) => (v === 'me' ? c.staffId === ctx.session.staff.id : c.staffId === v) },
      date: (c) => c.date,
      csv: [['Claim', (c) => c.number], ['Staff', (c) => c.staff.name], ['Date', (c) => c.date], ['Total (taka)', (c) => takaText(Number(c.total))], ['Status', (c) => c.status]],
    }),
  ),

  route('post', '/api/hr/claims', 'hr', async ({ session, body }) => {
    const input = await body<{ staffId: string; date: string; lines: Array<{ head: string; amount: string; receipt: boolean }> }>()
    if (input.staffId !== session.staff.id) requirePermission(session, 'hr.edit')
    check({
      staffId: !byId(db.staff, input.staffId) && 'Whose claim is it?',
      date: (!input.date || input.date > TODAY) && 'Day of the cost.',
      lines: !input.lines?.length && 'Add at least one cost.',
    })
    const lines = input.lines.map((l) => {
      const amount = parsePoisha(l.amount)
      if ((l.head ?? '').trim().length < 2 || !(amount > 0)) fail(422, 'VALIDATION', 'Each cost needs a head and an amount.')
      return { head: l.head.trim(), amount, receipt: !!l.receipt }
    })
    const c: ClaimRec = { id: newId('clm'), number: docNo('CL', 4), staffId: input.staffId, date: input.date, lines, status: 'pending', approver: null, note: null }
    claims.unshift(c)
    db.approvals.unshift({ id: newId('apr'), kind: 'claim', ref: c.number, amount: claimTotal(c), notes: { en: [`${staffName(c.staffId)} · ${lines.map((l) => l.head).join(', ')}`], bn: [`${staffName(c.staffId)} · ${lines.length}টি খরচ`] }, status: 'pending', requestedBy: session.staff.name, requestedById: input.staffId, requestedAt: nowIso(), decidedBy: null, decidedAt: null, decisionNote: null, link: '/hr/claims', targetId: c.id })
    return claimOut(c)
  }),

  route('post', '/api/hr/claims/:id/:decision', 'hr', async ({ session, params, body }) => {
    const decision = params.decision
    if (decision === 'pay') {
      requirePermission(session, 'accounts.post')
      const c = byId(claims, params.id) ?? fail(404, 'NOT_FOUND', 'No such claim.')
      if (c.status !== 'approved') fail(409, 'BAD_STATUS', 'Only an approved claim is paid.')
      postClaimPaid(c, TODAY, session.staff.name)
      c.status = 'paid'
      return claimOut(c)
    }
    if (decision !== 'approve' && decision !== 'decline') fail(404, 'NOT_FOUND', 'Unknown decision.')
    requirePermission(session, 'hr.approve')
    const { note } = await body<{ note?: string }>()
    return claimOut(decideClaim(params.id, decision as 'approve' | 'decline', session, note ?? ''))
  }),

  // ---------------------------------------------------------------- loans
  route('get', '/api/hr/loans', 'hr', (ctx) =>
    list(ctx, loans, {
      name: 'Loans',
      map: loanOut,
      search: (l) => `${l.number} ${staffName(l.staffId)}`,
      filters: { status: (l, v) => (v === 'running' ? l.amount - l.paid > 0 : l.amount - l.paid <= 0), kind: (l, v) => l.kind === v },
      csv: [['Loan', (l) => l.number], ['Staff', (l) => l.staff.name], ['Kind', (l) => l.kind], ['Amount (taka)', (l) => takaText(Number(l.amount))], ['Left (taka)', (l) => takaText(Number(l.left))]],
    }),
  ),

  route('post', '/api/hr/loans', 'hr', async ({ session, body }) => {
    requirePermission(session, 'hr.edit')
    const input = await body<{ staffId: string; kind: 'loan' | 'advance'; amount: string; monthlyCut: string; startedOn: string }>()
    const amount = parsePoisha(input.amount)
    const cut = parsePoisha(input.monthlyCut)
    check({
      staffId: !byId(db.staff, input.staffId) && 'Choose the person.',
      amount: !(amount > 0) && 'Write the amount.',
      monthlyCut: (!(cut > 0) || cut > amount) && 'Monthly cut between 1 and the amount.',
      startedOn: !input.startedOn && 'Start day.',
    })
    const l: LoanRec = { id: newId('ln'), number: docNo('LN', 4), staffId: input.staffId, kind: input.kind === 'advance' ? 'advance' : 'loan', amount, monthlyCut: cut, paid: 0, startedOn: input.startedOn }
    postJournal(input.startedOn, 'Staff loan', l.number, [{ account: '1220', debit: amount, memo: `${staffName(l.staffId)} ${l.kind}` }, { account: '1110', credit: amount }], session.staff.name)
    loans.unshift(l)
    return loanOut(l)
  }),

  // ---------------------------------------------------------------- assets and consumables
  route('get', '/api/hr/assets', 'hr', (ctx) =>
    list(ctx, assets, {
      name: 'Assets',
      map: assetOut,
      search: (a) => `${a.number} ${a.name} ${a.category} ${a.parts.map((p) => `${p.name} ${p.serial}`).join(' ')} ${a.holderId ? staffName(a.holderId) : ''}`,
      filters: { category: (a, v) => a.category === v, status: (a, v) => a.status === v, holderId: (a, v) => a.holderId === v },
      csv: [['Asset', (a) => a.number], ['Name', (a) => a.name], ['Category', (a) => a.category], ['Holder', (a) => a.holder?.name ?? ''], ['Cost (taka)', (a) => takaText(Number(a.cost))], ['Book value (taka)', (a) => takaText(Number(a.bookValue))]],
    }),
  ),

  route('post', '/api/hr/assets', 'hr', async ({ session, body }) => {
    requirePermission(session, 'hr.edit')
    const input = await body<{ category: string; name: string; purchasedOn: string; cost: string; lifeMonths: number; holderId: string; parts: Array<{ name: string; serial: string; warrantyEnd: string }> }>()
    const cost = parsePoisha(input.cost)
    check({
      category: (input.category ?? '').trim().length < 2 && 'Choose the category.',
      name: (input.name ?? '').trim().length < 3 && 'Name the asset.',
      purchasedOn: (!input.purchasedOn || input.purchasedOn > TODAY) && 'Purchase day.',
      cost: !(cost > 0) && 'Write the cost.',
      lifeMonths: !(Number(input.lifeMonths) >= 6) && 'Life of at least 6 months.',
      parts: (input.parts ?? []).some((p) => p.name?.trim() && (!/^\d{4}-\d{2}-\d{2}$/.test(p.warrantyEnd ?? '') || p.warrantyEnd < input.purchasedOn)) && 'Give each part its warranty end, on or after the purchase day.',
    })
    const a: AssetRec = {
      id: newId('ast'), number: assetNo(input.category.trim()), category: input.category.trim(), name: input.name.trim(), purchasedOn: input.purchasedOn, cost, lifeMonths: Number(input.lifeMonths),
      holderId: input.holderId || null, status: input.holderId ? 'in_use' : 'in_store', parts: (input.parts ?? []).filter((p) => p.name?.trim()).map((p) => ({ name: p.name.trim(), serial: (p.serial ?? '').trim(), warrantyEnd: p.warrantyEnd })),
      holders: [{ staffId: input.holderId || null, from: input.purchasedOn, to: null }], attachments: [], disposal: null,
    }
    assets.unshift(a)
    postJournal(input.purchasedOn, 'Asset bought', a.number, [{ account: '1500', debit: cost, memo: a.name }, { account: '1110', credit: cost }], session.staff.name)
    return assetOut(a)
  }),

  route('get', '/api/hr/assets/:id', 'hr', ({ params }) => assetOut(byId(assets, params.id) ?? fail(404, 'NOT_FOUND', 'No such asset.'))),

  // To a person (in use) or back to the store; the holder history keeps every handover.
  route('post', '/api/hr/assets/:id/move', 'hr', async ({ session, params, body }) => {
    requirePermission(session, 'hr.edit')
    const a = byId(assets, params.id) ?? fail(404, 'NOT_FOUND', 'No such asset.')
    // holderId: a person, or null for the store; a blank is not a place.
    const input = await body<{ holderId?: string | null; reason: string }>()
    if (a.disposal) fail(409, 'BAD_STATUS', 'A sold or scrapped asset does not move.')
    check({
      holderId: input.holderId !== null && !(input.holderId && byId(db.staff, input.holderId)) && 'Choose where it goes.',
      reason: (input.reason ?? '').trim().length < 3 && 'Write why it moved.',
    })
    const holderId = input.holderId ?? null
    if (holderId === a.holderId) fail(409, 'SAME_HOLDER', 'It is already there.')
    const open = a.holders.find((h) => !h.to)
    if (open) open.to = TODAY
    a.holders.push({ staffId: holderId, from: TODAY, to: null })
    logChange(session.staff.name, `Asset ${a.number}`, 'holder', a.holderId ? staffName(a.holderId) : 'Store', holderId ? staffName(holderId) : 'Store', input.reason.trim())
    a.holderId = holderId
    a.status = holderId ? 'in_use' : 'in_store'
    return assetOut(a)
  }),

  // Sale or scrap: the asset leaves the books at its book value; the difference is a gain (4310)
  // or a loss (5880) (FR-HR-07).
  route('post', '/api/hr/assets/:id/dispose', 'hr', async ({ session, params, body }) => {
    requirePermission(session, 'hr.edit')
    const a = byId(assets, params.id) ?? fail(404, 'NOT_FOUND', 'No such asset.')
    const input = await body<{ kind: 'sold' | 'scrapped'; price: string; reason: string }>()
    if (a.disposal) fail(409, 'BAD_STATUS', 'This asset is already sold or scrapped.')
    const kind = input.kind
    const price = kind === 'sold' ? parsePoisha(input.price) : 0
    check({
      kind: kind !== 'sold' && kind !== 'scrapped' && 'Sold or scrapped?',
      price: kind === 'sold' && !(price > 0) && 'Write the sale price.',
      reason: (input.reason ?? '').trim().length < 3 && 'Write why.',
    })
    const book = bookValueOf(a)
    const result = price - book
    const lines: PostLine[] = []
    if (a.cost > book) lines.push({ account: '1510', debit: a.cost - book, memo: 'Depreciation so far' })
    if (price > 0) lines.push({ account: '1110', debit: price, memo: 'Sale price' })
    if (result < 0) lines.push({ account: '5880', debit: -result, memo: kind === 'sold' ? 'Loss on sale' : 'Loss on scrap' })
    lines.push({ account: '1500', credit: a.cost, memo: a.name })
    if (result > 0) lines.push({ account: '4310', credit: result, memo: 'Gain on sale' })
    postJournal(TODAY, kind === 'sold' ? 'Asset sold' : 'Asset scrapped', a.number, lines, session.staff.name)
    const open = a.holders.find((h) => !h.to)
    if (open) open.to = TODAY
    logChange(session.staff.name, `Asset ${a.number}`, 'status', a.status, kind, input.reason.trim())
    a.disposal = { kind, on: TODAY, price, result }
    a.holderId = null
    a.status = kind
    return assetOut(a)
  }),

  // Invoice and warranty card (FR-HR-06). The demo keeps only the file name; the server keeps the file.
  route('post', '/api/hr/assets/:id/files', 'hr', async ({ session, params, body }) => {
    requirePermission(session, 'hr.edit')
    const a = byId(assets, params.id) ?? fail(404, 'NOT_FOUND', 'No such asset.')
    const input = await body<{ name: string; type: string; content: string }>()
    const name = (input.name ?? '').trim().replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120)
    if (!name || !input.content) fail(422, 'VALIDATION', 'Choose a file.')
    if (!ASSET_FILE_TYPES.includes(input.type)) fail(415, 'FILE_TYPE', 'Attach a PDF or a photo (JPG, PNG or WebP).')
    if (input.content.length > ASSET_FILE_MAX_BASE64) fail(413, 'FILE_TOO_BIG', 'Files must be 10 MB or smaller.')
    if (a.attachments.includes(name)) fail(409, 'DUPLICATE', 'A file with this name is already attached.')
    a.attachments.push(name)
    logChange(session.staff.name, `Asset ${a.number}`, 'file', '', name, 'Attached')
    return assetOut(a)
  }),

  // "PC2's SSD failed, under warranty?" answered from the asset register (FR-HR-06). An asset
  // number ("PC2", "pc-0002") counts most; then words of its name and parts. When the question
  // names a part, only that part is answered.
  route('post', '/api/hr/assets/warranty', 'hr', async ({ body, lang }) => {
    const { question } = await body<{ question: string }>()
    const text = toAsciiDigits(question ?? '').toLowerCase().replace(/['’]s\b/g, '')
    const numbers = [...text.matchAll(/\b([a-z]{2})[\s-]?0*(\d{1,4})\b/g)].map((m) => `${m[1].toUpperCase()}-${m[2].padStart(4, '0')}`)
    const words = text.split(/[^a-z0-9\u0980-\u09ff]+/).filter((w) => w.length > 2 && !WARRANTY_STOP.has(w))
    let best: { a: AssetRec; score: number } | null = null
    for (const a of assets) {
      const hay = `${a.name} ${a.category} ${a.parts.map((p) => `${p.name} ${p.serial}`).join(' ')}`.toLowerCase()
      const score = (numbers.includes(a.number) ? 10 : 0) + words.filter((w) => hay.includes(w)).length
      if (score > 0 && (!best || score > best.score)) best = { a, score }
    }
    if (!best) return { answer: lang === 'bn' ? 'এই প্রশ্নের সাথে মেলে এমন কোনো সম্পদ পাইনি। সম্পদ নম্বর (যেমন PC-0002), নাম বা সিরিয়াল লিখে আবার জিজ্ঞাসা করুন।' : 'No asset matches that question. Try the asset number (such as PC-0002), its name or a serial number.', asset: null, assetId: null }
    const a = best.a
    const named = a.parts.filter((p) => words.some((w) => `${p.name} ${p.serial}`.toLowerCase().includes(w)))
    const date = (day: string) => formatDate(day, lang)
    const parts = (named.length ? named : a.parts).map((p) => {
      const ok = p.warrantyEnd >= TODAY
      if (lang === 'bn') return `${p.name} (${p.serial}): ${ok ? `ওয়ারেন্টি আছে, ${date(p.warrantyEnd)} পর্যন্ত` : `ওয়ারেন্টি ${date(p.warrantyEnd)} তারিখে শেষ হয়েছে`}`
      return `${p.name} (${p.serial}): ${ok ? `under warranty until ${date(p.warrantyEnd)}` : `warranty ended on ${date(p.warrantyEnd)}`}`
    })
    const stop = lang === 'bn' ? '।' : '.'
    const gone = a.disposal ? (lang === 'bn' ? ' এটি আর অফিসে নেই।' : ' It has left the office.') : ''
    const none = lang === 'bn' ? 'এর কোনো যন্ত্রাংশের ওয়ারেন্টি লেখা নেই।' : 'No parts with a warranty are recorded for it.'
    return { answer: `${a.number} · ${a.name}${stop} ${parts.length ? `${parts.join(`${stop} `)}${stop}` : none}${gone}`, asset: a.number, assetId: a.id }
  }),

  route('get', '/api/hr/consumables', 'hr', () => consumables.map(({ issued: _issued, ...c }) => c)),

  route('post', '/api/hr/consumables/:id/issue', 'hr', async ({ session, params, body }) => {
    requirePermission(session, 'hr.edit')
    const c = byId(consumables, params.id) ?? fail(404, 'NOT_FOUND', 'No such item.')
    const { qty, toStaffId } = await body<{ qty: number; toStaffId: string }>()
    if (!Number.isInteger(qty) || qty <= 0) fail(422, 'VALIDATION', 'Count whole units.', { fields: { qty: 'Whole units' } })
    if (!byId(db.staff, toStaffId)) fail(422, 'VALIDATION', 'Who takes it?', { fields: { toStaffId: 'Choose a person' } })
    if (qty > c.inStock) fail(422, 'QTY_OVER', `Only ${c.inStock} ${c.unit} in stock.`)
    // The cost moves from office supplies to office expenses (FR-HR-08).
    const cost = Number(c.costEach) * qty
    postJournal(TODAY, 'Supplies issued', docNo('ISS', 4), [{ account: '5850', debit: cost, memo: `${qty} ${c.unit} · ${c.name} · ${staffName(toStaffId)}` }, { account: '1330', credit: cost }], session.staff.name)
    c.inStock -= qty
    c.issuedThisMonth += qty
    c.issued.push({ staffId: toStaffId, qty, date: TODAY })
    const { issued: _issued, ...out } = c
    return out
  }),
]

/**
 * One task. Registered after every other route, so "/api/tasks/targets" and
 * "/api/tasks/approvals" are never read as a task id.
 */
export const taskByIdRoutes = [
  route('get', '/api/tasks/:id', 'tasks', ({ session, params }) => {
    const t = getTask(params.id)
    const me = session.staff.id
    if (!session.can('tasks.approve') && t.ownerId !== me && t.givenById !== me) fail(404, 'NOT_FOUND', 'No such task.')
    return taskOut(t)
  }),
]
