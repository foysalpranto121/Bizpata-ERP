/** Chart, day book, cash and bank books, vouchers, bank reconciliation, reports, month close (FR-ACC, FR-ONE-07). */
import type { Account, BankReconciliation, BookLine, CashBook, DayBookEntry, JournalLine, MonthCloseState, Report, ReportColumn, ReportKey, StatementLine, Voucher } from '@/api/types'
import { addDays, daysBetween, toAsciiDigits } from '@/i18n/format'
import {
  area,
  byId,
  customerMoney,
  daysAgo,
  db,
  docNo,
  isoAt,
  item,
  itemName,
  logActivity,
  logChange,
  newId,
  nowIso,
  orderReturned,
  orderTotal,
  postJournal,
  TODAY,
  type JournalRec,
  type PostLine,
} from '../db'
import { seeded } from '../rng'
import { check, fail, list, requirePermission, route, supplierFor, takaText, type Lang, type MockSession } from '../util'

const r = seeded(777)

// ---------------------------------------------------------------- chart of accounts (FR-ACC-01)

const CHART: Account[] = [
  ['1100', 'Cash in hand', 'হাতে নগদ', 'asset', 'cash'],
  ['1110', 'City Bank', 'সিটি ব্যাংক', 'asset', 'bank'],
  ['1120', 'bKash merchant', 'বিকাশ মার্চেন্ট', 'asset', 'bkash'],
  ['1130', 'Nagad merchant', 'নগদ মার্চেন্ট', 'asset', 'nagad'],
  ['1200', 'Customers owe us', 'গ্রাহকের কাছে পাওনা', 'asset', null],
  ['1210', 'COD with couriers', 'কুরিয়ারের কাছে সিওডি', 'asset', null],
  ['1220', 'Staff loans and advances', 'কর্মীদের ঋণ ও অগ্রিম', 'asset', null],
  ['1230', 'Cash with field officers', 'মাঠ কর্মকর্তার কাছে নগদ', 'asset', null],
  ['1310', 'Bulk seed', 'বাল্ক বীজ', 'asset', null],
  ['1320', 'Packets for sale', 'বিক্রয়যোগ্য প্যাকেট', 'asset', null],
  ['1330', 'Office supplies', 'অফিস সামগ্রী', 'asset', null],
  ['1500', 'Office and store assets', 'অফিস ও স্টোরের সম্পদ', 'asset', null],
  ['1510', 'Depreciation so far', 'এ পর্যন্ত অবচয়', 'asset', null],
  ['2100', 'Suppliers we owe', 'সরবরাহকারীর পাওনা', 'liability', null],
  ['2150', 'Goods in, bills to come', 'পণ্য এসেছে, বিল আসেনি', 'liability', null],
  ['2300', 'Dealer commission held', 'ডিলার কমিশন জমা', 'liability', null],
  ['2400', 'Salaries and claims to pay', 'পরিশোধযোগ্য বেতন ও দাবি', 'liability', null],
  ['3100', 'Owner’s capital', 'মালিকের মূলধন', 'equity', null],
  ['4100', 'Seed sales', 'বীজ বিক্রয়', 'income', null],
  ['4200', 'Sales returns', 'বিক্রয় ফেরত', 'income', null],
  ['4300', 'Discounts given', 'প্রদত্ত ছাড়', 'income', null],
  ['4310', 'Gain on asset sale', 'সম্পদ বিক্রয়ে লাভ', 'income', null],
  ['4400', 'Stock count gain', 'মজুদ গণনায় বাড়তি', 'income', null],
  ['5100', 'Cost of packets sold', 'বিক্রিত প্যাকেটের খরচ', 'expense', null],
  ['5110', 'Landed cost differences', 'আমদানি খরচের পার্থক্য', 'expense', null],
  ['5200', 'Packing wastage', 'প্যাকিং অপচয়', 'expense', null],
  ['5210', 'Re-sticker cost', 'রি-স্টিকার খরচ', 'expense', null],
  ['5250', 'Stock count loss', 'মজুদ গণনায় ঘাটতি', 'expense', null],
  ['5270', 'Rework loss', 'রিওয়ার্ক ক্ষতি', 'expense', null],
  ['5300', 'Courier fees', 'কুরিয়ার ফি', 'expense', null],
  ['5400', 'Salaries', 'বেতন', 'expense', null],
  ['5600', 'Travel and field costs', 'ভ্রমণ ও মাঠ খরচ', 'expense', null],
  ['5700', 'Dealer commission', 'ডিলার কমিশন', 'expense', null],
  ['5800', 'Rent, power and internet', 'ভাড়া, বিদ্যুৎ ও ইন্টারনেট', 'expense', null],
  ['5850', 'Office expenses', 'অফিস খরচ', 'expense', null],
  ['5880', 'Depreciation and asset losses', 'অবচয় ও সম্পদের ক্ষতি', 'expense', null],
  ['5900', 'Bank charges and other costs', 'ব্যাংক চার্জ ও অন্যান্য খরচ', 'expense', null],
].map(([code, name, nameBn, kind, book]) => ({ code, name, nameBn, kind, book }) as Account)

const accountOf = (code: string) => CHART.find((a) => a.code === code)
const accountName = (code: string, lang: Lang) => {
  const a = accountOf(code)
  return a ? (lang === 'bn' ? a.nameBn : a.name) : code
}
const localAccount = (a: Account, lang: Lang): Account => ({ ...a, name: lang === 'bn' ? a.nameBn : a.name })
const BOOKS = CHART.filter((a) => a.book)
const isBook = (code: string) => BOOKS.some((a) => a.code === code)

/** Sum of debits minus credits for an account up to a day (assets and expenses are debit-side). */
function balance(code: string, through: string = TODAY, from?: string) {
  let sum = 0
  for (const j of db.journal) if (j.account === code && j.date <= through && (!from || j.date >= from)) sum += j.debit - j.credit
  return sum
}

