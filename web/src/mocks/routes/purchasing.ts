/** Purchase orders, import shipments, goods receipts, bills and landed costing (FR-PUR-01 to 04, 08). */
import type { Bill, CostHead, CostingQueueRow, CostingRun, GoodsReceipt, PurchaseOrder, Shipment, ShipmentStage } from '@/api/types'
import { addDays, daysBetween } from '@/i18n/format'
import {
  bagMg,
  byId,
  daysAgo,
  db,
  docNo,
  isoAt,
  kg,
  logChange,
  lot,
  mg,
  newId,
  nowIso,
  postJournal,
  TODAY,
  variety,
  type HistoryRec,
  type PostLine,
} from '../db'
import { COST_PER_KG } from '../seed'
import { check, costFor, fail, list, requirePermission, route, supplierFor, takaText, type Lang, type MockSession } from '../util'
import { comingSoon } from './availability'
import { cropName } from './masters'

// ---------------------------------------------------------------- records

interface PoRec {
  id: string
  number: string
  date: string
  supplierId: string
  status: PurchaseOrder['status']
  currency: string
  lines: Array<{ varietyId: string; mg: number; rate: string }>
  expectedOn: string
  history: HistoryRec[]
}
interface ShipmentRec {
  id: string
  number: string
  poId: string
  stage: ShipmentStage
  exchangeRate: string
  lcNo: string
  blNo: string
  carrier: string
  port: string
  etd: string | null
  eta: string | null
  cnfAgent: string
  history: HistoryRec[]
}
interface BillRec {
  id: string
  number: string
  date: string
  partyName: string
  shipmentId: string | null
  heads: Array<{ head: CostHead; amount: number }>
  status: 'unpaid' | 'paid'
}
interface CostingRec {
  id: string
  number: string
  shipmentId: string
  method: 'weight' | 'value'
  date: string
  billsTotal: number
  estimated: number
  difference: number
  lots: Array<{ lotId: string; mg: number; share: number; perKg: number; stillInBulkMg: number }>
  toCostOfSales: number
  /** The run this one adds to, after a late bill (FR-PUR-04). */
  previous: string | null
  by: string
}

const pos: PoRec[] = []
const shipments: ShipmentRec[] = []
const bills: BillRec[] = []
const costings: CostingRec[] = []
/** Which shipment a goods receipt came from (receiptId → shipmentId). */
const receiptShipment = new Map<string, string>()
const receiptBy = new Map<string, string>()
const STAGES: ShipmentStage[] = ['ordered', 'lc_opened', 'shipped', 'at_port', 'released', 'received']
const HEADS: CostHead[] = ['goods', 'freight', 'insurance', 'duty', 'cnf', 'transport', 'bank', 'other']

// ---------------------------------------------------------------- receipts and estimates

/** Estimated landed cost of one bag, in whole taka as poisha (Dr 1310, Cr 2150 at receipt). */
const bagEstimate = (lotId: string, bagMgIn: number) => Math.round((bagMgIn / 1_000_000) * (COST_PER_KG.get(lot(lotId).varietyId) ?? 0)) * 100

/** Lots, kg, bags and estimated cost a receipt brought in. */
function receiptLots(receiptId: string) {
  return db.arrivals
    .filter((a) => a.receiptId === receiptId)
    .map((a) => {
      const bags = db.bags.filter((b) => b.arrivalId === a.id && !b.parentBagId && db.bulkMoves.some((m) => m.bagId === b.id && m.doc === a.receiptNo))
      return {
        lotId: a.lotId,
        mg: bags.reduce((s, b) => s + b.receivedMg, 0),
        bags: bags.length,
        estimate: bags.reduce((s, b) => s + bagEstimate(a.lotId, b.receivedMg), 0),
      }
    })
}

interface ReceiptRow {
  receiptId: string
  number: string
  date: string
  by: string
}

function receiptRows(): ReceiptRow[] {
  const seen = new Map<string, ReceiptRow>()
  for (const a of db.arrivals) {
    if (!seen.has(a.receiptId)) seen.set(a.receiptId, { receiptId: a.receiptId, number: a.receiptNo, date: a.date, by: receiptBy.get(a.receiptId) ?? 'Delwar Hossain' })
  }
  return [...seen.values()].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
}

const shipmentLots = (x: ShipmentRec) => [...receiptShipment].filter(([, sid]) => sid === x.id).flatMap(([rid]) => receiptLots(rid))

function receivedMg(po: PoRec, varietyId: string) {
  const ids = new Set(shipments.filter((x) => x.poId === po.id).map((x) => x.id))
  return shipments.filter((x) => ids.has(x.id)).flatMap(shipmentLots).filter((l) => lot(l.lotId).varietyId === varietyId).reduce((s, l) => s + l.mg, 0)
}

// ---------------------------------------------------------------- shapes

const supplierOf = (s: MockSession, supplierId: string) => {
  const sup = byId(db.suppliers, supplierId)
  return supplierFor(s, sup ? { id: sup.id, name: sup.name } : null)
}

