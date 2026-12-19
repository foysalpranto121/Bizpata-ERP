/** Lots, bags, packets, packing, repacking, re-sticker, adjustments, quality and recall (FR-STK, FR-PUR-02, 05 to 07). */
import type { Bag, Lot, LotDetail, PackBatch, PackingJob, RealStockRow, RestickerJob } from '@/api/types'
import { addDays } from '@/i18n/format'
import {
  area,
  bagMg,
  batchLeft,
  byId,
  crop,
  db,
  docNo,
  fifoBags,
  item,
  itemCrop,
  itemName,
  kg,
  latestTest,
  logChange,
  lot,
  mg,
  moveBulk,
  moveItem,
  newId,
  nowIso,
  postJournal,
  RuleError,
  sellingBatches,
  sellingName,
  TODAY,
  variety,
  type BagRec,
  type BatchRec,
  type LotRec,
  type PackingJobRec,
  type RestickerRec,
} from '../db'
import { check, costFor, fail, list, phoneFor, requirePermission, route, supplierFor, type Lang, type MockSession } from '../util'
import { COST_PER_KG } from '../seed'
import { cropName } from './masters'

export const lotRef = (l: LotRec, lang: Lang) => {
  const v = variety(l.varietyId)
  return { id: l.id, lotNo: l.lotNo, variety: v.name, crop: cropName(v.cropId, lang) }
}

export function lotOut(s: MockSession, l: LotRec, lang: Lang): Lot {
  const v = variety(l.varietyId)
  const test = latestTest(l.id)
  const bags = db.bags.filter((b) => b.lotId === l.id)
  const arrivals = db.arrivals.filter((a) => a.lotId === l.id).sort((a, b) => a.date.localeCompare(b.date))
  const supplier = byId(db.suppliers, v.supplierId)
  return {
    id: l.id,
    lotNo: l.lotNo,
    crop: { id: v.cropId, name: cropName(v.cropId, lang) },
    variety: { id: v.id, name: v.name, code: supplierFor(s, v.code) },
    supplier: supplierFor(s, supplier ? { id: supplier.id, name: supplier.name } : null),
    status: l.status,
    statusNote: l.statusNote,
    germinationPct: test?.germinationPct ?? null,
    testedOn: test?.testedOn ?? null,
    retestOn: test?.retestOn ?? null,
    retestDue: !!test && test.retestOn <= addDays(TODAY, 7),
    bulkKg: kg(bags.reduce((sum, b) => sum + bagMg(b.id), 0)),
    packetsLeft: db.batches.filter((b) => b.lotId === l.id).reduce((sum, b) => sum + batchLeft(b.id), 0),
    arrivals: arrivals.length,
    bags: bags.filter((b) => bagMg(b.id) > 0).length,
    firstArrival: arrivals[0]?.date ?? TODAY,
  }
}

export function bagOut(b: BagRec, lang: Lang, rank = 0): Bag {
  const l = lot(b.lotId)
  const arrival = byId(db.arrivals, b.arrivalId)!
  const location = byId(db.locations, b.locationId)
  return {
    id: b.id,
    bagNo: b.bagNo,
    lot: lotRef(l, lang),
    arrival: { id: arrival.id, date: arrival.date, receiptNo: arrival.receiptNo },
    location: { id: b.locationId, name: location ? location.code : '—' },
    kg: kg(bagMg(b.id)),
    receivedKg: kg(b.receivedMg),
    parentBagNo: byId(db.bags, b.parentBagId)?.bagNo ?? null,
    fifoRank: rank,
  }
}

const sticker = (itemId: string) => `${itemName(itemId)} ${item(itemId).packSize} g`

function restickerOut(s: MockSession, r: RestickerRec): RestickerJob {
  const nb = byId(db.batches, r.newBatchId)
  return {
    id: r.id,
    number: r.number,
    date: r.date,
    batch: { id: r.batchId, number: byId(db.batches, r.batchId)!.number },
    from: sticker(r.fromItemId),
    to: sticker(r.toItemId),
    newBatch: nb ? { id: nb.id, number: nb.number } : null,
    packets: r.packets,
    cost: costFor(s, String(r.cost)),
    linkedOrder: r.linkedOrder,
    by: r.by,
  }
}

/**
 * Re-sticker history, numbered oldest first: two jobs done by hand, and one for each seeded
 * sale that took packets from a batch shown under another name (FR-STK-08, FR-SAL-09).
 */
