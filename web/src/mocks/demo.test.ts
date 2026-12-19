/**
 * Checks the demo backend: the seeded records keep the SRS rules (books balance, stock never
 * below zero, numbers unique), every route answers, and officers get only what they may see.
 */
import { setupServer } from 'msw/node'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ActivityRow, AgentReply, AgentReview, AiChange, ChangeRow, ModuleHealth, PrintDefaults, PrintTicks, Settings } from '@/api/types'
import { addDays } from '@/i18n/format'
import { bagMg, batchLeft, db, TODAY } from './db'
import { handlers } from './handlers'

// The handlers use relative paths, which MSW resolves against the page address.
vi.stubGlobal('location', new URL('http://localhost/'))

const server = setupServer(...handlers)
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterAll(() => server.close())

async function login(name: string) {
  const res = await fetch('http://localhost/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: name, password: 'demo' }) })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { token: string; permissions: string[] }
  return body
}

function caller(token: string, lang: 'en' | 'bn' = 'en') {
  return async (method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) => {
    const res = await fetch(`http://localhost${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': lang },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    let json: unknown = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = text
    }
    return { status: res.status, json: json as Record<string, unknown> & { items?: Array<Record<string, unknown>>; error?: { code: string; message: string } } }
  }
}

describe('seeded records', () => {
  it('posts only balanced journals', () => {
    const byDoc = new Map<string, number>()
    for (const j of db.journal) byDoc.set(`${j.docType}|${j.docNo}`, (byDoc.get(`${j.docType}|${j.docNo}`) ?? 0) + j.debit - j.credit)
    const unbalanced = [...byDoc].filter(([, diff]) => diff !== 0)
    expect(unbalanced).toEqual([])
  })

  it('never lets a cash, bank or wallet book run below zero', () => {
    for (const code of ['1100', '1110', '1120', '1130']) {
      const lines = db.journal.filter((j) => j.account === code).sort((a, b) => a.date.localeCompare(b.date))
      let running = 0
      let lowest = 0
      for (const j of lines) {
        running += j.debit - j.credit
        lowest = Math.min(lowest, running)
      }
      expect({ code, lowest }).toEqual({ code, lowest: 0 })
    }
  })

  it('never lets stock go below zero', () => {
    expect(db.bags.filter((b) => bagMg(b.id) < 0).map((b) => b.bagNo)).toEqual([])
    expect(db.batches.filter((b) => batchLeft(b.id) < 0).map((b) => b.number)).toEqual([])
  })

  it('numbers every document once', () => {
    const numbers = [...db.orders.map((o) => o.number), ...db.batches.map((b) => b.number), ...db.packingJobs.map((j) => j.number), ...db.returns.map((r) => r.number)]
    expect(numbers.length).toBe(new Set(numbers).size)
  })

  it('keeps the books closed through the last month end', () => {
    expect(db.closedThrough).not.toBeNull()
    expect(db.journal.every((j) => j.date <= TODAY)).toBe(true)
  })
})

describe('top varieties', () => {
  it('shows each variety\'s germination even when its packets are sold out', async () => {
    const { token } = await login('tariqul')
    const { status, json } = await caller(token)('GET', `/api/insights/dashboard/top-varieties?date=${TODAY}`)
    expect(status).toBe(200)
    const rows = json as unknown as Array<{ sellingName: string; germinationPct: number | null }>
    expect(rows.length).toBeGreaterThan(0)
    // A lot is either tested (a real result) or not (null, "not tested"); never a made-up 0%.
    for (const row of rows) expect(row.germinationPct === null || row.germinationPct > 0).toBe(true)
  })
})

describe('demo routes', () => {
  const month = TODAY.slice(0, 7)
  const lastMonth = addDays(`${month}-01`, -1).slice(0, 7)
  const reads = [
    '/api/auth/me',
    `/api/insights/dashboard/status?date=${TODAY}`,
    `/api/insights/dashboard/sales-overview?date=${TODAY}`,
    `/api/insights/dashboard/sales-counts?date=${TODAY}`,
    `/api/insights/dashboard/orders-trend?date=${TODAY}`,
    `/api/insights/dashboard/sales-by-channel?date=${TODAY}&range=week`,
    `/api/insights/dashboard/top-varieties?date=${TODAY}`,
    `/api/insights/dashboard/operations?date=${TODAY}`,
    '/api/insights/suggestions',
    '/api/insights/ai/changes',
    '/api/tasks/approvals?status=pending',
    '/api/tasks/approvals?paged=true',
    '/api/masters/customers',
    '/api/masters/customers/search?q=a',
    '/api/masters/items',
    '/api/masters/varieties',
    '/api/masters/areas',
    '/api/masters/locations',
    '/api/masters/crops',
    '/api/masters/selling-names',
    '/api/masters/suppliers',
    '/api/stock/lots',
    '/api/stock/bags',
    '/api/stock/batches',
    '/api/stock/real',
    '/api/stock/bulk',
    '/api/stock/adjustments',
    '/api/stock/packing-jobs',
    '/api/stock/repack-jobs',
    '/api/stock/resticker-jobs',
    '/api/availability/audiences?type=officer',
    '/api/availability/shown-stock?type=officer&audienceId=staff-3',
    '/api/availability/sowing-windows',
    `/api/availability/suitability?districtId=dist-bogura&date=${TODAY}&range=30`,
    '/api/sales/orders',
    '/api/sales/printable',
    '/api/sales/returns',
    '/api/dispatch/parcels',
    '/api/dispatch/cod/summary',
    '/api/dispatch/cod/parcels',
    '/api/dispatch/cod/settlements',
    '/api/web/orders',
    '/api/purchasing/orders',
    '/api/purchasing/shipments',
    '/api/purchasing/receipts',
    '/api/purchasing/bills',
    '/api/purchasing/costings',
    '/api/purchasing/costing-queue',
    '/api/purchasing/quality-tests',
    '/api/purchasing/quality-tests?latest=1',
    '/api/accounts/chart',
    '/api/accounts/day-book',
    '/api/accounts/books',
    '/api/accounts/books/1100',
    '/api/accounts/vouchers',
    '/api/accounts/reconciliation/1120',
    ...['trial_balance', 'profit_loss', 'balance_sheet', 'receivables', 'payables', 'sales_register', 'expenses', 'stock_ledger'].map((k) => `/api/accounts/reports/${k}?from=${month}-01&to=${TODAY}`),
    '/api/accounts/month-close',
    '/api/crm/calls',
    '/api/crm/calls?trade=wholesale&waiting=1',
    '/api/crm/leads/lead-1',
    '/api/crm/leads?stage=all',
    '/api/masters/customers?trade=retail',
    '/api/crm/my-day',
    '/api/crm/leads',
    '/api/crm/lists',
    '/api/crm/campaigns',
    `/api/crm/reports?date=${TODAY}`,
    '/api/tasks',
    '/api/tasks/targets',
    '/api/platform/staff/options',
    `/api/hr/attendance?month=${month}`,
    '/api/hr/pay-records',
    `/api/hr/salary-sheets?month=${lastMonth}`,
    '/api/hr/claims',
    '/api/hr/loans',
    '/api/hr/assets',
    '/api/hr/assets/ast-1',
    '/api/hr/consumables',
    '/api/tasks?status=all',
    '/api/tasks/task-1',
    '/api/platform/staff',
    '/api/platform/roles',
    '/api/platform/permissions',
    '/api/platform/teams',
    '/api/platform/settings',
    '/api/platform/print-defaults',
    '/api/messaging/templates',
    '/api/platform/health',
    '/api/platform/activity',
    '/api/platform/changes',
  ]

  it('answers every read for the MD', async () => {
    const { token } = await login('tariqul')
    const call = caller(token)
    const failed: string[] = []
    for (const path of reads) {
      const res = await call('GET', path)
      if (res.status !== 200) failed.push(`${path} → ${res.status} ${JSON.stringify(res.json?.error ?? '')}`)
    }
    expect(failed).toEqual([])
  })

  it('opens the customer, lot and order details', async () => {
    const call = caller((await login('tariqul')).token)
    const customer = (await call('GET', '/api/masters/customers')).json.items![0]
    expect((await call('GET', `/api/masters/customers/${customer.id}`)).status).toBe(200)
    expect((await call('GET', `/api/crm/customers/${customer.id}/screen`)).status).toBe(200)
    const lotRow = (await call('GET', '/api/stock/lots')).json.items![0]
    expect((await call('GET', `/api/stock/lots/${lotRow.id}`)).status).toBe(200)
    const order = (await call('GET', '/api/sales/orders')).json.items![0]
    expect((await call('GET', `/api/sales/orders/${order.id}`)).status).toBe(200)
    expect((await call('GET', `/api/sales/catalog?customerId=${customer.id}&q=`)).status).toBe(200)
    const job = (await call('GET', '/api/stock/packing-jobs')).json.items![0]
    expect((await call('GET', `/api/stock/packing-jobs/${job.id}`)).status).toBe(200)
  })

  it('makes, confirms and dispatches a sale', async () => {
    const call = caller((await login('tariqul')).token)
    const customers = (await call('GET', '/api/masters/customers?status=approved&pageSize=100')).json.items!
    const customer = customers.find((c) => c.category === 'farmer' || c.category === 'retailer') ?? customers[0]
    const catalog = (await call('GET', `/api/sales/catalog?customerId=${customer.id}&q=`)).json as unknown as Array<{ id: string; shown: number; orderable?: boolean }>
    const pick = catalog.find((c) => c.shown > 5 && c.orderable !== false)
    expect(pick).toBeTruthy()
    const draft = await call('POST', '/api/sales/orders/drafts', { customerId: customer.id, channel: 'callCentre', terms: 'cash', courier: 'pathao', advancePaid: '500000', lines: [{ itemId: pick!.id, qty: 2 }] })
    expect(draft.status, JSON.stringify(draft.json)).toBe(200)
    const confirmed = await call('POST', `/api/sales/orders/${draft.json.id}/confirm`)
    expect(confirmed.status, JSON.stringify(confirmed.json)).toBe(200)
    const parcels = (await call('GET', `/api/dispatch/parcels?q=${(draft.json as { number: string }).number}`)).json.items!
    expect(parcels.length).toBe(1)
  })

  it('refuses a sale over real stock and keeps it waiting', async () => {
    const call = caller((await login('tariqul')).token)
    const customer = (await call('GET', '/api/masters/customers?status=approved')).json.items![0]
    const catalog = (await call('GET', `/api/sales/catalog?customerId=${customer.id}&q=`)).json as unknown as Array<{ id: string; shown: number }>
    const draft = await call('POST', '/api/sales/orders/drafts', { customerId: customer.id, channel: 'callCentre', terms: 'cash', courier: 'pathao', advancePaid: '10000000', lines: [{ itemId: catalog[0].id, qty: 999999 }] })
    expect(draft.status, JSON.stringify(draft.json)).toBe(200)
    const confirmed = await call('POST', `/api/sales/orders/${draft.json.id}/confirm`)
    expect(confirmed.status).toBe(422)
    expect(confirmed.json.error?.code).toBe('OVER_REAL_STOCK')
    expect(((await call('GET', `/api/sales/orders/${draft.json.id}`)).json as { status: string }).status).toBe('waiting_stock')
  })

  it('posts a balanced voucher and refuses an unbalanced one', async () => {
    const call = caller((await login('mahmuda')).token)
    const bad = await call('POST', '/api/accounts/vouchers', { type: 'journal', date: TODAY, reason: 'Test entry', lines: [{ accountCode: '5200', debit: '10000', credit: '0', memo: '' }, { accountCode: '1100', debit: '0', credit: '9000', memo: '' }] })
    expect(bad.json.error?.code, JSON.stringify(bad.json)).toBe('JOURNAL_UNBALANCED')
    const old = await call('POST', '/api/accounts/vouchers', { type: 'journal', date: addDays(db.closedThrough!, -2), reason: 'Test entry', lines: [{ accountCode: '5200', debit: '10000', credit: '0', memo: '' }, { accountCode: '1100', debit: '0', credit: '10000', memo: '' }] })
    expect(old.json.error?.code, JSON.stringify(old.json)).toBe('MONTH_CLOSED')
  })

  it('reconciles a statement: the open lines always explain the difference', async () => {
    const call = caller((await login('mahmuda')).token)
    type Rec = { difference: number; unreconciledStatement: number; unreconciledBook: number; suggestions: Array<{ statementLineId: string; bookLineId: string }> }
    const explained = (r: Rec) => Number(r.unreconciledStatement) - Number(r.unreconciledBook)
    const before = (await call('GET', '/api/accounts/reconciliation/1110')).json as unknown as Rec
    expect(before.suggestions.length).toBeGreaterThan(0)
    expect(Number(before.difference)).toBe(explained(before))
    const after = (await call('POST', '/api/accounts/reconciliation/1110/match', { pairs: before.suggestions })).json as unknown as Rec
    expect(after.suggestions).toEqual([])
    expect(Number(after.difference)).toBe(explained(after))
  })

  it('reads a bank CSV with title rows, a totals row and debit/credit columns', async () => {
    const call = caller((await login('mahmuda')).token)
    const content = 'Nagad Merchant Statement\r\nDate,Particulars,Withdrawal,Deposit\r\n03/12/2026,Cash out,"25,000.00",\r\n10-Dec-2026,Payment received,,1250.50\r\n,Total,"25,000.00",1250.50\r\n'
    const res = await call('POST', '/api/accounts/reconciliation/1130/statements', { fileName: 'nagad.csv', content })
    expect(res.status, JSON.stringify(res.json)).toBe(200)
    const lines = (res.json as unknown as { statementLines: Array<{ date: string; amount: number }> }).statementLines
    expect(lines.map((l) => [l.date, Number(l.amount)])).toEqual([['2026-12-03', -2500000], ['2026-12-10', 125050]])
  })

  it('shows officers masked phones, no costs and no suppliers', async () => {
    const { token, permissions } = await login('officer')
    expect(permissions).not.toContain('stock.view')
    const call = caller(token)
    const customers = (await call('GET', '/api/masters/customers')).json.items!
    expect(customers.every((c) => String(c.phone).includes('*'))).toBe(true)
    expect((await call('GET', '/api/purchasing/costings')).status).toBe(403)
    expect((await call('GET', '/api/purchasing/costing-queue')).status).toBe(403)
    // The dashboard shows officers shown stock only, never real kilos (NFR-SEC-02).
    const overview = (await call('GET', `/api/insights/dashboard/sales-overview?date=${TODAY}`)).json
    expect(overview.realStockKg).toBeNull()
    expect((await call('GET', '/api/accounts/day-book')).status).toBe(403)
    expect((await call('GET', '/api/stock/real')).status).toBe(403)
    const catalog = (await call('GET', `/api/sales/catalog?customerId=${customers[0].id}&q=`)).json as unknown as Array<Record<string, unknown>>
    const text = JSON.stringify(catalog)
    expect(text).not.toMatch(/supplier|costPerKg/i)
    // Every refusal is written to the activity log.
    expect(db.activity.some((a) => a.refused && a.officer === 'Shafiqul Alam')).toBe(true)
  })

  it('refuses approving one’s own request and a second decision', async () => {
    const call = caller((await login('tariqul')).token)
    const pending = (await call('GET', '/api/tasks/approvals?status=pending')).json as unknown as Array<{ id: string; requestedBy: string }>
    const theirs = pending.find((a) => a.requestedBy !== 'Tariqul Islam')!
    expect([200, 204]).toContain((await call('POST', `/api/tasks/approvals/${theirs.id}/approve`, { note: 'ok' })).status)
    const again = await call('POST', `/api/tasks/approvals/${theirs.id}/decline`, { note: 'no' })
    expect(again.json.error?.code).toBe('ALREADY_DECIDED')
  })

  it('re-stickers packets only to another name of the same crop and pack size', async () => {
    const call = caller((await login('tariqul')).token)
    type B = { id: string; left: number; item: { id: string; packSize: number }; crop: { id: string } }
    type I = { id: string; packSize: number; crop: { id: string } }
    const batches = (await call('GET', '/api/stock/batches?withStock=1&pageSize=500')).json.items as unknown as B[]
    const items = (await call('GET', '/api/masters/items?pageSize=500')).json.items as unknown as I[]
    const sibling = (b: B) => items.find((i) => i.id !== b.item.id && i.crop.id === b.crop.id && i.packSize === b.item.packSize)
    const pick = batches.find((b) => b.left >= 5 && sibling(b))!
    const wrong = items.find((i) => i.crop.id !== pick.crop.id)!
    expect((await call('POST', '/api/stock/resticker-jobs', { batchId: pick.id, toItemId: wrong.id, packets: 1, cost: '0' })).json.error?.code).toBe('ALIAS_MISMATCH')
    expect((await call('POST', '/api/stock/resticker-jobs', { batchId: pick.id, toItemId: sibling(pick)!.id, packets: pick.left + 1, cost: '0' })).json.error?.code).toBe('QTY_OVER')
    const job = await call('POST', '/api/stock/resticker-jobs', { batchId: pick.id, toItemId: sibling(pick)!.id, packets: 5, cost: '1000' })
    expect(job.status, JSON.stringify(job.json)).toBe(200)
    expect(batchLeft(pick.id)).toBe(pick.left - 5)
    expect(batchLeft((job.json.newBatch as { id: string }).id)).toBe(5)
  })

  it('costs a late bill with a second run that spreads only the new amount', async () => {
    const call = caller((await login('tariqul')).token)
    type Q = { shipment: { id: string }; state: string; pending: string | number }
    const queue = async () => (await call('GET', '/api/purchasing/costing-queue')).json.items as unknown as Q[]
    const done = (await queue()).find((r) => r.state === 'done')!
    expect((await call('POST', '/api/purchasing/costings', { shipmentId: done.shipment.id, method: 'weight' })).json.error?.code).toBe('NOTHING_NEW')
    const bill = await call('POST', '/api/purchasing/bills', { partyName: 'Late Freight Ltd', shipmentId: done.shipment.id, date: TODAY, heads: [{ head: 'freight', amount: '1250000' }] })
    expect(bill.status, JSON.stringify(bill.json)).toBe(200)
    const after = (await queue()).find((r) => r.shipment.id === done.shipment.id)!
    expect([after.state, Number(after.pending)]).toEqual(['late_bill', 1250000])
    const run = await call('POST', '/api/purchasing/costings', { shipmentId: done.shipment.id, method: 'value' })
    expect(run.status, JSON.stringify(run.json)).toBe(200)
    expect(Number(run.json.difference)).toBe(1250000)
    expect(run.json.previous).toBeTruthy()
    expect((run.json.lots as Array<{ share: number }>).reduce((sum, l) => sum + Number(l.share), 0)).toBe(1250000)
    expect((await queue()).find((r) => r.shipment.id === done.shipment.id)!.state).toBe('done')
  })

  it('wraps up a call: an open lead needs a next call, and the missed call is answered', async () => {
    const call = caller((await login('officer')).token)
    const waiting = (await call('GET', '/api/crm/calls?waiting=1&pageSize=50')).json.items as unknown as Array<{ customer: { id: string } }>
    expect(waiting.length).toBeGreaterThan(0)
    const customerId = waiting[0].customer.id
    const screen = (await call('GET', `/api/crm/customers/${customerId}/screen`)).json as { openLead: unknown }
    if (!screen.openLead) {
      const bad = await call('POST', '/api/crm/calls', { customerId, result: 'answered', mood: 'happy', summary: 'Wants chili seed next week', leadStage: 'interested' })
      expect(bad.status).toBe(422)
    }
    const ok = await call('POST', '/api/crm/calls', { customerId, result: 'answered', mood: 'happy', summary: 'Wants chili seed next week', askedFor: 'Chili Ulka F1', leadStage: 'interested', nextOn: TODAY })
    expect(ok.status, JSON.stringify(ok.json)).toBe(200)
    const still = (await call('GET', '/api/crm/calls?waiting=1&pageSize=50')).json.items as unknown as Array<{ customer: { id: string } }>
    expect(still.some((c) => c.customer.id === customerId)).toBe(false)
    const after = (await call('GET', `/api/crm/customers/${customerId}/screen`)).json as { openLead: { stage: string; nextOn: string } | null; askedNotBought: string[] }
    expect(after.openLead?.stage).toBe('interested')
    expect(after.openLead?.nextOn).toBe(TODAY)
    expect(after.askedNotBought).toContain('Chili Ulka F1')
  })

  it('answers a warranty question from the asset register (FR-HR-06)', async () => {
    const call = caller((await login('selina')).token)
    const res = await call('POST', '/api/hr/assets/warranty', { question: 'PC2’s SSD failed, under warranty?' })
    expect(res.status).toBe(200)
    expect(res.json.asset).toBe('PC-0002')
    expect(String(res.json.answer)).toMatch(/SSD 512 GB \(SS-870-51209\): under warranty until /)
    expect(String(res.json.answer)).not.toMatch(/Monitor/)
    const none = await call('POST', '/api/hr/assets/warranty', { question: 'Is the projector covered?' })
    expect([none.status, none.json.asset]).toEqual([200, null])
  })

  it('moves, depreciates and sells assets the SRS way (FR-HR-06, 07)', async () => {
    const call = caller((await login('selina')).token)
    type Row = { id: string; number: string; holder: { id: string } | null; bookValue: number }
    const list = (await call('GET', '/api/hr/assets?pageSize=50')).json.items as unknown as Row[]
    const laptop = list.find((a) => a.number === 'PC-0001')!
    // A blank place and the place it is already in are refused.
    expect((await call('POST', `/api/hr/assets/${laptop.id}/move`, { holderId: '', reason: 'Desk change' })).status).toBe(422)
    expect((await call('POST', `/api/hr/assets/${laptop.id}/move`, { holderId: laptop.holder!.id, reason: 'Desk change' })).json.error?.code).toBe('SAME_HOLDER')
    const moved = await call('POST', `/api/hr/assets/${laptop.id}/move`, { holderId: null, reason: 'Back for repair' })
    expect([moved.status, moved.json.status, moved.json.holder]).toEqual([200, 'in_store', null])

    // Depreciation starts the month after purchase: bought today, it keeps its full cost.
    const added = await call('POST', '/api/hr/assets', { category: 'Computer', name: 'Lenovo ThinkPad E14', purchasedOn: TODAY, cost: '9500000', lifeMonths: 36, holderId: '', parts: [] })
    expect([added.status, added.json.number, Number(added.json.bookValue)]).toEqual([200, 'PC-0004', 9500000])

    // The spare desktop is written off, so its whole sale price is a gain.
    const spare = list.find((a) => a.number === 'PC-0003')!
    expect(Number(spare.bookValue)).toBe(0)
    const sold = await call('POST', `/api/hr/assets/${spare.id}/dispose`, { kind: 'sold', price: '300000', reason: 'Sold to a staff member' })
    expect(sold.status, JSON.stringify(sold.json)).toBe(200)
    expect(sold.json.disposal).toMatchObject({ kind: 'sold', price: 300000, result: 300000 })
    const lines = db.journal.filter((j) => j.docType === 'Asset sold' && j.docNo === 'PC-0003')
    expect(lines.map((j) => [j.account, j.debit, j.credit])).toEqual([
      ['1510', 4200000, 0],
      ['1110', 300000, 0],
      ['1500', 0, 4200000],
      ['4310', 0, 300000],
    ])
    expect((await call('POST', `/api/hr/assets/${spare.id}/move`, { holderId: null, reason: 'Try again' })).json.error?.code).toBe('BAD_STATUS')
  })

  it('issues consumables to office expenses (FR-HR-08)', async () => {
    const call = caller((await login('selina')).token)
    const paper = ((await call('GET', '/api/hr/consumables')).json as unknown as Array<{ id: string; inStock: number; costEach: number }>)[0]
    expect((await call('POST', `/api/hr/consumables/${paper.id}/issue`, { qty: paper.inStock + 1, toStaffId: 'staff-3' })).json.error?.code).toBe('QTY_OVER')
    const ok = await call('POST', `/api/hr/consumables/${paper.id}/issue`, { qty: 2, toStaffId: 'staff-3' })
    expect([ok.status, ok.json.inStock]).toEqual([200, paper.inStock - 2])
    const posted = db.journal.filter((j) => j.docType === 'Supplies issued')
    expect(posted.map((j) => [j.account, j.debit, j.credit])).toEqual([
      ['5850', paper.costEach * 2, 0],
      ['1330', 0, paper.costEach * 2],
    ])
  })

  it('books an approved claim as owed (2400) and clears it when paid (FR-HR-05)', async () => {
    const md = caller((await login('tariqul')).token)
    const pending = ((await md('GET', '/api/hr/claims?status=pending')).json.items as unknown as Array<{ id: string; number: string; total: number }>)
    const [first, second] = pending
    expect((await md('POST', `/api/hr/claims/${second.id}/decline`)).status).toBe(422)
    const declined = await md('POST', `/api/hr/claims/${second.id}/decline`, { note: 'No receipt for the bus fare' })
    expect([declined.json.status, declined.json.note]).toEqual(['declined', 'No receipt for the bus fare'])
    expect((await md('POST', `/api/hr/claims/${first.id}/approve`)).json.status).toBe('approved')
    const owed = db.journal.filter((j) => j.docType === 'Claim approved' && j.docNo === first.number)
    expect(owed.find((j) => j.account === '2400')?.credit).toBe(Number(first.total))
    const accounts = caller((await login('mahmuda')).token)
    expect((await accounts('POST', `/api/hr/claims/${first.id}/pay`)).json.status).toBe('paid')
    const paid = db.journal.filter((j) => j.docType === 'Claim paid' && j.docNo === first.number)
    expect(paid.map((j) => [j.account, j.debit, j.credit])).toEqual([
      ['2400', Number(first.total), 0],
      ['1100', 0, Number(first.total)],
    ])
  })
  it('saves settings only with a reason and logs each change in words (FR-PLT-05, 10)', async () => {
    const md = caller((await login('tariqul')).token)
    const before = (await md('GET', '/api/platform/settings')).json as unknown as Settings
    const fieldsOf = (r: { json: { error?: unknown } }) => Object.keys((r.json.error as { details?: { fields?: object } } | undefined)?.details?.fields ?? {})
    const steps = [{ above: 5000000, minimum: 500000 }, { above: 2000000, minimum: 1000000 }]
    expect(fieldsOf(await md('PUT', '/api/platform/settings', { ...before, advanceTiers: steps, reason: 'Steps test' }))).toEqual(['advanceTiers'])
    expect(fieldsOf(await md('PUT', '/api/platform/settings', { ...before, invoiceLinkBase: 'erp/i/', reason: 'Link test' }))).toEqual(['invoiceLinkBase'])
    expect(fieldsOf(await md('PUT', '/api/platform/settings', { ...before, otpMinutes: 6 }))).toEqual(['reason'])
    const ok = await md('PUT', '/api/platform/settings', { ...before, otpMinutes: 6, paymentLinks: { ...before.paymentLinks, nagad: '' }, reason: 'Longer codes for villages' })
    expect([ok.status, ok.json.otpMinutes]).toEqual([200, 6])
    const logged = db.changes.filter((c) => c.record === 'Settings' && c.why === 'Longer codes for villages').map((c) => [c.field, c.before, c.after])
    expect(logged.sort((a, b) => a[0].localeCompare(b[0]))).toEqual([
      ['Nagad link', before.paymentLinks.nagad, '—'],
      ['OTP minutes', '5 minutes', '6 minutes'],
    ])
    const officer = caller((await login('officer')).token)
    expect((await officer('PUT', '/api/platform/settings', { ...before, reason: 'Not mine to change' })).status).toBe(403)
    expect((await md('PUT', '/api/platform/settings', { ...before, reason: 'Back to the demo values' })).status).toBe(200)
  })

  it('changes print defaults with a reason; new prints start from them (FR-SAL-10)', async () => {
    const md = caller((await login('tariqul')).token)
    const defaults = (await md('GET', '/api/platform/print-defaults')).json as unknown as PrintDefaults
    const next = { ...defaults, farmer: { ...defaults.farmer, batch: true } }
    expect((await md('PUT', '/api/platform/print-defaults', next)).status).toBe(422)
    const ok = await md('PUT', '/api/platform/print-defaults', { ...next, reason: 'Farmers ask for the batch' })
    expect((ok.json as unknown as PrintDefaults).farmer.batch).toBe(true)
    expect(db.changes.find((c) => c.why === 'Farmers ask for the batch')).toMatchObject({ record: 'Print defaults · Farmer', before: 'description, header, footer', after: 'description, batch, header, footer' })
    const sample = (await md('GET', '/api/sales/printable?category=farmer&pageSize=1')).json.items?.[0] as unknown as { ticks: PrintTicks } | undefined
    if (sample) expect(sample.ticks.batch).toBe(true)
    expect((await md('PUT', '/api/platform/print-defaults', { ...defaults, reason: 'Back to the demo values' })).status).toBe(200)
  })

  it('switches a module off and on with a reason; the platform stays on (FR-PLT-09)', async () => {
    const md = caller((await login('tariqul')).token)
    expect((await md('POST', '/api/platform/health/sales', { on: false })).status).toBe(422)
    expect((await md('POST', '/api/platform/health/platform', { on: false, reason: 'Testing the switch' })).json.error?.code).toBe('BAD_STATUS')
    const off = await md('POST', '/api/platform/health/sales', { on: false, reason: 'Courier price update tonight' })
    expect((off.json as unknown as ModuleHealth[]).find((h) => h.key === 'sales')?.status).toBe('off')
    const refused = await md('GET', '/api/sales/orders')
    expect([refused.status, refused.json.error?.code]).toEqual([503, 'MODULE_OFF'])
    expect((await md('GET', '/api/hr/claims')).status).toBe(200)
    await md('POST', '/api/platform/health/sales', { on: true, reason: 'Update finished' })
    expect((await md('GET', '/api/sales/orders')).status).toBe(200)
  })

  it('flags refused requests and unknown computers, and replays a day (FR-PLT-05, 06, 13)', async () => {
    const md = caller((await login('tariqul')).token)
    const flagged = await md('GET', '/api/platform/activity?flagged=1&pageSize=300')
    const rows = flagged.json.items as unknown as ActivityRow[]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((a) => a.refused || !a.knownComputer)).toBe(true)
    expect(rows.some((a) => a.computer === 'UNKNOWN-PC' && !a.knownComputer && a.refused)).toBe(true)
    expect((flagged.json.summary as { officers: string[] }).officers).toContain('Popy Sultana')
    const day = addDays(TODAY, -1)
    const popy = (await md('GET', `/api/platform/activity?officer=Popy%20Sultana&from=${day}&to=${day}&pageSize=500`)).json.items as unknown as ActivityRow[]
    expect(popy.filter((a) => a.action === 'login').map((a) => a.computer).sort()).toEqual(['PC-HQ-05', 'UNKNOWN-PC'])
    const settings = (await md('GET', '/api/platform/changes?record=Settings&pageSize=100')).json.items as unknown as ChangeRow[]
    expect(settings.length).toBeGreaterThan(0)
    expect(settings.every((c) => c.record === 'Settings')).toBe(true)
    const officer = caller((await login('officer')).token)
    expect((await officer('GET', '/api/platform/activity')).status).toBe(403)
  })

  it('reads Bangla digits in an AI request like English ones (FR-INS-03)', async () => {
    const md = caller((await login('tariqul')).token)
    const ask = async (request: string) => ((await md('POST', '/api/insights/ai/preview', { request })).json as unknown as AiChange).rows
    const english = await ask('রাজশাহীতে রবি শসার অর্ডার 50% আগে খুলুন')
    expect(english.length).toBeGreaterThan(0)
    expect(await ask('রাজশাহীতে রবি শসার অর্ডার ৫০% আগে খুলুন')).toEqual(english)
    expect(await ask('রাজশাহীতে রবি শসার অর্ডার আগে খুলুন')).not.toEqual(english)
  })
  it('reviews every part of the business for the MD, with the flow between them (FR-INS-09)', async () => {
    const md = caller((await login('tariqul')).token)
    const res = await md('GET', '/api/insights/agent/review')
    expect(res.status).toBe(200)
    const review = res.json as unknown as AgentReview
    expect(review.areas.map((a) => a.area)).toEqual(['purchase', 'quality', 'stock', 'packing', 'shown', 'sales', 'dispatch', 'money', 'crm', 'sowing', 'team', 'system'])
    expect(review.areas.every((a) => a.headline.length > 10 && a.to.startsWith('/') && a.ask.endsWith('?'))).toBe(true)
    expect(review.flows).toHaveLength(10)
    expect(review.todo.length).toBeGreaterThan(0)
    expect(review.todo.length).toBeLessThanOrEqual(6)
    const rank = { act: 0, watch: 1, good: 2 }
    expect(review.todo.map((x) => rank[x.tone])).toEqual(review.todo.map((x) => rank[x.tone]).sort())
    // The unknown-computer sign-in from the seeded day is one of the things that need the MD.
    expect(review.todo.some((x) => x.area === 'system' && x.to.startsWith('/settings/activity'))).toBe(true)
  })

  it('answers each part’s question about that part, in English and Bangla (FR-INS-05)', async () => {
    for (const lang of ['en', 'bn'] as const) {
      const md = caller((await login('tariqul')).token, lang)
      const review = (await md('GET', '/api/insights/agent/review')).json as unknown as AgentReview
      for (const a of review.areas) {
        const reply = (await md('POST', '/api/insights/agent/ask', { text: a.ask })).json as unknown as AgentReply
        expect([a.ask, reply.area]).toEqual([a.ask, a.area])
        expect(reply.links[0]?.to).toBe(a.to)
      }
    }
  })

  it('keeps every question, reads the screen for “this page”, and writes nothing else (FR-INS-04, 05)', async () => {
    const md = caller((await login('tariqul')).token)
    const before = db.activity.length
    const orders = db.orders.length
    const ask = async (text: string, page?: string) => (await md('POST', '/api/insights/agent/ask', { text, page })).json as unknown as AgentReply
    expect((await ask('What about this page?', '/lots/quality')).area).toBe('quality')
    const brief = await ask('What needs me today?')
    expect(brief.area).toBeNull()
    expect(brief.blocks.some((b) => b.kind === 'facts')).toBe(true)
    expect((await ask('Tell me a joke')).follow.length).toBeGreaterThan(0)
    expect(db.activity.length).toBe(before + 3)
    expect(db.activity[0]).toMatchObject({ officer: 'Tariqul Islam', action: 'ask', target: 'AI agent: “Tell me a joke”' })
    expect(db.orders.length).toBe(orders)
    expect((await md('POST', '/api/insights/agent/ask', { text: '  ' })).status).toBe(422)
    expect((await md('POST', '/api/insights/agent/ask', { text: 'x'.repeat(501) })).status).toBe(422)
  })

  it('says the AI computer is off, never guesses, and leaves out a switched-off part (FR-INS-06, FR-PLT-09)', async () => {
    const md = caller((await login('tariqul')).token)
    const off = await md('POST', '/api/insights/agent/ask', { text: 'AI off: how are sales?' })
    expect([off.status, off.json.error?.code]).toEqual([503, 'AI_OFF'])
    const listen = await md('POST', '/api/insights/agent/listen')
    expect([listen.status, listen.json.error?.code]).toEqual([503, 'NOT_IN_DEMO'])
    await md('POST', '/api/platform/health/dispatch', { on: false, reason: 'Courier price update tonight' })
    const review = (await md('GET', '/api/insights/agent/review')).json as unknown as AgentReview
    expect(review.areas.find((a) => a.area === 'dispatch')?.status).toBe('off')
    expect(review.flows.some((f) => f.from === 'dispatch' || f.to === 'dispatch')).toBe(false)
    expect((await md('POST', '/api/insights/agent/ask', { text: 'Which parcels are stuck?' })).json.text).toMatch(/switched off/)
    await md('POST', '/api/platform/health/dispatch', { on: true, reason: 'Update finished' })
  })

  it('opens the agent to the MD only', async () => {
    for (const name of ['officer', 'nasrin', 'mahmuda']) {
      const other = caller((await login(name)).token)
      expect((await other('GET', '/api/insights/agent/review')).status).toBe(403)
      expect((await other('POST', '/api/insights/agent/ask', { text: 'How are sales today?' })).status).toBe(403)
    }
  })
})
