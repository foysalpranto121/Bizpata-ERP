/** Call desk, customer screen, leads, my day, calling lists, campaigns and call reports (FR-CRM-01 to 10). */
import type { Call, CallingList, CallingListInput, CallMood, CallReport, CallResult, Campaign, CampaignInput, CustomerScreen, Lead, LeadInput, LeadPurpose, LeadStage, LeadType, MyDayItem, WrapUpInput } from '@/api/types'
import { addDays, daysBetween, dhakaDay, formatDate } from '@/i18n/format'
import { area, byId, daysAgo, db, isoAt, item, itemCrop, itemName, logActivity, newId, nowIso, orderTotal, staffName, TODAY } from '../db'
import { seeded } from '../rng'
import { check, fail, list, phoneFor, requirePermission, route, type Lang, type MockSession } from '../util'
import { sowingWindows, windowOut } from './availability'
import { areaName, customerOut, normalisePhone } from './masters'

const r = seeded(9090)
const OFFICERS = ['staff-3', 'staff-9', 'staff-10', 'staff-18', 'staff-4']
const OPEN_STAGES: LeadStage[] = ['new', 'contacted', 'interested', 'quoted', 'ordered', 'delivered']

// ---------------------------------------------------------------- records

interface LeadRec {
  id: string
  name: string
  phone: string
  type: LeadType
  purpose: LeadPurpose
  stage: LeadStage
  ownerId: string
  nextOn: string | null
  districtId: string
  lostReason: string | null
  customerId: string | null
  note: string
  createdAt: string
}
interface CallRec {
  id: string
  at: string
  direction: 'in' | 'out'
  customerId: string | null
  phone: string
  officerId: string
  result: CallResult
  mood: CallMood
  seconds: number
  recording: boolean
  summary: string
  wants: string | null
  calledBack: boolean
}
interface ListRec {
  id: string
  name: string
  filters: string
  say: string
  collect: string
  members: Array<{ customerId: string; officerId: string; done: boolean }>
  createdAt: string
  status: 'active' | 'done'
}
interface CampaignRec {
  id: string
  name: string
  product: string
  from: string
  to: string
  districtIds: string[]
  points: string[]
}

const leads: LeadRec[] = []
const calls: CallRec[] = []
const lists: ListRec[] = []
const campaigns: CampaignRec[] = []
const samples = new Map<string, Array<{ itemId: string; date: string; reported: boolean }>>()
const myDayStatus = new Map<string, MyDayItem['status']>()

// ---------------------------------------------------------------- shapes

const leadOut = (s: MockSession, l: LeadRec, lang: Lang): Lead => {
  const c = byId(db.customers, l.customerId)
  return {
    id: l.id,
    name: l.name,
    phone: phoneFor(s, l.phone),
    type: l.type,
    purpose: l.purpose,
    stage: l.stage,
    owner: { id: l.ownerId, name: staffName(l.ownerId) },
    nextOn: l.nextOn,
    overdue: !!l.nextOn && l.nextOn < TODAY && OPEN_STAGES.includes(l.stage),
    district: areaName(area(l.districtId), lang),
    lostReason: l.lostReason,
    customer: c ? { id: c.id, name: c.name } : null,
    note: l.note,
    createdAt: l.createdAt,
  }
}

const callOut = (s: MockSession, c: CallRec): Call => {
  const cus = byId(db.customers, c.customerId)
  return {
    id: c.id,
    at: c.at,
    direction: c.direction,
    customer: cus ? { id: cus.id, name: cus.name } : null,
    phone: phoneFor(s, c.phone),
    officer: staffName(c.officerId),
    result: c.result,
    mood: c.mood,
    seconds: c.seconds,
    recording: c.recording,
    summary: c.summary,
    wants: c.wants,
  }
}

function listOut(l: ListRec): CallingList {
  const by = new Map<string, { total: number; done: number }>()
  for (const m of l.members) {
    const row = by.get(m.officerId) ?? { total: 0, done: 0 }
    row.total++
    if (m.done) row.done++
    by.set(m.officerId, row)
  }
  return {
    id: l.id,
    name: l.name,
    filters: l.filters,
    brief: { say: l.say, collect: l.collect },
    total: l.members.length,
    done: l.members.filter((m) => m.done).length,
    officers: [...by].map(([id, v]) => ({ name: staffName(id), ...v })),
    createdAt: l.createdAt,
    status: l.status,
  }
}