export function seedResticker() {
  type Plan = { date: string; run: (number: string) => RestickerRec }
  const plans: Plan[] = []
  const byHand = (ago: number, fromItem: string, toItem: string, packets: number, by: string) => {
    const date = addDays(TODAY, -ago)
    const b = db.batches.filter((x) => x.itemId === fromItem && x.packedOn <= date && batchLeft(x.id) >= packets + 20).sort((a, c) => a.packedOn.localeCompare(c.packedOn))[0]
    if (!b) return
    plans.push({
      date,
      run: (number) => {
        moveItem(b.id, -packets, number, date)
        const nb: BatchRec = { id: newId('pb'), number: docNo('PB', 4), itemId: toItem, lotId: b.lotId, packedOn: date, made: packets, costPerKg: b.costPerKg }
        db.batches.push(nb)
        moveItem(nb.id, packets, number, date)
        const cost = packets * 250
        postJournal(date, 'Re-sticker job', number, [{ account: '5210', debit: cost, memo: `Re-sticker ${packets} packets` }, { account: '1100', credit: cost }], by)
        return { id: newId('rs'), number, date, batchId: b.id, fromItemId: fromItem, toItemId: toItem, packets, cost, newBatchId: nb.id, linkedOrder: null, by }
      },
    })
  }
  byHand(23, 'it-ch1-10', 'it-ch2-10', 60, 'Abdul Karim')
  byHand(10, 'it-cu1-25', 'it-cu2-25', 40, 'Abdul Karim')
  for (const o of db.orders.filter((x) => x.status === 'confirmed')) {
    for (const l of o.lines) {
      for (const b of l.batches.filter((x) => x.viaAlias)) {
        const batch = byId(db.batches, b.batchId)!
        plans.push({ date: o.date, run: (number) => ({ id: newId('rs'), number, date: o.date, batchId: batch.id, fromItemId: batch.itemId, toItemId: l.itemId, packets: b.qty, cost: 0, newBatchId: null, linkedOrder: o.number, by: 'system' }) })
      }
    }
  }
  const made = plans.sort((a, b) => a.date.localeCompare(b.date)).map((plan) => plan.run(docNo('RS', 4)))
  db.restickerJobs.unshift(...made.reverse())
}

export function batchOut(s: MockSession, b: BatchRec, lang: Lang): PackBatch {
  const it = item(b.itemId)
  const l = lot(b.lotId)
  const test = latestTest(l.id)
  return {
    id: b.id,
    number: b.number,
    item: { id: it.id, name: itemName(it.id), packSize: it.packSize, code: it.code },
    crop: { id: itemCrop(it.id).id, name: cropName(itemCrop(it.id).id, lang) },
    lot: lotRef(l, lang),
    packedOn: b.packedOn,
    made: b.made,
    left: batchLeft(b.id),
    costPerKg: costFor(s, b.costPerKg),
    aliases: db.aliases.filter((a) => a.batchId === b.id).map((a) => ({ id: a.itemId, name: `${itemName(a.itemId)} ${item(a.itemId).packSize} g` })),
    germinationPct: test?.germinationPct ?? null,
    testedOn: test?.testedOn ?? null,
    mrp: it.mrp,
  }
}

function jobOut(s: MockSession, j: PackingJobRec, lang: Lang): PackingJob {
  const it = item(j.itemId)
  const sum = (kind: string, field: 'mg' | 'packets') => j.entries.filter((e) => e.kind === kind).reduce((t, e) => t + (e[field] ?? 0), 0)
  const issued = sum('issue_seed', 'mg') + sum('top_up', 'mg')
  const returned = sum('return_seed', 'mg')
  const packetsIssued = sum('issue_packets', 'packets')
  const packetsReturned = sum('return_packets', 'packets')
  const batch = byId(db.batches, j.batchId)
  return {
    id: j.id,
    number: j.number,
    lot: lotRef(lot(j.lotId), lang),
    item: { id: it.id, name: itemName(it.id), packSize: it.packSize },
    status: j.status,
    startedOn: j.startedOn,
    finishedOn: j.finishedOn,
    officer: j.officer,
    issuedKg: kg(issued),
    returnedKg: kg(returned),
    packetsIssued,
    packetsReturned,
    made: j.made,
    seedWastedKg: kg(issued - returned - j.made * it.packSize * 1000),
    packetsWasted: packetsIssued - packetsReturned - j.made,
    batch: batch ? { id: batch.id, number: batch.number } : null,
    costPerKg: batch ? costFor(s, batch.costPerKg) : null,
    entries: j.entries.map((e) => ({ id: e.id, at: e.at, kind: e.kind, kg: e.mg === null ? null : kg(e.mg), packets: e.packets, bag: byId(db.bags, e.bagId)?.bagNo ?? null, by: e.by })),
  }
}

function realStockRow(itemId: string, lang: Lang): RealStockRow {
  const it = item(itemId)
  const batches = sellingBatches(itemId).map(({ batch, viaAlias }) => ({
    id: batch.id,
    number: batch.number,
    lotNo: lot(batch.lotId).lotNo,
    packedOn: batch.packedOn,
    left: batchLeft(batch.id),
    aliasOf: viaAlias ? itemName(batch.itemId) : null,
  })).filter((b) => b.left > 0)
  const own = batches.filter((b) => !b.aliasOf).reduce((s, b) => s + b.left, 0)
  const viaAlias = batches.filter((b) => b.aliasOf).reduce((s, b) => s + b.left, 0)
  const c = itemCrop(itemId)
  return { item: { id: it.id, name: itemName(it.id), packSize: it.packSize, code: it.code }, crop: { id: c.id, name: cropName(c.id, lang) }, own, viaAlias, total: own + viaAlias, batches }
}

