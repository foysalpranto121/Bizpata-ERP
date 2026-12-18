/** Orders, the order screen's catalog, bulk print and returns (FR-SAL, FR-DSP-06, FR-ONE-02 to 05). */
import type { CatalogItem, ConfirmResult, Order, OrderInput, PrintableInvoice, PrintTicks, ReturnDoc, ReturnInput } from '@/api/types'
import { daysBetween, dhakaDay } from '@/i18n/format'
import {
  area,
  areaUp,
  byId,
  customerMoney,
  db,
  docNo,
  item,
  itemCrop,
  itemName,
  logActivity,
  lot,
  moveItem,
  newId,
  nowIso,
  orderPaid,
  orderReturned,
  orderTotal,
  postJournal,
  realStock,
  TODAY,
  variety,
  type BatchRec,
  type CustomerRec,
  type OrderRec,
  type ReturnRec,
} from '../db'
import { allocate, COST_PER_KG } from '../seed'
import { printDefaults, settings } from '../settingsStore'
import { check, fail, list, phoneFor, requirePermission, route, takaText, type Lang, type MockSession } from '../util'
import { comingSoon, currentLot, shownFor } from './availability'
import { areaName, cropName } from './masters'

// ---------------------------------------------------------------- shared helpers

/** Cost of packets at their batch's cost per kg, in whole taka (as the books post it). */
export const packetCost = (batch: BatchRec, qty: number) =>
  Math.round(((qty * item(batch.itemId).packSize) / 1000) * (batch.costPerKg / 100)) * 100

export const parcelOf = (orderId: string) => db.parcels.find((p) => p.orderId === orderId)

const itemLabel = (itemId: string) => `${itemName(itemId)} ${item(itemId).packSize} g`

function returnedByLine(orderId: string): Map<string, number> {
  const map = new Map<string, number>()
  for (const r of db.returns) if (r.orderId === orderId) for (const l of r.lines) map.set(l.lineId, (map.get(l.lineId) ?? 0) + l.qty)
  return map
}

function returnedFromBatch(orderId: string, lineId: string, batchId: string): number {
  let sum = 0
  for (const r of db.returns) if (r.orderId === orderId) for (const l of r.lines) if (l.lineId === lineId && l.batchId === batchId) sum += l.qty
  return sum
}

export function orderOut(s: MockSession, o: OrderRec, lang: Lang): Order {
  const c = byId(db.customers, o.customerId)!
  const approval = byId(db.approvals, o.approvalId)
  const ageDays = Math.max(0, daysBetween(dhakaDay(o.createdAt), TODAY))
  const returned = returnedByLine(o.id)
  return {
    id: o.id,
    number: o.number,
    date: o.date,
    status: o.status,
    customer: {
      id: c.id,
      name: c.name,
      phone: phoneFor(s, c.phone),
      category: c.category,
      division: areaName(areaUp(c.districtId, 'division'), lang),
      district: areaName(area(c.districtId), lang),
      territory: c.territoryId ? areaName(area(c.territoryId), lang) : null,
    },
    channel: o.channel,
    terms: o.terms,
    courier: o.courier,
    deliveryOn: o.deliveryOn,
    lines: o.lines.map((l) => {
      const it = item(l.itemId)
      return {
        id: l.id,
        item: { id: it.id, name: itemName(it.id), packSize: it.packSize, code: it.code, crop: cropName(itemCrop(it.id).id, lang) },
        qty: l.qty,
        price: l.price,
        amount: l.qty * l.price,
        batches: l.batches.map((b) => {
          const batch = byId(db.batches, b.batchId)!
          return { number: batch.number, lotNo: lot(batch.lotId).lotNo, qty: b.qty, viaAlias: b.viaAlias }
        }),
        returnedQty: returned.get(l.id) ?? 0,
      }
    }),
    total: orderTotal(o),
    advancePaid: o.advancePaid,
    note: o.note,
    maker: o.maker,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    draftReason: o.draftReason,
    stockEmpty: o.stockEmpty,
    stale: o.status === 'draft' && ageDays > settings.staleDraftDays,
    ageDays,
    printed: o.printCount > 0,
    printCount: o.printCount,
    approval: approval ? { kind: approval.kind, status: approval.status } : null,
    history: o.history,
  }
}