function campaignOut(c: CampaignRec, lang: Lang): Campaign {
  const status = TODAY < c.from ? 'upcoming' : TODAY > c.to ? 'closed' : 'active'
  const results = OFFICERS.map((officerId) => {
    const madeCalls = calls.filter((x) => x.officerId === officerId && dhakaDay(x.at) >= c.from && dhakaDay(x.at) <= c.to).length
    const orders = db.orders.filter((o) => o.makerId === officerId && o.status === 'confirmed' && o.date >= c.from && o.date <= c.to && o.lines.some((l) => itemName(l.itemId).toLowerCase().includes(c.product.toLowerCase().split(' ')[0])))
    return { officer: staffName(officerId), calls: madeCalls, orders: orders.length, amount: orders.reduce((s, o) => s + orderTotal(o), 0) }
  }).filter((x) => status !== 'upcoming' && (x.calls || x.orders))
  return { id: c.id, name: c.name, product: c.product, from: c.from, to: c.to, districts: c.districtIds.map((d) => areaName(area(d), lang)), points: c.points, status, results }
}

/** Customers a calling list's filters pick (FR-CRM-06). */
function pickCustomers(input: CallingListInput) {
  return db.customers.filter((c) => {
    if (c.status !== 'approved') return false
    if (input.districtIds?.length && !input.districtIds.includes(c.districtId)) return false
    if (input.categories?.length && !input.categories.includes(c.category)) return false
    if (input.levels?.length && !input.levels.includes(c.level)) return false
    if (input.bestTime && !c.bestCallTimes.toLowerCase().includes(input.bestTime.toLowerCase())) return false
    const orders = db.orders.filter((o) => o.customerId === c.id && o.status === 'confirmed')
    if (input.cropId && !orders.some((o) => o.lines.some((l) => itemCrop(l.itemId).id === input.cropId))) return false
    if (input.lastOrderBefore) {
      const last = orders.reduce<string | null>((max, o) => (!max || o.date > max ? o.date : max), null)
      if (last && last >= input.lastOrderBefore) return false
    }
    return true
  })
}

function describeFilters(input: CallingListInput, lang: Lang) {
  const parts: string[] = []
  if (input.districtIds?.length) parts.push(input.districtIds.map((d) => areaName(area(d), lang)).join(', '))
  if (input.categories?.length) parts.push(input.categories.join(', '))
  if (input.levels?.length) parts.push(input.levels.join(', '))
  if (input.cropId) parts.push(`bought ${byId(db.crops, input.cropId)?.name ?? ''}`)
  if (input.lastOrderBefore) parts.push(`no order since ${input.lastOrderBefore}`)
  if (input.bestTime) parts.push(`calls ${input.bestTime}`)
  return parts.join(' · ') || 'All approved customers'
}

// ---------------------------------------------------------------- seed

const SUMMARIES: Array<[string, string | null]> = [
  ['Asked about cucumber price for 25 g; will order Friday', 'Cucumber Beauty Super 25 g'],
  ['Wants the chili that did well last season', 'Chili Ulka F1'],
  ['Complained the parcel came late; calmed, promised follow-up', null],
  ['Placed an order for bottle gourd and pumpkin', null],
  ['Asked how to sow tomato in the shade', null],
  ['Dealer asked for more credit days', null],
  ['Asked for watermelon seeds; out of season, told about the window', 'Watermelon Sugar Queen'],
  ['Confirmed the advance by bKash', null],
  ['Will pay the due after the hat on Tuesday', null],
  ['Asked about brinjal disease; sent to the field officer', null],
]

