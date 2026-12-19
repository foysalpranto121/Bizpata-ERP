/** Dashboard figures, suggestions and "Ask the ERP", all read from the demo records (FR-INS-01, 02, 05, 06). */
import type { DashboardStatus, OperationsSummary, OrdersTrendPoint, SalesByChannel, SalesCounts, SalesOverview, SeasonKey, Suggestion, TopVariety } from '@/api/types'
import { addDays, daysBetween, formatDate, formatMoney, formatNumber } from '@/i18n/format'
import {
  area,
  byId,
  customerMoney,
  daysAgo,
  db,
  item,
  itemCrop,
  latestTest,
  lot,
  orderTotal,
  postJournal,
  realStock,
  sellingName,
  TODAY,
  variety,
  type LotRec,
} from '../db'
import { health } from '../settingsStore'
import { fail, route, type Lang } from '../util'
import { accountsFacts } from './accounts'
import { currentLot, shownFor, sowingWindows, windowOut } from './availability'
import { crmFacts } from './crm'
import { purchasingFacts } from './purchasing'

// ---------------------------------------------------------------- seasons

/** Rabi 16 Oct – 15 Mar, Kharif-1 16 Mar – 15 Jul, Kharif-2 16 Jul – 15 Oct. */
export function seasonOf(day: string): { key: SeasonKey; start: string; end: string } {
  const y = Number(day.slice(0, 4))
  const md = day.slice(5)
  if (md >= '10-16') return { key: 'rabi', start: `${y}-10-16`, end: `${y + 1}-03-15` }
  if (md <= '03-15') return { key: 'rabi', start: `${y - 1}-10-16`, end: `${y}-03-15` }
  if (md <= '07-15') return { key: 'kharif1', start: `${y}-03-16`, end: `${y}-07-15` }
  return { key: 'kharif2', start: `${y}-07-16`, end: `${y}-10-15` }
}

export const confirmedBetween = (from: string, to: string) => db.orders.filter((o) => o.status === 'confirmed' && o.date >= from && o.date <= to)
export const salesBetween = (from: string, to: string) => db.journal.reduce((s, j) => (j.account === '4100' && j.date >= from && j.date <= to ? s + j.credit - j.debit : s), 0)
export const pct = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 1000) / 10 : 0)

export function realKgAt(day: string) {
  const bulk = db.bulkMoves.reduce((s, m) => (m.date <= day ? s + m.mg : s), 0)
  const packets = db.itemMoves.reduce((s, m) => {
    if (m.date > day) return s
    const b = byId(db.batches, m.batchId)!
    return s + m.packets * item(b.itemId).packSize * 1000
  }, 0)
  return { bulk, packets }
}

// ---------------------------------------------------------------- history before the ERP

/** Monthly totals from the old books, so the ten-month trend has a past (posted once at seed). */
export function seedHistory() {
  const firstOrderMonth = daysAgo(75).slice(0, 7)
  const openingMonth = daysAgo(300).slice(0, 7)
  const real = confirmedBetween(`${firstOrderMonth}-01`, addDays(`${firstOrderMonth}-01`, 30)).reduce((s, o) => s + orderTotal(o), 0) || 250000000
  const shape: Record<string, number> = { '01': 0.6, '02': 0.5, '03': 0.42, '04': 0.3, '05': 0.24, '06': 0.21, '07': 0.32, '08': 0.56, '09': 0.82, '10': 1, '11': 1.1, '12': 1.05 }
  const anchor = real / shape[firstOrderMonth.slice(5)]
  const closed = db.closedThrough
  db.closedThrough = null
  try {
    for (let d = new Date(`${openingMonth}-01T00:00:00Z`); ; ) {
      d.setUTCMonth(d.getUTCMonth() + 1)
      const month = d.toISOString().slice(0, 7)
      if (month >= firstOrderMonth) break
      const sales = Math.round((anchor * shape[month.slice(5)]) / 10000) * 10000
      const cost = Math.round((sales * 0.58) / 10000) * 10000
      const day = `${month}-25`
      postJournal(day, 'Sales summary', `SUM-${month}`, [{ account: '1110', debit: sales, memo: 'Sales before the ERP: monthly total from the old books' }, { account: '4100', credit: sales }], 'Mahmuda Khatun')
      postJournal(day, 'Sales summary', `SUM-${month}`, [{ account: '5100', debit: cost, memo: 'Cost of those sales' }, { account: '1110', credit: cost }], 'Mahmuda Khatun')
    }
  } finally {
    db.closedThrough = closed
  }
}

