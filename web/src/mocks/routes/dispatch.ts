/** Dispatch queue, courier booking, COD settlement and website orders (FR-DSP-01 to 05, FR-WEB-01, FR-ONE-06). */
import type { BookingResult, CodCourierSummary, CodParcel, CodSettlement, Parcel, WebOrder } from '@/api/types'
import { dhakaDay } from '@/i18n/format'
import {
  area,
  areaUp,
  byId,
  cashToCollect,
  daysAgo,
  db,
  docNo,
  isoAt,
  logActivity,
  logChange,
  newId,
  nowIso,
  orderTotal,
  postJournal,
  TODAY,
  type CustomerRec,
  type OrderRec,
  type ParcelRec,
} from '../db'
import { seeded } from '../rng'
import { check, fail, list, phoneFor, requirePermission, route, takaText, type Lang, type MockSession } from '../util'
import { areaName } from './masters'
import { reverseSale } from './sales'

const r = seeded(4242)

// ---------------------------------------------------------------- parcels (FR-DSP-01 to 04)

export function parcelOut(s: MockSession, p: ParcelRec, lang: Lang): Parcel {
  const o = byId(db.orders, p.orderId)!
  const c = byId(db.customers, o.customerId)!
  return {
    id: p.id,
    order: { id: o.id, number: o.number, date: o.date },
    customer: { id: c.id, name: c.name, phone: phoneFor(s, c.phone), category: c.category },
    address: p.address,
    division: areaName(areaUp(c.districtId, 'division'), lang),
    district: areaName(area(c.districtId), lang),
    territory: c.territoryId ? areaName(area(c.territoryId), lang) : null,
    courier: p.courier,
    deliveryOn: p.deliveryOn,
    stage: p.stage,
    held: p.held,
    holdReason: p.holdReason,
    booking: p.booking,
    attempts: p.attempts,
    nextTryAt: p.nextTryAt,
    consignmentNo: p.consignmentNo,
    terms: o.terms,
    cashToCollect: p.stage === 'cancelled' ? 0 : cashToCollect(o),
    codCollected: p.codCollected,
    fee: p.fee,
    packets: o.lines.reduce((sum, l) => sum + l.qty, 0),
    total: orderTotal(o),
    events: p.events,
  }
}

const RETRY_MINUTES = [2, 4, 8, 16]
let bookingCalls = 0

/** One booking call to Pathao. Now and then it times out and the worker retries at 2, 4, 8, 16 min (FR-DSP-02). */
function tryBooking(p: ParcelRec, by: string): 'booked' | 'retrying' | 'failed' {
  bookingCalls++
  p.attempts++
  const timedOut = bookingCalls % 5 === 0 && p.attempts <= 2
  if (!timedOut) {
    p.booking = 'booked'
    p.nextTryAt = null
    p.consignmentNo = `DP${TODAY.replaceAll('-', '').slice(2)}${String(10000 + ((bookingCalls * 7919) % 89999))}`
    p.events.push({ at: nowIso(), by, text: `Booked with Pathao · ${p.consignmentNo}` })
    return 'booked'
  }
  if (p.attempts > RETRY_MINUTES.length) {
    p.booking = 'failed'
    p.nextTryAt = null
    p.events.push({ at: nowIso(), by, text: 'Pathao booking failed after 4 tries' })
    return 'failed'
  }
  p.booking = 'retrying'
  p.nextTryAt = new Date(Date.now() + RETRY_MINUTES[p.attempts - 1] * 60_000).toISOString()
  p.events.push({ at: nowIso(), by, text: `Pathao did not answer; trying again in ${RETRY_MINUTES[p.attempts - 1]} min` })
  return 'retrying'
}

/** The courier worker: retries that are due run when anyone looks at the queue. */
function runDueRetries() {
  const now = nowIso()
  for (const p of db.parcels) if (p.booking === 'retrying' && p.nextTryAt && p.nextTryAt <= now) tryBooking(p, 'courier worker')
}

const COURIER_FEE = { pathao: [80, 130], sundarban: [100, 150], hand: [0, 0] } as const