export function seedCrm() {
  const approved = db.customers.filter((c) => c.status === 'approved')
  // Calls for ten days, more today.
  for (let age = 9; age >= 0; age--) {
    const count = age === 0 ? 34 : r.int(18, 28)
    for (let i = 0; i < count; i++) {
      const c = r.pick(approved)
      const officerId = r.pick(OFFICERS)
      const direction = r.chance(0.45) ? 'in' : 'out'
      const roll = r.next()
      const result: CallResult = roll < 0.7 ? 'answered' : roll < 0.8 ? (direction === 'in' ? 'missed' : 'no_answer') : roll < 0.88 ? 'busy' : 'no_answer'
      const [summary, wants] = result === 'answered' ? r.pick(SUMMARIES) : ['', null]
      const hour = age === 0 ? Math.min(9 + Math.floor(i / 4), 16) : r.int(9, 18)
      calls.push({
        id: newId('call'), at: isoAt(daysAgo(age), hour, r.int(0, 59)), direction, customerId: c.id, phone: c.phone, officerId, result,
        mood: result === 'answered' ? (r.chance(0.12) ? 'annoyed' : r.chance(0.5) ? 'happy' : 'neutral') : 'neutral',
        seconds: result === 'answered' ? r.int(40, 540) : r.int(5, 30), recording: result === 'answered', summary, wants: r.chance(0.5) ? wants : null,
        calledBack: direction === 'in' && result === 'missed' ? age > 0 || r.chance(0.5) : true,
      })
    }
  }
  calls.sort((a, b) => b.at.localeCompare(a.at))

  // Leads at every stage; some overdue (FR-CRM-04, 05).
  const districts = db.areas.filter((a) => a.level === 'district')
  const NAMES = ['Rahim Uddin', 'Kulsum Begum', 'Abul Hossain', 'Shapla Agro', 'Nasir Traders', 'Monira Akter', 'Bashir Mia', 'Sabuj Bij Ghar', 'Tofazzal', 'Jesmin Nahar', 'Firoz Kabir', 'Krishi Seba Kendra']
  const stages: LeadStage[] = ['new', 'new', 'contacted', 'contacted', 'interested', 'interested', 'quoted', 'ordered', 'delivered', 'paid', 'repeat', 'lost']
  for (let i = 0; i < 46; i++) {
    const stage = stages[i % stages.length]
    const known = r.chance(0.4) ? r.pick(approved) : null
    leads.push({
      id: `lead-${i + 1}`,
      name: known?.name ?? `${r.pick(NAMES)}${i > 11 ? ` ${i}` : ''}`,
      phone: known?.phone ?? `01${r.pick(['3', '7', '8', '9'])}${String(r.int(10000000, 99999999))}`,
      type: r.chance(0.6) ? 'farmer' : r.chance(0.7) ? 'dealer' : 'bulk_buyer',
      purpose: r.pick(['new_lead', 'callback', 'urgent_draft', 'dispatch_call', 'delivery_call', 'sample_followup', 'complaint', 'guide'] as LeadPurpose[]),
      stage,
      ownerId: r.pick(OFFICERS),
      nextOn: OPEN_STAGES.includes(stage) ? addDays(TODAY, r.int(-4, 6)) : null,
      districtId: known?.districtId ?? r.pick(districts).id,
      lostReason: stage === 'lost' ? r.pick(['Bought from a local shop', 'Price too high', 'Out of season']) : null,
      customerId: known?.id ?? null,
      note: r.pick(['Met at the Bogura farmer meeting', 'Called after the Facebook post', 'Referred by a dealer', 'Asked for a sample first', '']),
      createdAt: isoAt(daysAgo(r.int(1, 40)), r.int(9, 17)),
    })
  }

  // Calling lists (FR-CRM-06).
  const mkList = (name: string, input: Partial<CallingListInput>, say: string, collect: string, officers: string[], doneShare: number, ageDays: number) => {
    const picked = pickCustomers({ name, districtIds: [], categories: [], levels: [], cropId: '', lastOrderBefore: '', bestTime: '', say, collect, officerIds: officers, useAi: false, ...input }).slice(0, 30)
    lists.push({
      id: newId('cl'), name, filters: describeFilters({ name, districtIds: [], categories: [], levels: [], cropId: '', lastOrderBefore: '', bestTime: '', say, collect, officerIds: officers, useAi: false, ...input }, 'en'), say, collect,
      members: picked.map((c, i) => ({ customerId: c.id, officerId: officers[i % officers.length], done: i < picked.length * doneShare })),
      createdAt: isoAt(daysAgo(ageDays), 10), status: doneShare >= 1 ? 'done' : 'active',
    })
  }
  mkList('Rajshahi dealers: Rabi cucumber push', { districtIds: ['dist-rajshahi-d', 'dist-bogura', 'dist-natore'], categories: ['dealer', 'retailer'] }, 'Beauty Super is in stock; TP holds until the end of the month.', 'Expected quantity and delivery day', ['staff-3', 'staff-9', 'staff-10'], 0.45, 3)
  mkList('Chili buyers from last season', { cropId: 'crop-ch' }, 'Ulka F1 new lot is in; sowing window closes in November.', 'Will they plant chili this year? How much land?', ['staff-18', 'staff-3'], 0.2, 1)
  mkList('Weak customers with dues', { levels: ['weak'] }, 'Remind politely about the due and the payment link.', 'Promise date for payment', ['staff-4'], 1, 12)

  // Campaigns (FR-CRM-08).
  campaigns.push(
    { id: 'cmp-1', name: 'Rabi cucumber push', product: 'Cucumber Beauty Super', from: daysAgo(10), to: addDays(TODAY, 20), districtIds: ['dist-rajshahi-d', 'dist-bogura', 'dist-natore', 'dist-rangpur-d'], points: ['Early sowing gives the best price at the haat', 'TP unchanged for dealers until month end', 'Free sowing guide by phone'] },
    { id: 'cmp-2', name: 'Tomato Ruby launch', product: 'Tomato Ruby F1', from: addDays(TODAY, 6), to: addDays(TODAY, 40), districtIds: ['dist-jashore', 'dist-kushtia'], points: ['Heat-tolerant, firm fruits', 'Sample packets for the first 50 farmers'] },
    { id: 'cmp-3', name: 'Winter melon', product: 'Melon Honey Gold', from: daysAgo(70), to: daysAgo(25), districtIds: ['dist-cumilla', 'dist-chattogram-d'], points: ['Sweet, travels well'] },
  )

  // Samples given (FR-CRM-02).
  for (const c of approved.slice(0, 25)) {
    if (!r.chance(0.4)) continue
    const it = r.pick(db.items)
    samples.set(c.id, [{ itemId: it.id, date: daysAgo(r.int(10, 60)), reported: r.chance(0.5) }])
  }
}