// ---------------------------------------------------------------- dashboard panels

function status(day: string, notificationsFor: { approvals: number; overdue: number }): DashboardStatus {
  const s = seasonOf(day)
  const qc = db.lots.filter((l) => {
    if (l.status === 'stopped') return true
    const t = latestTest(l.id)
    return l.status === 'open' && !!t && (t.retestOn <= addDays(day, 7) || t.germinationPct < 80)
  }).length
  return { qcAlerts: qc, season: { key: s.key, daysLeft: Math.max(0, daysBetween(day, s.end)) }, notifications: notificationsFor.approvals + notificationsFor.overdue }
}

function salesOverview(day: string, seesReal: boolean): SalesOverview {
  const s = seasonOf(day)
  const today = salesBetween(day, day)
  const yesterday = salesBetween(addDays(day, -1), addDays(day, -1))
  const week = confirmedBetween(addDays(day, -6), day).length
  const weekBefore = confirmedBetween(addDays(day, -13), addDays(day, -7)).length
  const { bulk, packets } = realKgAt(day)
  const shownPackets = db.items.reduce((sum, it) => sum + shownFor(it.id, 'staff-9') * it.packSize * 1000, 0)
  const realPacketsNow = db.items.reduce((sum, it) => sum + realStock(it.id) * it.packSize * 1000, 0)
  const ratio = realPacketsNow ? packets / realPacketsNow : 1
  return {
    season: s.key,
    revenueToday: today,
    revenueChangePct: pct(today, yesterday),
    ordersSeason: confirmedBetween(s.start, day).length,
    ordersChangePct: pct(week, weekBefore),
    realStockKg: seesReal ? ((bulk + packets) / 1_000_000).toFixed(3) : null,
    shownStockKg: ((bulk + shownPackets * ratio) / 1_000_000).toFixed(3),
    retestDue: db.lots.filter((l) => l.status === 'open' && (latestTest(l.id)?.retestOn ?? '9999') <= addDays(day, 7)).length,
    stoppedLots: db.lots.filter((l) => l.status === 'stopped').length,
  }
}

function salesCounts(day: string): SalesCounts {
  const s = seasonOf(day)
  const prev = seasonOf(addDays(s.start, -1))
  const perDayNow = salesBetween(s.start, day) / Math.max(1, daysBetween(s.start, day) + 1)
  const perDayPrev = salesBetween(prev.start, prev.end) / Math.max(1, daysBetween(prev.start, prev.end) + 1)
  return {
    season: s.key,
    total: confirmedBetween(s.start, day).length,
    thisMonth: confirmedBetween(`${day.slice(0, 7)}-01`, day).length,
    today: confirmedBetween(day, day).length,
    vsLastSeasonPct: pct(perDayNow, perDayPrev),
  }
}

function ordersTrend(day: string): OrdersTrendPoint[] {
  const out: OrdersTrendPoint[] = []
  for (let i = 9; i >= 0; i--) {
    const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - i)
    const month = d.toISOString().slice(0, 7)
    let sales = 0
    let cost = 0
    for (const j of db.journal) {
      if (!j.date.startsWith(month) || j.date > day) continue
      if (j.account === '4100' || j.account === '4200') sales += j.credit - j.debit
      if (j.account === '5100' || j.account === '5110') cost += j.debit - j.credit
    }
    out.push({ month, orders: sales, profit: sales - cost })
  }
  return out
}