/** Delivered: COD is a payment into 1210 matched to the invoice; the fee posts once (FR-DSP-05). */
function deliver(p: ParcelRec, by: string) {
  const o = byId(db.orders, p.orderId)!
  const c = byId(db.customers, o.customerId)!
  const collect = cashToCollect(o)
  p.stage = 'delivered'
  p.deliveredOn = TODAY
  const [lo, hi] = COURIER_FEE[p.courier]
  p.fee = p.courier === 'hand' ? 0 : r.int(lo, hi) * 100
  if (collect > 0) {
    p.codCollected = collect
    const method = p.courier === 'hand' ? 'cash' : 'cod'
    db.payments.push({ id: newId('pay'), customerId: c.id, orderId: o.id, date: TODAY, amount: collect, method })
    postJournal(TODAY, 'Receipt', o.number.replace('INV', 'CD'), [{ account: method === 'cod' ? '1210' : '1100', debit: collect, memo: method === 'cod' ? 'COD collected by courier' : 'Cash on hand delivery' }, { account: '1200', credit: collect, party: c.name }], by)
  }
  if (p.fee > 0) postJournal(TODAY, 'Delivery', `DL-${o.number.slice(9)}`, [{ account: '5300', debit: p.fee, memo: `${p.courier} fee` }, { account: '1210', credit: p.fee }], by)
  p.events.push({ at: nowIso(), by, text: collect > 0 ? `Delivered · ৳${takaText(collect)} collected` : 'Delivered' })
}

const getParcel = (id: string) => byId(db.parcels, id) ?? fail(404, 'NOT_FOUND', 'No such parcel.')
const getOrder = (p: ParcelRec): OrderRec => byId(db.orders, p.orderId)!
const BEFORE_SENT = new Set(['waiting', 'printed', 'packed'])

function stageCounts() {
  const counts: Record<string, number> = { all: 0, held: 0, retrying: 0, failed: 0, returnPending: 0 }
  for (const p of db.parcels) {
    counts.all++
    counts[p.stage] = (counts[p.stage] ?? 0) + 1
    if (p.held) counts.held++
    if (p.booking === 'retrying') counts.retrying++
    if (p.booking === 'failed') counts.failed++
    if (p.stage === 'returned' && !db.returns.some((x) => x.orderId === p.orderId)) counts.returnPending++
  }
  return counts
}

// ---------------------------------------------------------------- COD settlements (FR-DSP-05)

interface SettlementRec {
  id: string
  number: string
  courier: 'pathao' | 'sundarban'
  date: string
  parcelIds: string[]
  collected: number
  fees: number
  net: number
  bankCode: string
  by: string
}
const settlements: SettlementRec[] = []

const BANKS: Record<string, string> = { '1110': 'City Bank', '1120': 'bKash merchant', '1130': 'Nagad merchant' }

const settlementOut = (x: SettlementRec): CodSettlement => ({
  id: x.id,
  number: x.number,
  courier: x.courier,
  date: x.date,
  parcels: x.parcelIds.length,
  collected: x.collected,
  fees: x.fees,
  net: x.net,
  bankAccount: `${x.bankCode} · ${BANKS[x.bankCode] ?? ''}`,
  by: x.by,
})

const codDelivered = (courier?: string) =>
  db.parcels.filter((p) => (p.stage === 'delivered' || p.stage === 'partial') && p.courier !== 'hand' && (!courier || p.courier === courier))

function settle(courier: 'pathao' | 'sundarban', parcelIds: string[], bankCode: string, by: string, date = TODAY): SettlementRec {
  const parcels = parcelIds.map(getParcel)
  for (const p of parcels) {
    if (p.courier !== courier) fail(422, 'VALIDATION', `Parcel ${getOrder(p).number} went with another courier.`)
    if (p.settlementId) fail(409, 'ALREADY_DECIDED', `Parcel ${getOrder(p).number} is already settled.`)
    if (p.stage !== 'delivered' && p.stage !== 'partial') fail(409, 'BAD_STATUS', `Parcel ${getOrder(p).number} is not delivered.`)
  }
  const collected = parcels.reduce((s, p) => s + p.codCollected, 0)
  const fees = parcels.reduce((s, p) => s + p.fee, 0)
  const net = collected - fees
  const rec: SettlementRec = { id: newId('st'), number: docNo('CS', 4), courier, date, parcelIds, collected, fees, net, bankCode, by }
  if (net > 0) postJournal(date, 'COD settlement', rec.number, [{ account: bankCode, debit: net, memo: `${courier} COD paid out` }, { account: '1210', credit: net }], by)
  if (net < 0) postJournal(date, 'COD settlement', rec.number, [{ account: '1210', debit: -net }, { account: bankCode, credit: -net, memo: `Paid ${courier} fees beyond COD` }], by)
  for (const p of parcels) p.settlementId = rec.id
  settlements.unshift(rec)
  return rec
}