function poOut(s: MockSession, po: PoRec, lang: Lang): PurchaseOrder {
  const total = po.lines.reduce((sum, l) => sum + Number(l.rate) * (l.mg / 1_000_000), 0)
  return {
    id: po.id,
    number: po.number,
    date: po.date,
    supplier: supplierOf(s, po.supplierId),
    status: po.status,
    currency: po.currency,
    lines: po.lines.map((l) => {
      const v = variety(l.varietyId)
      return { variety: { id: v.id, name: v.name, code: supplierFor(s, v.code) }, crop: cropName(v.cropId, lang), kg: kg(l.mg), rate: costFor(s, l.rate), receivedKg: kg(receivedMg(po, l.varietyId)) }
    }),
    totalForeign: costFor(s, total.toFixed(2)),
    expectedOn: po.expectedOn,
    shipments: shipments.filter((x) => x.poId === po.id).length,
    history: po.history,
  }
}

function shipmentOut(s: MockSession, x: ShipmentRec, lang: Lang): Shipment {
  const po = byId(pos, x.poId)!
  return {
    id: x.id,
    number: x.number,
    po: { id: po.id, number: po.number },
    supplier: supplierOf(s, po.supplierId),
    stage: x.stage,
    currency: po.currency,
    exchangeRate: costFor(s, x.exchangeRate),
    lcNo: x.lcNo,
    blNo: x.blNo,
    carrier: x.carrier,
    port: x.port,
    etd: x.etd,
    eta: x.eta,
    cnfAgent: x.cnfAgent,
    lines: po.lines.map((l) => ({ variety: variety(l.varietyId).name, crop: cropName(variety(l.varietyId).cropId, lang), kg: kg(l.mg) })),
    daysOpen: daysBetween(po.date, TODAY),
    history: x.history,
  }
}

function receiptOut(s: MockSession, r: ReceiptRow, lang: Lang): GoodsReceipt {
  const lots = receiptLots(r.receiptId)
  const shipment = byId(shipments, receiptShipment.get(r.receiptId))
  const po = shipment ? byId(pos, shipment.poId) : undefined
  const firstVariety = lots[0] ? variety(lot(lots[0].lotId).varietyId) : undefined
  return {
    id: r.receiptId,
    number: r.number,
    date: r.date,
    shipment: shipment ? { id: shipment.id, number: shipment.number } : null,
    supplier: supplierOf(s, po?.supplierId ?? firstVariety?.supplierId ?? ''),
    lots: lots.map((l) => {
      const v = variety(lot(l.lotId).varietyId)
      return { lotNo: lot(l.lotId).lotNo, variety: `${v.name} · ${cropName(v.cropId, lang)}`, kg: kg(l.mg), bags: l.bags }
    }),
    estimatedCost: costFor(s, lots.reduce((sum, l) => sum + l.estimate, 0)),
    by: r.by,
  }
}

const billTotal = (b: BillRec) => b.heads.reduce((s, h) => s + h.amount, 0)

function billOut(s: MockSession, b: BillRec): Bill {
  const shipment = byId(shipments, b.shipmentId)
  return {
    id: b.id,
    number: b.number,
    date: b.date,
    party: supplierFor(s, { id: b.id, name: b.partyName }),
    shipment: shipment ? { id: shipment.id, number: shipment.number } : null,
    heads: b.heads.map((h) => ({ head: h.head, amount: costFor(s, h.amount) ?? 0 })),
    total: costFor(s, billTotal(b)) ?? 0,
    status: b.status,
  }
}

/** A lot that arrived twice on one shipment shows as one row. */
function byLot<T extends { lotId: string }>(rows: T[], add: (into: T, row: T) => void): T[] {
  const out = new Map<string, T>()
  for (const row of rows) {
    const seen = out.get(row.lotId)
    if (seen) add(seen, row)
    else out.set(row.lotId, { ...row })
  }
  return [...out.values()]
}

function costingOut(c: CostingRec): CostingRun {
  const x = byId(shipments, c.shipmentId)!
  const lots = byLot(c.lots, (into, row) => {
    into.mg += row.mg
    into.share += row.share
    into.stillInBulkMg += row.stillInBulkMg
    into.perKg = into.mg ? Math.round(into.share / (into.mg / 1_000_000) / 100) * 100 : 0
  })
  return {
    id: c.id,
    number: c.number,
    shipment: { id: x.id, number: x.number },
    method: c.method,
    date: c.date,
    billsTotal: c.billsTotal,
    estimated: c.estimated,
    difference: c.difference,
    lots: lots.map((l) => ({ lotNo: lot(l.lotId).lotNo, variety: variety(lot(l.lotId).varietyId).name, kg: kg(l.mg), share: l.share, perKg: l.perKg, stillInBulkKg: kg(l.stillInBulkMg) })),
    toCostOfSales: c.toCostOfSales,
    previous: c.previous,
    by: c.by,
  }
}

const receivedOn = (x: ShipmentRec) => db.arrivals.filter((a) => receiptShipment.get(a.receiptId) === x.id).map((a) => a.date).sort()[0] ?? null
const openJobsOn = (x: ShipmentRec) => {
  const lots = shipmentLots(x)
  return db.packingJobs.filter((j) => j.status === 'open' && lots.some((l) => l.lotId === j.lotId)).map((j) => j.number)
}