export function salesByChannel(day: string, range: 'today' | 'week'): SalesByChannel {
  const orders = confirmedBetween(range === 'week' ? addDays(day, -6) : day, day)
  const keys = ['dealers', 'web', 'field', 'callCentre'] as const
  const amounts = keys.map((key) => ({ key, amount: orders.filter((o) => o.channel === key).reduce((s, o) => s + orderTotal(o), 0) }))
  const total = amounts.reduce((s, c) => s + c.amount, 0)
  const settled = orders.reduce((s, o) => s + Math.min(orderTotal(o), o.advancePaid + db.payments.filter((p) => p.orderId === o.id).reduce((x, p) => x + p.amount, 0)), 0)
  return { total, settledPct: total ? Math.round((settled / total) * 1000) / 10 : 0, channels: amounts.map((c) => ({ ...c, pct: total ? Math.round((c.amount / total) * 1000) / 10 : 0 })) }
}

/** The lot a selling name sells from now: the first pack size with packets left, else the lot of its newest batch. */
function sellingLot(itemIds: string[]): LotRec | undefined {
  const lotNo = itemIds.map((id) => currentLot(id)).find((no) => no !== null)
  if (lotNo) return db.lots.find((x) => x.lotNo === lotNo)
  const newest = db.batches.filter((b) => itemIds.includes(b.itemId)).sort((a, b) => b.packedOn.localeCompare(a.packedOn))[0]
  return newest ? lot(newest.lotId) : undefined
}

function topVarieties(day: string): TopVariety[] {
  const kgBy = new Map<string, number>()
  for (const o of confirmedBetween(addDays(day, -29), day)) {
    for (const l of o.lines) {
      const sn = item(l.itemId).sellingNameId
      kgBy.set(sn, (kgBy.get(sn) ?? 0) + l.qty * item(l.itemId).packSize)
    }
  }
  return [...kgBy]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([snId, grams]) => {
      const items = db.items.filter((it) => it.sellingNameId === snId).sort((a, b) => a.packSize - b.packSize)
      const main = items[0]
      const l = sellingLot(items.map((it) => it.id))
      const test = l ? latestTest(l.id) : undefined
      const lotStatus = !l ? 'open' : l.status === 'stopped' ? 'stopped' : l.status === 'recalled' ? 'recalled' : test && test.retestOn <= addDays(day, 7) ? 'retestDue' : 'open'
      return { id: snId, sellingName: sellingName(snId).name, crop: itemCrop(main.id).name, kgSold: (grams / 1000).toFixed(3), lotStatus, germinationPct: test?.germinationPct ?? null, code: main.code.replace(/-\d+$/, '') }
    })
}

function operations(day: string): OperationsSummary {
  const ships = purchasingFacts.openShipments()
  return {
    importLcs: purchasingFacts.openLcValue(),
    importLeadDays: ships ? 96 : 0,
    packetsMade: db.batches.filter((b) => b.packedOn >= addDays(day, -29) && b.packedOn <= day && !db.restickerJobs.some((r) => r.number && db.itemMoves.some((m) => m.batchId === b.id && m.doc === r.number))).reduce((s, b) => s + b.made, 0),
    packetsRepacked: db.restickerJobs.filter((r) => r.date >= addDays(day, -29) && r.date <= day).reduce((s, r) => s + r.packets, 0),
    receivablesDue: Math.max(0, accountsFacts.balance('1200', day)),
  }
}

// ---------------------------------------------------------------- suggestions (FR-INS-02)

/** Days the seed on hand lasts per variety at the last 30 days' selling rate; fewest days first. */
export function seedCover() {
  const sold = new Map<string, number>()
  for (const o of confirmedBetween(daysAgo(29), TODAY)) for (const l of o.lines) {
    for (const b of l.batches) {
      const v = lot(byId(db.batches, b.batchId)!.lotId).varietyId
      sold.set(v, (sold.get(v) ?? 0) + b.qty * item(l.itemId).packSize)
    }
  }
  return db.varieties
    .map((v) => {
      const bulkG = db.bags.filter((b) => lot(b.lotId).varietyId === v.id && lot(b.lotId).status === 'open').reduce((s, b) => s + db.bulkMoves.reduce((x, m) => (m.bagId === b.id ? x + m.mg : x), 0), 0) / 1000
      const packetsG = db.batches.filter((b) => lot(b.lotId).varietyId === v.id).reduce((s, b) => s + db.itemMoves.reduce((x, m) => (m.batchId === b.id ? x + m.packets : x), 0) * item(b.itemId).packSize, 0)
      const perDay = (sold.get(v.id) ?? 0) / 30
      return { v, days: perDay ? Math.round((bulkG + packetsG) / perDay) : 999, perDay }
    })
    .filter((x) => x.perDay > 0)
    .sort((a, b) => a.days - b.days)
}