// ---------------------------------------------------------------- website orders (FR-WEB-01)

interface WebOrderRec {
  id: string
  wooNumber: string
  date: string
  name: string
  phone: string
  districtId: string
  lines: Array<{ name: string; qty: number; price: number; itemId: string | null }>
  payment: 'cod' | 'bkash'
  status: 'new' | 'imported' | 'duplicate'
  erpOrderId: string | null
  note: string | null
}
const webOrders: WebOrderRec[] = []
let wooSerial = 18240

function webOrderOut(w: WebOrderRec, s: MockSession, lang: Lang): WebOrder {
  const matched = db.customers.find((c) => c.phone === w.phone)
  const erp = byId(db.orders, w.erpOrderId)
  return {
    id: w.id,
    wooNumber: w.wooNumber,
    date: w.date,
    customer: { name: w.name, phone: phoneFor(s, w.phone), matched: matched ? { id: matched.id, name: matched.name } : null },
    district: areaName(area(w.districtId), lang),
    lines: w.lines.map((l) => ({ name: l.name, qty: l.qty, price: l.price, matchedItem: l.itemId })),
    total: w.lines.reduce((sum, l) => sum + l.qty * l.price, 0),
    payment: w.payment,
    status: w.status,
    erpOrder: erp ? { id: erp.id, number: erp.number } : null,
    note: w.note,
  }
}

const WEB_NAMES = ['Shahin Alam', 'Rokeya Begum', 'Moniruzzaman', 'Taslima Akter', 'Habibullah', 'Sharmin Sultana', 'Abul Kalam', 'Nazmul Huda', 'Ferdousi Rahman', 'Kawsar Ahmed']

function newWebOrder(when: string): WebOrderRec {
  const reuse = r.chance(0.35) ? r.pick(db.customers.filter((c) => c.status === 'approved' && c.category === 'farmer')) : null
  const districts = db.areas.filter((a) => a.level === 'district')
  const lines: WebOrderRec['lines'] = []
  const count = r.int(1, 3)
  for (let i = 0; i < count; i++) {
    const it = r.pick(db.items.filter((x) => x.active && x.packSize <= 50))
    if (lines.some((l) => l.itemId === it.id)) continue
    const sn = byId(db.sellingNames, it.sellingNameId)!
    lines.push({ name: `${sn.name} (${it.packSize}g)`, qty: r.int(1, 4), price: it.retail, itemId: it.id })
  }
  if (r.chance(0.12)) lines.push({ name: 'Garden starter kit (bundle)', qty: 1, price: 45000, itemId: null })
  return {
    id: newId('web'),
    wooNumber: `#${++wooSerial}`,
    date: when,
    name: reuse?.name ?? r.pick(WEB_NAMES),
    phone: reuse?.phone ?? `01${r.pick(['3', '7', '8', '9'])}${String(r.int(10000000, 99999999))}`,
    districtId: reuse?.districtId ?? r.pick(districts).id,
    lines,
    payment: r.chance(0.7) ? 'cod' : 'bkash',
    status: 'new',
    erpOrderId: null,
    note: lines.some((l) => !l.itemId) ? 'One line has no matching item; it is left out on import.' : null,
  }
}

