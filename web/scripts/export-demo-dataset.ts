/**
 * Writes the demo business that the in-browser demo server seeds (src/mocks) as a JSON file the
 * FastAPI backend loads into its database (backend/app/seed/data/demo_dataset.json).
 *
 * Both halves of the hybrid demo then start from the same records with the same IDs: a lot the
 * backend answers for is the lot the packing, sales and stock screens (still on demo data) know.
 *
 * Run it with `npm run export:dataset` after changing src/mocks/seed.ts. Every day in the file is
 * an absolute date; `anchorDate` is the day it was written, and the backend shifts every date by
 * (its today − anchorDate) when it seeds, so "retest due in 4 days" stays true whenever it runs.
 *
 * Optional environment: DATASET_OUT (file to write), DATASET_DATE (pretend today, YYYY-MM-DD).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { expect, test, vi } from 'vitest'

const OUT = resolve(process.env.DATASET_OUT ?? resolve(__dirname, '../../backend/app/seed/data/demo_dataset.json'))

test('export the demo dataset for the backend', async () => {
  if (process.env.DATASET_DATE) {
    vi.useFakeTimers({ now: new Date(`${process.env.DATASET_DATE}T06:00:00Z`), toFake: ['Date'] })
  }
  // The demo routes resolve relative paths against the page address.
  vi.stubGlobal('location', new URL('http://localhost/'))

  const { db, TODAY, bagMg, batchLeft } = await import('@/mocks/db')
  // Importing the handlers runs every seeding step, in the order the browser runs them.
  await import('@/mocks/handlers')

  const lotIds = new Set(db.lots.map((l) => l.id))
  const lotByNo = new Map(db.lots.map((l) => [l.lotNo, l.id]))
  const confirmed = db.orders.filter((o) => o.status === 'confirmed')

  const dataset = {
    version: 1,
    description: 'Seed Lots & QC demo dataset, written from the web app demo server (web/scripts/export-demo-dataset.ts).',
    anchorDate: TODAY,
    timezone: 'Asia/Dhaka',
    staff: db.staff.map((s) => ({ id: s.id, name: s.name, login: s.login, phone: s.phone, post: s.post, location: s.location, active: s.active })),
    roles: db.roles.map((r) => ({ id: r.id, name: r.name, permissions: r.permissions })),
    roleAssignments: db.assignments
      .filter((a) => a.kind === 'role')
      .map((a) => ({ id: a.id, staffId: a.staffId, roleId: a.refId, from: a.from, to: a.to })),
    areas: db.areas
      .filter((a) => a.level === 'division' || a.level === 'district')
      .map((a) => ({ id: a.id, level: a.level, name: a.name, nameBn: a.nameBn, parentId: a.parentId })),
    suppliers: db.suppliers.map((s) => ({ id: s.id, name: s.name })),
    crops: db.crops.map((c) => ({ id: c.id, name: c.name, nameBn: c.nameBn })),
    varieties: db.varieties.map((v) => ({ id: v.id, cropId: v.cropId, name: v.name, code: v.code, supplierId: v.supplierId })),
    sellingNames: db.sellingNames.map((n) => ({ id: n.id, cropId: n.cropId, name: n.name })),
    items: db.items.map((i) => ({ id: i.id, code: i.code, sellingNameId: i.sellingNameId, packSize: i.packSize, mrp: i.mrp, active: i.active })),
    locations: db.locations.map((l) => ({ id: l.id, code: l.code, name: l.name, kind: l.kind, active: l.active })),
    lots: db.lots.map((l) => ({ id: l.id, lotNo: l.lotNo, varietyId: l.varietyId, status: l.status, statusNote: l.statusNote })),
    arrivals: db.arrivals.map((a) => ({ id: a.id, lotId: a.lotId, receiptNo: a.receiptNo, date: a.date })),
    bags: db.bags.map((b) => ({ id: b.id, bagNo: b.bagNo, lotId: b.lotId, arrivalId: b.arrivalId, locationId: b.locationId, receivedMg: b.receivedMg, parentBagId: b.parentBagId })),
    bagMovements: db.bulkMoves.map((m) => ({ bagId: m.bagId, mg: m.mg, doc: m.doc, date: m.date })),
    batches: db.batches.map((b) => ({ id: b.id, number: b.number, itemId: b.itemId, lotId: b.lotId, packedOn: b.packedOn, made: b.made, costPerKg: b.costPerKg })),
    batchMovements: db.itemMoves.map((m) => ({ batchId: m.batchId, packets: m.packets, doc: m.doc, date: m.date })),
    qualityTests: db.tests.map((t) => ({ ...t })),
    customers: db.customers.map((c) => ({ id: c.id, code: c.code, name: c.name, phone: c.phone, category: c.category, districtId: c.districtId, status: c.status })),
    invoices: confirmed.map((o) => ({ id: o.id, number: o.number, date: o.date, customerId: o.customerId, officer: o.maker })),
    invoiceAllocations: confirmed.flatMap((o) =>
      o.lines.flatMap((line) => line.batches.map((b) => ({ invoiceId: o.id, lineId: line.id, itemId: line.itemId, batchId: b.batchId, packets: b.qty, viaAlias: b.viaAlias }))),
    ),
    lotChanges: db.changes
      .filter((c) => c.record.startsWith('Lot ') && lotByNo.has(c.record.slice(4)))
      .map((c) => ({ at: c.at, who: c.who, lotId: lotByNo.get(c.record.slice(4))!, field: c.field, before: c.before, after: c.after, why: c.why })),
  }

  // The file must describe a consistent ledger: every reference resolves and no balance is negative.
  expect(dataset.arrivals.every((a) => lotIds.has(a.lotId))).toBe(true)
  expect(db.bags.every((b) => bagMg(b.id) >= 0)).toBe(true)
  expect(db.batches.every((b) => batchLeft(b.id) >= 0)).toBe(true)

  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify(dataset, null, 1)}\n`, 'utf8')
  console.log(`Wrote ${OUT}: ${dataset.lots.length} lots, ${dataset.bags.length} bags, ${dataset.qualityTests.length} tests, ${dataset.invoices.length} invoices (anchor ${TODAY}).`)
})