// ---------------------------------------------------------------- the customer screen (FR-CRM-01, 02)

function screen(s: MockSession, customerId: string, lang: Lang): CustomerScreen {
  const c = byId(db.customers, customerId) ?? fail(404, 'NOT_FOUND', 'No such customer.')
  const orders = db.orders.filter((o) => o.customerId === c.id && o.status !== 'cancelled').sort((a, b) => b.date.localeCompare(a.date))
  const confirmed = orders.filter((o) => o.status === 'confirmed')
  const parcels = db.parcels.filter((p) => confirmed.some((o) => o.id === p.orderId))
  const boughtCrops = new Set(confirmed.flatMap((o) => o.lines.map((l) => itemCrop(l.itemId).id)))
  const suggestions: CustomerScreen['suggestions'] = []
  const inSeason = sowingWindows
    .filter((w) => w.districtId === c.districtId)
    .map((w) => windowOut(w, lang))
    .filter((w) => w.orderable)
  for (const w of inSeason.slice(0, 2)) suggestions.push({ kind: 'seasonal', text: lang === 'bn' ? `${w.crop.name} ${w.variety.name}: এখন অর্ডারের সময়, ${formatDate(w.closesOn, lang)} পর্যন্ত` : `${w.crop.name} ${w.variety.name}: in season now, orders close ${formatDate(w.closesOn, lang)}` })
  const similar = inSeason.find((w) => boughtCrops.has(w.crop.id))
  if (similar) suggestions.push({ kind: 'similar', text: lang === 'bn' ? `আগে ${similar.crop.name} কিনেছেন; ${similar.variety.name} দেখান` : `Bought ${similar.crop.name} before; offer ${similar.variety.name}` })
  if (confirmed.length >= 3) {
    const gaps = confirmed.slice(0, -1).map((o, i) => daysBetween(confirmed[i + 1].date, o.date))
    const every = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)
    const nextIn = every - daysBetween(confirmed[0].date, TODAY)
    suggestions.push({ kind: 'pattern', text: lang === 'bn' ? `প্রায় প্রতি ${every} দিনে অর্ডার করেন; পরের অর্ডার ${nextIn} দিনে` : `Orders about every ${every} days; next one due in ${nextIn} days` })
  }
  const active = campaigns.find((x) => x.districtIds.includes(c.districtId) && TODAY >= x.from && TODAY <= x.to)
  if (active) suggestions.push({ kind: 'campaign', text: `${active.name}: ${active.points[0]}` })
  const openLead = leads.find((l) => l.customerId === c.id && OPEN_STAGES.includes(l.stage))
  logActivity(s.staff.name, 'open', `Customer screen ${c.code}`)
  return {
    customer: customerOut(s, c, lang),
    orders: orders.slice(0, 10).map((o) => ({ id: o.id, number: o.number, date: o.date, total: orderTotal(o), status: o.status })),
    daysSinceLastOrder: confirmed[0] ? daysBetween(confirmed[0].date, TODAY) : null,
    packetsTaken: confirmed.reduce((sum, o) => sum + o.lines.reduce((x, l) => x + l.qty, 0), 0),
    packetsReturned: db.returns.filter((x) => confirmed.some((o) => o.id === x.orderId)).reduce((sum, x) => sum + x.lines.reduce((y, l) => y + l.qty, 0), 0),
    courier: { delivered: parcels.filter((p) => p.stage === 'delivered' || p.stage === 'partial').length, refused: parcels.filter((p) => p.stage === 'returned').length },
    askedNotBought: [...new Set(calls.filter((x) => x.customerId === c.id && x.wants).map((x) => x.wants!))],
    samples: (samples.get(c.id) ?? []).map((x) => ({ item: `${itemName(x.itemId)} ${item(x.itemId).packSize} g`, date: x.date, reported: x.reported })),
    suggestions,
    campaign: active ? { name: active.name, points: active.points } : null,
    calls: calls.filter((x) => x.customerId === c.id).slice(0, 10).map((x) => callOut(s, x)),
    openLead: openLead ? leadOut(s, openLead, lang) : null,
  }
}