function importWebOrder(w: WebOrderRec, by: string, byId_: string): { duplicate: boolean; createdCustomer: boolean } {
  if (w.status !== 'new') return { duplicate: false, createdCustomer: false }
  const clash = webOrders.find((x) => x !== w && x.status === 'imported' && x.phone === w.phone && dhakaDay(x.date) === dhakaDay(w.date))
  if (clash) {
    w.status = 'duplicate'
    w.note = `Same phone and day as ${clash.wooNumber}; not imported twice.`
    return { duplicate: true, createdCustomer: false }
  }
  let c: CustomerRec | undefined = db.customers.find((x) => x.phone === w.phone)
  let createdCustomer = false
  if (!c) {
    const territory = db.areas.find((a) => a.level === 'territory' && areaUp(a.id, 'district')?.id === w.districtId)
    c = {
      id: newId('cus'), code: `C-${1001 + db.customers.length}`, name: w.name, phone: w.phone, category: 'farmer', trade: 'retail', level: 'new', status: 'new',
      districtId: w.districtId, territoryId: territory?.id ?? null, officerId: territory?.officerId ?? 'staff-9', creditLimit: 0, creditDays: 0,
      shopAddress: '', deliveryAddress: `${area(w.districtId)?.name ?? ''} (from website)`, bestCallTimes: '', addedBy: 'Website import', createdAt: nowIso(),
    }
    db.customers.push(c)
    db.approvals.unshift({
      id: newId('apr'), kind: 'new_customer', ref: c.code, notes: { en: [`${c.name} · website order ${w.wooNumber}`], bn: [`${c.name} · ওয়েবসাইট অর্ডার ${w.wooNumber}`] },
      status: 'pending', requestedBy: 'Website import', requestedById: 'web', requestedAt: nowIso(), decidedBy: null, decidedAt: null, decisionNote: null,
      link: `/crm/customers?open=${c.id}`, targetId: c.id,
    })
    createdCustomer = true
  }
  const now = nowIso()
  const o: OrderRec = {
    id: newId('ord'), number: docNo('INV'), date: TODAY, status: 'draft', customerId: c.id, channel: 'web', terms: 'cash', courier: 'pathao', deliveryOn: null,
    lines: w.lines.filter((l) => l.itemId).map((l) => ({ id: newId('ol'), itemId: l.itemId!, qty: l.qty, price: l.price, batches: [] })),
    advancePaid: w.payment === 'bkash' ? w.lines.reduce((s, l) => s + (l.itemId ? l.qty * l.price : 0), 0) : 0,
    note: `Website order ${w.wooNumber}`, maker: by, makerId: byId_, createdAt: now, updatedAt: now,
    draftReason: 'Imported from the website; check and confirm', stockEmpty: false, printCount: 0, approvalId: null,
    history: [{ at: now, by, text: `Imported from website order ${w.wooNumber}` }],
  }
  db.orders.push(o)
  w.status = 'imported'
  w.erpOrderId = o.id
  return { duplicate: false, createdCustomer }
}

// ---------------------------------------------------------------- seed

export function seedDispatch() {
  const closed = db.closedThrough
  db.closedThrough = null
  try {
    // Booking problems and a held parcel for the dispatch screen.
    const waiting = db.parcels.filter((p) => p.courier === 'pathao' && (p.stage === 'printed' || p.stage === 'packed'))
    const failed = waiting[0]
    if (failed) {
      Object.assign(failed, { booking: 'failed', attempts: 5, nextTryAt: null })
      failed.events.push({ at: isoAt(TODAY, 9, 40), by: 'courier worker', text: 'Pathao booking failed after 4 tries' })
    }
    const retrying = waiting[1]
    if (retrying) {
      Object.assign(retrying, { booking: 'retrying', attempts: 2, nextTryAt: new Date(Date.now() + 3 * 60_000).toISOString() })
      retrying.events.push({ at: nowIso(), by: 'courier worker', text: 'Pathao did not answer; trying again in 4 min' })
    }
    const held = db.parcels.find((p) => p.stage === 'packed' && p !== failed && p !== retrying)
    if (held) {
      Object.assign(held, { held: true, holdReason: 'Customer asked to deliver after Friday' })
      held.events.push({ at: isoAt(daysAgo(0), 10, 5), by: 'Kamrul Hossain', text: 'Held: Customer asked to deliver after Friday' })
    }

    // Couriers pay out COD weekly; the last week is still unsettled.
    for (const courier of ['pathao', 'sundarban'] as const) {
      const delivered = codDelivered(courier).filter((p) => p.deliveredOn && p.deliveredOn <= daysAgo(7))
      const byWeek = new Map<string, ParcelRec[]>()
      for (const p of delivered) {
        const day = new Date(`${p.deliveredOn}T00:00:00Z`)
        const friday = new Date(day.getTime() + ((5 - day.getUTCDay() + 7) % 7) * 86_400_000).toISOString().slice(0, 10)
        byWeek.set(friday, [...(byWeek.get(friday) ?? []), p])
      }
      for (const [friday, parcels] of [...byWeek].sort(([a], [b]) => a.localeCompare(b))) {
        const payDay = friday < TODAY ? friday : TODAY
        settle(courier, parcels.map((p) => p.id), '1110', 'Mahmuda Khatun', payDay)
      }
    }

    // Website orders: some already imported, one duplicate, the rest new.
    for (let i = 0; i < 14; i++) {
      const hoursAgo = i < 9 ? r.int(1, 30) : r.int(30, 120)
      webOrders.push(newWebOrder(new Date(Date.now() - hoursAgo * 3_600_000).toISOString()))
    }
    webOrders.sort((a, b) => b.date.localeCompare(a.date))
    for (const w of webOrders.slice(9)) importWebOrder(w, 'Popy Sultana', 'staff-18')
    const original = webOrders.find((w) => w.status === 'imported')
    if (original) {
      const twin: WebOrderRec = { ...original, id: newId('web'), wooNumber: `#${++wooSerial}`, status: 'new', erpOrderId: null, lines: original.lines.map((l) => ({ ...l })), note: null }
      webOrders.unshift(twin)
    }
  } finally {
    db.closedThrough = closed
  }
}