/** The smallest advance this customer pays on a cash sale of this size (FR-SAL-08). */
export function requiredAdvance(c: CustomerRec, total: number): number {
  let minimum = Number(c.level === 'good' ? settings.advanceGoodHistory : settings.advanceWeakMinimum)
  for (const tier of settings.advanceTiers) if (total > Number(tier.above)) minimum = Math.max(minimum, Number(tier.minimum))
  return Math.min(minimum, total)
}

/** Puts a confirmed sale back: packets into their batches, journals reversed (parcel cancelled before sending). */
export function reverseSale(o: OrderRec, by: string, reason: string) {
  const c = byId(db.customers, o.customerId)!
  const doc = `${o.number}-X`
  let cost = 0
  for (const l of o.lines) {
    for (const b of l.batches) {
      const batch = byId(db.batches, b.batchId)!
      const back = b.qty - returnedFromBatch(o.id, l.id, b.batchId)
      if (back <= 0) continue
      moveItem(batch.id, back, doc)
      cost += packetCost(batch, back)
    }
  }
  const value = orderTotal(o) - orderReturned(o.id)
  if (value > 0) postJournal(TODAY, 'Invoice cancelled', doc, [{ account: '4100', debit: value, memo: 'Sale reversed' }, { account: '1200', credit: value, party: c.name }], by)
  if (cost > 0) postJournal(TODAY, 'Invoice cancelled', doc, [{ account: '1320', debit: cost, memo: 'Packets back to stock' }, { account: '5100', credit: cost }], by)
  o.status = 'cancelled'
  o.updatedAt = nowIso()
  o.history.push({ at: nowIso(), by, text: `Cancelled before sending: ${reason}` })
}

function priceFor(c: CustomerRec, itemId: string) {
  const it = item(itemId)
  return c.category === 'dealer' || c.category === 'agent' ? it.tp : it.retail
}

function printableOut(s: MockSession, o: OrderRec, lang: Lang): PrintableInvoice {
  const c = byId(db.customers, o.customerId)!
  return {
    ...orderOut(s, o, lang),
    ticks: { ...printDefaults[c.category] },
    customerAddress: c.deliveryAddress || c.shopAddress,
    balanceDue: customerMoney(c.id).due,
  }
}

function returnOut(r: ReturnRec): ReturnDoc {
  const o = byId(db.orders, r.orderId)!
  const c = byId(db.customers, o.customerId)!
  return {
    id: r.id,
    number: r.number,
    date: r.date,
    order: { id: o.id, number: o.number },
    customer: { id: c.id, name: c.name },
    lines: r.lines.map((l) => ({
      item: itemName(l.itemId),
      packSize: item(l.itemId).packSize,
      batchNo: byId(db.batches, l.batchId)!.number,
      qty: l.qty,
      action: l.action,
      amount: l.amount,
      newBag: l.newBagId ? byId(db.bags, l.newBagId)!.bagNo : null,
    })),
    total: r.total,
    reversedCharges: r.reversedCharges,
    advanceCreated: r.advanceCreated,
    reworkLoss: r.reworkLoss,
    note: r.note,
    by: r.by,
  }
}

/**
 * Books a return per invoice line (FR-DSP-06): resell puts packets back into the batch they
 * came from; rework opens them into a new bulk bag, and the cost beyond bulk value goes to 5270.
 */