function myDay(s: MockSession): MyDayItem[] {
  const me = s.staff.id
  const items: MyDayItem[] = []
  const status = (id: string, fallback: MyDayItem['status'] = 'todo') => myDayStatus.get(`${me}|${id}`) ?? fallback
  for (const c of calls.filter((x) => x.direction === 'in' && x.result === 'missed' && !x.calledBack && dhakaDay(x.at) === TODAY)) {
    const cus = byId(db.customers, c.customerId)
    if (!cus || (cus.officerId !== me && c.officerId !== me)) continue
    items.push({ id: `cb:${c.id}`, kind: 'callback', customer: { id: cus.id, name: cus.name }, phone: phoneFor(s, cus.phone), reason: 'Missed call', due: c.at, status: status(`cb:${c.id}`) })
  }
  for (const l of leads.filter((x) => x.ownerId === me && x.nextOn && x.nextOn <= TODAY && OPEN_STAGES.includes(x.stage))) {
    const cus = byId(db.customers, l.customerId)
    items.push({ id: `lead:${l.id}`, kind: 'follow_up', customer: { id: cus?.id ?? l.id, name: cus?.name ?? l.name }, phone: phoneFor(s, l.phone), reason: `Lead ${l.stage}${l.note ? `: ${l.note}` : ''}`, due: `${l.nextOn}T09:00:00+06:00`, status: status(`lead:${l.id}`) })
  }
  for (const l of lists.filter((x) => x.status === 'active')) {
    for (const m of l.members.filter((x) => x.officerId === me && !x.done).slice(0, 6)) {
      const cus = byId(db.customers, m.customerId)!
      items.push({ id: `list:${l.id}:${cus.id}`, kind: 'call', customer: { id: cus.id, name: cus.name }, phone: phoneFor(s, cus.phone), reason: l.name, due: `${TODAY}T${cus.bestCallTimes.match(/\d\d:\d\d/)?.[0] ?? '10:00'}:00+06:00`, status: status(`list:${l.id}:${cus.id}`) })
    }
  }
  return items.sort((a, b) => a.due.localeCompare(b.due))
}

// ---------------------------------------------------------------- routes