// ---------------------------------------------------------------- routes

export const dispatchRoutes = [
  route('get', '/api/dispatch/parcels', 'dispatch', (ctx) => {
    runDueRetries()
    const rows = [...db.parcels].sort((a, b) => getOrder(b).date.localeCompare(getOrder(a).date) || getOrder(b).number.localeCompare(getOrder(a).number))
    return list(ctx, rows, {
      name: 'Dispatch queue',
      map: (p) => parcelOut(ctx.session, p, ctx.lang),
      search: (p) => {
        const o = getOrder(p)
        const c = byId(db.customers, o.customerId)!
        return `${o.number} ${c.name} ${c.phone} ${p.consignmentNo ?? ''}`
      },
      filters: {
        stage: (p, v) => (v === 'held' ? p.held : v === 'retrying' || v === 'failed' ? p.booking === v : v === 'returnPending' ? p.stage === 'returned' && !db.returns.some((x) => x.orderId === p.orderId) : p.stage === v),
        courier: (p, v) => p.courier === v,
        districtId: (p, v) => byId(db.customers, getOrder(p).customerId)!.districtId === v,
        divisionId: (p, v) => areaUp(byId(db.customers, getOrder(p).customerId)!.districtId, 'division')?.id === v,
        booking: (p, v) => p.booking === v,
      },
      date: (p) => getOrder(p).date,
      summary: () => stageCounts(),
      csv: [
        ['Invoice', (p) => p.order.number],
        ['Date', (p) => p.order.date],
        ['Customer', (p) => p.customer.name],
        ['Phone', (p) => p.customer.phone],
        ['District', (p) => p.district],
        ['Address', (p) => p.address],
        ['Courier', (p) => p.courier],
        ['Stage', (p) => p.stage],
        ['Consignment', (p) => p.consignmentNo],
        ['Cash to collect (taka)', (p) => takaText(Number(p.cashToCollect))],
      ],
    })
  }),

  route('post', '/api/dispatch/parcels/book-pathao', 'dispatch', async ({ session, body }) => {
    requirePermission(session, 'dispatch.edit')
    const { parcelIds } = await body<{ parcelIds: string[] }>()
    if (!parcelIds?.length) fail(422, 'VALIDATION', 'Choose parcels to book.')
    const result: BookingResult = { booked: [], retrying: [] }
    for (const id of parcelIds) {
      const p = getParcel(id)
      if (p.courier !== 'pathao') fail(422, 'VALIDATION', `${getOrder(p).number} does not go by Pathao.`)
      if (p.held) fail(422, 'PARCEL_HELD', `${getOrder(p).number} is held: ${p.holdReason}`)
      if (!BEFORE_SENT.has(p.stage)) fail(409, 'BAD_STATUS', `${getOrder(p).number} is already ${p.stage}.`)
      if (p.booking === 'booked') continue
      p.attempts = p.booking === 'failed' ? 0 : p.attempts
      const outcome = tryBooking(p, session.staff.name)
      if (outcome === 'booked') result.booked.push({ parcelId: p.id, consignmentNo: p.consignmentNo! })
      else if (outcome === 'retrying') result.retrying.push({ parcelId: p.id, nextTryAt: p.nextTryAt! })
    }
    logActivity(session.staff.name, 'edit', `Pathao booking: ${result.booked.length} booked, ${result.retrying.length} retrying`)
    return result
  }),

  route('post', '/api/dispatch/parcels/mark-sundarban', 'dispatch', async ({ session, body }) => {
    requirePermission(session, 'dispatch.edit')
    const { parcelIds, consignmentNos } = await body<{ parcelIds: string[]; consignmentNos: Record<string, string> }>()
    for (const id of parcelIds ?? []) {
      const p = getParcel(id)
      const number = (consignmentNos?.[id] ?? '').trim()
      if (p.courier !== 'sundarban') fail(422, 'VALIDATION', `${getOrder(p).number} does not go by Sundarban.`)
      if (number.length < 4) fail(422, 'VALIDATION', `Write the Sundarban number for ${getOrder(p).number}.`, { fields: { [id]: 'Consignment number' } })
      p.consignmentNo = number
      p.booking = 'booked'
      p.events.push({ at: nowIso(), by: session.staff.name, text: `Sundarban number ${number}` })
    }
  }),

  // Pack and send in bulk. A held parcel can be neither (FR-DSP-01).
  route('post', '/api/dispatch/parcels/stage', 'dispatch', async ({ session, body }) => {
    requirePermission(session, 'dispatch.edit')
    const { parcelIds, stage } = await body<{ parcelIds: string[]; stage: 'packed' | 'sent' }>()
    const parcels = (parcelIds ?? []).map(getParcel)
    const held = parcels.filter((p) => p.held)
    if (held.length) fail(422, 'PARCEL_HELD', `Held parcels cannot move: ${held.map((p) => getOrder(p).number).join(', ')}.`, { parcels: held.map((p) => p.id) })
    for (const p of parcels) {
      const number = getOrder(p).number
      if (stage === 'packed' && p.stage !== 'printed') fail(409, 'BAD_STATUS', p.stage === 'waiting' ? `Print ${number} before packing.` : `${number} is already ${p.stage}.`)
      if (stage === 'sent') {
        if (p.stage !== 'packed') fail(409, 'BAD_STATUS', `Pack ${number} before sending.`)
        if (p.courier !== 'hand' && p.booking !== 'booked') fail(422, 'NOT_BOOKED', `Book ${number} with the courier first.`)
      }
    }
    for (const p of parcels) {
      p.stage = stage
      p.events.push({ at: nowIso(), by: session.staff.name, text: stage === 'packed' ? 'Packed' : `Handed to ${p.courier}${p.consignmentNo ? ` · ${p.consignmentNo}` : ''}` })
    }
    logActivity(session.staff.name, 'edit', `${parcels.length} parcels ${stage}`)
    return { moved: parcels.length }
  }),

  route('post', '/api/dispatch/parcels/refresh-statuses', 'dispatch', ({ session }) => {
    runDueRetries()
    const sent = db.parcels.filter((p) => p.stage === 'sent' && !p.held).sort((a, b) => getOrder(a).date.localeCompare(getOrder(b).date))
    let updated = 0
    for (const p of sent.slice(0, 5)) {
      if (getOrder(p).date > daysAgo(1)) continue
      if (updated % 6 === 5) {
        p.stage = 'returned'
        p.events.push({ at: nowIso(), by: `${p.courier} status`, text: 'Customer refused; coming back to store' })
      } else deliver(p, `${p.courier} status`)
      updated++
    }
    logActivity(session.staff.name, 'edit', `Courier statuses refreshed (${updated} changed)`)
    return { updated }
  }),

  route('post', '/api/dispatch/parcels/:id/hold', 'dispatch', async ({ session, params, body, lang }) => {
    requirePermission(session, 'dispatch.edit')
    const p = getParcel(params.id)
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'A hold needs a reason.' })
    if (!BEFORE_SENT.has(p.stage)) fail(409, 'BAD_STATUS', 'Only parcels not yet sent can be held.')
    p.held = true
    p.holdReason = reason.trim()
    p.events.push({ at: nowIso(), by: session.staff.name, text: `Held: ${reason.trim()}` })
    logChange(session.staff.name, `Parcel ${getOrder(p).number}`, 'held', 'no', 'yes', reason.trim())
    return parcelOut(session, p, lang)
  }),

  route('post', '/api/dispatch/parcels/:id/release', 'dispatch', async ({ session, params, body, lang }) => {
    requirePermission(session, 'dispatch.edit')
    const p = getParcel(params.id)
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why it is released.' })
    if (!p.held) fail(409, 'BAD_STATUS', 'This parcel is not held.')
    p.held = false
    p.holdReason = null
    p.events.push({ at: nowIso(), by: session.staff.name, text: `Released: ${reason.trim()}` })
    logChange(session.staff.name, `Parcel ${getOrder(p).number}`, 'held', 'yes', 'no', reason.trim())
    return parcelOut(session, p, lang)
  }),

  // Cancel before sending: packets go back to their batches and the sale reverses.
  route('post', '/api/dispatch/parcels/:id/cancel', 'dispatch', async ({ session, params, body, lang }) => {
    requirePermission(session, 'dispatch.edit')
    const p = getParcel(params.id)
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'A cancel needs a reason.' })
    if (!BEFORE_SENT.has(p.stage)) fail(409, 'BAD_STATUS', 'A parcel already sent cannot be cancelled; book a return instead.')
    reverseSale(getOrder(p), session.staff.name, reason.trim())
    p.stage = 'cancelled'
    p.held = false
    p.events.push({ at: nowIso(), by: session.staff.name, text: `Cancelled: ${reason.trim()}` })
    logChange(session.staff.name, `Parcel ${getOrder(p).number}`, 'stage', 'waiting', 'cancelled', reason.trim())
    return parcelOut(session, p, lang)
  }),

  route('post', '/api/dispatch/parcels/:id/rebook', 'dispatch', ({ session, params, lang }) => {
    requirePermission(session, 'dispatch.edit')
    const p = getParcel(params.id)
    if (p.courier !== 'pathao') fail(422, 'VALIDATION', 'Only Pathao parcels are booked by the system.')
    if (p.held) fail(422, 'PARCEL_HELD', `This parcel is held: ${p.holdReason}`)
    if (!BEFORE_SENT.has(p.stage)) fail(409, 'BAD_STATUS', 'This parcel is already on its way.')
    p.attempts = 0
    p.booking = 'booking'
    tryBooking(p, session.staff.name)
    logChange(session.staff.name, `Parcel ${getOrder(p).number}`, 'booking', 'failed', p.booking, 'Rebooked by hand')
    return parcelOut(session, p, lang)
  }),

  route('post', '/api/dispatch/parcels/:id/fix', 'dispatch', async ({ session, params, body, lang }) => {
    requirePermission(session, 'dispatch.edit')
    const p = getParcel(params.id)
    const input = await body<{ address?: string; courier?: ParcelRec['courier']; deliveryOn?: string | null; reason: string }>()
    check({ reason: (input.reason ?? '').trim().length < 3 && 'Write why it changed.' })
    if (!BEFORE_SENT.has(p.stage)) fail(409, 'BAD_STATUS', 'A parcel already sent cannot change.')
    const record = `Parcel ${getOrder(p).number}`
    if (input.address !== undefined && input.address.trim() !== p.address) {
      check({ address: input.address.trim().length < 5 && 'Write the full address.' })
      logChange(session.staff.name, record, 'address', p.address, input.address.trim(), input.reason)
      p.address = input.address.trim()
    }
    if (input.courier && input.courier !== p.courier) {
      logChange(session.staff.name, record, 'courier', p.courier, input.courier, input.reason)
      p.courier = input.courier
      getOrder(p).courier = input.courier
      Object.assign(p, { booking: 'none', attempts: 0, nextTryAt: null, consignmentNo: null })
    }
    if (input.deliveryOn !== undefined && input.deliveryOn !== p.deliveryOn) {
      logChange(session.staff.name, record, 'delivery day', p.deliveryOn ?? 'same day', input.deliveryOn ?? 'same day', input.reason)
      p.deliveryOn = input.deliveryOn
    }
    p.events.push({ at: nowIso(), by: session.staff.name, text: `Details fixed: ${input.reason.trim()}` })
    return parcelOut(session, p, lang)
  }),

  // ---------------------------------------------------------------- COD (FR-DSP-05)
  route('get', '/api/dispatch/cod/summary', 'dispatch', () =>
    (['pathao', 'sundarban'] as const).map<CodCourierSummary>((courier) => {
      const parcels = codDelivered(courier)
      const open = parcels.filter((p) => !p.settlementId)
      const collected = parcels.reduce((s, p) => s + p.codCollected, 0)
      const fees = parcels.reduce((s, p) => s + p.fee, 0)
      return {
        courier,
        delivered: parcels.length,
        collected,
        fees,
        net: collected - fees,
        unsettledParcels: open.length,
        unsettledNet: open.reduce((s, p) => s + p.codCollected - p.fee, 0),
      }
    }),
  ),

  route('get', '/api/dispatch/cod/parcels', 'dispatch', (ctx) =>
    list(ctx, codDelivered().sort((a, b) => (b.deliveredOn ?? '').localeCompare(a.deliveredOn ?? '')), {
      name: 'COD parcels',
      map: (p): CodParcel => ({
        id: p.id,
        consignmentNo: p.consignmentNo ?? '—',
        order: getOrder(p).number,
        customer: byId(db.customers, getOrder(p).customerId)!.name,
        deliveredOn: p.deliveredOn ?? TODAY,
        collected: p.codCollected,
        fee: p.fee,
        net: p.codCollected - p.fee,
        settlement: byId(settlements, p.settlementId)?.number ?? null,
      }),
      search: (p) => `${getOrder(p).number} ${p.consignmentNo ?? ''} ${byId(db.customers, getOrder(p).customerId)!.name}`,
      filters: { courier: (p, v) => p.courier === v, settled: (p, v) => (v === 'yes' ? !!p.settlementId : v === 'no' ? !p.settlementId : true) },
      date: (p) => p.deliveredOn ?? TODAY,
      csv: [['Consignment', (p) => p.consignmentNo], ['Invoice', (p) => p.order], ['Customer', (p) => p.customer], ['Delivered', (p) => p.deliveredOn], ['Collected (taka)', (p) => takaText(Number(p.collected))], ['Fee (taka)', (p) => takaText(Number(p.fee))], ['Net (taka)', (p) => takaText(Number(p.net))], ['Settlement', (p) => p.settlement]],
    }),
  ),

  route('get', '/api/dispatch/cod/settlements', 'dispatch', (ctx) =>
    list(ctx, settlements, {
      name: 'COD settlements',
      map: settlementOut,
      search: (x) => x.number,
      filters: { courier: (x, v) => x.courier === v },
      date: (x) => x.date,
      csv: [['Settlement', (x) => x.number], ['Courier', (x) => x.courier], ['Date', (x) => x.date], ['Parcels', (x) => x.parcels], ['Collected (taka)', (x) => takaText(Number(x.collected))], ['Fees (taka)', (x) => takaText(Number(x.fees))], ['Net (taka)', (x) => takaText(Number(x.net))]],
    }),
  ),

  route('post', '/api/dispatch/cod/settlements', 'dispatch', async ({ session, body }) => {
    requirePermission(session, 'accounts.post')
    const input = await body<{ courier: 'pathao' | 'sundarban'; parcelIds: string[]; bankCode: string }>()
    if (!input.parcelIds?.length) fail(422, 'VALIDATION', 'Choose the parcels this payout covers.')
    if (!BANKS[input.bankCode]) fail(422, 'VALIDATION', 'Choose the account the money came into.', { fields: { bankCode: 'Choose an account' } })
    const rec = settle(input.courier, input.parcelIds, input.bankCode, session.staff.name)
    return settlementOut(rec)
  }),

  // ---------------------------------------------------------------- website orders (FR-WEB-01)
  route('get', '/api/web/orders', 'sales', (ctx) =>
    list(ctx, webOrders, {
      name: 'Website orders',
      map: (w) => webOrderOut(w, ctx.session, ctx.lang),
      search: (w) => `${w.wooNumber} ${w.name} ${w.phone}`,
      filters: { status: (w, v) => w.status === v },
      date: (w) => dhakaDay(w.date),
      csv: [['Woo number', (w) => w.wooNumber], ['Date', (w) => w.date], ['Customer', (w) => w.customer.name], ['Phone', (w) => w.customer.phone], ['District', (w) => w.district], ['Total (taka)', (w) => takaText(Number(w.total))], ['Status', (w) => w.status]],
    }),
  ),

  route('post', '/api/web/orders/fetch', 'sales', ({ session }) => {
    const count = r.int(1, 3)
    for (let i = 0; i < count; i++) webOrders.unshift(newWebOrder(new Date(Date.now() - i * 600_000).toISOString()))
    logActivity(session.staff.name, 'edit', `Fetched ${count} website orders`)
    return { fetched: count }
  }),

  route('post', '/api/web/orders/import', 'sales', async ({ session, body }) => {
    requirePermission(session, 'sales.create')
    const { ids } = await body<{ ids: string[] }>()
    if (!ids?.length) fail(422, 'VALIDATION', 'Choose the orders to import.')
    let imported = 0
    let duplicates = 0
    let customersCreated = 0
    // Oldest first, so a later twin is the one caught as a duplicate.
    const chosen = ids.map((id) => byId(webOrders, id) ?? fail(404, 'NOT_FOUND', 'No such website order.')).sort((a, b) => a.date.localeCompare(b.date))
    for (const w of chosen) {
      if (w.status !== 'new') continue
      const outcome = importWebOrder(w, session.staff.name, session.staff.id)
      if (outcome.duplicate) duplicates++
      else imported++
      if (outcome.createdCustomer) customersCreated++
    }
    logActivity(session.staff.name, 'edit', `Website import: ${imported} imported, ${duplicates} duplicates`)
    return { imported, duplicates, customersCreated }
  }),
]