const poisha = (text: unknown) => {
  const value = toAsciiDigits(String(text ?? '')).trim()
  return /^\d+$/.test(value) ? Number(value) : NaN
}

const lineOut = (j: JournalRec, lang: Lang): JournalLine => ({
  id: j.id,
  date: j.date,
  doc: { type: j.docType, number: j.docNo },
  account: { code: j.account, name: accountName(j.account, lang) },
  debit: j.debit,
  credit: j.credit,
  memo: j.memo,
  party: j.party,
})

// ---------------------------------------------------------------- vouchers (FR-ACC-04)

interface VoucherRec {
  id: string
  number: string
  type: 'journal' | 'contra'
  date: string
  reason: string
  maker: string
  status: 'posted' | 'reversed'
  reverses: string | null
  reversedBy: string | null
  lines: Array<{ code: string; debit: number; credit: number; memo: string }>
}
const vouchers: VoucherRec[] = []

function voucherOut(v: VoucherRec, lang: Lang): Voucher {
  return {
    id: v.id,
    number: v.number,
    type: v.type,
    date: v.date,
    reason: v.reason,
    maker: v.maker,
    status: v.status,
    reverses: v.reverses,
    reversedBy: v.reversedBy,
    lines: v.lines.map((l) => ({ account: { code: l.code, name: accountName(l.code, lang) }, debit: l.debit, credit: l.credit, memo: l.memo })),
    total: v.lines.reduce((s, l) => s + l.debit, 0),
  }
}

function postVoucher(type: VoucherRec['type'], date: string, reason: string, lines: VoucherRec['lines'], maker: string, reverses: string | null = null): VoucherRec {
  const number = docNo(type === 'contra' ? 'CV' : 'JV', 4)
  postJournal(date, type === 'contra' ? 'Contra voucher' : 'Journal voucher', number, lines.map<PostLine>((l) => ({ account: l.code, debit: l.debit, credit: l.credit, memo: l.memo || reason })), maker)
  const v: VoucherRec = { id: newId('jv'), number, type, date, reason, maker, status: 'posted', reverses, reversedBy: null, lines }
  vouchers.unshift(v)
  return v
}

// ---------------------------------------------------------------- bank reconciliation (FR-ONE-07)

interface StatementRec {
  id: string
  name: string
  uploadedAt: string
  from: string
  to: string
  opening: number
  lines: Array<{ id: string; date: string; description: string; amount: number; bookLineId: string | null }>
}
const statements = new Map<string, StatementRec>()

function bookLines(code: string, from: string, to: string, lang: Lang, matched: Set<string>): BookLine[] {
  let running = balance(code, addDays(from, -1))
  const mine = db.journal.filter((j) => j.account === code && j.date >= from && j.date <= to)
  // A book line often carries no memo of its own: borrow the document's note from its other
  // lines (an expense's "what for"), never from a supplier line (NFR-SEC-02).
  const docs = new Set(mine.filter((j) => !j.memo).map((j) => `${j.docType}|${j.docNo}`))
  const notes = new Map<string, string>()
  for (const j of db.journal) {
    const k = `${j.docType}|${j.docNo}`
    if (j.memo && docs.has(k) && !notes.has(k) && j.account !== '2100' && j.account !== '2150') notes.set(k, j.memo)
  }
  return mine
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id, undefined, { numeric: true }))
    .map((j) => {
      running += j.debit - j.credit
      const memo = j.memo || notes.get(`${j.docType}|${j.docNo}`) || accountName(code, lang)
      return { id: j.id, date: j.date, doc: { type: j.docType, number: j.docNo }, memo, moneyIn: j.debit, moneyOut: j.credit, balance: running, reconciled: matched.has(j.id) }
    })
}

function reconciliationOut(code: string, lang: Lang): BankReconciliation {
  const account = accountOf(code) ?? fail(404, 'NOT_FOUND', 'No such account.')
  if (!account.book || account.book === 'cash') fail(422, 'VALIDATION', 'Only bank, bKash and Nagad accounts are reconciled.')
  const st = statements.get(code)
  const matched = new Set(st?.lines.map((l) => l.bookLineId).filter((x): x is string => !!x) ?? [])
  const from = st ? addDays(st.from, -3) : daysAgo(30)
  const lines = bookLines(code, from, TODAY, lang, matched)
  const statementLines: StatementLine[] = (st?.lines ?? []).map((l) => ({ id: l.id, date: l.date, description: l.description, amount: l.amount, status: l.bookLineId ? 'reconciled' : 'unreconciled', bookLineId: l.bookLineId }))
  const closing = st ? st.opening + st.lines.reduce((s, l) => s + l.amount, 0) : 0
  const bookBalance = balance(code, st?.to ?? TODAY)
  // Lines from the days before the statement are offered for matching (a cheque clears late), but
  // they are already in its opening balance, so only the statement's own period is counted.
  const inRange = lines.filter((l) => !st || (l.date >= st.from && l.date <= st.to))
  // Same amount within 3 days: offered, never applied without the officer.
  const taken = new Set<string>()
  const suggestions: BankReconciliation['suggestions'] = []
  for (const sl of statementLines.filter((l) => l.status === 'unreconciled')) {
    const hit = lines.find((bl) => !bl.reconciled && !taken.has(bl.id) && Number(bl.moneyIn) - Number(bl.moneyOut) === Number(sl.amount) && Math.abs(daysBetween(bl.date, sl.date)) <= 3)
    if (hit) {
      taken.add(hit.id)
      suggestions.push({ statementLineId: sl.id, bookLineId: hit.id })
    }
  }
  return {
    account: localAccount(account, lang),
    statement: st ? { id: st.id, name: st.name, uploadedAt: st.uploadedAt, from: st.from, to: st.to, closingBalance: closing } : null,
    bookBalance,
    statementBalance: closing,
    unreconciledBook: inRange.filter((l) => !l.reconciled).reduce((s, l) => s + Number(l.moneyIn) - Number(l.moneyOut), 0),
    unreconciledStatement: statementLines.filter((l) => l.status === 'unreconciled').reduce((s, l) => s + Number(l.amount), 0),
    difference: st ? closing - bookBalance : 0,
    statementLines,
    bookLines: lines,
    suggestions,
  }
}