export const stockRoutes = [
  // ---------------------------------------------------------------- lots and bags
  route('get', '/api/stock/lots', 'stock', (ctx) =>
    list(ctx, db.lots, {
      name: 'Lots',
      map: (l) => lotOut(ctx.session, l, ctx.lang),
      search: (l) => {
        const v = variety(l.varietyId)
        return `${l.lotNo} ${v.name} ${crop(v.cropId).name} ${crop(v.cropId).nameBn} ${ctx.session.can('purchasing.view_suppliers') ? v.code : ''}`
      },
      filters: {
        cropId: (l, v) => variety(l.varietyId).cropId === v,
        status: (l, v) => (v === 'retest_due' ? (latestTest(l.id)?.retestOn ?? '9999') <= addDays(TODAY, 7) : l.status === v),
        varietyId: (l, v) => l.varietyId === v,
      },
      csv: [['Lot', (l) => l.lotNo], ['Crop', (l) => l.crop.name], ['Variety', (l) => l.variety.name], ['Status', (l) => l.status], ['Germination %', (l) => l.germinationPct], ['Bulk kg', (l) => l.bulkKg], ['Packets left', (l) => l.packetsLeft]],
    }),
  ),

  route('get', '/api/stock/lots/:id', 'stock', ({ session, params, lang }): LotDetail => {
    const l = byId(db.lots, params.id) ?? fail(404, 'NOT_FOUND', 'No such lot.')
    const ranks = new Map(fifoBags(l.varietyId).map((b, i) => [b.id, i + 1]))
    return {
      ...lotOut(session, l, lang),
      arrivalsList: db.arrivals.filter((a) => a.lotId === l.id).map((a) => {
        const bags = db.bags.filter((b) => b.arrivalId === a.id)
        return { id: a.id, receiptNo: a.receiptNo, date: a.date, receivedKg: kg(bags.reduce((s, b) => s + b.receivedMg, 0)), leftKg: kg(bags.reduce((s, b) => s + bagMg(b.id), 0)), bags: bags.length }
      }),
      bagsList: db.bags.filter((b) => b.lotId === l.id).map((b) => bagOut(b, lang, ranks.get(b.id) ?? 0)),
      tests: db.tests.filter((t) => t.lotId === l.id).sort((a, b) => b.testedOn.localeCompare(a.testedOn)).map((t) => ({ ...t, lot: lotRef(l, lang) })),
      batches: db.batches.filter((b) => b.lotId === l.id).map((b) => ({ id: b.id, number: b.number, item: `${itemName(b.itemId)} ${item(b.itemId).packSize} g`, packedOn: b.packedOn, made: b.made, left: batchLeft(b.id) })),
      history: db.changes.filter((c) => c.record === `Lot ${l.lotNo}`).map((c) => ({ at: c.at, by: c.who, text: `${c.field}: ${c.before} → ${c.after} (${c.why})` })),
    }
  }),

  route('post', '/api/stock/lots/:id/status', 'stock', async ({ session, params, body, lang }) => {
    requirePermission(session, 'purchasing.edit')
    const l = byId(db.lots, params.id) ?? fail(404, 'NOT_FOUND', 'No such lot.')
    const input = await body<{ status: LotRec['status']; note: string }>()
    check({ note: (input.note ?? '').trim().length < 3 && 'A status change needs a note.' })
    logChange(session.staff.name, `Lot ${l.lotNo}`, 'status', l.status, input.status, input.note)
    l.status = input.status
    l.statusNote = input.note.trim()
    return lotOut(session, l, lang)
  }),

  route('get', '/api/stock/bags', 'stock', (ctx) => {
    const ranks = new Map<string, number>()
    for (const v of db.varieties) fifoBags(v.id).forEach((b, i) => ranks.set(b.id, i + 1))
    return list(ctx, db.bags, {
      name: 'Bags',
      map: (b) => bagOut(b, ctx.lang, ranks.get(b.id) ?? 0),
      search: (b) => `${b.bagNo} ${lot(b.lotId).lotNo} ${variety(lot(b.lotId).varietyId).name}`,
      filters: {
        lotId: (b, v) => b.lotId === v,
        locationId: (b, v) => b.locationId === v,
        varietyId: (b, v) => lot(b.lotId).varietyId === v,
        withStock: (b, v) => (v === '1' ? bagMg(b.id) > 0 : true),
      },
      csv: [['Bag', (b) => b.bagNo], ['Lot', (b) => b.lot.lotNo], ['Variety', (b) => b.lot.variety], ['Location', (b) => b.location.name], ['kg', (b) => b.kg], ['Arrival', (b) => b.arrival.date]],
    })
  }),

  // ---------------------------------------------------------------- packets, aliases, real stock
  route('get', '/api/stock/batches', 'stock', (ctx) =>
    list(ctx, [...db.batches].sort((a, b) => b.packedOn.localeCompare(a.packedOn)), {
      name: 'Pack batches',
      map: (b) => batchOut(ctx.session, b, ctx.lang),
      search: (b) => `${b.number} ${itemName(b.itemId)} ${lot(b.lotId).lotNo}`,
      filters: {
        itemId: (b, v) => b.itemId === v,
        lotId: (b, v) => b.lotId === v,
        cropId: (b, v) => itemCrop(b.itemId).id === v,
        withStock: (b, v) => (v === '1' ? batchLeft(b.id) > 0 : true),
        id: (b, v) => b.id === v,
      },
      csv: [['Batch', (b) => b.number], ['Item', (b) => b.item.name], ['Pack g', (b) => b.item.packSize], ['Lot', (b) => b.lot.lotNo], ['Packed on', (b) => b.packedOn], ['Made', (b) => b.made], ['Left', (b) => b.left]],
    }),
  ),

  route('post', '/api/stock/batches/:id/aliases', 'stock', async ({ session, params, body, lang }) => {
    requirePermission(session, 'availability.manage')
    const b = byId(db.batches, params.id) ?? fail(404, 'NOT_FOUND', 'No such batch.')
    const { sellingNameId } = await body<{ sellingNameId: string }>()
    const own = item(b.itemId)
    const target = db.items.find((i) => i.sellingNameId === sellingNameId && i.packSize === own.packSize)
    if (!target || sellingName(sellingNameId).cropId !== itemCrop(own.id).id || target.id === own.id) {
      fail(422, 'ALIAS_MISMATCH', 'An alias must be another selling name of the same crop with the same pack size.')
    }
    if (db.aliases.some((a) => a.batchId === b.id && a.itemId === target!.id)) fail(409, 'DUPLICATE', 'This batch already shows under that name.')
    db.aliases.push({ batchId: b.id, itemId: target!.id, addedBy: session.staff.name, addedAt: nowIso() })
    logChange(session.staff.name, `Batch ${b.number}`, 'also show as', '—', `${itemName(target!.id)} ${own.packSize} g`, 'One shared pool under two names')
    return batchOut(session, b, lang)
  }),

  route('post', '/api/stock/batches/:id/aliases/:sellingNameId/remove', 'stock', async ({ session, params, body, lang }) => {
    requirePermission(session, 'availability.manage')
    const b = byId(db.batches, params.id) ?? fail(404, 'NOT_FOUND', 'No such batch.')
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why.' })
    const index = db.aliases.findIndex((a) => a.batchId === b.id && (a.itemId === params.sellingNameId || item(a.itemId).sellingNameId === params.sellingNameId))
    if (index < 0) fail(404, 'NOT_FOUND', 'No such alias.')
    const [removed] = db.aliases.splice(index, 1)
    logChange(session.staff.name, `Batch ${b.number}`, 'also show as', itemName(removed.itemId), '—', reason)
    return batchOut(session, b, lang)
  }),

  route('get', '/api/stock/real', 'stock', (ctx) => {
    const rows = db.items.filter((it) => it.active)
    return list(ctx, rows, {
      name: 'Real stock',
      map: (it) => realStockRow(it.id, ctx.lang),
      search: (it) => `${itemName(it.id)} ${it.code} ${itemCrop(it.id).name} ${itemCrop(it.id).nameBn}`,
      filters: {
        cropId: (it, v) => itemCrop(it.id).id === v,
        withStock: (it, v) => (v === '1' ? sellingBatches(it.id).some(({ batch }) => batchLeft(batch.id) > 0) : true),
      },
      summary: () => ({
        // Each batch counted once, however many names it sells under (FR-ONE-01).
        packets: db.batches.filter((b) => lot(b.lotId).status === 'open').reduce((s, b) => s + batchLeft(b.id), 0),
        bulkKg: kg(db.bags.reduce((s, b) => s + bagMg(b.id), 0)),
        items: rows.length,
      }),
      csv: [['Code', (r) => r.item.code], ['Item', (r) => r.item.name], ['Pack g', (r) => r.item.packSize], ['Own packets', (r) => r.own], ['Via alias', (r) => r.viaAlias], ['Total', (r) => r.total]],
    })
  }),

  route('get', '/api/stock/bulk', 'stock', (ctx) =>
    list(ctx, db.lots, {
      name: 'Bulk stock',
      map: (l) => {
        const bags = db.bags.filter((b) => b.lotId === l.id && bagMg(b.id) > 0)
        const arrivals = db.arrivals.filter((a) => a.lotId === l.id).map((a) => a.date).sort()
        return { lot: lotRef(l, ctx.lang), status: l.status, kg: kg(bags.reduce((s, b) => s + bagMg(b.id), 0)), bags: bags.length, oldestArrival: arrivals[0] ?? TODAY }
      },
      search: (l) => `${l.lotNo} ${variety(l.varietyId).name} ${crop(variety(l.varietyId).cropId).name}`,
      filters: { cropId: (l, v) => variety(l.varietyId).cropId === v, withStock: (l, v) => (v === '1' ? db.bags.some((b) => b.lotId === l.id && bagMg(b.id) > 0) : true) },
      csv: [['Lot', (r) => r.lot.lotNo], ['Variety', (r) => r.lot.variety], ['kg', (r) => r.kg], ['Bags', (r) => r.bags]],
    }),
  ),

  route('get', '/api/stock/adjustments', 'stock', (ctx) =>
    list(ctx, db.adjustments, {
      name: 'Stock adjustments',
      map: (a) => {
        const target = a.kind === 'bag' ? byId(db.bags, a.targetId) : byId(db.batches, a.targetId)
        const name = a.kind === 'bag' ? variety(lot((target as BagRec).lotId).varietyId).name : itemName((target as BatchRec).itemId)
        return { ...a, target: { kind: a.kind, code: a.kind === 'bag' ? (target as BagRec).bagNo : (target as BatchRec).number, name } }
      },
      date: (a) => a.date,
    }),
  ),

  route('post', '/api/stock/adjustments', 'stock', async ({ session, body }) => {
    requirePermission(session, 'stock.edit')
    const input = await body<{ kind: 'bag' | 'batch'; targetId: string; counted: string; reason: string }>()
    check({ reason: (input.reason ?? '').trim().length < 3 && 'A count correction needs a reason.' })
    const number = docNo('ADJ', 4)
    let before: string
    let after: string
    let difference: string
    let value: number
    if (input.kind === 'batch') {
      const b = byId(db.batches, input.targetId) ?? fail(404, 'NOT_FOUND', 'No such batch.')
      const counted = Number(input.counted)
      if (!Number.isInteger(counted) || counted < 0) fail(422, 'VALIDATION', 'Count whole packets.', { fields: { counted: 'Whole packets' } })
      const left = batchLeft(b.id)
      if (counted === left) fail(422, 'VALIDATION', 'The count matches the books; nothing to adjust.')
      moveItem(b.id, counted - left, number)
      ;[before, after, difference] = [String(left), String(counted), String(counted - left)]
      value = Math.round(((counted - left) * item(b.itemId).packSize / 1000) * (b.costPerKg / 100)) * 100
    } else {
      const b = byId(db.bags, input.targetId) ?? fail(404, 'NOT_FOUND', 'No such bag.')
      if (!/^\d+(\.\d{1,3})?$/.test(input.counted ?? '')) fail(422, 'VALIDATION', 'Weigh in kg with up to 3 decimals.', { fields: { counted: 'kg' } })
      const counted = mg(input.counted)
      const current = bagMg(b.id)
      if (counted === current) fail(422, 'VALIDATION', 'The weight matches the books; nothing to adjust.')
      moveBulk(b.id, counted - current, number)
      ;[before, after, difference] = [kg(current), kg(counted), kg(counted - current)]
      value = Math.round(((counted - current) / 1_000_000) * 9000) * 100
    }
    const stockAccount = input.kind === 'batch' ? '1320' : '1310'
    if (value > 0) postJournal(TODAY, 'Stock adjustment', number, [{ account: stockAccount, debit: value }, { account: '4400', credit: value, memo: 'Count gain' }], session.staff.name)
    if (value < 0) postJournal(TODAY, 'Stock adjustment', number, [{ account: '5250', debit: -value, memo: 'Count loss' }, { account: stockAccount, credit: -value }], session.staff.name)
    const rec = { id: newId('adj'), number, date: TODAY, kind: input.kind, targetId: input.targetId, before, after, difference, reason: input.reason.trim(), by: session.staff.name }
    db.adjustments.unshift(rec)
    logChange(session.staff.name, `${input.kind === 'bag' ? 'Bag' : 'Batch'} count`, 'stock', before, after, input.reason)
    return rec
  }),

  // ---------------------------------------------------------------- packing jobs (FR-STK-04, 05)
  route('get', '/api/stock/packing-jobs', 'stock', (ctx) =>
    list(ctx, [...db.packingJobs].sort((a, b) => (a.status === b.status ? b.startedOn.localeCompare(a.startedOn) : a.status === 'open' ? -1 : 1)), {
      name: 'Packing jobs',
      map: (j) => jobOut(ctx.session, j, ctx.lang),
      search: (j) => `${j.number} ${lot(j.lotId).lotNo} ${itemName(j.itemId)}`,
      filters: { status: (j, v) => j.status === v },
      date: (j) => j.startedOn,
      csv: [['Job', (j) => j.number], ['Lot', (j) => j.lot.lotNo], ['Item', (j) => j.item.name], ['Status', (j) => j.status], ['Issued kg', (j) => j.issuedKg], ['Made', (j) => j.made], ['Seed wasted kg', (j) => j.seedWastedKg], ['Packets wasted', (j) => j.packetsWasted]],
    }),
  ),

  route('get', '/api/stock/packing-jobs/:id', 'stock', ({ session, params, lang }) =>
    jobOut(session, byId(db.packingJobs, params.id) ?? fail(404, 'NOT_FOUND', 'No such job.'), lang),
  ),

  route('post', '/api/stock/packing-jobs', 'stock', async ({ session, body, lang }) => {
    requirePermission(session, 'stock.edit')
    const input = await body<{ lotId: string; itemId: string }>()
    const l = byId(db.lots, input.lotId) ?? fail(422, 'VALIDATION', 'Choose a lot.', { fields: { lotId: 'Choose a lot' } })
    const it = byId(db.items, input.itemId) ?? fail(422, 'VALIDATION', 'Choose the sticker item.', { fields: { itemId: 'Choose an item' } })
    if (l.status !== 'open') fail(422, 'LOT_STOPPED', 'This lot is stopped or recalled; it cannot be packed.')
    if (itemCrop(it.id).id !== variety(l.varietyId).cropId) fail(422, 'VALIDATION', 'The sticker must be for the same crop as the lot.', { fields: { itemId: 'Same crop as the lot' } })
    const j: PackingJobRec = { id: newId('pj'), number: docNo('PJ', 4), lotId: l.id, itemId: it.id, status: 'open', startedOn: TODAY, finishedOn: null, officer: session.staff.name, entries: [], made: 0, batchId: null }
    db.packingJobs.unshift(j)
    return jobOut(session, j, lang)
  }),

  route('post', '/api/stock/packing-jobs/:id/entries', 'stock', async ({ session, params, body, lang }) => {
    requirePermission(session, 'stock.edit')
    const j = byId(db.packingJobs, params.id) ?? fail(404, 'NOT_FOUND', 'No such job.')
    if (j.status !== 'open') fail(409, 'BAD_STATUS', 'This job is finished.')
    const input = await body<{ kind: PackingJobRec['entries'][number]['kind']; kg?: string; packets?: number; bagId?: string; fifoReason?: string }>()
    const isSeed = input.kind === 'issue_seed' || input.kind === 'return_seed' || input.kind === 'top_up'
    let amount: number | null = null
    if (isSeed) {
      if (!/^\d+(\.\d{1,3})?$/.test(input.kg ?? '') || mg(input.kg!) <= 0) fail(422, 'VALIDATION', 'Weight in kg, up to 3 decimals.', { fields: { kg: 'kg' } })
      const bag = byId(db.bags, input.bagId) ?? fail(422, 'VALIDATION', 'Choose the bag.', { fields: { bagId: 'Choose a bag' } })
      if (bag.lotId !== j.lotId) fail(422, 'VALIDATION', 'The bag must be from this job’s lot.', { fields: { bagId: 'Bag from this lot' } })
      amount = mg(input.kg!)
      if (input.kind !== 'return_seed') {
        const oldest = fifoBags(lot(j.lotId).varietyId)[0]
        if (oldest && oldest.id !== bag.id && byId(db.arrivals, oldest.arrivalId)!.date < byId(db.arrivals, bag.arrivalId)!.date) {
          if (!input.fifoReason || input.fifoReason.trim().length < 3) {
            fail(422, 'FIFO_REASON', `FIFO takes bag ${oldest.bagNo} first. Taking a newer arrival needs a reason.`, { oldestBag: oldest.bagNo })
          }
          logChange(session.staff.name, `Packing job ${j.number}`, 'FIFO', oldest.bagNo, bag.bagNo, input.fifoReason!.trim())
        }
        moveBulk(bag.id, -amount, j.number)
      } else {
        moveBulk(bag.id, amount, j.number)
      }
    } else if (!Number.isInteger(input.packets) || (input.packets ?? 0) <= 0) {
      fail(422, 'VALIDATION', 'Count whole packets.', { fields: { packets: 'Whole packets' } })
    }
    j.entries.push({ id: newId('en'), at: nowIso(), kind: input.kind, mg: amount, packets: isSeed ? null : input.packets!, bagId: isSeed ? input.bagId! : null, by: session.staff.name })
    return jobOut(session, j, lang)
  }),

  route('post', '/api/stock/packing-jobs/:id/finish', 'stock', async ({ session, params, body, lang }) => {
    requirePermission(session, 'stock.edit')
    const j = byId(db.packingJobs, params.id) ?? fail(404, 'NOT_FOUND', 'No such job.')
    if (j.status !== 'open') fail(409, 'BAD_STATUS', 'This job is finished.')
    const { made } = await body<{ made: number }>()
    const it = item(j.itemId)
    if (!Number.isInteger(made) || made <= 0) fail(422, 'VALIDATION', 'Count the packets made.', { fields: { made: 'Whole packets' } })
    const sum = (kind: string, field: 'mg' | 'packets') => j.entries.filter((e) => e.kind === kind).reduce((t, e) => t + (e[field] ?? 0), 0)
    const seedWasteMg = sum('issue_seed', 'mg') + sum('top_up', 'mg') - sum('return_seed', 'mg') - made * it.packSize * 1000
    const packetsWasted = sum('issue_packets', 'packets') - sum('return_packets', 'packets') - made
    if (seedWasteMg < 0) fail(422, 'VALIDATION', 'More packets than the seed issued can fill. Check the count or issue more seed.', { fields: { made: 'Too many for the seed issued' } })
    if (packetsWasted < 0) fail(422, 'VALIDATION', 'More packets made than empty packets issued.', { fields: { made: 'More than packets issued' } })
    const l = lot(j.lotId)
    // Batch cost per kg is fixed when the job finishes (FR-STK-05).
    const costPerKg = db.batches.find((b) => b.lotId === l.id)?.costPerKg ?? Math.round((COST_PER_KG.get(l.varietyId) ?? 9000) * 104)
    const batch: BatchRec = { id: newId('pb'), number: docNo('PB', 4), itemId: it.id, lotId: l.id, packedOn: TODAY, made, costPerKg }
    db.batches.push(batch)
    moveItem(batch.id, made, j.number)
    Object.assign(j, { status: 'finished', finishedOn: TODAY, made, batchId: batch.id })
    const value = Math.round(((made * it.packSize) / 1000) * (costPerKg / 100)) * 100
    const waste = Math.max(0, Math.round((seedWasteMg / 1_000_000) * (costPerKg / 100)) * 100)
    try {
      postJournal(TODAY, 'Packing job', j.number, [{ account: '1320', debit: value, memo: `${itemName(it.id)} packets` }, ...(waste ? [{ account: '5200', debit: waste, memo: 'Seed wastage' }] : []), { account: '1310', credit: value + waste }], session.staff.name)
    } catch (e) {
      if (!(e instanceof RuleError)) throw e
    }
    return jobOut(session, j, lang)
  }),

  // ---------------------------------------------------------------- repacking and re-sticker (FR-STK-03, 08)
  route('get', '/api/stock/repack-jobs', 'stock', (ctx) =>
    list(ctx, db.repackJobs, {
      name: 'Repack jobs',
      map: (r) => {
        const from = byId(db.bags, r.fromBagId)!
        const newBags = r.newBagIds.map((id) => byId(db.bags, id)!)
        return { id: r.id, number: r.number, date: r.date, fromBag: { bagNo: from.bagNo, lotNo: lot(from.lotId).lotNo }, takenKg: kg(newBags.reduce((s, b) => s + b.receivedMg, 0)), newBags: newBags.map((b) => ({ bagNo: b.bagNo, kg: kg(b.receivedMg), location: byId(db.locations, b.locationId)?.code ?? '—' })), by: r.by }
      },
      date: (r) => r.date,
    }),
  ),

  route('post', '/api/stock/repack-jobs', 'stock', async ({ session, body }) => {
    requirePermission(session, 'stock.edit')
    const input = await body<{ bagId: string; newBags: Array<{ kg: string; locationId: string }> }>()
    const from = byId(db.bags, input.bagId) ?? fail(422, 'VALIDATION', 'Choose the bag to split.', { fields: { bagId: 'Choose a bag' } })
    if (!input.newBags?.length) fail(422, 'VALIDATION', 'Add at least one new bag.')
    for (const nb of input.newBags) {
      if (!/^\d+(\.\d{1,3})?$/.test(nb.kg ?? '') || mg(nb.kg) <= 0) fail(422, 'VALIDATION', 'Each new bag needs a weight in kg.')
      if (!byId(db.locations, nb.locationId)) fail(422, 'VALIDATION', 'Each new bag needs a location.')
    }
    const total = input.newBags.reduce((s, nb) => s + mg(nb.kg), 0)
    if (total > bagMg(from.id)) fail(422, 'NEGATIVE_STOCK', `Bag ${from.bagNo} holds only ${kg(bagMg(from.id))} kg.`)
    const number = docNo('RP', 4)
    moveBulk(from.id, -total, number)
    const ids: string[] = []
    let serial = db.bags.length + 1
    for (const nb of input.newBags) {
      const id = newId('bag')
      db.bags.push({ id, bagNo: `BG-${String(serial++).padStart(5, '0')}`, lotId: from.lotId, arrivalId: from.arrivalId, locationId: nb.locationId, receivedMg: mg(nb.kg), parentBagId: from.id })
      db.bulkMoves.push({ bagId: id, mg: mg(nb.kg), doc: number, date: TODAY })
      ids.push(id)
    }
    const rec = { id: newId('rp'), number, date: TODAY, fromBagId: from.id, newBagIds: ids, by: session.staff.name }
    db.repackJobs.unshift(rec)
    return { id: rec.id, number, date: TODAY, fromBag: { bagNo: from.bagNo, lotNo: lot(from.lotId).lotNo }, takenKg: kg(total), newBags: ids.map((id) => ({ bagNo: byId(db.bags, id)!.bagNo, kg: kg(byId(db.bags, id)!.receivedMg), location: byId(db.locations, byId(db.bags, id)!.locationId)!.code })), by: session.staff.name }
  }),

  route('get', '/api/stock/resticker-jobs', 'stock', (ctx) =>
    list(ctx, db.restickerJobs, {
      name: 'Re-sticker jobs',
      map: (r) => restickerOut(ctx.session, r),
      search: (r) => `${r.number} ${byId(db.batches, r.batchId)!.number} ${byId(db.batches, r.newBatchId)?.number ?? ''} ${itemName(r.fromItemId)} ${itemName(r.toItemId)} ${r.linkedOrder ?? ''}`,
      filters: { kind: (r, v) => (v === 'sale' ? !!r.linkedOrder : v === 'manual' ? !r.linkedOrder : true) },
      date: (r) => r.date,
      csv: [['Job', (r) => r.number], ['Date', (r) => r.date], ['From batch', (r) => r.batch.number], ['From', (r) => r.from], ['To', (r) => r.to], ['New batch', (r) => r.newBatch?.number ?? ''], ['Packets', (r) => r.packets], ['Sale', (r) => r.linkedOrder ?? ''], ['By', (r) => r.by]],
    }),
  ),

  route('post', '/api/stock/resticker-jobs', 'stock', async ({ session, body }) => {
    requirePermission(session, 'stock.edit')
    const input = await body<{ batchId: string; toItemId: string; packets: number; cost: string }>()
    const b = byId(db.batches, input.batchId) ?? fail(422, 'VALIDATION', 'Choose the batch.', { fields: { batchId: 'Choose a batch' } })
    const to = byId(db.items, input.toItemId) ?? fail(422, 'VALIDATION', 'Choose the new sticker.', { fields: { toItemId: 'Choose an item' } })
    const from = item(b.itemId)
    if (to.id === from.id || to.packSize !== from.packSize || itemCrop(to.id).id !== itemCrop(from.id).id) fail(422, 'ALIAS_MISMATCH', 'The new sticker must be another name of the same crop and pack size.')
    if (!Number.isInteger(input.packets) || input.packets <= 0) fail(422, 'VALIDATION', 'Count whole packets.', { fields: { packets: 'Whole packets' } })
    if (input.packets > batchLeft(b.id)) fail(422, 'QTY_OVER', `Batch ${b.number} has only ${batchLeft(b.id)} packets.`)
    const cost = /^\d+$/.test(input.cost ?? '') ? Number(input.cost) : 0
    const number = docNo('RS', 4)
    moveItem(b.id, -input.packets, number)
    const nb: BatchRec = { id: newId('pb'), number: docNo('PB', 4), itemId: to.id, lotId: b.lotId, packedOn: TODAY, made: input.packets, costPerKg: b.costPerKg }
    db.batches.push(nb)
    moveItem(nb.id, input.packets, number)
    if (cost > 0) postJournal(TODAY, 'Re-sticker job', number, [{ account: '5210', debit: cost, memo: 'Re-sticker cost' }, { account: '1100', credit: cost }], session.staff.name)
    const rec: RestickerRec = { id: newId('rs'), number, date: TODAY, batchId: b.id, fromItemId: from.id, toItemId: to.id, packets: input.packets, cost, newBatchId: nb.id, linkedOrder: null, by: session.staff.name }
    db.restickerJobs.unshift(rec)
    logChange(session.staff.name, `Batch ${b.number}`, 're-sticker', itemName(from.id), itemName(to.id), `${input.packets} packets → ${nb.number}`)
    return restickerOut(session, rec)
  }),

  // ---------------------------------------------------------------- quality and recall (FR-PUR-05 to 07)
  route('get', '/api/purchasing/quality-tests', 'purchasing', (ctx) =>
    list(ctx, [...db.tests].sort((a, b) => b.testedOn.localeCompare(a.testedOn)), {
      name: 'Quality tests',
      map: (t) => ({ ...t, lot: lotRef(lot(t.lotId), ctx.lang), latest: latestTest(t.lotId)?.id === t.id }),
      search: (t) => `${lot(t.lotId).lotNo} ${variety(lot(t.lotId).varietyId).name} ${t.tester}`,
      filters: { lotId: (t, v) => t.lotId === v, latest: (t, v) => (v === '1' ? latestTest(t.lotId)?.id === t.id : true) },
      date: (t) => t.testedOn,
      csv: [['Lot', (t) => t.lot.lotNo], ['Variety', (t) => t.lot.variety], ['Germination %', (t) => t.germinationPct], ['Purity %', (t) => t.purityPct], ['Moisture %', (t) => t.moisturePct], ['Tested', (t) => t.testedOn], ['Retest', (t) => t.retestOn], ['Tester', (t) => t.tester]],
    }),
  ),

  route('post', '/api/purchasing/quality-tests', 'purchasing', async ({ session, body, lang }) => {
    requirePermission(session, 'purchasing.edit')
    const input = await body<{ lotId: string; germinationPct: number; purityPct: number; moisturePct: number; testedOn: string; tester: string; retestOn: string; note: string }>()
    const l = byId(db.lots, input.lotId)
    const pct = (n: number) => typeof n === 'number' && n >= 0 && n <= 100
    check({
      lotId: !l && 'Choose the lot.',
      germinationPct: !pct(input.germinationPct) && '0 to 100.',
      purityPct: !pct(input.purityPct) && '0 to 100.',
      moisturePct: !pct(input.moisturePct) && '0 to 100.',
      testedOn: !input.testedOn && 'Pick the test date.',
      retestOn: (!input.retestOn || input.retestOn <= input.testedOn) && 'Retest comes after the test.',
      tester: (input.tester ?? '').trim().length < 2 && 'Who tested?',
    })
    const t = { id: newId('qt'), lotId: l!.id, germinationPct: input.germinationPct, purityPct: input.purityPct, moisturePct: input.moisturePct, testedOn: input.testedOn, tester: input.tester.trim(), retestOn: input.retestOn, note: (input.note ?? '').trim() }
    db.tests.push(t)
    logChange(session.staff.name, `Lot ${l!.lotNo}`, 'germination', '—', `${t.germinationPct}%`, 'New quality test')
    return { ...t, lot: lotRef(l!, lang), latest: latestTest(l!.id)?.id === t.id }
  }),

  route('get', '/api/purchasing/recall', 'purchasing', (ctx) => {
    const lotId = ctx.q('lotId')
    const batchId = ctx.q('batchId')
    if (!lotId && !batchId) return { items: [], total: 0 }
    const rows: Array<{ customerId: string; orderId: string; batchId: string; qty: number }> = []
    for (const o of db.orders.filter((x) => x.status === 'confirmed')) {
      for (const l of o.lines) {
        for (const b of l.batches) {
          const batch = byId(db.batches, b.batchId)!
          if ((batchId && batch.id === batchId) || (lotId && batch.lotId === lotId)) rows.push({ customerId: o.customerId, orderId: o.id, batchId: b.batchId, qty: b.qty })
        }
      }
    }
    return list(ctx, rows, {
      name: 'Recall list',
      map: (r) => {
        const c = byId(db.customers, r.customerId)!
        const o = byId(db.orders, r.orderId)!
        return { customer: { id: c.id, name: c.name }, phone: phoneFor(ctx.session, c.phone), district: area(c.districtId)?.[ctx.lang === 'bn' ? 'nameBn' : 'name'] ?? '', orderId: o.id, invoice: o.number, date: o.date, batch: byId(db.batches, r.batchId)!.number, packets: r.qty, officer: o.maker }
      },
      search: (r) => `${byId(db.customers, r.customerId)!.name} ${byId(db.orders, r.orderId)!.number}`,
      summary: (all) => ({ customers: new Set(all.map((r) => r.customerId)).size, districts: new Set(all.map((r) => byId(db.customers, r.customerId)!.districtId)).size, invoices: new Set(all.map((r) => r.orderId)).size, packets: all.reduce((s, r) => s + r.qty, 0) }),
      csv: [['Customer', (r) => r.customer.name], ['Phone', (r) => r.phone], ['District', (r) => r.district], ['Invoice', (r) => r.invoice], ['Date', (r) => r.date], ['Batch', (r) => r.batch], ['Packets', (r) => r.packets]],
    })
  }),
]