function suggestions(lang: Lang): Suggestion[] {
  const bn = lang === 'bn'
  const num = (n: number) => formatNumber(n, lang)
  const day = (d: string) => formatDate(d, lang)
  const out: Suggestion[] = []
  // Import now: seed on hand covers fewer days than the import lead time.
  const cover = seedCover().filter((x) => x.days < 130)
  for (const c of cover.slice(0, 2)) {
    const cropN = bn ? byId(db.crops, c.v.cropId)!.nameBn : byId(db.crops, c.v.cropId)!.name
    out.push({
      id: `imp-${c.v.id}`, kind: 'import_now',
      title: bn ? `${cropN} ${c.v.name}: এখনই আমদানির অর্ডার দিন` : `${cropN} ${c.v.name}: order the import now`,
      text: bn ? `হাতে থাকা বীজে প্রায় ${num(c.days)} দিন চলবে; আমদানিতে ৯০–১২০ দিন লাগে।` : `Seed on hand lasts about ${num(c.days)} days; an import takes 90–120 days.`,
      facts: [{ label: bn ? 'দিনে বিক্রি' : 'Sold per day', value: `${formatNumber(c.perDay / 1000, lang, { maximumFractionDigits: 2 })} ${bn ? 'কেজি' : 'kg'}` }, { label: bn ? 'চলবে' : 'Covers', value: bn ? `${num(c.days)} দিন` : `${num(c.days)} days` }],
      link: '/purchase/orders',
    })
  }
  // Push before the window ends: stock left when a sowing window closes soon.
  const closing = sowingWindows
    .map((w) => windowOut(w, lang))
    .filter((w) => w.orderable && daysBetween(TODAY, w.closesOn) <= 21)
  const byVariety = new Map<string, (typeof closing)[number][]>()
  for (const w of closing) byVariety.set(w.variety.id, [...(byVariety.get(w.variety.id) ?? []), w])
  for (const [varietyId, ws] of [...byVariety].slice(0, 2)) {
    const packets = db.batches.filter((b) => lot(b.lotId).varietyId === varietyId).reduce((s, b) => s + db.itemMoves.reduce((x, m) => (m.batchId === b.id ? x + m.packets : x), 0), 0)
    if (packets < 50) continue
    const first = ws.sort((a, b) => a.closesOn.localeCompare(b.closesOn))[0]
    out.push({
      id: `push-${varietyId}`, kind: 'push_before_end',
      title: bn ? `${first.crop.name} ${first.variety.name}: মৌসুম শেষের আগে বিক্রি বাড়ান` : `${first.crop.name} ${first.variety.name}: push before the window ends`,
      text: bn ? `${num(ws.length)}টি জেলায় অর্ডার ${day(first.closesOn)} তারিখে বন্ধ হবে; ${num(packets)} প্যাকেট বাকি।` : `Orders close in ${num(ws.length)} districts from ${day(first.closesOn)}; ${num(packets)} packets left.`,
      facts: [{ label: bn ? 'প্যাকেট' : 'Packets', value: num(packets) }, { label: bn ? 'বন্ধ' : 'Closes', value: day(first.closesOn) }],
      link: '/crm/lists',
    })
  }
  // Retests due.
  const due = db.lots.filter((l) => l.status === 'open' && (latestTest(l.id)?.retestOn ?? '9999') <= addDays(TODAY, 7))
  if (due.length) {
    out.push({
      id: 'retest', kind: 'retest_due',
      title: bn ? `${num(due.length)}টি লটের পুনঃপরীক্ষা বাকি` : `${num(due.length)} ${due.length === 1 ? 'lot needs' : 'lots need'} a retest`,
      text: due.map((l) => `${l.lotNo} ${variety(l.varietyId).name} (${day(latestTest(l.id)!.retestOn)})`).join(', '),
      facts: due.slice(0, 3).map((l) => ({ label: l.lotNo, value: `${num(latestTest(l.id)!.germinationPct)}%` })),
      link: '/lots/quality',
    })
  }
  // Remind about the running campaign.
  out.push({
    id: 'hype', kind: 'remind_hype',
    title: bn ? 'রবি শসা প্রচারণা মনে করিয়ে দিন' : 'Remind officers about the Rabi cucumber push',
    text: bn ? 'রাজশাহী বিভাগের ডিলারদের কাছে এই সপ্তাহে কম কল হয়েছে।' : 'Calls to Rajshahi division dealers dropped this week.',
    facts: [{ label: bn ? 'বাকি কল' : 'Calls left', value: num(crmFacts.overdueLeads()) }],
    link: '/crm/campaigns',
  })
  // Who to call: regular buyers who are due again.
  const dueBuyers = crmFacts.dueToReorder().slice(0, 4)
  if (dueBuyers.length) {
    out.push({
      id: 'call', kind: 'who_to_call',
      title: bn ? `${num(dueBuyers.length)} জন নিয়মিত ক্রেতাকে আজ ফোন করুন` : `Call ${num(dueBuyers.length)} regular ${dueBuyers.length === 1 ? 'buyer' : 'buyers'} today`,
      text: dueBuyers.map((b) => (bn ? `${b.name} (প্রতি ${num(b.every)} দিনে, ${num(b.lateBy)} দিন দেরি)` : `${b.name} (every ${num(b.every)} days, ${num(b.lateBy)} days late)`)).join(', '),
      facts: dueBuyers.slice(0, 2).map((b) => ({ label: b.name, value: bn ? `${num(b.lateBy)} দিন দেরি` : `${num(b.lateBy)} days late` })),
      link: '/crm/my-day',
    })
  }
  return out
}