const DESCRIBE: Record<string, (j: JournalRec) => string> = {
  'COD settlement': (j) => `NPSB CR ${j.memo.toUpperCase().includes('PATHAO') ? 'PATHAO LTD' : 'SUNDARBAN COURIER'} REF ${j.docNo}`,
  Payment: (j) => (j.docNo.startsWith('SP') ? `SALARY TRF BATCH ${j.docNo}` : `TT/LC PAYMENT ${j.docNo}`),
  Receipt: (j) => `BEFTN CR ${j.party ?? 'CUSTOMER'}`.toUpperCase(),
  Transfer: (j) => `FUND TRF ${j.docNo}`,
}

/** A statement for the last month: most book lines, a day or two later, plus bank-only items. */
function seedStatement() {
  const code = '1110'
  const from = addDays(TODAY, -32)
  const to = addDays(TODAY, -2)
  const book = db.journal.filter((j) => j.account === code && j.date >= from && j.date <= to).sort((a, b) => a.date.localeCompare(b.date))
  const lines: StatementRec['lines'] = []
  book.forEach((j, i) => {
    // Two recent deposits are not on the statement yet (timing).
    if (j.date >= addDays(to, -2) && j.debit > 0 && i % 2 === 0) return
    const shifted = addDays(j.date, r.int(0, 2))
    lines.push({ id: newId('sl'), date: shifted > to ? to : shifted, description: (DESCRIBE[j.docType] ?? ((x: JournalRec) => `${x.docType} ${x.docNo}`.toUpperCase()))(j), amount: j.debit - j.credit, bookLineId: i % 5 < 3 ? j.id : null })
  })
  lines.push({ id: newId('sl'), date: addDays(from, 14), description: 'SMS ALERT & SERVICE CHARGE', amount: -57500, bookLineId: null })
  lines.push({ id: newId('sl'), date: addDays(to, -1), description: 'EXCISE DUTY ON BALANCE', amount: -150000, bookLineId: null })
  lines.sort((a, b) => a.date.localeCompare(b.date))
  statements.set(code, { id: newId('st'), name: `CityBank_Statement_${from}_${to}.csv`, uploadedAt: isoAt(addDays(TODAY, -1), 10, 20), from, to, opening: balance(code, addDays(from, -1)), lines })
}