/** Where a received shipment stands in landed costing (FR-PUR-04). */
function queueOut(s: MockSession, x: ShipmentRec, lang: Lang): CostingQueueRow {
  const po = byId(pos, x.poId)!
  const lots = shipmentLots(x)
  const runs = costings.filter((c) => c.shipmentId === x.id)
  const billsTotal = bills.filter((b) => b.shipmentId === x.id).reduce((sum, b) => sum + billTotal(b), 0)
  const estimated = lots.reduce((sum, l) => sum + l.estimate, 0)
  const costed = runs.reduce((sum, c) => sum + c.difference, 0)
  const pending = billsTotal - estimated - costed
  const blockedBy = openJobsOn(x)
  const state = billsTotal === 0 ? 'no_bills' : runs.length && pending === 0 ? 'done' : blockedBy.length ? 'blocked' : runs.length ? 'late_bill' : 'ready'
  return {
    shipment: { id: x.id, number: x.number },
    po: { id: po.id, number: po.number },
    supplier: supplierOf(s, po.supplierId),
    receivedOn: receivedOn(x),
    lots: byLot(lots, (into, row) => {
      into.mg += row.mg
    }).map((l) => {
      const v = variety(lot(l.lotId).varietyId)
      return { lotNo: lot(l.lotId).lotNo, variety: `${v.name} · ${cropName(v.cropId, lang)}`, kg: kg(l.mg) }
    }),
    estimated,
    billsTotal,
    costed,
    pending,
    runs: runs.length,
    lastRun: runs[0]?.number ?? null,
    state,
    blockedBy,
  }
}

// ---------------------------------------------------------------- rules

/** Coming-soon packets from open orders, for the order screen and shown stock (FR-AVL-05). */
export function refreshComingSoon() {
  comingSoon.clear()
  for (const po of pos.filter((p) => p.status === 'ordered' || p.status === 'partly_received')) {
    const x = shipments.find((s) => s.poId === po.id && s.stage !== 'received')
    const on = x?.eta ?? po.expectedOn
    for (const l of po.lines) {
      const left = l.mg - receivedMg(po, l.varietyId)
      if (left <= 0) continue
      const items = [...new Set(db.batches.filter((b) => lot(b.lotId).varietyId === l.varietyId).map((b) => b.itemId))]
      for (const itemId of items) {
        const it = byId(db.items, itemId)!
        const packets = Math.floor(((left / 1000) * 0.9) / it.packSize / items.length)
        const prev = comingSoon.get(itemId)
        if (packets > 0) comingSoon.set(itemId, { packets: (prev?.packets ?? 0) + packets, on: prev && prev.on < on ? prev.on : on })
      }
    }
  }
}

/** Debit for a positive amount, credit for a negative one. */
const side = (amount: number): Pick<PostLine, 'debit' | 'credit'> => (amount >= 0 ? { debit: amount } : { credit: -amount })

function runCosting(x: ShipmentRec, method: 'weight' | 'value', by: string, date = TODAY): CostingRec {
  if (x.stage !== 'received') fail(409, 'BAD_STATUS', 'Cost a shipment after its goods are received.')
  const lots = shipmentLots(x)
  if (!lots.length) fail(409, 'BAD_STATUS', 'No goods receipt is linked to this shipment.')
  const blocking = openJobsOn(x)
  if (blocking.length) {
    fail(409, 'COSTING_BLOCKED', `Packing job ${blocking.join(', ')} still holds seed from this shipment. Finish it first.`, { jobs: blocking })
  }
  const billsTotal = bills.filter((b) => b.shipmentId === x.id).reduce((s, b) => s + billTotal(b), 0)
  if (billsTotal === 0) fail(409, 'BAD_STATUS', 'Enter the shipment’s bills first.')
  const estimated = lots.reduce((s, l) => s + l.estimate, 0)
  // A rerun after a late bill spreads only what the earlier runs did not cover.
  const earlier = costings.filter((c) => c.shipmentId === x.id)
  const difference = billsTotal - estimated - earlier.reduce((s, c) => s + c.difference, 0)
  if (earlier.length && difference === 0) fail(409, 'NOTHING_NEW', `Shipment ${x.number} is costed, and no bill came after run ${earlier[0].number}.`)
  const weightOf = (l: (typeof lots)[number]) => (method === 'weight' ? l.mg : l.estimate)
  const whole = lots.reduce((s, l) => s + weightOf(l), 0) || 1
  let given = 0
  const rows = lots.map((l, i) => {
    const share = i === lots.length - 1 ? difference - given : Math.round((difference * weightOf(l)) / whole / 100) * 100
    given += share
    const bulkNow = db.bags.filter((b) => b.lotId === l.lotId).reduce((s, b) => s + bagMg(b.id), 0)
    const stillInBulkMg = Math.min(bulkNow, l.mg)
    const perKg = l.mg ? Math.round(share / (l.mg / 1_000_000) / 100) * 100 : 0
    return { lotId: l.lotId, mg: l.mg, share, perKg, stillInBulkMg }
  })
  const toBulk = rows.reduce((s, row) => s + Math.round((row.share * row.stillInBulkMg) / (row.mg || 1) / 100) * 100, 0)
  const toCostOfSales = difference - toBulk
  const number = docNo('LC', 4)
  if (difference !== 0) {
    const lines: PostLine[] = [
      { account: '1310', ...side(toBulk), memo: 'Landed cost on seed still in bulk' },
      { account: '5110', ...side(toCostOfSales), memo: 'Landed cost on seed already packed or sold' },
      { account: '2150', ...side(-difference), memo: `Costing ${x.number}` },
    ]
    postJournal(date, 'Costing run', number, lines.filter((l) => (l.debit ?? l.credit ?? 0) !== 0), by)
  }
  const rec: CostingRec = { id: newId('lc'), number, shipmentId: x.id, method, date, billsTotal, estimated, difference, lots: rows, toCostOfSales, previous: earlier[0]?.number ?? null, by }
  costings.unshift(rec)
  x.history.push({ at: nowIso(), by, text: `${earlier.length ? 'Costed again after a late bill' : 'Costed'} by ${method}: difference ৳${takaText(difference)}` })
  return rec
}