// ---------------------------------------------------------------- Ask the ERP (FR-INS-05, 06)

function answer(topic: string, lang: Lang): string {
  const bn = lang === 'bn'
  const num = (n: number) => formatNumber(n, lang)
  const day = (d: string) => formatDate(d, lang)
  switch (topic) {
    case 'whoToCall': {
      const list = crmFacts.dueToReorder().slice(0, 3)
      if (!list.length) return bn ? 'আজ কাউকে বিশেষভাবে ফোন করার দরকার নেই।' : 'Nobody is due for a call today.'
      return (bn ? 'আজ ফোন করুন: ' : 'Call today: ') + list.map((b) => (bn ? `${b.name} (প্রতি ${num(b.every)} দিনে কেনেন, ${num(b.lateBy)} দিন দেরি)` : `${b.name} (buys every ${num(b.every)} days, ${num(b.lateBy)} days late)`)).join('; ') + '.'
    }
    case 'retest': {
      const due = db.lots.filter((l) => l.status === 'open' && (latestTest(l.id)?.retestOn ?? '9999') <= addDays(TODAY, 7))
      if (!due.length) return bn ? 'এই সপ্তাহে কোনো লটের পুনঃপরীক্ষা নেই।' : 'No lot needs a retest this week.'
      return due.map((l) => {
        const t = latestTest(l.id)!
        return bn ? `${l.lotNo} ${variety(l.varietyId).name}: অঙ্কুরোদগম ${num(t.germinationPct)}%, পুনঃপরীক্ষা ${day(t.retestOn)}` : `${l.lotNo} ${variety(l.varietyId).name}: germination ${num(t.germinationPct)}%, retest ${day(t.retestOn)}`
      }).join('; ') + '.'
    }
    case 'payments': {
      const top = db.customers.map((c) => ({ c, m: customerMoney(c.id) })).filter((x) => x.m.overdue > 0).sort((a, b) => b.m.overdue - a.m.overdue).slice(0, 3)
      if (!top.length) return bn ? 'কারও বকেয়া মেয়াদ পার হয়নি।' : 'No customer is overdue.'
      return (bn ? 'সবচেয়ে বেশি মেয়াদোত্তীর্ণ: ' : 'Most overdue: ') + top.map(({ c, m }) => `${c.name} (${area(c.districtId)?.[bn ? 'nameBn' : 'name']}) ${formatMoney(m.overdue, lang)}`).join('; ') + '.'
    }
    case 'sowing': {
      const soon = sowingWindows.map((w) => windowOut(w, lang)).filter((w) => w.orderable).sort((a, b) => a.closesOn.localeCompare(b.closesOn)).slice(0, 3)
      if (!soon.length) return bn ? 'এখন কোনো বপন মৌসুম খোলা নেই।' : 'No sowing window is open now.'
      return soon.map((w) => (bn ? `${w.crop.name} ${w.variety.name}, ${w.district.name}: অর্ডার ${day(w.closesOn)} পর্যন্ত` : `${w.crop.name} ${w.variety.name} in ${w.district.name}: orders until ${day(w.closesOn)}`)).join('; ') + '.'
    }
    default:
      return ''
  }
}