/** Reads a bank's CSV: Date, Description, Amount, or Date, Description, Debit, Credit (FR-ONE-07). */
function parseStatement(content: string) {
  const rows = content.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  const split = (line: string) => {
    const cells: string[] = []
    let cur = ''
    let quoted = false
    for (const ch of line) {
      if (ch === '"') quoted = !quoted
      else if (ch === ',' && !quoted) {
        cells.push(cur.trim())
        cur = ''
      } else cur += ch
    }
    cells.push(cur.trim())
    return cells
  }
  const DATE_WORDS = ['date', 'তারিখ']
  const DESC_WORDS = ['description', 'particular', 'narration', 'details', 'remarks', 'বিবরণ']
  // Banks put their name, the account and the period above the table: the header is the first
  // row that names both a date and a description.
  const headerAt = Math.max(0, rows.findIndex((row) => {
    const cells = split(row).map((h) => h.toLowerCase())
    return cells.some((h) => DATE_WORDS.some((n) => h.includes(n))) && cells.some((h) => DESC_WORDS.some((n) => h.includes(n)))
  }))
  const header = split(rows[headerAt] ?? '').map((h) => h.toLowerCase())
  rows.splice(0, headerAt + 1)
  const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h.includes(n)))
  const iDate = find(...DATE_WORDS)
  const iDesc = find(...DESC_WORDS)
  const iAmount = find('amount', 'টাকা')
  const iDebit = find('debit', 'withdraw')
  const iCredit = find('credit', 'deposit')
  if (iDate < 0 || iDesc < 0 || (iAmount < 0 && (iDebit < 0 || iCredit < 0))) {
    fail(422, 'STATEMENT_FORMAT', 'The file needs columns for date, description and amount (or debit and credit).')
  }
  const money = (text: string) => {
    const clean = toAsciiDigits(text ?? '').replace(/[,\s৳]/g, '').replace(/^\((.*)\)$/, '-$1')
    if (!clean) return 0
    if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return NaN
    const [whole, frac = ''] = clean.replace('-', '').split('.')
    return (clean.startsWith('-') ? -1 : 1) * (Number(whole) * 100 + Number(frac.padEnd(2, '0')))
  }
  const day = (text: string) => {
    const t = toAsciiDigits(text ?? '').trim()
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t)
    if (m) return `${m[1]}-${m[2]}-${m[3]}`
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    // 16-Nov-2026 or 16 Nov 26, as many Bangladeshi banks print it.
    m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[a-z]*[-\s/,]+(\d{4}|\d{2})$/.exec(t)
    const month = m ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()) + 1 : 0
    if (m && month) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`
    return null
  }
  const lines: StatementRec['lines'] = []
  const problems: string[] = []
  rows.forEach((row, i) => {
    const cells = split(row)
    // Totals and closing-balance rows under the table carry no date.
    if (!(cells[iDate] ?? '').trim()) return
    const date = day(cells[iDate])
    const amount = iAmount >= 0 ? money(cells[iAmount]) : money(cells[iCredit]) - money(cells[iDebit])
    if (!date || Number.isNaN(amount)) problems.push(`row ${i + headerAt + 2}`)
    else if (amount !== 0) lines.push({ id: newId('sl'), date, description: cells[iDesc] ?? '', amount, bookLineId: null })
  })
  if (problems.length) fail(422, 'STATEMENT_FORMAT', `Some rows have no readable date or amount: ${problems.slice(0, 5).join(', ')}.`, { rows: problems })
  if (!lines.length) fail(422, 'STATEMENT_FORMAT', 'The file has no transactions.')
  return lines.sort((a, b) => a.date.localeCompare(b.date))
}

// ---------------------------------------------------------------- reports (FR-ACC-05, 09)

const col = (key: string, label: string, kind: ReportColumn['kind']): ReportColumn => ({ key, label, kind })

function report(key: ReportKey, from: string, to: string, s: MockSession, lang: Lang): Report {
  const name = (code: string) => accountName(code, lang)
  const sumRange = (code: string) => balance(code, to, from)
  switch (key) {
    case 'trial_balance': {
      const rows = CHART.map((a) => ({ code: a.code, name: name(a.code), b: balance(a.code, to) }))
        .filter((x) => x.b !== 0)
        .map((x) => ({ code: x.code, name: x.name, debit: x.b > 0 ? x.b : 0, credit: x.b < 0 ? -x.b : 0 }))
      return {
        key, from, to,
        columns: [col('code', 'f.code', 'text'), col('name', 'f.account', 'text'), col('debit', 'f.debit', 'money'), col('credit', 'f.credit', 'money')],
        rows,
        totals: { debit: rows.reduce((t, x) => t + x.debit, 0), credit: rows.reduce((t, x) => t + x.credit, 0) },
      }
    }
    case 'profit_loss': {
      const income = CHART.filter((a) => a.kind === 'income').map((a) => ({ name: name(a.code), amount: -sumRange(a.code), _level: 1 })).filter((x) => x.amount !== 0)
      const expense = CHART.filter((a) => a.kind === 'expense').map((a) => ({ name: name(a.code), amount: sumRange(a.code), _level: 1 })).filter((x) => x.amount !== 0)
      const ti = income.reduce((t, x) => t + x.amount, 0)
      const te = expense.reduce((t, x) => t + x.amount, 0)
      const L = lang === 'bn' ? { i: 'আয়', e: 'খরচ', ti: 'মোট আয়', te: 'মোট খরচ', n: 'নিট লাভ', loss: 'নিট ক্ষতি' } : { i: 'Income', e: 'Expenses', ti: 'Total income', te: 'Total expenses', n: 'Net profit', loss: 'Net loss' }
      return {
        key, from, to,
        columns: [col('name', 'f.account', 'text'), col('amount', 'f.amount', 'money')],
        rows: [{ name: L.i, amount: null, _strong: true }, ...income, { name: L.ti, amount: ti, _strong: true }, { name: L.e, amount: null, _strong: true }, ...expense, { name: L.te, amount: te, _strong: true }, { name: ti < te ? L.loss : L.n, amount: Math.abs(ti - te), _strong: true }],
        totals: null,
      }
    }
    case 'balance_sheet': {
      const side = (kind: Account['kind'], sign: number) => CHART.filter((a) => a.kind === kind).map((a) => ({ name: name(a.code), amount: sign * balance(a.code, to), _level: 1 })).filter((x) => x.amount !== 0)
      const assets = side('asset', 1)
      const liabilities = side('liability', -1)
      const equity = side('equity', -1)
      const profit = -CHART.filter((a) => a.kind === 'income' || a.kind === 'expense').reduce((t, a) => t + balance(a.code, to), 0)
      const ta = assets.reduce((t, x) => t + x.amount, 0)
      const tl = liabilities.reduce((t, x) => t + x.amount, 0) + equity.reduce((t, x) => t + x.amount, 0) + profit
      const L = lang === 'bn' ? { a: 'সম্পদ', ta: 'মোট সম্পদ', l: 'দায় ও মূলধন', p: 'এ পর্যন্ত লাভ', pl: 'এ পর্যন্ত ক্ষতি', tl: 'মোট দায় ও মূলধন' } : { a: 'Assets', ta: 'Total assets', l: 'Liabilities and capital', p: 'Profit so far', pl: 'Loss so far', tl: 'Total liabilities and capital' }
      return {
        key, from, to,
        columns: [col('name', 'f.account', 'text'), col('amount', 'f.amount', 'money')],
        rows: [{ name: L.a, amount: null, _strong: true }, ...assets, { name: L.ta, amount: ta, _strong: true }, { name: L.l, amount: null, _strong: true }, ...liabilities, ...equity, { name: profit < 0 ? L.pl : L.p, amount: profit, _level: 1 }, { name: L.tl, amount: tl, _strong: true }],
        totals: null,
      }
    }
    case 'receivables': {
      const rows = db.customers
        .map((c) => ({ c, m: customerMoney(c.id) }))
        .filter((x) => x.m.due > 0)
        .sort((a, b) => b.m.overdue - a.m.overdue || b.m.due - a.m.due)
        .map(({ c, m }) => ({ customer: `${c.name} (${c.code})`, district: lang === 'bn' ? area(c.districtId)?.nameBn ?? '' : area(c.districtId)?.name ?? '', limit: c.creditLimit, due: m.due, overdue: m.overdue }))
      return {
        key, from, to,
        columns: [col('customer', 'f.customer', 'text'), col('district', 'f.district', 'text'), col('limit', 'f.creditLimit', 'money'), col('due', 'f.due', 'money'), col('overdue', 'f.overdue', 'money')],
        rows,
        totals: { due: rows.reduce((t, x) => t + x.due, 0), overdue: rows.reduce((t, x) => t + x.overdue, 0) },
      }
    }
    case 'payables': {
      const parties = new Map<string, number>()
      for (const j of db.journal) if (j.account === '2100' && j.date <= to && j.party) parties.set(j.party, (parties.get(j.party) ?? 0) + j.credit - j.debit)
      const rows = [...parties].filter(([, v]) => v !== 0).map(([party, amount]) => ({ party: supplierFor(s, party) ?? '—', amount }))
      return {
        key, from, to,
        columns: [col('party', 'f.party', 'text'), col('amount', 'f.due', 'money')],
        rows,
        totals: { amount: rows.reduce((t, x) => t + x.amount, 0) },
      }
    }
    case 'sales_register': {
      const rows = db.orders
        .filter((o) => o.status === 'confirmed' && o.date >= from && o.date <= to)
        .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
        .map((o) => {
          const c = byId(db.customers, o.customerId)!
          return { date: o.date, invoice: o.number, customer: c.name, channel: o.channel, terms: o.terms, total: orderTotal(o), returned: orderReturned(o.id) }
        })
      return {
        key, from, to,
        columns: [col('date', 'f.date', 'date'), col('invoice', 'f.invoice', 'text'), col('customer', 'f.customer', 'text'), col('channel', 'f.channel', 'text'), col('terms', 'f.terms', 'text'), col('total', 'f.total', 'money'), col('returned', 'f.returned', 'money')],
        rows,
        totals: { total: rows.reduce((t, x) => t + x.total, 0), returned: rows.reduce((t, x) => t + x.returned, 0) },
      }
    }
    case 'expenses': {
      const byMonth = new Map<string, number>()
      for (const j of db.journal) {
        if (j.date < from || j.date > to || accountOf(j.account)?.kind !== 'expense') continue
        const k = `${j.date.slice(0, 7)}|${j.account}`
        byMonth.set(k, (byMonth.get(k) ?? 0) + j.debit - j.credit)
      }
      const rows = [...byMonth].sort(([a], [b]) => a.localeCompare(b)).map(([k, amount]) => ({ month: k.split('|')[0], account: `${k.split('|')[1]} · ${name(k.split('|')[1])}`, amount }))
      return {
        key, from, to,
        columns: [col('month', 'f.month', 'text'), col('account', 'f.account', 'text'), col('amount', 'f.amount', 'money')],
        rows,
        totals: { amount: rows.reduce((t, x) => t + x.amount, 0) },
      }
    }
    case 'stock_ledger': {
      const rows = db.items
        .map((it) => {
          const batchIds = new Set(db.batches.filter((b) => b.itemId === it.id).map((b) => b.id))
          let opening = 0
          let inn = 0
          let out = 0
          for (const m of db.itemMoves) {
            if (!batchIds.has(m.batchId)) continue
            if (m.date < from) opening += m.packets
            else if (m.date <= to) {
              if (m.packets > 0) inn += m.packets
              else out -= m.packets
            }
          }
          return { item: `${itemName(it.id)} ${item(it.id).packSize} g`, code: it.code, opening, in: inn, out, closing: opening + inn - out }
        })
        .filter((x) => x.opening || x.in || x.out)
      return {
        key, from, to,
        columns: [col('code', 'f.code', 'text'), col('item', 'f.item', 'text'), col('opening', 'f.opening', 'number'), col('in', 'f.in', 'number'), col('out', 'f.out', 'number'), col('closing', 'f.closing', 'number')],
        rows,
        totals: { opening: rows.reduce((t, x) => t + x.opening, 0), in: rows.reduce((t, x) => t + x.in, 0), out: rows.reduce((t, x) => t + x.out, 0), closing: rows.reduce((t, x) => t + x.closing, 0) },
      }
    }
  }
}

// ---------------------------------------------------------------- month close (FR-ACC-06)

function monthCloseOut(): MonthCloseState {
  const months: MonthCloseState['months'] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() - i)
    const month = d.toISOString().slice(0, 7)
    const lines = db.journal.filter((j) => j.date.startsWith(month))
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
    months.push({ month, status: db.closedThrough && end <= db.closedThrough ? 'closed' : 'open', lines: lines.length, debit: lines.reduce((s, j) => s + j.debit, 0), credit: lines.reduce((s, j) => s + j.credit, 0) })
  }
  return { closedThrough: db.closedThrough, months: months.reverse(), history: [...db.closeHistory].reverse() }
}

const monthEnd = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
}

// ---------------------------------------------------------------- seed

export function seedAccounts() {
  const closed = db.closedThrough
  db.closedThrough = null
  try {
    // Monthly depreciation and a few contra vouchers, so the voucher list has history.
    for (let m = 5; m >= 1; m--) {
      const d = new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`)
      d.setUTCMonth(d.getUTCMonth() - m + 1)
      const day = addDays(d.toISOString().slice(0, 10), -1)
      postVoucher('journal', day, 'Monthly depreciation of office and store assets', [{ code: '5880', debit: 4450000, credit: 0, memo: '' }, { code: '1510', debit: 0, credit: 4450000, memo: '' }], 'Mahmuda Khatun')
    }
    postVoucher('contra', daysAgo(20), 'Cash from bKash merchant to bank', [{ code: '1110', debit: 30000000, credit: 0, memo: '' }, { code: '1120', debit: 0, credit: 30000000, memo: '' }], 'Mahmuda Khatun')
    postVoucher('contra', daysAgo(9), 'Petty cash for the store', [{ code: '1100', debit: 5000000, credit: 0, memo: '' }, { code: '1110', debit: 0, credit: 5000000, memo: '' }], 'Mahmuda Khatun')
    const wrong = postVoucher('journal', daysAgo(6), 'Courier fee booked twice', [{ code: '5300', debit: 1200000, credit: 0, memo: '' }, { code: '1210', debit: 0, credit: 1200000, memo: '' }], 'Mahmuda Khatun')
    const fix = postVoucher('journal', daysAgo(5), `Reversal of ${wrong.number}: booked twice`, [{ code: '1210', debit: 1200000, credit: 0, memo: '' }, { code: '5300', debit: 0, credit: 1200000, memo: '' }], 'Mahmuda Khatun', wrong.number)
    wrong.status = 'reversed'
    wrong.reversedBy = fix.number
    // Petty expenses from the cash book this month.
    const petty: Array<[number, string, number, string]> = [[12, '5600', 185000, 'Field visit fuel, Bogura'], [8, '5900', 42000, 'Tea and snacks for dealer meeting'], [3, '5600', 96000, 'Bus fare, Jashore training']]
    for (const [ago, code, amount, note] of petty) postJournal(daysAgo(ago), 'Expense', docNo('EXP', 4), [{ account: code, debit: amount, memo: note }, { account: '1100', credit: amount }], 'Mahmuda Khatun')
  } finally {
    db.closedThrough = closed
  }
}