function addBill(input: Omit<BillRec, 'id' | 'number' | 'status'>, by: string, paid = false): BillRec {
  const b: BillRec = { ...input, id: newId('bl'), number: docNo('BL', 4), status: paid ? 'paid' : 'unpaid' }
  const total = billTotal(b)
  postJournal(b.date, 'Bill', b.number, [{ account: '2150', debit: total, memo: `Bill from ${b.partyName}` }, { account: '2100', credit: total, party: b.partyName }], by)
  if (paid) postJournal(b.date, 'Payment', b.number.replace('BL', 'PV'), [{ account: '2100', debit: total, party: b.partyName }, { account: '1110', credit: total, memo: 'Paid by bank' }], by)
  bills.unshift(b)
  return b
}

// ---------------------------------------------------------------- seed

export function seedPurchasing() {
  const closed = db.closedThrough
  db.closedThrough = null
  try {
    const plan: Array<[string, string, string, number, Array<[string, number, string]>, ShipmentStage | null, number]> = [
      // supplier, currency, taka per unit, PO age, lines (variety, kg, rate per kg), shipment stage, ETA in days
      ['sup-3', 'USD', '121.40', 34, [['v-ch1', 120, '98.50']], 'lc_opened', 75],
      ['sup-1', 'USD', '121.40', 52, [['v-cu1', 80, '74.20'], ['v-me1', 30, '126.00']], 'shipped', 12],
      ['sup-2', 'INR', '1.43', 28, [['v-to1', 40, '13200.00'], ['v-ok1', 400, '410.00']], 'released', -1],
      ['sup-4', 'USD', '121.10', 120, [['v-pu1', 60, '57.80'], ['v-bi1', 50, '41.60']], 'received', -60],
      ['sup-2', 'INR', '1.42', 150, [['v-cu2', 70, '5300.00'], ['v-ch2', 50, '8100.00']], 'received', -90],
      ['sup-1', 'USD', '121.40', 6, [['v-wa1', 100, '47.00'], ['v-ra1', 300, '2.60']], null, 95],
    ]
    plan.forEach(([supplierId, currency, rateText, age, lines, stage, eta], i) => {
      const date = daysAgo(age)
      const po: PoRec = {
        id: `po-${i + 1}`,
        number: docNo('PO', 4),
        date,
        supplierId,
        status: stage === 'received' ? 'received' : 'ordered',
        currency,
        lines: lines.map(([varietyId, kgs, rate]) => ({ varietyId, mg: mg(kgs), rate })),
        expectedOn: daysAgo(-eta),
        history: [{ at: isoAt(date, 11), by: 'Anwar Hossain', text: 'Purchase order made' }],
      }
      pos.push(po)
      if (!stage) return
      const reached = STAGES.indexOf(stage)
      shipments.push({
        id: `sh-${i + 1}`,
        number: docNo('SH', 4),
        poId: po.id,
        stage,
        exchangeRate: rateText,
        lcNo: reached >= 1 ? `LC-${2600 + i * 7}` : '',
        blNo: reached >= 2 ? `BL${70412 + i * 113}` : '',
        carrier: reached >= 2 ? (currency === 'INR' ? 'Benapole land port truck' : 'Maersk Line') : '',
        port: currency === 'INR' ? 'Benapole' : 'Chattogram',
        etd: reached >= 2 ? daysAgo(-eta + 18) : null,
        eta: daysAgo(-eta),
        cnfAgent: reached >= 3 ? 'Rahman Shipping & C&F' : '',
        history: STAGES.slice(0, reached + 1).map((s, k) => ({ at: isoAt(daysAgo(Math.max(0, age - k * 9)), 12), by: 'Anwar Hossain', text: `Stage: ${s}` })),
      })
      if (stage !== 'received') return
      // The newest lot of each variety came on this shipment.
      for (const [varietyId] of lines) {
        const newest = db.lots.filter((l) => l.varietyId === varietyId).at(-1)
        for (const a of db.arrivals.filter((arr) => arr.lotId === newest?.id)) receiptShipment.set(a.receiptId, `sh-${i + 1}`)
      }
      // The order asked for what came, rounded up to 5 kg: a received order shows 90-100%.
      const step = mg(5)
      for (const line of po.lines) {
        const got = receivedMg(po, line.varietyId)
        if (got > 0) line.mg = Math.ceil(got / step) * step
      }
    })

    // The seeded books billed goods older than 30 days at the estimate; list those bills too.
    for (const r of receiptRows()) {
      if (r.date >= daysAgo(30)) continue
      const lots = receiptLots(r.receiptId)
      const v = variety(lot(lots[0].lotId).varietyId)
      bills.push({ id: newId('bl'), number: r.number.replace('GR', 'BL'), date: r.date, partyName: byId(db.suppliers, v.supplierId)!.name, shipmentId: receiptShipment.get(r.receiptId) ?? null, heads: [{ head: 'goods', amount: lots.reduce((s, l) => s + l.estimate, 0) }], status: 'paid' })
    }
    // Goods not yet billed on the two received shipments.
    for (const [receiptId, shipmentId] of receiptShipment) {
      const row = receiptRows().find((x) => x.receiptId === receiptId)!
      if (row.date < daysAgo(30)) continue
      const lots = receiptLots(receiptId)
      const v = variety(lot(lots[0].lotId).varietyId)
      addBill({ partyName: byId(db.suppliers, v.supplierId)!.name, shipmentId, date: row.date, heads: [{ head: 'goods', amount: lots.reduce((s, l) => s + l.estimate, 0) }] }, 'Anwar Hossain', true)
    }

    // Duty and clearing came in later. The older shipment is costed; the newer waits for the
    // open pumpkin packing job, so its costing is blocked (FR-PUR-04).
    const older = shipments.find((x) => x.id === 'sh-5')!
    const newer = shipments.find((x) => x.id === 'sh-4')!
    const firstDay = (x: ShipmentRec) => db.arrivals.filter((a) => receiptShipment.get(a.receiptId) === x.id).map((a) => a.date).sort()[0] ?? daysAgo(60)
    const estimateOf = (x: ShipmentRec) => shipmentLots(x).reduce((s, l) => s + l.estimate, 0)
    const pct = (x: ShipmentRec, p: number) => Math.round((estimateOf(x) * p) / 100 / 100) * 100
    addBill({ partyName: 'Rahman Shipping & C&F', shipmentId: older.id, date: addDays(firstDay(older), 4), heads: [{ head: 'duty', amount: pct(older, 6) }, { head: 'cnf', amount: 1850000 }, { head: 'transport', amount: 420000 }] }, 'Anwar Hossain', true)
    runCosting(older, 'weight', 'Mahmuda Khatun', addDays(firstDay(older), 9))
    addBill({ partyName: 'Rahman Shipping & C&F', shipmentId: newer.id, date: addDays(firstDay(newer), 5), heads: [{ head: 'duty', amount: pct(newer, 5) }, { head: 'cnf', amount: 1620000 }, { head: 'bank', amount: 285000 }] }, 'Anwar Hossain')
    bills.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  } finally {
    db.closedThrough = closed
  }
  refreshComingSoon()
}