const TOPIC_WORDS: Array<[string, RegExp]> = [
  ['whoToCall', /call|phone|ফোন|কল/i],
  ['retest', /retest|germination|test|পরীক্ষা|অঙ্কুর/i],
  ['payments', /pay|due|owe|overdue|বকেয়া|পাওনা|টাকা/i],
  ['sowing', /sow|window|season|বপন|মৌসুম/i],
]

// ---------------------------------------------------------------- routes

const dayOf = (q: (n: string) => string) => (/^\d{4}-\d{2}-\d{2}$/.test(q('date')) ? (q('date') > TODAY ? TODAY : q('date')) : TODAY)
const open = { view: null }

export const insightsRoutes = [
  route('get', '/api/insights/dashboard/status', 'insights', ({ session, q }) => {
    const approvals = session.can('tasks.approve') ? db.approvals.filter((a) => a.status === 'pending' && a.requestedById !== session.staff.id).length : 0
    return status(dayOf(q), { approvals, overdue: 0 })
  }, open),
  route('get', '/api/insights/dashboard/sales-overview', 'insights', ({ q, session }) => salesOverview(dayOf(q), session.can('stock.view')), open),
  route('get', '/api/insights/dashboard/sales-counts', 'insights', ({ q }) => salesCounts(dayOf(q)), open),
  route('get', '/api/insights/dashboard/orders-trend', 'insights', ({ q }) => ordersTrend(dayOf(q)), open),
  route('get', '/api/insights/dashboard/sales-by-channel', 'insights', ({ q }) => salesByChannel(dayOf(q), q('range') === 'week' ? 'week' : 'today'), open),
  route('get', '/api/insights/dashboard/top-varieties', 'insights', ({ q }) => topVarieties(dayOf(q)), open),
  route('get', '/api/insights/dashboard/operations', 'insights', ({ q }) => operations(dayOf(q)), open),

  route('get', '/api/insights/suggestions', 'insights', ({ lang }) => suggestions(lang)),

  // Read-only answers from records the person may see; 503 AI_OFF when the AI computer is off.
  route('post', '/api/insights/ask', 'insights', async ({ body, lang }) => {
    const input = await body<{ topic?: string; text?: string }>()
    const text = (input.text ?? '').trim()
    const ai = health.find((h) => h.key === 'ai')
    if (/ai\s*off/i.test(text) || (ai && ai.status !== 'working')) fail(503, 'AI_OFF', 'The AI computer is not connected.')
    const topic = input.topic ?? TOPIC_WORDS.find(([, re]) => re.test(text))?.[0]
    if (topic) return { answer: answer(topic, lang) }
    return {
      answer: lang === 'bn'
        ? `“${text}” — এই প্রশ্নের উত্তর দিতে ফোন, পরীক্ষা, বকেয়া বা বপন নিয়ে জিজ্ঞাসা করুন। আসল সিস্টেমে অফিসের এআই কম্পিউটার আপনার দেখার অনুমতি থাকা রেকর্ড থেকে উত্তর দেবে।`
        : `For “${text}”, try asking about calls, retests, payments or sowing. On the real system the office AI computer answers from the records you may see.`,
    }
  }, open),
]