/** Run after every other seed: the statement's opening balance is the book's at its start. */
export function seedBankStatement() {
  seedStatement()
}

// ---------------------------------------------------------------- routes

export const accountsRoutes = [
  route('get', '/api/accounts/chart', 'accounts', ({ lang }) => CHART.map((a) => localAccount(a, lang)), { view: null }),

  route('get', '/api/accounts/day-book', 'accounts', (ctx) => {
    const groups = new Map<string, JournalRec[]>()
    for (const j of db.journal) {
      const k = `${j.date}|${j.docType}|${j.docNo}`
      const g = groups.get(k)
      if (g) g.push(j)
      else groups.set(k, [j])
    }
    const entries = [...groups.values()].sort((a, b) => b[0].date.localeCompare(a[0].date) || b[0].id.localeCompare(a[0].id, undefined, { numeric: true }))
    // Supplier names ride on payable lines and bill memos; only buyers who may see suppliers get them (NFR-SEC-02).
    const seesSuppliers = ctx.session.can('purchasing.view_suppliers')
    const supplierLine = (j: JournalRec) => j.account === '2100' || j.account === '2150'
    const safe = (j: JournalRec): JournalRec => (seesSuppliers || !supplierLine(j) ? j : { ...j, party: null, memo: j.memo.startsWith('Bill from ') ? 'Supplier bill' : j.memo })
    return list(ctx, entries, {
      name: 'Day book',
      map: (g): DayBookEntry => {
        const lines = g.map(safe)
        return {
          doc: { type: g[0].docType, number: g[0].docNo },
          date: g[0].date,
          memo: lines.find((j) => j.memo)?.memo ?? '',
          maker: g[0].maker,
          lines: lines.map((j) => lineOut(j, ctx.lang)),
          total: g.reduce((s, j) => s + j.debit, 0),
        }
      },
      search: (g) => `${g[0].docNo} ${g.map(safe).map((j) => `${j.memo} ${j.party ?? ''}`).join(' ')}`,
      filters: { docType: (g, v) => g[0].docType === v, account: (g, v) => g.some((j) => j.account === v) },
      date: (g) => g[0].date,
      summary: (all) => ({ debit: String(all.reduce((s, g) => s + g.reduce((x, j) => x + j.debit, 0), 0)), credit: String(all.reduce((s, g) => s + g.reduce((x, j) => x + j.credit, 0), 0)) }),
      csv: [['Date', (e) => e.date], ['Document', (e) => `${e.doc.type} ${e.doc.number}`], ['Memo', (e) => e.memo], ['Maker', (e) => e.maker], ['Amount (taka)', (e) => takaText(Number(e.total))]],
    })
  }),

  route('get', '/api/accounts/books', 'accounts', ({ lang }) => BOOKS.map((a) => ({ account: localAccount(a, lang), balance: balance(a.code) }))),

  route('get', '/api/accounts/books/:code', 'accounts', ({ session, params, q, lang }) => {
    const account = accountOf(params.code)
    if (!account?.book) fail(404, 'NOT_FOUND', 'No such cash or bank book.')
    const from = q('from') || `${TODAY.slice(0, 7)}-01`
    const to = q('to') || TODAY
    const st = statements.get(params.code)
    const matched = new Set(st?.lines.map((l) => l.bookLineId).filter((x): x is string => !!x) ?? [])
    const lines = bookLines(params.code, from, to, lang, matched)
    const opening = balance(params.code, addDays(from, -1))
    const totalIn = lines.reduce((s, l) => s + Number(l.moneyIn), 0)
    const totalOut = lines.reduce((s, l) => s + Number(l.moneyOut), 0)
    if (q('format') === 'csv') {
      if (!session.can('reports.export')) {
        logActivity(session.staff.name, 'export', `Book ${params.code} CSV`, true)
        fail(403, 'FORBIDDEN', 'Exports need the permission reports.export.')
      }
      logActivity(session.staff.name, 'export', `Book ${params.code} ${from}…${to}`)
      const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
      const rows = [['Date', 'Document', 'Memo', 'In (taka)', 'Out (taka)', 'Balance (taka)'].join(','), ...lines.map((l) => [l.date, `${l.doc.type} ${l.doc.number}`, l.memo, takaText(Number(l.moneyIn)), takaText(Number(l.moneyOut)), takaText(Number(l.balance))].map((v) => cell(String(v))).join(','))]
      return new Response(`\uFEFF${rows.join('\r\n')}\r\n`, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } })
    }
    const book: CashBook = { account: localAccount(account!, lang), opening, closing: opening + totalIn - totalOut, totalIn, totalOut, lines: lines.reverse() }
    return book
  }),

  route('post', '/api/accounts/expenses', 'accounts', async ({ session, body }) => {
    requirePermission(session, 'accounts.post')
    const input = await body<{ date: string; accountCode: string; expenseCode: string; amount: string; note: string; receiptName: string | null }>()
    const amount = poisha(input.amount)
    check({
      date: (!input.date || input.date > TODAY) && 'Pick the day, not in the future.',
      accountCode: !isBook(input.accountCode) && 'Choose where the money came from.',
      expenseCode: accountOf(input.expenseCode)?.kind !== 'expense' && 'Choose the expense head.',
      amount: !(amount > 0) && 'Write the amount.',
      note: (input.note ?? '').trim().length < 3 && 'What was it for?',
    })
    if (balance(input.accountCode, input.date) < amount) fail(422, 'NOT_ENOUGH_MONEY', `${accountOf(input.accountCode)!.name} does not hold that much on ${input.date}.`)
    const number = docNo('EXP', 4)
    postJournal(input.date, 'Expense', number, [{ account: input.expenseCode, debit: amount, memo: `${input.note.trim()}${input.receiptName ? ` (receipt ${input.receiptName})` : ''}` }, { account: input.accountCode, credit: amount }], session.staff.name)
    logActivity(session.staff.name, 'edit', `Expense ${number} ৳${takaText(amount)}`)
  }),

  route('post', '/api/accounts/transfers', 'accounts', async ({ session, body }) => {
    requirePermission(session, 'accounts.post')
    const input = await body<{ date: string; fromCode: string; toCode: string; amount: string; note: string }>()
    const amount = poisha(input.amount)
    check({
      date: (!input.date || input.date > TODAY) && 'Pick the day, not in the future.',
      fromCode: !isBook(input.fromCode) && 'Choose where the money leaves.',
      toCode: (!isBook(input.toCode) || input.toCode === input.fromCode) && 'Choose another book to receive it.',
      amount: !(amount > 0) && 'Write the amount.',
    })
    if (balance(input.fromCode, input.date) < amount) fail(422, 'NOT_ENOUGH_MONEY', `${accountOf(input.fromCode)!.name} does not hold that much on ${input.date}.`)
    postJournal(input.date, 'Transfer', docNo('TR', 4), [{ account: input.toCode, debit: amount, memo: input.note?.trim() || 'Transfer' }, { account: input.fromCode, credit: amount }], session.staff.name)
  }),

  route('get', '/api/accounts/vouchers', 'accounts', (ctx) =>
    list(ctx, vouchers, {
      name: 'Vouchers',
      map: (v) => voucherOut(v, ctx.lang),
      search: (v) => `${v.number} ${v.reason} ${v.lines.map((l) => l.code).join(' ')}`,
      filters: { type: (v, x) => v.type === x, status: (v, x) => v.status === x },
      date: (v) => v.date,
      csv: [['Voucher', (v) => v.number], ['Type', (v) => v.type], ['Date', (v) => v.date], ['Reason', (v) => v.reason], ['Status', (v) => v.status], ['Amount (taka)', (v) => takaText(Number(v.total))]],
    }),
  ),

  // A voucher must balance and never lands in a closed month (FR-ACC-02, 06).
  route('post', '/api/accounts/vouchers', 'accounts', async ({ session, body, lang }) => {
    requirePermission(session, 'accounts.post')
    const input = await body<{ type: 'journal' | 'contra'; date: string; reason: string; lines: Array<{ accountCode: string; debit: string; credit: string; memo: string }> }>()
    check({
      date: (!input.date || input.date > TODAY) && 'Pick the day, not in the future.',
      reason: (input.reason ?? '').trim().length < 5 && 'Every voucher needs a reason.',
      lines: (input.lines?.length ?? 0) < 2 && 'A voucher has at least two lines.',
    })
    const lines = input.lines.map((l, i) => {
      const debit = l.debit ? poisha(l.debit) : 0
      const credit = l.credit ? poisha(l.credit) : 0
      if (!accountOf(l.accountCode)) fail(422, 'VALIDATION', `Choose the account on line ${i + 1}.`, { fields: { [`lines.${i}.accountCode`]: 'Choose an account' } })
      if (Number.isNaN(debit) || Number.isNaN(credit) || (debit > 0) === (credit > 0)) fail(422, 'VALIDATION', `Line ${i + 1} needs either a debit or a credit.`, { fields: { [`lines.${i}.debit`]: 'Debit or credit' } })
      if (input.type === 'contra' && !isBook(l.accountCode)) fail(422, 'VALIDATION', 'A contra voucher only moves money between cash, bank, bKash and Nagad.')
      return { code: l.accountCode, debit, credit, memo: (l.memo ?? '').trim() }
    })
    const v = postVoucher(input.type === 'contra' ? 'contra' : 'journal', input.date, input.reason.trim(), lines, session.staff.name)
    logChange(session.staff.name, `Voucher ${v.number}`, 'posted', '—', `৳${takaText(lines.reduce((s, l) => s + l.debit, 0))}`, v.reason)
    return voucherOut(v, lang)
  }),

  // Nothing is deleted: a mistake is reversed by an opposite voucher (FR-ACC-02, FR-PLT-05).
  route('post', '/api/accounts/vouchers/:id/reverse', 'accounts', async ({ session, params, body, lang }) => {
    requirePermission(session, 'accounts.post')
    const v = byId(vouchers, params.id) ?? fail(404, 'NOT_FOUND', 'No such voucher.')
    const { reason } = await body<{ reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why it is reversed.' })
    if (v.status === 'reversed') fail(409, 'ALREADY_DECIDED', `${v.number} is already reversed by ${v.reversedBy}.`)
    if (v.reverses) fail(409, 'BAD_STATUS', 'A reversal is not reversed again; post a new voucher.')
    const back = postVoucher(v.type, TODAY, `Reversal of ${v.number}: ${reason.trim()}`, v.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit })), session.staff.name, v.number)
    v.status = 'reversed'
    v.reversedBy = back.number
    logChange(session.staff.name, `Voucher ${v.number}`, 'status', 'posted', 'reversed', reason.trim())
    return voucherOut(back, lang)
  }),

  route('get', '/api/accounts/reconciliation/:code', 'accounts', ({ params, lang }) => reconciliationOut(params.code, lang)),

  route('post', '/api/accounts/reconciliation/:code/statements', 'accounts', async ({ session, params, body, lang }) => {
    requirePermission(session, 'accounts.reconcile')
    const { fileName, content } = await body<{ fileName: string; content: string }>()
    const account = accountOf(params.code)
    if (!account?.book || account.book === 'cash') fail(422, 'VALIDATION', 'Only bank, bKash and Nagad accounts are reconciled.')
    const lines = parseStatement(content ?? '')
    const from = lines[0].date
    const to = lines[lines.length - 1].date
    statements.set(params.code, { id: newId('st'), name: fileName || 'statement.csv', uploadedAt: nowIso(), from, to, opening: balance(params.code, addDays(from, -1)), lines })
    logActivity(session.staff.name, 'edit', `Bank statement ${fileName} (${lines.length} lines) for ${params.code}`)
    return reconciliationOut(params.code, lang)
  }),

  route('post', '/api/accounts/reconciliation/:code/match', 'accounts', async ({ session, params, body, lang }) => {
    requirePermission(session, 'accounts.reconcile')
    const st = statements.get(params.code) ?? fail(409, 'BAD_STATUS', 'Upload a statement first.')
    const { pairs } = await body<{ pairs: Array<{ statementLineId: string; bookLineId: string }> }>()
    const used = new Set(st.lines.map((l) => l.bookLineId).filter(Boolean))
    for (const p of pairs ?? []) {
      const sl = st.lines.find((l) => l.id === p.statementLineId) ?? fail(404, 'NOT_FOUND', 'No such statement line.')
      const j = byId(db.journal, p.bookLineId)
      if (!j || j.account !== params.code) fail(404, 'NOT_FOUND', 'No such book line.')
      if (sl.bookLineId) fail(409, 'ALREADY_DECIDED', 'That statement line is already matched.')
      if (used.has(j!.id)) fail(409, 'ALREADY_DECIDED', 'That book line is already matched.')
      if (j!.debit - j!.credit !== sl.amount) fail(422, 'VALIDATION', 'The amounts differ; book the difference first.', { statement: sl.amount, book: j!.debit - j!.credit })
      sl.bookLineId = j!.id
      used.add(j!.id)
    }
    return reconciliationOut(params.code, lang)
  }),

  route('post', '/api/accounts/reconciliation/:code/unmatch', 'accounts', async ({ session, params, body, lang }) => {
    requirePermission(session, 'accounts.reconcile')
    const st = statements.get(params.code) ?? fail(409, 'BAD_STATUS', 'Upload a statement first.')
    const { statementLineId } = await body<{ statementLineId: string }>()
    const sl = st.lines.find((l) => l.id === statementLineId) ?? fail(404, 'NOT_FOUND', 'No such statement line.')
    sl.bookLineId = null
    return reconciliationOut(params.code, lang)
  }),

  route('get', '/api/accounts/reports/:key', 'accounts', ({ session, params, q, lang }) => {
    const keys: ReportKey[] = ['trial_balance', 'profit_loss', 'balance_sheet', 'receivables', 'payables', 'sales_register', 'expenses', 'stock_ledger']
    const key = params.key as ReportKey
    if (!keys.includes(key)) fail(404, 'NOT_FOUND', 'No such report.')
    const from = q('from') || `${TODAY.slice(0, 7)}-01`
    const to = q('to') || TODAY
    if (from > to) fail(422, 'VALIDATION', 'The start comes before the end.', { fields: { from: 'Before the end' } })
    if (q('format') === 'csv') {
      if (!session.can('reports.export')) {
        logActivity(session.staff.name, 'export', `Report ${key} CSV`, true)
        fail(403, 'FORBIDDEN', 'Exports need the permission reports.export.')
      }
      const rep = report(key, from, to, session, lang)
      logActivity(session.staff.name, 'export', `Report ${key} ${from}…${to}`)
      const cell = (v: unknown, kind: ReportColumn['kind']) => {
        if (v === null || v === undefined) return ''
        const text = kind === 'money' ? takaText(Number(v)) : String(v)
        return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      }
      const lines = [rep.columns.map((c) => c.key).join(','), ...rep.rows.map((row) => rep.columns.map((c) => cell(row[c.key], c.kind)).join(','))]
      return new Response(`\uFEFF${lines.join('\r\n')}\r\n`, { headers: { 'Content-Type': 'text/csv; charset=utf-8' } })
    }
    return report(key, from, to, session, lang)
  }),

  route('get', '/api/accounts/month-close', 'accounts', () => monthCloseOut()),

  route('post', '/api/accounts/month-close', 'accounts', async ({ session, body }) => {
    requirePermission(session, 'accounts.close_month')
    const { through, reason } = await body<{ through: string; reason: string }>()
    check({ reason: (reason ?? '').trim().length < 3 && 'Write why the month is closed.' })
    if (!through || monthEnd(through) !== through) fail(422, 'VALIDATION', 'Close through the last day of a month.', { fields: { through: 'Month end' } })
    if (through >= TODAY) fail(422, 'VALIDATION', 'A month is closed after it ends.')
    if (db.closedThrough && through <= db.closedThrough) fail(409, 'MONTH_CLOSED', `The books are already closed through ${db.closedThrough}.`)
    db.closedThrough = through
    db.closeHistory.push({ at: nowIso(), action: 'close', through, by: session.staff.name, reason: reason.trim() })
    logChange(session.staff.name, 'Books', 'closed through', '—', through, reason.trim())
    return monthCloseOut()
  }),

  route('post', '/api/accounts/month-close/reopen', 'accounts', async ({ session, body }) => {
    requirePermission(session, 'accounts.close_month')
    const { through, reason } = await body<{ through: string | null; reason: string }>()
    check({ reason: (reason ?? '').trim().length < 5 && 'Reopening needs a clear reason.' })
    if (!db.closedThrough) fail(409, 'BAD_STATUS', 'No month is closed.')
    if (through && (monthEnd(through) !== through || through >= db.closedThrough)) fail(422, 'VALIDATION', 'Reopen back to an earlier month end.', { fields: { through: 'Earlier month end' } })
    const before = db.closedThrough
    db.closedThrough = through
    db.closeHistory.push({ at: nowIso(), action: 'reopen', through, by: session.staff.name, reason: reason.trim() })
    logChange(session.staff.name, 'Books', 'closed through', before, through ?? 'none', reason.trim())
    return monthCloseOut()
  }),
]

/** Book balance figures for the dashboard and other routes. */
export const accountsFacts = { balance, accountName }