export const crmRoutes = [
  route('get', '/api/crm/customers/:id/screen', 'crm', ({ session, params, lang }) => screen(session, params.id, lang)),

  route('get', '/api/crm/lookup', 'crm', ({ q }) => {
    const digits = normalisePhone(q('phone'))
    if (digits.length < 6) return { customer: null, lead: null }
    const c = db.customers.find((x) => x.phone.endsWith(digits) || digits.endsWith(x.phone))
    const l = leads.find((x) => x.phone.endsWith(digits) && OPEN_STAGES.includes(x.stage))
    return { customer: c ? { id: c.id, name: c.name } : null, lead: l ? { id: l.id, name: l.name } : null }
  }),

  // Every call ends with a wrap-up (FR-CRM-03).
  route('post', '/api/crm/calls', 'crm', async ({ session, body }) => {
    requirePermission(session, 'crm.edit')
    const input = await body<WrapUpInput>()
    const c = byId(db.customers, input.customerId) ?? fail(422, 'VALIDATION', 'Choose the customer.', { fields: { customerId: 'Choose a customer' } })
    const openLead = leads.find((l) => l.customerId === c.id && OPEN_STAGES.includes(l.stage))
    check({
      result: !['answered', 'missed', 'busy', 'no_answer'].includes(input.result) && 'How did the call end?',
      summary: input.result === 'answered' && (input.summary ?? '').trim().length < 5 && 'Write what was said.',
      lostReason: input.leadStage === 'lost' && (input.lostReason ?? '').trim().length < 3 && 'Why was the lead lost?',
      // Every open lead has a next date (FR-CRM-04).
      nextOn:
        (!!input.nextOn && input.nextOn < TODAY && 'Next call from today on.') ||
        (!!input.leadStage && OPEN_STAGES.includes(input.leadStage) && !input.nextOn && !openLead?.nextOn && 'An open lead needs a next call.'),
    })
    const call: CallRec = {
      id: newId('call'), at: nowIso(), direction: 'out', customerId: c.id, phone: c.phone, officerId: session.staff.id, result: input.result,
      mood: input.mood ?? 'neutral', seconds: input.result === 'answered' ? 60 + Math.floor(Math.random() * 300) : 15, recording: input.result === 'answered',
      summary: (input.summary ?? '').trim(), wants: input.askedFor?.trim() || null, calledBack: true,
    }
    calls.unshift(call)
    for (const missed of calls.filter((x) => x.customerId === c.id && x.direction === 'in' && !x.calledBack)) missed.calledBack = true
    if (input.leadStage || input.nextOn) {
      let lead = leads.find((l) => l.customerId === c.id && OPEN_STAGES.includes(l.stage))
      if (!lead) {
        lead = { id: newId('lead'), name: c.name, phone: c.phone, type: c.category === 'farmer' ? 'farmer' : 'dealer', purpose: 'callback', stage: 'contacted', ownerId: session.staff.id, nextOn: null, districtId: c.districtId, lostReason: null, customerId: c.id, note: '', createdAt: nowIso() }
        leads.unshift(lead)
      }
      if (input.leadStage) lead.stage = input.leadStage
      lead.lostReason = input.leadStage === 'lost' ? input.lostReason!.trim() : lead.lostReason
      lead.nextOn = input.leadStage === 'lost' ? null : input.nextOn ?? lead.nextOn
    }
    for (const l of lists) for (const m of l.members) if (m.customerId === c.id && m.officerId === session.staff.id) m.done = true
    for (const key of [...myDayStatus.keys()]) if (key.startsWith(`${session.staff.id}|`) && key.endsWith(c.id)) myDayStatus.set(key, 'done')
    return callOut(session, call)
  }),

  route('get', '/api/crm/calls', 'crm', (ctx) =>
    list(ctx, calls, {
      name: 'Calls',
      map: (c) => callOut(ctx.session, c),
      search: (c) => `${byId(db.customers, c.customerId)?.name ?? ''} ${c.phone} ${c.summary} ${staffName(c.officerId)}`,
      filters: {
        officer: (c, v) => (v === 'me' ? c.officerId === ctx.session.staff.id : c.officerId === v),
        result: (c, v) => c.result === v,
        direction: (c, v) => c.direction === v,
        customerId: (c, v) => c.customerId === v,
        mood: (c, v) => c.mood === v,
        // The retail and wholesale desks each see their own callers (FR-CRM-10).
        trade: (c, v) => byId(db.customers, c.customerId)?.trade === v,
        // Missed incoming calls nobody has returned yet (FR-CRM-03).
        waiting: (c, v) => v !== '1' || (c.direction === 'in' && c.result === 'missed' && !c.calledBack),
      },
      date: (c) => dhakaDay(c.at),
      csv: [['Time', (c) => c.at], ['Direction', (c) => c.direction], ['Customer', (c) => c.customer?.name ?? ''], ['Phone', (c) => c.phone], ['Officer', (c) => c.officer], ['Result', (c) => c.result], ['Seconds', (c) => c.seconds], ['Summary', (c) => c.summary]],
    }),
  ),

  route('get', '/api/crm/my-day', 'crm', ({ session }) => myDay(session)),

  route('post', '/api/crm/my-day/:id', 'crm', async ({ session, params, body }) => {
    const { status } = await body<{ status: MyDayItem['status'] }>()
    if (!['todo', 'done', 'not_called', 'no_answer'].includes(status)) fail(422, 'VALIDATION', 'Unknown status.')
    myDayStatus.set(`${session.staff.id}|${params.id}`, status)
    if (status === 'done' && params.id.startsWith('list:')) {
      const [, listId, customerId] = params.id.split(':')
      const m = byId(lists, listId)?.members.find((x) => x.customerId === customerId && x.officerId === session.staff.id)
      if (m) m.done = true
    }
  }),

  route('get', '/api/crm/leads', 'crm', (ctx) =>
    list(ctx, [...leads].sort((a, b) => (a.nextOn ?? '9999').localeCompare(b.nextOn ?? '9999')), {
      name: 'Leads',
      map: (l) => leadOut(ctx.session, l, ctx.lang),
      search: (l) => `${l.name} ${l.phone} ${l.note}`,
      filters: {
        stage: (l, v) => v === 'all' || (v === 'open' ? OPEN_STAGES.includes(l.stage) : l.stage === v),
        purpose: (l, v) => l.purpose === v,
        type: (l, v) => l.type === v,
        owner: (l, v) => (v === 'me' ? l.ownerId === ctx.session.staff.id : l.ownerId === v),
        overdue: (l, v) => v !== '1' || (!!l.nextOn && l.nextOn < TODAY && OPEN_STAGES.includes(l.stage)),
        districtId: (l, v) => l.districtId === v,
      },
      summary: () => {
        const counts: Record<string, number> = {}
        for (const l of leads) counts[l.stage] = (counts[l.stage] ?? 0) + 1
        counts.overdue = leads.filter((l) => l.nextOn && l.nextOn < TODAY && OPEN_STAGES.includes(l.stage)).length
        return counts
      },
      csv: [['Name', (l) => l.name], ['Phone', (l) => l.phone], ['Type', (l) => l.type], ['Purpose', (l) => l.purpose], ['Stage', (l) => l.stage], ['Owner', (l) => l.owner.name], ['Next call', (l) => l.nextOn], ['District', (l) => l.district]],
    }),
  ),

  route('get', '/api/crm/leads/:id', 'crm', ({ session, params, lang }) => leadOut(session, byId(leads, params.id) ?? fail(404, 'NOT_FOUND', 'No such lead.'), lang)),

  route('post', '/api/crm/leads', 'crm', async ({ session, body, lang }) => {
    requirePermission(session, 'crm.edit')
    const input = await body<LeadInput>()
    const phone = normalisePhone(input.phone ?? '')
    check({
      name: (input.name ?? '').trim().length < 2 && 'Write the name.',
      phone: !/^01[3-9]\d{8}$/.test(phone) && 'A mobile number has 11 digits and starts with 01.',
      ownerId: !byId(db.staff, input.ownerId) && 'Who follows it up?',
      nextOn: (!input.nextOn || input.nextOn < TODAY) && 'Next call from today on.',
      districtId: !byId(db.areas, input.districtId) && 'Choose the district.',
    })
    const existing = leads.find((l) => l.phone === phone && OPEN_STAGES.includes(l.stage))
    if (existing) fail(409, 'DUPLICATE', `An open lead already has this phone (${existing.name}).`, { lead: leadOut(session, existing, lang) })
    const customer = db.customers.find((c) => c.phone === phone)
    const lead: LeadRec = { id: newId('lead'), name: input.name.trim(), phone, type: input.type, purpose: input.purpose, stage: 'new', ownerId: input.ownerId, nextOn: input.nextOn, districtId: input.districtId, lostReason: null, customerId: customer?.id ?? null, note: (input.note ?? '').trim(), createdAt: nowIso() }
    leads.unshift(lead)
    return leadOut(session, lead, lang)
  }),

  // A stock-empty draft goes to the lead section as an urgent follow-up (FR-SAL-03).
  route('post', '/api/sales/orders/:id/follow-up', 'crm', async ({ session, params, body, lang }) => {
    requirePermission(session, 'sales.confirm')
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    if (o.status !== 'draft' && o.status !== 'waiting_stock') fail(409, 'BAD_STATUS', `Order ${o.number} is ${o.status}.`)
    const { ownerId, note } = await body<{ ownerId: string; note: string }>()
    check({ ownerId: !byId(db.staff, ownerId) && 'Who follows it up?' })
    const c = byId(db.customers, o.customerId)!
    const existing = leads.find((l) => l.phone === c.phone && l.purpose === 'urgent_draft' && OPEN_STAGES.includes(l.stage))
    if (existing) fail(409, 'DUPLICATE', `${staffName(existing.ownerId)} already follows this customer up.`)
    const lead: LeadRec = {
      id: newId('lead'), name: c.name, phone: c.phone, type: c.category === 'dealer' || c.category === 'agent' ? 'dealer' : 'farmer', purpose: 'urgent_draft', stage: 'new',
      ownerId, nextOn: TODAY, districtId: c.districtId, lostReason: null, customerId: c.id,
      note: `${o.number}: ${(note ?? '').trim() || o.draftReason || 'Stock empty draft'}`, createdAt: nowIso(),
    }
    leads.unshift(lead)
    o.history.push({ at: nowIso(), by: session.staff.name, text: `Sent to ${staffName(ownerId)} as an urgent follow-up` })
    o.updatedAt = nowIso()
    return leadOut(session, lead, lang)
  }),

  route('post', '/api/crm/leads/:id/stage', 'crm', async ({ session, params, body, lang }) => {
    requirePermission(session, 'crm.edit')
    const lead = byId(leads, params.id) ?? fail(404, 'NOT_FOUND', 'No such lead.')
    const input = await body<{ stage: LeadStage; lostReason?: string; nextOn?: string }>()
    check({
      lostReason: input.stage === 'lost' && (input.lostReason ?? '').trim().length < 3 && 'Why was it lost?',
      nextOn: OPEN_STAGES.includes(input.stage) && !input.nextOn && !lead.nextOn && 'When is the next call?',
    })
    lead.stage = input.stage
    lead.lostReason = input.stage === 'lost' ? input.lostReason!.trim() : null
    lead.nextOn = OPEN_STAGES.includes(input.stage) ? input.nextOn ?? lead.nextOn : null
    return leadOut(session, lead, lang)
  }),

  route('get', '/api/crm/lists', 'crm', () => lists.map(listOut)),

  route('post', '/api/crm/lists/preview', 'crm', async ({ session, body }) => {
    requirePermission(session, 'crm.lists')
    const input = await body<CallingListInput>()
    const picked = pickCustomers(input)
    return { count: picked.length, sample: picked.slice(0, 6).map((c) => c.name) }
  }),

  route('post', '/api/crm/lists', 'crm', async ({ session, body, lang }) => {
    requirePermission(session, 'crm.lists')
    const input = await body<CallingListInput>()
    check({
      name: (input.name ?? '').trim().length < 3 && 'Name the list.',
      say: (input.say ?? '').trim().length < 5 && 'What should officers say?',
      officerIds: !input.officerIds?.length && 'Give it to at least one officer.',
    })
    const picked = pickCustomers(input)
    if (!picked.length) fail(422, 'VALIDATION', 'No customer matches these filters.')
    const officers = input.useAi ? [...input.officerIds] : input.officerIds
    const rec: ListRec = {
      id: newId('cl'), name: input.name.trim(), filters: describeFilters(input, lang), say: input.say.trim(), collect: (input.collect ?? '').trim(),
      members: picked.map((c, i) => ({ customerId: c.id, officerId: officers[i % officers.length], done: false })), createdAt: nowIso(), status: 'active',
    }
    lists.unshift(rec)
    logActivity(session.staff.name, 'edit', `Calling list “${rec.name}” (${picked.length} customers)`)
    return listOut(rec)
  }),

  route('get', '/api/crm/campaigns', 'crm', ({ lang }) => campaigns.map((c) => campaignOut(c, lang))),

  route('post', '/api/crm/campaigns', 'crm', async ({ session, body, lang }) => {
    requirePermission(session, 'crm.lists')
    const input = await body<CampaignInput>()
    check({
      name: (input.name ?? '').trim().length < 3 && 'Name the campaign.',
      product: (input.product ?? '').trim().length < 3 && 'Which product?',
      from: !input.from && 'Start day.',
      to: (!input.to || input.to < input.from) && 'End day after the start.',
      points: !(input.points ?? []).some((p) => p.trim()) && 'Give officers at least one talking point.',
    })
    const rec: CampaignRec = { id: newId('cmp'), name: input.name.trim(), product: input.product.trim(), from: input.from, to: input.to, districtIds: input.districtIds ?? [], points: input.points.map((p) => p.trim()).filter(Boolean) }
    campaigns.unshift(rec)
    return campaignOut(rec, lang)
  }),

  // The call centre head's day (FR-CRM-09, 10).
  route('get', '/api/crm/reports', 'crm', ({ session, q }): CallReport => {
    requirePermission(session, 'crm.reports')
    const day = q('date') || TODAY
    const today = calls.filter((c) => dhakaDay(c.at) === day)
    const orders = db.orders.filter((o) => o.date === day && OFFICERS.includes(o.makerId) && o.status !== 'cancelled')
    const overdue = leads.filter((l) => l.nextOn && l.nextOn < day && OPEN_STAGES.includes(l.stage))
    const missed = today.filter((c) => c.direction === 'in' && c.result === 'missed' && !c.calledBack)
    const alerts: CallReport['alerts'] = [
      ...today.filter((c) => c.mood === 'annoyed').slice(0, 4).map((c) => ({ kind: 'annoyed', text: `${byId(db.customers, c.customerId)?.name ?? c.phone} was annoyed: ${c.summary || 'no summary'}`, at: c.at })),
      ...missed.slice(0, 4).map((c) => ({ kind: 'missed_callback', text: `Missed call from ${byId(db.customers, c.customerId)?.name ?? c.phone} not returned`, at: c.at })),
    ]
    const byOfficer = OFFICERS.map((id) => {
      const mine = today.filter((c) => c.officerId === id)
      return {
        officer: staffName(id),
        calls: mine.length,
        answered: mine.filter((c) => c.result === 'answered').length,
        talkMinutes: Math.round(mine.reduce((s, c) => s + (c.result === 'answered' ? c.seconds : 0), 0) / 60),
        orders: orders.filter((o) => o.makerId === id).length,
        overdue: overdue.filter((l) => l.ownerId === id).length,
      }
    })
    for (const o of byOfficer) if (o.calls < 4 && day === TODAY) alerts.push({ kind: 'idle', text: `${o.officer} made only ${o.calls} calls so far`, at: nowIso() })
    return {
      day,
      totals: {
        calls: today.length,
        answered: today.filter((c) => c.result === 'answered').length,
        missed: today.filter((c) => c.result === 'missed').length,
        orders: orders.length,
        overdueLeads: overdue.length,
        missedCallbacks: missed.length,
      },
      officers: byOfficer,
      alerts: alerts.sort((a, b) => b.at.localeCompare(a.at)),
      recordings: today.filter((c) => c.recording).slice(0, 12).map((c) => callOut(session, c)),
    }
  }),
]

/** Figures the dashboard and suggestions use. */
export const crmFacts = {
  overdueLeads: () => leads.filter((l) => l.nextOn && l.nextOn < TODAY && OPEN_STAGES.includes(l.stage)).length,
  callCount: (officerIds: Set<string> | null, from: string, to: string) =>
    calls.filter((c) => (!officerIds || officerIds.has(c.officerId)) && dhakaDay(c.at) >= from && dhakaDay(c.at) <= to).length,
  /** Customers who order regularly and are due again, for "who to call" suggestions. */
  dueToReorder: () => {
    const out: Array<{ id: string; name: string; every: number; lateBy: number }> = []
    for (const c of db.customers.filter((x) => x.status === 'approved')) {
      const dates = db.orders.filter((o) => o.customerId === c.id && o.status === 'confirmed').map((o) => o.date).sort().reverse()
      if (dates.length < 3) continue
      const every = Math.round(daysBetween(dates[dates.length - 1], dates[0]) / (dates.length - 1))
      const lateBy = daysBetween(dates[0], TODAY) - every
      if (every > 0 && lateBy >= 0) out.push({ id: c.id, name: c.name, every, lateBy })
    }
    return out.sort((a, b) => b.lateBy - a.lateBy)
  },
}