// ---------------------------------------------------------------- routes

export const purchasingRoutes = [
  route('get', '/api/purchasing/orders', 'purchasing', (ctx) =>
    list(ctx, [...pos].sort((a, b) => b.date.localeCompare(a.date)), {
      name: 'Purchase orders',
      map: (po) => poOut(ctx.session, po, ctx.lang),
      search: (po) => `${po.number} ${po.lines.map((l) => variety(l.varietyId).name).join(' ')} ${ctx.session.can('purchasing.view_suppliers') ? byId(db.suppliers, po.supplierId)?.name : ''}`,
      filters: { status: (po, v) => (v === 'open' ? po.status === 'ordered' || po.status === 'partly_received' : po.status === v), supplierId: (po, v) => po.supplierId === v },
      date: (po) => po.date,
      csv: [['PO', (po) => po.number], ['Date', (po) => po.date], ['Supplier', (po) => po.supplier?.name ?? ''], ['Status', (po) => po.status], ['Currency', (po) => po.currency], ['Total', (po) => po.totalForeign ?? ''], ['Expected', (po) => po.expectedOn]],
    }),
  ),

  route('post', '/api/purchasing/orders', 'purchasing', async ({ session, body, lang }) => {
    requirePermission(session, 'purchasing.edit')
    const input = await body<{ supplierId: string; currency: string; expectedOn: string; lines: Array<{ varietyId: string; kg: string; rate: string }> }>()
    check({
      supplierId: !byId(db.suppliers, input.supplierId) && 'Choose the supplier.',
      currency: !/^[A-Z]{3}$/.test(input.currency ?? '') && 'Three-letter currency, like USD.',
      expectedOn: (!input.expectedOn || input.expectedOn < TODAY) && 'Expected date from today on.',
      lines: !input.lines?.length && 'Add at least one variety.',
    })
    for (const l of input.lines) {
      if (!byId(db.varieties, l.varietyId)) fail(422, 'VALIDATION', 'Choose a variety on every line.')
      if (variety(l.varietyId).supplierId !== input.supplierId) fail(422, 'VALIDATION', `${variety(l.varietyId).name} comes from another supplier.`)
      if (!/^\d+(\.\d{1,3})?$/.test(l.kg ?? '') || mg(l.kg) <= 0) fail(422, 'VALIDATION', 'Kg with up to 3 decimals.', { fields: { kg: 'Kg' } })
      if (!/^\d+(\.\d{1,2})?$/.test(l.rate ?? '') || Number(l.rate) <= 0) fail(422, 'VALIDATION', 'Rate per kg with up to 2 decimals.', { fields: { rate: 'Rate' } })
    }
    const po: PoRec = {
      id: newId('po'), number: docNo('PO', 4), date: TODAY, supplierId: input.supplierId, status: 'ordered', currency: input.currency, expectedOn: input.expectedOn,
      lines: input.lines.map((l) => ({ varietyId: l.varietyId, mg: mg(l.kg), rate: Number(l.rate).toFixed(2) })),
      history: [{ at: nowIso(), by: session.staff.name, text: 'Purchase order made' }],
    }
    pos.unshift(po)
    refreshComingSoon()
    logChange(session.staff.name, `PO ${po.number}`, 'created', '—', `${po.lines.length} lines`, 'New purchase order')
    return poOut(session, po, lang)
  }),

  route('get', '/api/purchasing/shipments', 'purchasing', (ctx) =>
    list(ctx, [...shipments].sort((a, b) => (a.eta ?? '').localeCompare(b.eta ?? '')), {
      name: 'Shipments',
      map: (x) => shipmentOut(ctx.session, x, ctx.lang),
      search: (x) => `${x.number} ${x.lcNo} ${x.blNo} ${byId(pos, x.poId)!.number}`,
      filters: { stage: (x, v) => (v === 'open' ? x.stage !== 'received' : x.stage === v) },
      csv: [['Shipment', (x) => x.number], ['PO', (x) => x.po.number], ['Stage', (x) => x.stage], ['LC', (x) => x.lcNo], ['B/L', (x) => x.blNo], ['ETA', (x) => x.eta], ['Days open', (x) => x.daysOpen]],
    }),
  ),

  route('post', '/api/purchasing/shipments', 'purchasing', async ({ session, body, lang }) => {
    requirePermission(session, 'purchasing.edit')
    const input = await body<{ poId: string; lcNo: string; blNo: string; carrier: string; port: string; etd: string; eta: string; cnfAgent: string; exchangeRate: string }>()
    const po = byId(pos, input.poId)
    check({
      poId: !po && 'Choose the purchase order.',
      exchangeRate: !/^\d+(\.\d{1,4})?$/.test(input.exchangeRate ?? '') && 'Taka per unit, like 121.40.',
      eta: !input.eta && 'Expected arrival.',
      port: (input.port ?? '').trim().length < 2 && 'Port of arrival.',
    })
    if (shipments.some((x) => x.poId === po!.id && x.stage !== 'received')) fail(409, 'DUPLICATE', 'This order already has a shipment on the way.')
    const x: ShipmentRec = {
      id: newId('sh'), number: docNo('SH', 4), poId: po!.id, stage: input.lcNo ? 'lc_opened' : 'ordered', exchangeRate: input.exchangeRate,
      lcNo: input.lcNo ?? '', blNo: input.blNo ?? '', carrier: input.carrier ?? '', port: input.port.trim(), etd: input.etd || null, eta: input.eta, cnfAgent: input.cnfAgent ?? '',
      history: [{ at: nowIso(), by: session.staff.name, text: 'Shipment opened' }],
    }
    shipments.push(x)
    refreshComingSoon()
    return shipmentOut(session, x, lang)
  }),

  route('post', '/api/purchasing/shipments/:id/stage', 'purchasing', async ({ session, params, body, lang }) => {
    requirePermission(session, 'purchasing.edit')
    const x = byId(shipments, params.id) ?? fail(404, 'NOT_FOUND', 'No such shipment.')
    const { stage } = await body<{ stage: ShipmentStage }>()
    const from = STAGES.indexOf(x.stage)
    const to = STAGES.indexOf(stage)
    if (to < 0 || stage === 'received') fail(422, 'VALIDATION', 'A shipment becomes “received” by its goods receipt.')
    if (x.stage === 'received') fail(409, 'BAD_STATUS', 'This shipment is already received.')
    if (to !== from + 1 && to !== from - 1) fail(409, 'BAD_STATUS', 'Move one stage at a time.')
    x.history.push({ at: nowIso(), by: session.staff.name, text: `Stage: ${x.stage} → ${stage}` })
    logChange(session.staff.name, `Shipment ${x.number}`, 'stage', x.stage, stage, to > from ? 'Moved forward' : 'Moved back')
    x.stage = stage
    return shipmentOut(session, x, lang)
  }),

  route('get', '/api/purchasing/receipts', 'purchasing', (ctx) =>
    list(ctx, receiptRows(), {
      name: 'Goods receipts',
      map: (r) => receiptOut(ctx.session, r, ctx.lang),
      search: (r) => `${r.number} ${receiptLots(r.receiptId).map((l) => `${lot(l.lotId).lotNo} ${variety(lot(l.lotId).varietyId).name}`).join(' ')}`,
      filters: { shipmentId: (r, v) => receiptShipment.get(r.receiptId) === v },
      date: (r) => r.date,
      csv: [['Receipt', (r) => r.number], ['Date', (r) => r.date], ['Shipment', (r) => r.shipment?.number ?? ''], ['Lots', (r) => r.lots.map((l) => `${l.lotNo} ${l.kg} kg`).join('; ')], ['Estimated cost (taka)', (r) => (r.estimatedCost === null ? '' : takaText(Number(r.estimatedCost)))]],
    }),
  ),

  // Goods in: new lots, an arrival, bags; booked at estimated landed cost (FR-PUR-02, 03).
  route('post', '/api/purchasing/receipts', 'purchasing', async ({ session, body, lang }) => {
    requirePermission(session, 'stock.edit')
    const input = await body<{ shipmentId: string; date: string; lots: Array<{ varietyId: string; lotNo: string; bags: Array<{ kg: string; locationId: string }> }> }>()
    const x = byId(shipments, input.shipmentId)
    check({
      shipmentId: !x && 'Choose the shipment.',
      date: (!input.date || input.date > TODAY) && 'The day the goods came in.',
      lots: !input.lots?.length && 'Add at least one lot.',
    })
    if (x!.stage !== 'released' && x!.stage !== 'at_port') fail(409, 'BAD_STATUS', 'Goods are received once the shipment is at port or released.')
    const po = byId(pos, x!.poId)!
    const seen = new Set<string>()
    for (const l of input.lots) {
      const lotNo = (l.lotNo ?? '').trim().toUpperCase()
      if (!po.lines.some((pl) => pl.varietyId === l.varietyId)) fail(422, 'VALIDATION', 'That variety is not on the purchase order.')
      if (lotNo.length < 3) fail(422, 'VALIDATION', 'Write the supplier’s lot number.', { fields: { lotNo: 'Lot number' } })
      if (seen.has(lotNo) || db.lots.some((existing) => existing.lotNo === lotNo)) fail(409, 'DUPLICATE', `Lot ${lotNo} already exists.`)
      seen.add(lotNo)
      if (!l.bags?.length) fail(422, 'VALIDATION', `Add the bags of lot ${lotNo}.`)
      for (const b of l.bags) {
        if (!/^\d+(\.\d{1,3})?$/.test(b.kg ?? '') || mg(b.kg) <= 0) fail(422, 'VALIDATION', 'Each bag needs its weight in kg.')
        if (!byId(db.locations, b.locationId)) fail(422, 'VALIDATION', 'Each bag needs a location.')
      }
    }
    const number = docNo('GR', 4)
    const receiptId = newId('gr')
    let estimate = 0
    let bagSerial = db.bags.length + 1
    for (const l of input.lots) {
      const lotId = newId('lot')
      db.lots.push({ id: lotId, lotNo: l.lotNo.trim().toUpperCase(), varietyId: l.varietyId, status: 'open', statusNote: 'Waiting for its first quality test' })
      const arrivalId = newId('arr')
      db.arrivals.push({ id: arrivalId, lotId, receiptId, receiptNo: number, date: input.date })
      for (const b of l.bags) {
        const bagId = newId('bag')
        db.bags.push({ id: bagId, bagNo: `BG-${String(bagSerial++).padStart(5, '0')}`, lotId, arrivalId, locationId: b.locationId, receivedMg: mg(b.kg), parentBagId: null })
        db.bulkMoves.push({ bagId, mg: mg(b.kg), doc: number, date: input.date })
        estimate += bagEstimate(lotId, mg(b.kg))
      }
    }
    if (estimate > 0) postJournal(input.date, 'Goods receipt', number, [{ account: '1310', debit: estimate, memo: 'Bulk seed at estimated landed cost' }, { account: '2150', credit: estimate }], session.staff.name)
    receiptShipment.set(receiptId, x!.id)
    receiptBy.set(receiptId, session.staff.name)
    x!.stage = 'received'
    x!.history.push({ at: nowIso(), by: session.staff.name, text: `Received by ${number}` })
    po.status = po.lines.every((pl) => receivedMg(po, pl.varietyId) >= pl.mg) ? 'received' : 'partly_received'
    po.history.push({ at: nowIso(), by: session.staff.name, text: `Goods receipt ${number}` })
    refreshComingSoon()
    logChange(session.staff.name, `Goods receipt ${number}`, 'created', '—', `${input.lots.length} lots`, `Shipment ${x!.number}`)
    return receiptOut(session, { receiptId, number, date: input.date, by: session.staff.name }, lang)
  }),

  route('get', '/api/purchasing/bills', 'purchasing', (ctx) =>
    list(ctx, bills, {
      name: 'Bills',
      map: (b) => billOut(ctx.session, b),
      search: (b) => `${b.number} ${ctx.session.can('purchasing.view_suppliers') ? b.partyName : ''}`,
      filters: { shipmentId: (b, v) => b.shipmentId === v, status: (b, v) => b.status === v },
      date: (b) => b.date,
      csv: [['Bill', (b) => b.number], ['Date', (b) => b.date], ['Party', (b) => b.party?.name ?? ''], ['Shipment', (b) => b.shipment?.number ?? ''], ['Total (taka)', (b) => takaText(Number(b.total))], ['Status', (b) => b.status]],
    }),
  ),

  route('post', '/api/purchasing/bills', 'purchasing', async ({ session, body }) => {
    requirePermission(session, 'purchasing.edit')
    requirePermission(session, 'purchasing.view_costs')
    const input = await body<{ partyName: string; shipmentId: string; date: string; heads: Array<{ head: CostHead; amount: string }> }>()
    check({
      partyName: (input.partyName ?? '').trim().length < 2 && 'Who sent the bill?',
      shipmentId: !byId(shipments, input.shipmentId) && 'Choose the shipment.',
      date: !input.date && 'Bill date.',
      heads: !input.heads?.length && 'Add at least one cost.',
    })
    for (const h of input.heads) {
      if (!HEADS.includes(h.head)) fail(422, 'VALIDATION', 'Unknown cost head.')
      if (!/^\d+$/.test(h.amount ?? '') || Number(h.amount) <= 0) fail(422, 'VALIDATION', 'Each cost needs an amount.', { fields: { amount: 'Amount' } })
    }
    const b = addBill({ partyName: input.partyName.trim(), shipmentId: input.shipmentId, date: input.date, heads: input.heads.map((h) => ({ head: h.head, amount: Number(h.amount) })) }, session.staff.name)
    return billOut(session, b)
  }),

  route('get', '/api/purchasing/costing-queue', 'purchasing', (ctx) => {
    requirePermission(ctx.session, 'purchasing.view_costs')
    return list(ctx, shipments.filter((x) => x.stage === 'received').sort((a, b) => (receivedOn(b) ?? '').localeCompare(receivedOn(a) ?? '')), {
      name: 'Costing queue',
      map: (x) => queueOut(ctx.session, x, ctx.lang),
      search: (x) => `${x.number} ${byId(pos, x.poId)!.number}`,
    })
  }),

  route('get', '/api/purchasing/costings', 'purchasing', (ctx) => {
    requirePermission(ctx.session, 'purchasing.view_costs')
    return list(ctx, costings, {
      name: 'Costing runs',
      map: costingOut,
      search: (c) => `${c.number} ${byId(shipments, c.shipmentId)!.number}`,
      filters: { shipmentId: (c, v) => c.shipmentId === v },
      date: (c) => c.date,
      csv: [['Run', (c) => c.number], ['Shipment', (c) => c.shipment.number], ['Method', (c) => c.method], ['Bills (taka)', (c) => takaText(Number(c.billsTotal))], ['Estimated (taka)', (c) => takaText(Number(c.estimated))], ['Difference (taka)', (c) => takaText(Number(c.difference))]],
    })
  }),

  // Landed costing: bills against the estimate, spread over the shipment's lots (FR-PUR-04).
  route('post', '/api/purchasing/costings', 'purchasing', async ({ session, body }) => {
    requirePermission(session, 'purchasing.edit')
    requirePermission(session, 'purchasing.view_costs')
    const { shipmentId, method } = await body<{ shipmentId: string; method: 'weight' | 'value' }>()
    const x = byId(shipments, shipmentId) ?? fail(422, 'VALIDATION', 'Choose the shipment.', { fields: { shipmentId: 'Choose a shipment' } })
    return costingOut(runCosting(x, method === 'value' ? 'value' : 'weight', session.staff.name))
  }),
]

/** Figures the dashboard and suggestions use. */
export const purchasingFacts = {
  /** Open letters of credit in poisha: foreign total × exchange rate. */
  openLcValue: () =>
    shipments
      .filter((x) => x.stage !== 'received' && x.stage !== 'ordered')
      .reduce((sum, x) => {
        const po = byId(pos, x.poId)!
        return sum + Math.round(po.lines.reduce((s, l) => s + Number(l.rate) * (l.mg / 1_000_000), 0) * Number(x.exchangeRate)) * 100
      }, 0),
  openShipments: () => shipments.filter((x) => x.stage !== 'received').length,
  /** Shipments not yet received, for the MD's agent: no supplier names, no costs (NFR-SEC-02). */
  shipmentsOnTheWay: () => shipments.filter((x) => x.stage !== 'received').map((x) => ({ number: x.number, lcNo: x.lcNo, stage: x.stage, eta: x.eta, port: x.port })),
}