export function bookReturn(o: OrderRec, input: ReturnInput, by: string, date = TODAY): ReturnRec {
  if (o.status !== 'confirmed') fail(409, 'BAD_STATUS', 'Only confirmed invoices take returns.')
  const wanted = (input.lines ?? []).filter((l) => Number(l.qty) > 0)
  if (!wanted.length) fail(422, 'VALIDATION', 'Choose at least one line and how many came back.', { fields: { lines: 'Choose a line' } })
  check({ note: (input.note ?? '').trim().length < 3 && 'Write why it came back.' })
  const c = byId(db.customers, o.customerId)!
  const already = returnedByLine(o.id)
  const number = docNo('RT', 4)
  const lines: ReturnRec['lines'] = []
  let total = 0
  let resellCost = 0
  let reworkCost = 0
  let reworkSeed = 0

  for (const w of wanted) {
    const line = o.lines.find((x) => x.id === w.lineId) ?? fail(422, 'VALIDATION', 'That line is not on this invoice.')
    if (!Number.isInteger(w.qty) || w.qty <= 0) fail(422, 'VALIDATION', 'Count whole packets.', { fields: { qty: 'Whole packets' } })
    const left = line.qty - (already.get(line.id) ?? 0)
    if (w.qty > left) fail(422, 'QTY_OVER', `Only ${left} packets of ${itemLabel(line.itemId)} can come back.`, { lineId: line.id, left })
    // Newest batch first, so the older batches stay first in line (FIFO holds).
    let need = w.qty
    for (const b of [...line.batches].reverse()) {
      if (need <= 0) break
      const room = b.qty - returnedFromBatch(o.id, line.id, b.batchId) - lines.filter((x) => x.lineId === line.id && x.batchId === b.batchId).reduce((s, x) => s + x.qty, 0)
      const qty = Math.min(room, need)
      if (qty <= 0) continue
      need -= qty
      const batch = byId(db.batches, b.batchId)!
      const cost = packetCost(batch, qty)
      let newBagId: string | null = null
      if (w.action === 'resell') {
        moveItem(batch.id, qty, number, date)
        resellCost += cost
      } else {
        const arrival = db.arrivals.filter((a) => a.lotId === batch.lotId).sort((a, b2) => a.date.localeCompare(b2.date))[0]
        const seedMg = qty * item(batch.itemId).packSize * 1000
        newBagId = newId('bag')
        db.bags.push({ id: newBagId, bagNo: `BG-${String(db.bags.length + 1).padStart(5, '0')}`, lotId: batch.lotId, arrivalId: arrival.id, locationId: 'loc-7', receivedMg: seedMg, parentBagId: null })
        db.bulkMoves.push({ bagId: newBagId, mg: seedMg, doc: number, date })
        const bulkValue = Math.round((seedMg / 1_000_000) * (COST_PER_KG.get(variety(lot(batch.lotId).varietyId).id) ?? 0)) * 100
        reworkCost += cost
        reworkSeed += Math.min(bulkValue, cost)
      }
      const amount = qty * line.price
      total += amount
      lines.push({ lineId: line.id, itemId: line.itemId, batchId: batch.id, qty, action: w.action, amount, newBagId })
    }
  }

  // Money already matched beyond what is now owed becomes advance (FR-DSP-06).
  const paid = o.advancePaid + orderPaid(o.id)
  const owedAfter = Math.max(0, orderTotal(o) - orderReturned(o.id) - total)
  const advanceCreated = Math.max(0, Math.min(total, paid - owedAfter))

  postJournal(date, 'Return', number, [{ account: '4200', debit: total, memo: `Return on ${o.number}` }, { account: '1200', credit: total, party: c.name }], by)
  if (resellCost > 0) postJournal(date, 'Return', number, [{ account: '1320', debit: resellCost, memo: 'Packets back to their batch' }, { account: '5100', credit: resellCost }], by)
  const reworkLoss = reworkCost > 0 ? reworkCost - reworkSeed : null
  if (reworkCost > 0) {
    const lines2 = [{ account: '1310', debit: reworkSeed, memo: 'Seed opened into a bulk bag' }, { account: '5100', credit: reworkCost }]
    if (reworkLoss) lines2.push({ account: '5270', debit: reworkLoss, memo: 'Rework loss beyond bulk cost' })
    postJournal(date, 'Return', number, lines2.filter((l) => (l.debit ?? l.credit ?? 0) > 0), by)
  }
  const reversedCharges: string[] = []
  const parcel = parcelOf(o.id)
  if (input.reverseCourierFee && parcel && parcel.fee > 0) {
    postJournal(date, 'Return', number, [{ account: '1210', debit: parcel.fee, memo: 'Courier waived its fee' }, { account: '5300', credit: parcel.fee }], by)
    reversedCharges.push(`Courier fee ${takaText(parcel.fee)}`)
  }

  const rec: ReturnRec = { id: newId('rt'), number, date, orderId: o.id, lines, total, reversedCharges, advanceCreated, reworkLoss, note: input.note.trim(), by }
  db.returns.unshift(rec)
  o.history.push({ at: nowIso(), by, text: `Return ${number}: ${lines.reduce((s, l) => s + l.qty, 0)} packets back` })
  if (parcel) parcel.events.push({ at: nowIso(), by, text: `Booked back by return ${number}` })
  return rec
}

// ---------------------------------------------------------------- routes

const OPEN = new Set(['draft', 'waiting_stock', 'waiting_approval'])

export const salesRoutes = [
  route('get', '/api/sales/orders', 'sales', (ctx) => {
    const rows = [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return list(ctx, rows, {
      name: 'Orders',
      map: (o) => orderOut(ctx.session, o, ctx.lang),
      search: (o) => {
        const c = byId(db.customers, o.customerId)!
        return `${o.number} ${c.name} ${c.code} ${c.phone}`
      },
      filters: {
        status: (o, v) => (v === 'open' ? OPEN.has(o.status) : o.status === v),
        customerId: (o, v) => o.customerId === v,
        channel: (o, v) => o.channel === v,
        terms: (o, v) => o.terms === v,
        courier: (o, v) => o.courier === v,
        maker: (o, v) => (v === 'me' ? o.makerId === ctx.session.staff.id : o.makerId === v),
        stale: (o, v) => v !== '1' || (o.status === 'draft' && daysBetween(dhakaDay(o.createdAt), TODAY) > settings.staleDraftDays),
        stockEmpty: (o, v) => v !== '1' || o.stockEmpty,
        noReason: (o, v) => v !== '1' || (o.status === 'draft' && !o.draftReason),
        category: (o, v) => byId(db.customers, o.customerId)?.category === v,
        districtId: (o, v) => byId(db.customers, o.customerId)?.districtId === v,
      },
      date: (o) => o.date,
      summary: (all) => ({ total: String(all.reduce((s, o) => s + orderTotal(o), 0)), count: all.length }),
      csv: [
        ['Invoice', (o) => o.number],
        ['Date', (o) => o.date],
        ['Status', (o) => o.status],
        ['Customer', (o) => o.customer.name],
        ['Phone', (o) => o.customer.phone],
        ['District', (o) => o.customer.district],
        ['Channel', (o) => o.channel],
        ['Terms', (o) => o.terms],
        ['Courier', (o) => o.courier],
        ['Total (taka)', (o) => takaText(Number(o.total))],
        ['Advance (taka)', (o) => takaText(Number(o.advancePaid))],
        ['Maker', (o) => o.maker],
      ],
    })
  }),

  route('get', '/api/sales/orders/:id', 'sales', ({ session, params, lang }) => {
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    logActivity(session.staff.name, 'open', `Order ${o.number}`)
    return orderOut(session, o, lang)
  }),

  // What this officer may offer this customer: shown stock, never real stock (FR-AVL-02, FR-SAL-04).
  route('get', '/api/sales/catalog', 'sales', ({ session, q, lang }) => {
    const c = byId(db.customers, q('customerId')) ?? fail(422, 'VALIDATION', 'Choose the customer first.', { fields: { customerId: 'Choose a customer' } })
    const text = q('q').trim().toLowerCase()
    const wholesale = c.category === 'dealer' || c.category === 'agent'
    return db.items
      .filter((it) => it.active)
      .filter((it) => {
        if (!text) return true
        const cr = itemCrop(it.id)
        return `${itemName(it.id)} ${it.code} ${cr.name} ${cr.nameBn}`.toLowerCase().includes(text)
      })
      .map<CatalogItem>((it) => {
        const cr = itemCrop(it.id)
        const soon = comingSoon.get(it.id)
        return {
          id: it.id,
          code: it.code,
          name: itemName(it.id),
          crop: { id: cr.id, name: lang === 'bn' ? cr.nameBn : cr.name },
          packSize: it.packSize,
          price: wholesale ? it.tp : it.retail,
          priceKind: wholesale ? 'tp' : 'retail',
          tp: it.tp,
          retail: it.retail,
          mrp: it.mrp,
          shown: shownFor(it.id, session.staff.id, c.id),
          comingSoon: soon?.packets ?? 0,
          comingOn: soon?.on ?? null,
          currentLot: currentLot(it.id),
        }
      })
  }),

  // Save a new or changed draft (FR-SAL-02). Typed prices never above MRP (FR-SAL-04).
  route('post', '/api/sales/orders/drafts', 'sales', async ({ session, body, lang }) => {
    requirePermission(session, 'sales.create')
    const input = await body<OrderInput & { id?: string }>()
    const c = byId(db.customers, input.customerId) ?? fail(422, 'VALIDATION', 'Choose the customer.', { fields: { customerId: 'Choose a customer' } })
    if (c.status === 'blocked') fail(422, 'CUSTOMER_BLOCKED', 'This customer is blocked; talk to the call centre head.')
    const merged = new Map<string, { qty: number; price?: string }>()
    for (const l of input.lines ?? []) {
      const it = byId(db.items, l.itemId) ?? fail(422, 'VALIDATION', 'Unknown item on the order.')
      if (!Number.isInteger(l.qty) || l.qty <= 0) fail(422, 'VALIDATION', `Count whole packets for ${itemLabel(it.id)}.`, { fields: { qty: 'Whole packets' } })
      const prev = merged.get(it.id)
      merged.set(it.id, { qty: (prev?.qty ?? 0) + l.qty, price: l.price || prev?.price })
    }
    const lines = [...merged].map(([itemId, { qty, price }]) => {
      const it = item(itemId)
      let value = priceFor(c, itemId)
      if (price !== undefined && price !== '') {
        if (!/^\d+$/.test(price) || Number(price) <= 0) fail(422, 'VALIDATION', 'A price is an amount in taka.', { fields: { price: 'Amount' } })
        value = Number(price)
        if (value > it.mrp) fail(422, 'PRICE_ABOVE_MRP', `${itemLabel(itemId)} can never sell above MRP ৳${takaText(it.mrp)}.`, { itemId, mrp: it.mrp })
      }
      return { itemId, qty, price: value }
    })
    const advance = input.advancePaid ? Number(input.advancePaid) : 0
    if (!Number.isInteger(advance) || advance < 0) fail(422, 'VALIDATION', 'The advance is an amount in taka.', { fields: { advancePaid: 'Amount' } })
    const now = nowIso()

    if (input.id) {
      const o = byId(db.orders, input.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
      if (o.status === 'waiting_approval') fail(409, 'BAD_STATUS', 'This order waits for a senior’s approval and cannot change now.')
      if (o.status === 'confirmed' || o.status === 'cancelled') fail(409, 'BAD_STATUS', `Order ${o.number} is ${o.status}; it cannot change.`)
      const before = orderTotal(o)
      o.lines = lines.map((l) => ({ ...l, id: o.lines.find((x) => x.itemId === l.itemId)?.id ?? newId('ol'), batches: [] }))
      Object.assign(o, {
        customerId: c.id,
        channel: input.channel ?? o.channel,
        terms: input.terms ?? o.terms,
        courier: input.courier ?? o.courier,
        deliveryOn: input.deliveryOn ?? null,
        advancePaid: advance,
        note: input.note ?? '',
        draftReason: input.draftReason?.trim() || o.draftReason,
        updatedAt: now,
      })
      o.history.push({ at: now, by: session.staff.name, text: 'Draft changed' })
      if (o.approvalId && orderTotal(o) !== before) {
        o.approvalId = null
        o.history.push({ at: now, by: 'system', text: 'Approval cleared: the order changed' })
      }
      return orderOut(session, o, lang)
    }

    const o: OrderRec = {
      id: newId('ord'),
      number: docNo('INV'),
      date: TODAY,
      status: 'draft',
      customerId: c.id,
      channel: input.channel ?? 'callCentre',
      terms: input.terms ?? 'cash',
      courier: input.courier ?? 'pathao',
      deliveryOn: input.deliveryOn ?? null,
      lines: lines.map((l) => ({ ...l, id: newId('ol'), batches: [] })),
      advancePaid: advance,
      note: input.note ?? '',
      maker: session.staff.name,
      makerId: session.staff.id,
      createdAt: now,
      updatedAt: now,
      draftReason: input.draftReason?.trim() || null,
      stockEmpty: false,
      printCount: 0,
      approvalId: null,
      history: [{ at: now, by: session.staff.name, text: 'Order made' }],
    }
    db.orders.push(o)
    logActivity(session.staff.name, 'edit', `Order ${o.number} drafted`)
    return orderOut(session, o, lang)
  }),

  /**
   * Confirmation rule (FR-SAL-07): stock is there, and the advance is paid or credit stays within
   * limit with nothing overdue, or a senior approved; then the office confirms with sales.confirm.
   */
  route('post', '/api/sales/orders/:id/confirm', 'sales', ({ session, params, lang }) => {
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    if (o.status === 'confirmed' || o.status === 'cancelled') fail(409, 'BAD_STATUS', `Order ${o.number} is already ${o.status}.`)
    if (o.status === 'waiting_approval') fail(409, 'BAD_STATUS', 'This order waits for a senior’s approval.')
    if (!o.lines.length) fail(422, 'EMPTY_ORDER', 'Add at least one item before confirming.')
    const c = byId(db.customers, o.customerId)!
    if (c.status === 'blocked') fail(422, 'CUSTOMER_BLOCKED', 'This customer is blocked.')

    const short = o.lines
      .filter((l) => realStock(l.itemId) < l.qty)
      .map((l) => ({ itemId: l.itemId, name: itemLabel(l.itemId), asked: l.qty, real: realStock(l.itemId) }))
    if (short.length) {
      if (o.status !== 'waiting_stock') {
        o.status = 'waiting_stock'
        o.history.push({ at: nowIso(), by: session.staff.name, text: `Waiting for stock: ${short.map((s) => `${s.name} ${s.real} of ${s.asked}`).join(', ')}` })
      }
      fail(422, 'OVER_REAL_STOCK', 'Real stock is lower than the order, so it waits for stock.', { lines: short })
    }

    const total = orderTotal(o)
    const approved = byId(db.approvals, o.approvalId)?.status === 'approved'
    if (!approved) {
      if (o.terms === 'cash') {
        const minimum = requiredAdvance(c, total)
        if (o.advancePaid < minimum) fail(422, 'NEEDS_ADVANCE', `This customer pays at least ৳${takaText(minimum)} in advance.`, { minimum, paid: o.advancePaid })
      } else {
        const money = customerMoney(c.id)
        if (money.overdue > 0 || money.due + total > c.creditLimit) {
          fail(422, 'CREDIT_LIMIT', 'The credit limit or an overdue invoice blocks this order.', { limit: c.creditLimit, due: money.due, overdue: money.overdue, total })
        }
      }
    }
    requirePermission(session, 'sales.confirm')

    o.date = TODAY
    if (!allocate(o)) fail(422, 'OVER_REAL_STOCK', 'Real stock changed; try again.')
    // Aliased packets get a linked re-sticker job (FR-SAL-09).
    const jobs: string[] = []
    for (const l of o.lines) {
      for (const b of l.batches.filter((x) => x.viaAlias)) {
        const batch = byId(db.batches, b.batchId)!
        const number = docNo('RS', 4)
        db.restickerJobs.unshift({ id: newId('rs'), number, date: TODAY, batchId: batch.id, fromItemId: batch.itemId, toItemId: l.itemId, packets: b.qty, cost: 0, newBatchId: null, linkedOrder: o.number, by: 'system' })
        jobs.push(number)
      }
    }
    const by = session.staff.name
    postJournal(TODAY, 'Invoice', o.number, [{ account: '1200', debit: total, party: c.name }, { account: '4100', credit: total, memo: 'Seed sales' }], by)
    if (o.advancePaid > 0) postJournal(TODAY, 'Receipt', o.number.replace('INV', 'RC'), [{ account: '1120', debit: o.advancePaid, memo: 'bKash advance' }, { account: '1200', credit: o.advancePaid, party: c.name }], by)
    const cost = o.lines.reduce((s, l) => s + l.batches.reduce((x, b) => x + packetCost(byId(db.batches, b.batchId)!, b.qty), 0), 0)
    if (cost > 0) postJournal(TODAY, 'Invoice', o.number, [{ account: '5100', debit: cost, memo: 'Cost of packets sold' }, { account: '1320', credit: cost }], by)

    o.status = 'confirmed'
    o.stockEmpty = false
    o.updatedAt = nowIso()
    o.history.push({ at: nowIso(), by, text: `Confirmed; packets taken oldest first${jobs.length ? ` · re-sticker ${jobs.join(', ')}` : ''}` })
    if (!parcelOf(o.id)) {
      db.parcels.push({
        id: newId('par'), orderId: o.id, stage: 'waiting', held: false, holdReason: null, booking: 'none', attempts: 0, nextTryAt: null,
        consignmentNo: null, courier: o.courier, address: c.deliveryAddress || c.shopAddress, deliveryOn: o.deliveryOn,
        codCollected: 0, fee: 0, deliveredOn: null, settlementId: null, events: [{ at: nowIso(), by: 'system', text: 'Invoice confirmed; parcel waiting' }],
      })
    }
    logActivity(by, 'edit', `Order ${o.number} confirmed`)
    const result: ConfirmResult = { order: orderOut(session, o, lang), restickerJobs: jobs }
    return result
  }),

  // Junior asks "send without advance" or more credit; a senior decides (FR-SAL-07, FR-TSK-06).
  route('post', '/api/sales/orders/:id/request-approval', 'sales', async ({ session, params, body, lang }) => {
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    const input = await body<{ kind: 'no_advance' | 'dealer_credit'; note: string }>()
    check({ note: (input.note ?? '').trim().length < 3 && 'Say why the senior should allow it.' })
    if (o.status !== 'draft' && o.status !== 'waiting_stock') fail(409, 'BAD_STATUS', `Order ${o.number} is ${o.status}.`)
    if (!o.lines.length) fail(422, 'EMPTY_ORDER', 'Add at least one item first.')
    const c = byId(db.customers, o.customerId)!
    const district = area(c.districtId)
    const approval = {
      id: newId('apr'),
      kind: input.kind === 'dealer_credit' ? ('dealer_credit' as const) : ('no_advance' as const),
      ref: `#${o.number}`,
      amount: orderTotal(o),
      notes: { en: [input.note.trim(), `${c.name} · ${district?.name ?? ''}`], bn: [input.note.trim(), `${c.name} · ${district?.nameBn ?? ''}`] },
      status: 'pending' as const,
      requestedBy: session.staff.name,
      requestedById: session.staff.id,
      requestedAt: nowIso(),
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      link: `/sales/orders?open=${o.id}`,
      targetId: o.id,
    }
    db.approvals.unshift(approval)
    o.approvalId = approval.id
    o.status = 'waiting_approval'
    o.updatedAt = nowIso()
    o.history.push({ at: nowIso(), by: session.staff.name, text: input.kind === 'dealer_credit' ? `Asked for credit beyond the limit: ${input.note.trim()}` : `Asked to send without advance: ${input.note.trim()}` })
    return orderOut(session, o, lang)
  }),

  route('post', '/api/sales/orders/:id/cancel', 'sales', async ({ session, params, body, lang }) => {
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why it is cancelled.' })
    if (!OPEN.has(o.status)) fail(409, 'BAD_STATUS', o.status === 'confirmed' ? 'A confirmed invoice is undone by a return or by cancelling its parcel.' : 'This order is already cancelled.')
    const approval = byId(db.approvals, o.approvalId)
    if (approval?.status === 'pending') Object.assign(approval, { status: 'declined', decidedBy: session.staff.name, decidedAt: nowIso(), decisionNote: 'Order cancelled' })
    o.status = 'cancelled'
    o.updatedAt = nowIso()
    o.history.push({ at: nowIso(), by: session.staff.name, text: `Cancelled: ${reason.trim()}` })
    return orderOut(session, o, lang)
  }),

  // Out of stock: the draft is flagged, a senior is told, and it becomes an urgent follow-up (FR-SAL-03).
  route('post', '/api/sales/orders/:id/stock-empty', 'sales', ({ session, params, lang }) => {
    const o = byId(db.orders, params.id) ?? fail(404, 'NOT_FOUND', 'No such order.')
    if (!OPEN.has(o.status)) fail(409, 'BAD_STATUS', `Order ${o.number} is ${o.status}.`)
    o.stockEmpty = true
    o.draftReason = o.draftReason ?? 'Item out of stock; senior notified'
    o.updatedAt = nowIso()
    o.history.push({ at: nowIso(), by: session.staff.name, text: 'Flagged “stock empty”; senior notified' })
    return orderOut(session, o, lang)
  }),

  // ---------------------------------------------------------------- bulk print (FR-SAL-10, FR-ONE-04, 05)
  route('get', '/api/sales/printable', 'sales', (ctx) => {
    const rows = db.orders
      .filter((o) => o.status === 'confirmed' && parcelOf(o.id)?.stage !== 'cancelled')
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
    return list(ctx, rows, {
      name: 'Invoices to print',
      map: (o) => printableOut(ctx.session, o, ctx.lang),
      search: (o) => `${o.number} ${byId(db.customers, o.customerId)!.name}`,
      filters: {
        category: (o, v) => byId(db.customers, o.customerId)!.category === v,
        divisionId: (o, v) => areaUp(byId(db.customers, o.customerId)!.districtId, 'division')?.id === v,
        districtId: (o, v) => byId(db.customers, o.customerId)!.districtId === v,
        territoryId: (o, v) => byId(db.customers, o.customerId)!.territoryId === v,
        courier: (o, v) => o.courier === v,
        printed: (o, v) => (v === 'yes' ? o.printCount > 0 : v === 'no' ? o.printCount === 0 : true),
      },
      date: (o) => o.date,
      csv: [['Invoice', (o) => o.number], ['Date', (o) => o.date], ['Customer', (o) => o.customer.name], ['District', (o) => o.customer.district], ['Courier', (o) => o.courier], ['Total (taka)', (o) => takaText(Number(o.total))], ['Printed', (o) => o.printCount]],
    })
  }),

  route('post', '/api/sales/print-batches', 'sales', async ({ session, body, lang }) => {
    const input = await body<{ orderIds: string[]; ticks: Record<string, PrintTicks> }>()
    if (!input.orderIds?.length) fail(422, 'VALIDATION', 'Choose the invoices to print.')
    const invoices = input.orderIds.map((id) => {
      const o = byId(db.orders, id) ?? fail(404, 'NOT_FOUND', 'No such invoice.')
      if (o.status !== 'confirmed') fail(409, 'BAD_STATUS', `${o.number} is not confirmed.`)
      o.printCount++
      o.history.push({ at: nowIso(), by: session.staff.name, text: o.printCount > 1 ? `Printed again (copy ${o.printCount})` : 'Printed' })
      const p = parcelOf(o.id)
      if (p?.stage === 'waiting') {
        p.stage = 'printed'
        p.events.push({ at: nowIso(), by: session.staff.name, text: 'Invoice printed' })
      }
      const out = printableOut(session, o, lang)
      return { ...out, ticks: input.ticks?.[id] ?? out.ticks }
    })
    logActivity(session.staff.name, 'print', `${invoices.length} invoices`)
    return { printed: invoices.length, invoices }
  }),

  // ---------------------------------------------------------------- returns (FR-DSP-06)
  route('get', '/api/sales/returns', 'sales', (ctx) =>
    list(ctx, db.returns, {
      name: 'Returns',
      map: returnOut,
      search: (r) => `${r.number} ${byId(db.orders, r.orderId)!.number} ${byId(db.customers, byId(db.orders, r.orderId)!.customerId)!.name}`,
      filters: { orderId: (r, v) => r.orderId === v, action: (r, v) => r.lines.some((l) => l.action === v) },
      date: (r) => r.date,
      summary: (all) => ({
        count: all.length,
        packets: all.reduce((s, r) => s + r.lines.reduce((x, l) => x + l.qty, 0), 0),
        rework: all.reduce((s, r) => s + r.lines.filter((l) => l.action === 'rework').reduce((x, l) => x + l.qty, 0), 0),
        total: String(all.reduce((s, r) => s + r.total, 0)),
      }),
      csv: [['Return', (r) => r.number], ['Date', (r) => r.date], ['Invoice', (r) => r.order.number], ['Customer', (r) => r.customer.name], ['Packets', (r) => r.lines.reduce((s, l) => s + l.qty, 0)], ['Total (taka)', (r) => takaText(Number(r.total))], ['Advance made (taka)', (r) => takaText(Number(r.advanceCreated))]],
    }),
  ),

  route('post', '/api/sales/returns', 'sales', async ({ session, body }) => {
    requirePermission(session, 'dispatch.edit')
    const input = await body<ReturnInput>()
    const o = byId(db.orders, input.orderId) ?? fail(422, 'VALIDATION', 'Choose the invoice.', { fields: { orderId: 'Choose an invoice' } })
    const rec = bookReturn(o, input, session.staff.name)
    logActivity(session.staff.name, 'edit', `Return ${rec.number} on ${o.number}`)
    return returnOut(rec)
  }),
]

/** A few returns already booked, so the list is not empty. */
export function seedReturns() {
  const closed = db.closedThrough
  db.closedThrough = null
  try {
    const refused = db.parcels.filter((p) => p.stage === 'returned').slice(0, 4)
    refused.forEach((p, i) => {
      const o = byId(db.orders, p.orderId)!
      const last = p.events.at(-1)
      const date = last ? dhakaDay(last.at) : o.date
      bookReturn(o, { orderId: o.id, lines: o.lines.map((l) => ({ lineId: l.id, qty: l.qty, action: i === 1 ? 'rework' : 'resell' })), reverseCourierFee: false, note: 'Customer refused the parcel; packets checked and booked back' }, 'Delwar Hossain', date < TODAY ? date : TODAY)
    })
  } finally {
    db.closedThrough = closed
  }
}
