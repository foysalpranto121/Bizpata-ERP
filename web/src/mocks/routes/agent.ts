/**
 * The MD's floating agent (FR-INS-05, 06, 09): a review of every part of the business, the
 * arrows of the flow diagram, and read-only chat, all worked out from the demo records.
 * It writes nothing except the activity line that keeps each question (FR-INS-04, 05), and
 * it leaves out every part the asker may not see.
 */
import type { AgentArea, AgentAreaReview, AgentBlock, AgentFact, AgentFlow, AgentQuestion, AgentReply, AgentReview, AgentTodo, AgentTone } from '@/api/types'
import { addDays, daysBetween, dhakaDay, formatDate, formatMoney, formatNumber, formatTime, formatWeekday, type Poisha } from '@/i18n/format'
import { area as areaRec, byId, customerMoney, db, item, latestTest, logActivity, newId, nowIso, realStock, sellingName, TODAY, variety } from '../db'
import { health } from '../settingsStore'
import { check, fail, route, type Lang, type MockSession } from '../util'
import { accountsFacts } from './accounts'
import { shownFor, sowingWindows, windowOut } from './availability'
import { crmFacts } from './crm'
import { confirmedBetween, pct, realKgAt, salesBetween, salesByChannel, seedCover } from './insights'
import { KNOWN_COMPUTERS } from './platform'
import { purchasingFacts } from './purchasing'
import { workFacts } from './work'

// ---------------------------------------------------------------- words

interface Say {
  lang: Lang
  t: (en: string, bn: string) => string
  n: (value: number) => string
  money: (amount: Poisha) => string
  day: (isoDay: string) => string
}

const sayFor = (lang: Lang): Say => ({
  lang,
  t: (en, bn) => (lang === 'bn' ? bn : en),
  n: (value) => formatNumber(value, lang),
  money: (amount) => formatMoney(amount, lang),
  day: (isoDay) => formatDate(isoDay, lang),
})

/** English singular or plural; Bangla needs neither. */
const many = (count: number, one: string, other: string) => (count === 1 ? one : other)

const tone = (act: boolean, watch: boolean): AgentTone => (act ? 'act' : watch ? 'watch' : 'good')
const fact = (label: string, value: string, t?: AgentTone | false): AgentFact => (t ? { label, value, tone: t } : { label, value })

/** The order seed moves through the business; the review lists the parts in this order. */
const ORDER: AgentArea[] = ['purchase', 'quality', 'stock', 'packing', 'shown', 'sales', 'dispatch', 'money', 'crm', 'sowing', 'team', 'system']

/** The module whose switch (FR-PLT-09) and permissions cover each part. */
const MODULE: Record<AgentArea, string> = {
  purchase: 'purchasing', quality: 'purchasing', stock: 'stock', packing: 'stock', shown: 'availability', sales: 'sales',
  dispatch: 'dispatch', money: 'accounts', crm: 'crm', sowing: 'availability', team: 'hr', system: 'platform',
}

/** Any one of these lets the asker see the part (FR-INS-05: only lookups the asker may use). */
const NEEDS: Record<AgentArea, string[]> = {
  purchase: ['purchasing.view'], quality: ['purchasing.view'], stock: ['stock.view'], packing: ['stock.view'],
  shown: ['availability.view'], sales: ['sales.view'], dispatch: ['dispatch.view'], money: ['accounts.view'],
  crm: ['crm.view'], sowing: ['availability.view'], team: ['hr.view', 'tasks.view'], system: ['platform.modules', 'platform.logs'],
}

const SCREEN: Record<AgentArea, { to: string; en: string; bn: string }> = {
  purchase: { to: '/purchase/import-board', en: 'Import board', bn: 'আমদানি বোর্ড' },
  quality: { to: '/lots/quality', en: 'Quality tests', bn: 'মান পরীক্ষা' },
  stock: { to: '/lots/real-stock', en: 'Real stock', bn: 'আসল স্টক' },
  packing: { to: '/packing/jobs', en: 'Packing jobs', bn: 'প্যাকিং কাজ' },
  shown: { to: '/lots/shown-stock', en: 'Shown stock', bn: 'দেখানো স্টক' },
  sales: { to: '/sales/orders', en: 'Orders', bn: 'অর্ডার' },
  dispatch: { to: '/sales/dispatch', en: 'Dispatch queue', bn: 'ডিসপ্যাচ সারি' },
  money: { to: '/accounts/reports', en: 'Financial reports', bn: 'আর্থিক প্রতিবেদন' },
  crm: { to: '/crm/reports', en: 'Call reports', bn: 'কল রিপোর্ট' },
  sowing: { to: '/sowing/windows', en: 'Sowing windows', bn: 'বপনের সময়' },
  team: { to: '/hr/tasks', en: 'Tasks', bn: 'কাজ' },
  system: { to: '/settings/health', en: 'Module health', bn: 'মডিউলের অবস্থা' },
}

/** A question about each part; each one is understood by topicOf below. */
const ASK: Record<AgentArea | 'brief', [string, string]> = {
  brief: ['What needs me today?', 'আজ আমার কী দেখা দরকার?'],
  purchase: ['How are our imports and LCs?', 'আমদানি ও এলসির কী অবস্থা?'],
  quality: ['Which lots need a retest?', 'কোন লটের পুনঃপরীক্ষা বাকি?'],
  stock: ['How much seed is left?', 'কত বীজ বাকি আছে?'],
  packing: ['How is packing going?', 'প্যাকিং কেমন চলছে?'],
  shown: ['What can officers sell right now?', 'অফিসাররা এখন কী বিক্রি করতে পারেন?'],
  sales: ['How are sales today?', 'আজ বিক্রি কেমন?'],
  dispatch: ['Which parcels are stuck?', 'কোন পার্সেল আটকে আছে?'],
  money: ['Who owes us money?', 'কার কাছে টাকা পাওনা?'],
  crm: ['Who should we call today?', 'আজ কাকে কল করা উচিত?'],
  sowing: ['Which sowing windows close soon?', 'কোন বপন মৌসুম শিগগির বন্ধ হবে?'],
  team: ['How is the team doing?', 'দলের অবস্থা কেমন?'],
  system: ['Is the system safe and working?', 'সিস্টেম কি ঠিকঠাক ও নিরাপদ?'],
}

/** The parts' names; the web app has the same ones as agent.area.* messages. */
const NAME: Record<AgentArea, [string, string]> = {
  purchase: ['Imports & LCs', 'আমদানি ও এলসি'], quality: ['Seed quality', 'বীজের মান'], stock: ['Real stock', 'আসল স্টক'], packing: ['Packing', 'প্যাকিং'],
  shown: ['Shown stock', 'দেখানো স্টক'], sales: ['Sales', 'বিক্রয়'], dispatch: ['Dispatch', 'ডিসপ্যাচ'], money: ['Money', 'টাকা-পয়সা'],
  crm: ['Calls & customers', 'কল ও গ্রাহক'], sowing: ['Sowing windows', 'বপনের সময়'], team: ['Team', 'দল'], system: ['System', 'সিস্টেম'],
}

const RELATED: Record<AgentArea, AgentArea[]> = {
  purchase: ['quality', 'stock'], quality: ['stock', 'packing'], stock: ['purchase', 'shown'], packing: ['shown', 'stock'],
  shown: ['sales', 'stock'], sales: ['dispatch', 'crm', 'money'], dispatch: ['money', 'sales'], money: ['sales', 'dispatch'],
  crm: ['sales', 'sowing'], sowing: ['crm', 'shown'], team: ['system', 'sales'], system: ['team', 'sales'],
}

const CHANNEL: Record<string, [string, string]> = {
  dealers: ['Dealers', 'ডিলার'], web: ['Website & COD', 'ওয়েব ও সিওডি'], field: ['Field app', 'ফিল্ড অ্যাপ'], callCentre: ['Call centre', 'কল সেন্টার'],
}

const STAGE: Record<string, [string, string]> = {
  ordered: ['Ordered', 'অর্ডার দেওয়া'], lc_opened: ['LC opened', 'এলসি খোলা'], shipped: ['At sea', 'জাহাজে'],
  at_port: ['At port', 'বন্দরে'], released: ['Released', 'ছাড় হয়েছে'], received: ['Received', 'গ্রহণ হয়েছে'],
}

const PART: Record<string, [string, string]> = {
  platform: ['Platform', 'প্ল্যাটফর্ম'], masters: ['Base records', 'মূল তথ্য'], stock: ['Stock', 'স্টক'], availability: ['Shown stock', 'দেখানো স্টক'],
  purchasing: ['Purchase', 'ক্রয়'], sales: ['Sales', 'বিক্রয়'], dispatch: ['Dispatch', 'ডিসপ্যাচ'], accounts: ['Accounts', 'হিসাব'],
  crm: ['CRM', 'সিআরএম'], tasks: ['Tasks', 'কাজ'], hr: ['HR', 'এইচআর'], insights: ['Dashboards & AI', 'ড্যাশবোর্ড ও এআই'],
  sms: ['SMS sender', 'এসএমএস প্রেরক'], courier: ['Courier booking', 'কুরিয়ার বুকিং'], payments: ['Payment matching', 'পেমেন্ট মেলানো'],
  phone: ['Phone system', 'ফোন সিস্টেম'], ai: ['AI computer', 'এআই কম্পিউটার'], imports: ['Web order import', 'ওয়েব অর্ডার আমদানি'],
}

const KIND: Record<string, [string, string]> = {
  dealer_credit: ['Dealer credit', 'ডিলার ক্রেডিট'], no_advance: ['Order without advance', 'অগ্রিম ছাড়া অর্ডার'], lc: ['LC', 'এলসি'],
  ai_sowing: ['AI sowing change', 'এআই বপন পরিবর্তন'], new_customer: ['New customer', 'নতুন গ্রাহক'], sample: ['Sample', 'নমুনা'], claim: ['Expense claim', 'খরচের দাবি'],
}

const STATUS_WORD: Record<AgentAreaReview['status'], [string, string]> = {
  good: ['Fine', 'ঠিক আছে'], watch: ['Watch', 'নজর রাখুন'], act: ['Act now', 'এখনই দেখুন'], off: ['Switched off', 'বন্ধ'],
}

const pick = (s: Say, words: [string, string]) => s.t(words[0], words[1])
const visible = (session: MockSession, a: AgentArea) => NEEDS[a].some((p) => session.can(p))
const cropName = (s: Say, cropId: string) => {
  const crop = byId(db.crops, cropId)!
  return s.lang === 'bn' ? crop.nameBn : crop.name
}
const lastDays = (count: number) => Array.from({ length: count }, (_, i) => addDays(TODAY, i - count + 1))
/** Packets packed in the last 30 days, the span the dashboard's operations panel uses. */
const packedLately = () => db.batches.filter((b) => b.packedOn >= addDays(TODAY, -29) && b.packedOn <= TODAY).reduce((sum, b) => sum + b.made, 0)

// ---------------------------------------------------------------- one part at a time

interface Detail {
  status: AgentTone
  headline: string
  facts: AgentFact[]
  todo: AgentTodo[]
  blocks: AgentBlock[]
}

function purchase(s: Say): Detail {
  const ships = purchasingFacts.shipmentsOnTheWay()
  const late = ships.filter((x) => x.eta && x.eta < TODAY && x.stage !== 'released')
  const soon = ships.filter((x) => x.eta && x.eta >= TODAY && x.eta <= addDays(TODAY, 14))
  const { n } = s
  return {
    status: tone(late.length > 0, soon.length > 0),
    headline: late.length
      ? s.t(`${n(late.length)} ${many(late.length, 'shipment is', 'shipments are')} past the arrival date.`, `${n(late.length)}টি শিপমেন্ট পৌঁছানোর তারিখ পেরিয়ে গেছে।`)
      : soon.length
        ? s.t(`${n(soon.length)} ${many(soon.length, 'shipment arrives', 'shipments arrive')} in the next two weeks.`, `আগামী দুই সপ্তাহে ${n(soon.length)}টি শিপমেন্ট পৌঁছাবে।`)
        : ships.length
          ? s.t(`${n(ships.length)} ${many(ships.length, 'shipment is', 'shipments are')} on the way; none is due soon.`, `${n(ships.length)}টি শিপমেন্ট পথে; শিগগির কোনোটি পৌঁছাবে না।`)
          : s.t('No import is on the way.', 'কোনো আমদানি পথে নেই।'),
    facts: [
      fact(s.t('Open LCs', 'খোলা এলসি'), s.money(purchasingFacts.openLcValue())),
      fact(s.t('On the way', 'পথে'), n(ships.length)),
      fact(s.t('Late', 'দেরি'), n(late.length), late.length > 0 && 'act'),
    ],
    todo: late.length
      ? [{ area: 'purchase', tone: 'act', title: s.t(`${n(late.length)} import ${many(late.length, 'shipment is', 'shipments are')} late`, `${n(late.length)}টি আমদানি শিপমেন্ট দেরিতে`), note: late.map((x) => `${x.number} · ${s.day(x.eta!)}`).join(', '), to: SCREEN.purchase.to }]
      : [],
    blocks: ships.length
      ? [{
          kind: 'list',
          title: s.t('Shipments on the way', 'পথে থাকা শিপমেন্ট'),
          items: ships.map((x) => ({
            title: `${x.number} · ${x.lcNo}`,
            note: [pick(s, STAGE[x.stage]), x.port, x.eta ? `${s.t('arrives', 'পৌঁছাবে')} ${s.day(x.eta)}` : ''].filter(Boolean).join(' · '),
            tone: x.eta && x.eta < TODAY ? ('act' as const) : undefined,
            to: SCREEN.purchase.to,
          })),
        }]
      : [],
  }
}

function quality(s: Say): Detail {
  const test = (lotId: string) => latestTest(lotId)
  const open = db.lots.filter((l) => l.status === 'open')
  const due = open.filter((l) => (test(l.id)?.retestOn ?? '9999') <= addDays(TODAY, 7)).sort((a, b) => test(a.id)!.retestOn.localeCompare(test(b.id)!.retestOn))
  const overdue = due.filter((l) => test(l.id)!.retestOn < TODAY)
  const weak = open.filter((l) => (test(l.id)?.germinationPct ?? 100) < 80)
  const stopped = db.lots.filter((l) => l.status === 'stopped')
  const { n } = s
  return {
    status: tone(overdue.length > 0, due.length > 0 || weak.length > 0 || stopped.length > 0),
    headline: overdue.length
      ? s.t(`${n(overdue.length)} lot ${many(overdue.length, 'retest is', 'retests are')} overdue.`, `${n(overdue.length)}টি লটের পুনঃপরীক্ষার সময় পেরিয়ে গেছে।`)
      : due.length
        ? s.t(`${n(due.length)} ${many(due.length, 'lot needs', 'lots need')} a retest within 7 days.`, `৭ দিনের মধ্যে ${n(due.length)}টি লটের পুনঃপরীক্ষা দরকার।`)
        : s.t('Every open lot has a fresh test.', 'প্রতিটি খোলা লটের পরীক্ষা হালনাগাদ।'),
    facts: [
      fact(s.t('Retest within 7 days', '৭ দিনে পুনঃপরীক্ষা'), n(due.length), due.length > 0 && 'watch'),
      fact(s.t('Germination below 80%', '৮০%-এর কম অঙ্কুরোদগম'), n(weak.length), weak.length > 0 && 'watch'),
      fact(s.t('Stopped lots', 'বন্ধ লট'), n(stopped.length)),
    ],
    todo: overdue.length
      ? [{ area: 'quality', tone: 'act', title: s.t(`${n(overdue.length)} lot ${many(overdue.length, 'retest is', 'retests are')} overdue`, `${n(overdue.length)}টি লটের পুনঃপরীক্ষা বাকি`), note: overdue.map((l) => l.lotNo).join(', '), to: SCREEN.quality.to }]
      : [],
    blocks: due.length
      ? [{
          kind: 'list',
          title: s.t('Lots to retest', 'পুনঃপরীক্ষার লট'),
          items: due.slice(0, 6).map((l) => {
            const t = test(l.id)!
            return {
              title: `${l.lotNo} ${variety(l.varietyId).name}`,
              note: `${s.t('germination', 'অঙ্কুরোদগম')} ${n(t.germinationPct)}% · ${s.t('retest', 'পুনঃপরীক্ষা')} ${s.day(t.retestOn)}`,
              tone: t.retestOn < TODAY ? ('act' as const) : undefined,
              to: SCREEN.quality.to,
            }
          }),
        }]
      : [],
  }
}

function stock(s: Say): Detail {
  const { bulk, packets } = realKgAt(TODAY)
  const kg = (bulk + packets) / 1_000_000
  const cover = seedCover()
  const short = cover.filter((c) => c.days < 30)
  const low = cover.filter((c) => c.days < 60)
  const name = (c: (typeof cover)[number]) => `${cropName(s, c.v.cropId)} ${c.v.name}`
  const days = (count: number) => s.t(`${s.n(count)} ${many(count, 'day', 'days')}`, `${s.n(count)} দিন`)
  const { n } = s
  return {
    status: tone(short.length > 0, low.length > 0),
    headline: short.length
      ? s.t(`${n(short.length)} ${many(short.length, 'variety has', 'varieties have')} less than 30 days of seed left.`, `${n(short.length)}টি জাতের বীজ ৩০ দিনের কম চলবে।`)
      : low.length
        ? s.t(`${n(low.length)} ${many(low.length, 'variety runs', 'varieties run')} low within 60 days.`, `${n(low.length)}টি জাতের বীজ ৬০ দিনের মধ্যে কমে যাবে।`)
        : s.t('Seed on hand lasts more than two months for every variety.', 'প্রতিটি জাতের বীজ দুই মাসের বেশি চলবে।'),
    facts: [
      fact(s.t('Real stock', 'আসল স্টক'), `${formatNumber(kg, s.lang, { maximumFractionDigits: 1 })} ${s.t('kg', 'কেজি')}`),
      fact(s.t('Open lots', 'খোলা লট'), n(db.lots.filter((l) => l.status === 'open').length)),
      fact(s.t('Under 30 days', '৩০ দিনের কম'), n(short.length), short.length > 0 && 'act'),
    ],
    todo: short.length
      ? [{ area: 'stock', tone: 'act', title: s.t(`${n(short.length)} ${many(short.length, 'variety runs', 'varieties run')} out within 30 days`, `${n(short.length)}টি জাতের বীজ ৩০ দিনে শেষ হবে`), note: short.slice(0, 3).map((c) => `${name(c)} (${days(c.days)})`).join(', '), to: '/purchase/orders' }]
      : [],
    blocks: cover.length
      ? [{ kind: 'bars', title: s.t('Days of seed left, fewest first', 'কত দিনের বীজ বাকি, কম থেকে বেশি'), items: cover.slice(0, 6).map((c) => ({ label: name(c), value: Math.min(c.days, 365), text: days(c.days) })) }]
      : [],
  }
}

function packing(s: Say): Detail {
  const jobs = db.packingJobs.filter((j) => j.status === 'open')
  const old = jobs.filter((j) => j.startedOn < addDays(TODAY, -2))
  const month = packedLately()
  const { n } = s
  return {
    status: tone(false, old.length > 0),
    headline: jobs.length
      ? s.t(`${n(jobs.length)} packing ${many(jobs.length, 'job is', 'jobs are')} open; ${n(month)} packets were packed in the last 30 days.`, `${n(jobs.length)}টি প্যাকিং কাজ চলছে; গত ৩০ দিনে ${n(month)} প্যাকেট হয়েছে।`)
      : s.t(`No packing job is open; ${n(month)} packets were packed in the last 30 days.`, `কোনো প্যাকিং কাজ খোলা নেই; গত ৩০ দিনে ${n(month)} প্যাকেট হয়েছে।`),
    facts: [
      fact(s.t('Open jobs', 'খোলা কাজ'), n(jobs.length)),
      fact(s.t('Open over 2 days', '২ দিনের বেশি খোলা'), n(old.length), old.length > 0 && 'watch'),
      fact(s.t('Packets, 30 days', 'প্যাকেট, ৩০ দিন'), n(month)),
    ],
    todo: [],
    blocks: jobs.length
      ? [{
          kind: 'list',
          title: s.t('Open packing jobs', 'খোলা প্যাকিং কাজ'),
          items: jobs.slice(0, 6).map((j) => ({ title: `${j.number} · ${item(j.itemId).code}`, note: `${s.t('started', 'শুরু')} ${s.day(j.startedOn)} · ${j.officer}`, tone: j.startedOn < addDays(TODAY, -2) ? ('watch' as const) : undefined, to: SCREEN.packing.to })),
        }]
      : [],
  }
}

function shown(s: Say): Detail {
  // What a call-centre officer sees on the order screen (NFR-SEC-02: officers see shown stock only).
  const OFFICER = 'staff-9'
  const real = (itemId: string) => realStock(itemId)
  const soldOut = db.items.filter((it) => real(it.id) <= 0)
  const hidden = db.items.filter((it) => real(it.id) > 0 && shownFor(it.id, OFFICER) <= 0)
  const selling = db.items.filter((it) => shownFor(it.id, OFFICER) > 0)
  const label = (itemId: string) => `${item(itemId).code} ${sellingName(item(itemId).sellingNameId).name}`
  const { n } = s
  return {
    status: tone(false, hidden.length > 0),
    headline: hidden.length
      ? s.t(`${n(hidden.length)} ${many(hidden.length, 'item has', 'items have')} stock that officers can't see.`, `${n(hidden.length)}টি পণ্যের স্টক আছে, কিন্তু অফিসাররা দেখতে পান না।`)
      : s.t(`Officers can sell ${n(selling.length)} items; ${n(soldOut.length)} are sold out.`, `অফিসাররা ${n(selling.length)}টি পণ্য বিক্রি করতে পারেন; ${n(soldOut.length)}টি শেষ।`),
    facts: [
      fact(s.t('Officers can sell', 'অফিসাররা বিক্রি করতে পারেন'), n(selling.length)),
      fact(s.t('Hidden from officers', 'অফিসারদের কাছে লুকানো'), n(hidden.length), hidden.length > 0 && 'watch'),
      fact(s.t('Sold out', 'শেষ'), n(soldOut.length)),
    ],
    todo: [],
    blocks: hidden.length || soldOut.length
      ? [{
          kind: 'list',
          title: s.t('Worth a look', 'দেখা দরকার'),
          items: [
            ...hidden.slice(0, 4).map((it) => ({ title: label(it.id), note: s.t(`${n(real(it.id))} packets in stock, none shown`, `স্টকে ${n(real(it.id))} প্যাকেট, দেখানো শূন্য`), tone: 'watch' as const, to: SCREEN.shown.to })),
            ...soldOut.slice(0, 3).map((it) => ({ title: label(it.id), note: s.t('Sold out', 'শেষ হয়ে গেছে'), to: SCREEN.stock.to })),
          ],
        }]
      : [],
  }
}

function sales(s: Say): Detail {
  const today = salesBetween(TODAY, TODAY)
  const yesterday = salesBetween(addDays(TODAY, -1), addDays(TODAY, -1))
  const orders = confirmedBetween(TODAY, TODAY).length
  const change = pct(today, yesterday)
  const waitingStock = db.orders.filter((o) => o.status === 'waiting_stock').length
  const waitingApproval = db.orders.filter((o) => o.status === 'waiting_approval').length
  const week = salesByChannel(TODAY, 'week')
  const { n } = s
  const trend = change >= 0 ? s.t('up', 'বেশি') : s.t('down', 'কম')
  return {
    status: tone(waitingApproval > 0, waitingStock > 0),
    headline: s.t(
      `${s.money(today)} sold today from ${n(orders)} ${many(orders, 'order', 'orders')}, ${trend} ${n(Math.abs(change))}% on yesterday.`,
      `আজ ${n(orders)}টি অর্ডারে ${s.money(today)} বিক্রি, গতকালের চেয়ে ${n(Math.abs(change))}% ${trend}।`,
    ),
    facts: [
      fact(s.t('Sold today', 'আজ বিক্রি'), s.money(today)),
      fact(s.t('Orders today', 'আজকের অর্ডার'), n(orders)),
      fact(s.t('Waiting for stock', 'স্টকের অপেক্ষায়'), n(waitingStock), waitingStock > 0 && 'watch'),
      fact(s.t('Waiting for approval', 'অনুমোদনের অপেক্ষায়'), n(waitingApproval), waitingApproval > 0 && 'act'),
    ],
    todo: waitingStock
      ? [{ area: 'sales', tone: 'watch', title: s.t(`${n(waitingStock)} ${many(waitingStock, 'order waits', 'orders wait')} for stock`, `${n(waitingStock)}টি অর্ডার স্টকের অপেক্ষায়`), note: s.t('Officers took them as drafts; they go out when stock comes in.', 'অফিসাররা খসড়া হিসেবে নিয়েছেন; স্টক এলে যাবে।'), to: SCREEN.sales.to }]
      : [],
    blocks: [
      { kind: 'trend', title: s.t('Sales, last 7 days', 'বিক্রি, গত ৭ দিন'), points: lastDays(7).map((d) => ({ label: formatWeekday(d, s.lang), value: salesBetween(d, d), text: s.money(salesBetween(d, d)) })) },
      { kind: 'bars', title: s.t('This week by channel', 'এই সপ্তাহ, চ্যানেল অনুযায়ী'), items: week.channels.map((c) => ({ label: pick(s, CHANNEL[c.key]), value: Number(c.amount), text: s.money(c.amount) })) },
    ],
  }
}

function dispatch(s: Say): Detail {
  const done = new Set(['delivered', 'returned', 'cancelled', 'partial'])
  const live = db.parcels.filter((p) => !done.has(p.stage))
  const waiting = live.filter((p) => p.stage === 'waiting' || p.stage === 'printed' || p.stage === 'packed')
  const sent = live.filter((p) => p.stage === 'sent')
  const failed = live.filter((p) => p.booking === 'failed')
  const held = live.filter((p) => p.held)
  const cod = db.parcels.filter((p) => p.codCollected > 0 && !p.settlementId)
  const codAmount = cod.reduce((sum, p) => sum + p.codCollected, 0)
  const delivered = db.parcels.filter((p) => p.deliveredOn && p.deliveredOn >= addDays(TODAY, -6)).length
  const { n } = s
  const todo: AgentTodo[] = []
  if (failed.length) todo.push({ area: 'dispatch', tone: 'act', title: s.t(`${n(failed.length)} courier ${many(failed.length, 'booking', 'bookings')} failed`, `${n(failed.length)}টি কুরিয়ার বুকিং ব্যর্থ`), note: s.t('Book again or choose another courier.', 'আবার বুক করুন বা অন্য কুরিয়ার বেছে নিন।'), to: SCREEN.dispatch.to })
  if (held.length) todo.push({ area: 'dispatch', tone: 'watch', title: s.t(`${n(held.length)} ${many(held.length, 'parcel is', 'parcels are')} on hold`, `${n(held.length)}টি পার্সেল আটকে রাখা`), note: [...new Set(held.map((p) => p.holdReason).filter(Boolean))].slice(0, 2).join('; '), to: SCREEN.dispatch.to })
  return {
    status: tone(failed.length > 0, held.length > 0 || waiting.length > 15),
    headline: s.t(
      `${n(waiting.length)} ${many(waiting.length, 'parcel waits', 'parcels wait')} to go out and ${n(sent.length)} ${many(sent.length, 'is', 'are')} with couriers.`,
      `${n(waiting.length)}টি পার্সেল পাঠানোর অপেক্ষায়, ${n(sent.length)}টি কুরিয়ারের কাছে।`,
    ),
    facts: [
      fact(s.t('Waiting to go out', 'পাঠানোর অপেক্ষায়'), n(waiting.length)),
      fact(s.t('With couriers', 'কুরিয়ারের কাছে'), n(sent.length)),
      fact(s.t('Booking failed', 'বুকিং ব্যর্থ'), n(failed.length), failed.length > 0 && 'act'),
      fact(s.t('COD to settle', 'সিওডি নিষ্পত্তি বাকি'), s.money(codAmount)),
    ],
    todo,
    blocks: [{
      kind: 'bars',
      title: s.t('Parcels by stage', 'ধাপ অনুযায়ী পার্সেল'),
      items: [
        { label: s.t('Waiting', 'অপেক্ষায়'), value: live.filter((p) => p.stage === 'waiting').length },
        { label: s.t('Printed', 'প্রিন্ট হয়েছে'), value: live.filter((p) => p.stage === 'printed').length },
        { label: s.t('Packed', 'প্যাক হয়েছে'), value: live.filter((p) => p.stage === 'packed').length },
        { label: s.t('With courier', 'কুরিয়ারে'), value: sent.length },
        { label: s.t('Delivered, 7 days', 'ডেলিভারি, ৭ দিন'), value: delivered },
      ].map((x) => ({ ...x, text: n(x.value) })),
    }],
  }
}

function money(s: Say): Detail {
  const owed = Math.max(0, accountsFacts.balance('1200'))
  const late = db.customers.map((c) => ({ c, m: customerMoney(c.id) })).filter((x) => x.m.overdue > 0).sort((a, b) => b.m.overdue - a.m.overdue)
  const overdue = late.reduce((sum, x) => sum + x.m.overdue, 0)
  const hand = ['1100', '1110', '1120', '1130'].map((code) => ({ label: accountsFacts.accountName(code, s.lang), value: accountsFacts.balance(code) }))
  const weOwe = Math.max(0, -accountsFacts.balance('2100'))
  const { n } = s
  const status = tone(overdue > 0 && overdue > owed * 0.25, overdue > 0)
  const district = (districtId: string) => areaRec(districtId)?.[s.lang === 'bn' ? 'nameBn' : 'name'] ?? ''
  return {
    status,
    headline: s.t(`Customers owe ${s.money(owed)}; ${s.money(overdue)} of it is overdue.`, `গ্রাহকদের কাছে পাওনা ${s.money(owed)}; এর মধ্যে ${s.money(overdue)} মেয়াদোত্তীর্ণ।`),
    facts: [
      fact(s.t('Customers owe', 'গ্রাহকের কাছে পাওনা'), s.money(owed)),
      fact(s.t('Overdue', 'মেয়াদোত্তীর্ণ'), s.money(overdue), overdue > 0 && status),
      fact(s.t('Cash, bank and wallets', 'নগদ, ব্যাংক ও ওয়ালেটে'), s.money(hand.reduce((sum, x) => sum + x.value, 0))),
      fact(s.t('We owe suppliers', 'সরবরাহকারীর পাওনা'), s.money(weOwe)),
    ],
    todo: overdue
      ? [{ area: 'money', tone: status, title: s.t(`${s.money(overdue)} overdue from ${n(late.length)} ${many(late.length, 'customer', 'customers')}`, `${n(late.length)} জন গ্রাহকের কাছে ${s.money(overdue)} মেয়াদোত্তীর্ণ`), note: late.slice(0, 2).map((x) => x.c.name).join(', '), to: SCREEN.money.to }]
      : [],
    blocks: [
      ...(late.length ? [{ kind: 'list' as const, title: s.t('Most overdue', 'সবচেয়ে বেশি মেয়াদোত্তীর্ণ'), items: late.slice(0, 5).map((x) => ({ title: x.c.name, note: `${district(x.c.districtId)} · ${s.money(x.m.overdue)}`, to: '/crm/customers' })) }] : []),
      { kind: 'bars', title: s.t('Money in hand', 'হাতে থাকা টাকা'), items: hand.map((x) => ({ label: x.label, value: Math.max(0, x.value), text: s.money(x.value) })) },
    ],
  }
}

function crm(s: Say): Detail {
  const calls = crmFacts.callCount(null, TODAY, TODAY)
  const lateLeads = crmFacts.overdueLeads()
  const due = crmFacts.dueToReorder()
  const { n } = s
  return {
    status: tone(false, lateLeads > 0),
    headline: s.t(
      `${n(calls)} ${many(calls, 'call', 'calls')} made today; ${n(due.length)} regular ${many(due.length, 'buyer is', 'buyers are')} due to order again.`,
      `আজ ${n(calls)}টি কল হয়েছে; ${n(due.length)} জন নিয়মিত ক্রেতার আবার অর্ডারের সময় হয়েছে।`,
    ),
    facts: [
      fact(s.t('Calls today', 'আজকের কল'), n(calls)),
      fact(s.t('Follow-ups late', 'দেরি হওয়া ফলো-আপ'), n(lateLeads), lateLeads > 0 && 'watch'),
      fact(s.t('Buyers due again', 'আবার কেনার সময় হয়েছে'), n(due.length)),
    ],
    todo: [],
    blocks: [
      { kind: 'trend', title: s.t('Calls, last 7 days', 'কল, গত ৭ দিন'), points: lastDays(7).map((d) => { const count = crmFacts.callCount(null, d, d); return { label: formatWeekday(d, s.lang), value: count, text: n(count) } }) },
      ...(due.length ? [{ kind: 'list' as const, title: s.t('Who to call', 'কাকে কল করবেন'), items: due.slice(0, 5).map((b) => ({ title: b.name, note: s.t(`buys every ${n(b.every)} days · ${n(b.lateBy)} days late`, `প্রতি ${n(b.every)} দিনে কেনেন · ${n(b.lateBy)} দিন দেরি`), to: '/crm/my-day' })) }] : []),
    ],
  }
}

function sowing(s: Say): Detail {
  const open = sowingWindows.map((w) => windowOut(w, s.lang)).filter((w) => w.orderable)
  const closing = open.filter((w) => daysBetween(TODAY, w.closesOn) <= 14).sort((a, b) => a.closesOn.localeCompare(b.closesOn))
  const { n } = s
  return {
    status: tone(false, closing.length > 0),
    headline: s.t(
      `${n(open.length)} sowing ${many(open.length, 'window is', 'windows are')} open; ${n(closing.length)} ${many(closing.length, 'closes', 'close')} within two weeks.`,
      `${n(open.length)}টি বপন মৌসুম খোলা; ${n(closing.length)}টি দুই সপ্তাহে বন্ধ হবে।`,
    ),
    facts: [fact(s.t('Open windows', 'খোলা মৌসুম'), n(open.length)), fact(s.t('Closing in 14 days', '১৪ দিনে বন্ধ'), n(closing.length), closing.length > 0 && 'watch')],
    todo: [],
    blocks: closing.length
      ? [{ kind: 'list', title: s.t('Closing soon', 'শিগগির বন্ধ'), items: closing.slice(0, 6).map((w) => ({ title: `${w.crop.name} ${w.variety.name}`, note: `${w.district.name} · ${s.t('orders until', 'অর্ডার চলবে')} ${s.day(w.closesOn)}`, to: SCREEN.sowing.to })) }]
      : [],
  }
}

function team(s: Say, session: MockSession): Detail {
  const seesHr = session.can('hr.view')
  const seesTasks = session.can('tasks.view')
  const today = workFacts.attendanceOn(TODAY)
  const tasks = workFacts.tasks()
  const claims = seesHr ? workFacts.pendingClaims() : []
  const late = seesTasks ? tasks.overdue : []
  const { n } = s
  const STATUS: Record<string, [string, string]> = { todo: ['To do', 'করতে হবে'], in_progress: ['Doing', 'চলছে'], submitted: ['To check', 'যাচাই বাকি'], done: ['Done', 'শেষ'] }
  const parts = [
    seesHr ? s.t(`${n(today.present)} of ${n(today.people)} staff are in today`, `আজ ${n(today.people)} জনের মধ্যে ${n(today.present)} জন উপস্থিত`) : '',
    seesTasks ? s.t(`${n(late.length)} ${many(late.length, 'task is', 'tasks are')} late`, `${n(late.length)}টি কাজ দেরিতে`) : '',
  ].filter(Boolean)
  return {
    status: tone(false, late.length > 0 || claims.length > 0),
    headline: `${parts.join(s.t('; ', '; '))}${s.t('.', '।')}`,
    facts: [
      ...(seesHr ? [fact(s.t('In today', 'আজ উপস্থিত'), `${n(today.present)}/${n(today.people)}`)] : []),
      ...(seesTasks ? [fact(s.t('Late tasks', 'দেরি হওয়া কাজ'), n(late.length), late.length > 0 && 'watch')] : []),
      ...(seesHr ? [fact(s.t('Claims waiting', 'অপেক্ষমাণ দাবি'), n(claims.length), claims.length > 0 && 'watch')] : []),
    ],
    todo: [],
    blocks: [
      ...(seesTasks ? [{ kind: 'bars' as const, title: s.t('Tasks by stage', 'ধাপ অনুযায়ী কাজ'), items: tasks.byStatus.map((x) => ({ label: pick(s, STATUS[x.status]), value: x.count, text: n(x.count) })) }] : []),
      ...(late.length ? [{ kind: 'list' as const, title: s.t('Late tasks', 'দেরি হওয়া কাজ'), items: late.slice(0, 5).map((t) => ({ title: t.title, note: `${t.owner} · ${s.t('was due', 'শেষ তারিখ ছিল')} ${s.day(t.due)}`, tone: 'watch' as const, to: SCREEN.team.to })) }] : []),
    ],
  }
}

function system(s: Say, session: MockSession): Detail {
  const seesHealth = session.can('platform.modules')
  const seesLogs = session.can('platform.logs')
  const down = seesHealth ? health.filter((h) => h.status === 'down') : []
  const off = seesHealth ? health.filter((h) => h.status === 'off') : []
  const working = health.filter((h) => h.status === 'working').length
  const recent = seesLogs ? db.activity.filter((a) => dhakaDay(a.at) >= addDays(TODAY, -1)) : []
  const unknown = recent.filter((a) => !KNOWN_COMPUTERS.has(a.computer))
  const refused = recent.filter((a) => a.refused)
  const people = [...new Set(unknown.map((a) => a.officer))]
  const { n } = s
  const name = (key: string) => (PART[key] ? pick(s, PART[key]) : key)
  const when = (iso: string) => (dhakaDay(iso) === TODAY ? formatTime(iso, s.lang) : `${s.day(dhakaDay(iso))}, ${formatTime(iso, s.lang)}`)
  // Built from the record, not its note, so it reads in the asker's language.
  const downNote = (since: string, queue: number | null) =>
    s.t(`Not answering since ${when(since)}${queue ? `; ${n(queue)} waiting to retry` : ''}`, `${when(since)} থেকে সাড়া দিচ্ছে না${queue ? `; ${n(queue)}টি আবার চেষ্টার অপেক্ষায়` : ''}`)
  const todo: AgentTodo[] = [
    ...down.map((h): AgentTodo => ({ area: 'system', tone: 'act', title: s.t(`${name(h.key)} is not working`, `${name(h.key)} কাজ করছে না`), note: downNote(h.since, h.queue), to: SCREEN.system.to })),
    ...people.map((officer): AgentTodo => {
      const first = unknown.filter((a) => a.officer === officer).at(-1)!
      return {
        area: 'system',
        tone: 'act',
        title: s.t(`${officer} used an unknown computer`, `${officer} অচেনা কম্পিউটার ব্যবহার করেছেন`),
        note: `${first.computer} · ${s.day(dhakaDay(first.at))}, ${formatTime(first.at, s.lang)}`,
        to: `/settings/activity?tab=replay&officer=${encodeURIComponent(officer)}&day=${dhakaDay(first.at)}`,
      }
    }),
  ]
  const problems = [
    down.length ? s.t(`${down.map((h) => name(h.key)).join(', ')} ${many(down.length, 'is', 'are')} not working`, `${down.map((h) => name(h.key)).join(', ')} কাজ করছে না`) : '',
    people.length ? s.t(`${n(people.length)} ${many(people.length, 'person', 'people')} signed in from an unknown computer since yesterday`, `গতকাল থেকে ${n(people.length)} জন অচেনা কম্পিউটার থেকে লগইন করেছেন`) : '',
  ].filter(Boolean)
  return {
    status: tone(down.length > 0 || unknown.length > 0, off.length > 0 || refused.length > 0),
    headline: problems.length ? `${problems.join('; ')}${s.t('.', '।')}` : s.t('All modules and workers are working, and no one used an unknown computer.', 'সব মডিউল ও ওয়ার্কার কাজ করছে; কেউ অচেনা কম্পিউটার ব্যবহার করেননি।'),
    facts: [
      ...(seesHealth ? [fact(s.t('Working', 'কাজ করছে'), `${n(working)}/${n(health.length)}`), fact(s.t('Not working', 'কাজ করছে না'), n(down.length), down.length > 0 && 'act')] : []),
      ...(seesLogs ? [fact(s.t('Refused requests, 2 days', 'প্রত্যাখ্যাত অনুরোধ, ২ দিন'), n(refused.length), refused.length > 0 && 'watch'), fact(s.t('Unknown computers, 2 days', 'অচেনা কম্পিউটার, ২ দিন'), n(new Set(unknown.map((a) => a.computer)).size), unknown.length > 0 && 'act')] : []),
    ],
    todo,
    blocks: todo.length ? [{ kind: 'list', title: s.t('Needs a look', 'দেখা দরকার'), items: todo.map((x) => ({ title: x.title, note: x.note, tone: x.tone, to: x.to })) }] : [],
  }
}

function detail(a: AgentArea, s: Say, session: MockSession): Detail {
  switch (a) {
    case 'purchase': return purchase(s)
    case 'quality': return quality(s)
    case 'stock': return stock(s)
    case 'packing': return packing(s)
    case 'shown': return shown(s)
    case 'sales': return sales(s)
    case 'dispatch': return dispatch(s)
    case 'money': return money(s)
    case 'crm': return crm(s)
    case 'sowing': return sowing(s)
    case 'team': return team(s, session)
    case 'system': return system(s, session)
  }
}

// ---------------------------------------------------------------- the review and its diagram

const RANK: Record<AgentTone, number> = { act: 0, watch: 1, good: 2 }

function approvalsTodo(s: Say, session: MockSession): AgentTodo[] {
  if (!session.can('tasks.approve')) return []
  const pending = db.approvals.filter((a) => a.status === 'pending' && a.requestedById !== session.staff.id)
  if (!pending.length) return []
  const kinds = new Map<string, number>()
  for (const a of pending) kinds.set(a.kind, (kinds.get(a.kind) ?? 0) + 1)
  return [{
    area: 'team',
    tone: 'act',
    title: s.t(`${s.n(pending.length)} ${many(pending.length, 'request waits', 'requests wait')} for your decision`, `${s.n(pending.length)}টি অনুরোধ আপনার সিদ্ধান্তের অপেক্ষায়`),
    note: [...kinds].sort((x, y) => y[1] - x[1]).map(([kind, count]) => `${pick(s, KIND[kind] ?? [kind, kind])} ${s.n(count)}`).join(', '),
    to: '/dashboard/approvals',
  }]
}

function flows(s: Say, session: MockSession): AgentFlow[] {
  const { n } = s
  const ships = purchasingFacts.shipmentsOnTheWay()
  const lateShips = ships.filter((x) => x.eta && x.eta < TODAY && x.stage !== 'released').length
  const retest = db.lots.filter((l) => l.status === 'open' && (latestTest(l.id)?.retestOn ?? '9999') <= addDays(TODAY, 7))
  const retestLate = retest.filter((l) => latestTest(l.id)!.retestOn < TODAY).length
  const jobs = db.packingJobs.filter((j) => j.status === 'open')
  const packed = packedLately()
  const selling = db.items.filter((it) => shownFor(it.id, 'staff-9') > 0).length
  const hidden = db.items.filter((it) => realStock(it.id) > 0 && shownFor(it.id, 'staff-9') <= 0).length
  const openWindows = sowingWindows.map((w) => windowOut(w, s.lang)).filter((w) => w.orderable)
  const closing = openWindows.filter((w) => daysBetween(TODAY, w.closesOn) <= 14).length
  const calls = crmFacts.callCount(null, TODAY, TODAY)
  const live = db.parcels.filter((p) => !['delivered', 'returned', 'cancelled', 'partial'].includes(p.stage))
  const waiting = live.filter((p) => p.stage === 'waiting' || p.stage === 'printed' || p.stage === 'packed').length
  const failed = live.filter((p) => p.booking === 'failed').length
  const cod = db.parcels.filter((p) => p.codCollected > 0 && !p.settlementId).length
  const all: AgentFlow[] = [
    { from: 'purchase', to: 'quality', count: ships.length, label: s.t(`${n(ships.length)} ${many(ships.length, 'shipment', 'shipments')} on the way`, `${n(ships.length)}টি শিপমেন্ট পথে`), tone: tone(lateShips > 0, false) },
    { from: 'quality', to: 'stock', count: retest.length, label: s.t(`${n(retest.length)} ${many(retest.length, 'lot', 'lots')} to retest within 7 days`, `৭ দিনে ${n(retest.length)}টি লটের পুনঃপরীক্ষা`), tone: tone(retestLate > 0, retest.length > 0) },
    { from: 'stock', to: 'packing', count: jobs.length, label: s.t(`${n(jobs.length)} packing ${many(jobs.length, 'job', 'jobs')} open`, `${n(jobs.length)}টি প্যাকিং কাজ খোলা`), tone: 'good' },
    { from: 'packing', to: 'shown', count: packed, label: s.t(`${n(packed)} packets packed in 30 days`, `৩০ দিনে ${n(packed)} প্যাকেট`), tone: 'good' },
    { from: 'shown', to: 'sales', count: selling, label: s.t(`${n(selling)} items officers can sell`, `অফিসাররা ${n(selling)}টি পণ্য বিক্রি করতে পারেন`), tone: tone(false, hidden > 0) },
    { from: 'sowing', to: 'shown', count: openWindows.length, label: s.t(`${n(openWindows.length)} sowing ${many(openWindows.length, 'window', 'windows')} open`, `${n(openWindows.length)}টি বপন মৌসুম খোলা`), tone: 'good' },
    { from: 'sowing', to: 'crm', count: closing, label: s.t(`${n(closing)} ${many(closing, 'window closes', 'windows close')} within two weeks`, `${n(closing)}টি মৌসুম দুই সপ্তাহে বন্ধ`), tone: tone(false, closing > 0) },
    { from: 'crm', to: 'sales', count: calls, label: s.t(`${n(calls)} ${many(calls, 'call', 'calls')} today`, `আজ ${n(calls)}টি কল`), tone: 'good' },
    { from: 'sales', to: 'dispatch', count: waiting, label: s.t(`${n(waiting)} ${many(waiting, 'parcel waits', 'parcels wait')} to go out`, `${n(waiting)}টি পার্সেল পাঠানোর অপেক্ষায়`), tone: tone(failed > 0, waiting > 15) },
    { from: 'dispatch', to: 'money', count: cod, label: s.t(`${n(cod)} COD ${many(cod, 'parcel', 'parcels')} to settle`, `${n(cod)}টি সিওডি পার্সেলের টাকা নিষ্পত্তি বাকি`), tone: tone(false, cod > 0) },
  ]
  return all.filter((f) => visible(session, f.from) && visible(session, f.to))
}

function review(session: MockSession, lang: Lang): AgentReview {
  const s = sayFor(lang)
  const areas: AgentAreaReview[] = []
  const todo = approvalsTodo(s, session)
  for (const a of ORDER) {
    if (!visible(session, a)) continue
    if (db.modulesOff.has(MODULE[a])) {
      areas.push({ area: a, status: 'off', headline: s.t('Switched off for repair; I can’t read it now.', 'মেরামতের জন্য বন্ধ; এখন পড়া যাচ্ছে না।'), facts: [], to: SCREEN[a].to, ask: pick(s, ASK[a]) })
      continue
    }
    const d = detail(a, s, session)
    areas.push({ area: a, status: d.status, headline: d.headline, facts: d.facts, to: SCREEN[a].to, ask: pick(s, ASK[a]) })
    todo.push(...d.todo)
  }
  todo.sort((x, y) => RANK[x.tone] - RANK[y.tone])
  const urgent = todo.filter((x) => x.tone === 'act').length
  return {
    at: nowIso(),
    headline: urgent
      ? s.t(`${s.n(urgent)} ${many(urgent, 'thing needs', 'things need')} you today.`, `আজ ${s.n(urgent)}টি বিষয়ে আপনাকে দরকার।`)
      : s.t('Nothing urgent today; everything is moving.', 'আজ জরুরি কিছু নেই; সব চলছে।'),
    todo: todo.slice(0, 6),
    areas,
    flows: flows(s, session).filter((f) => !db.modulesOff.has(MODULE[f.from]) && !db.modulesOff.has(MODULE[f.to])),
  }
}

// ---------------------------------------------------------------- chat (FR-INS-05)

/** Checked in this order: specific words before general ones ("customers owe" is money, not calls). */
const TOPICS: Array<[AgentArea | 'brief' | 'approvals', RegExp]> = [
  ['approvals', /approv|decide|decision|sign off|অনুমোদন|সিদ্ধান্ত/i],
  ['brief', /brief|summary|overview|how are we|how is (the )?business|needs? me|what should i|সারাংশ|সারসংক্ষেপ|আজকের অবস্থা|ব্যবসা কেমন|সব কেমন|দেখা দরকার|আমার কী করতে হবে/i],
  ['shown', /shown|officers? (can )?(see|sell)|sold out|দেখানো|অফিসাররা/i],
  ['quality', /retest|germination|quality|\bqc\b|পুনঃপরীক্ষা|অঙ্কুর|মান পরীক্ষা/i],
  ['packing', /pack|sticker|প্যাক|স্টিকার/i],
  ['dispatch', /dispatch|courier|parcel|pathao|deliver|stuck|ডিসপ্যাচ|কুরিয়ার|পার্সেল|ডেলিভারি|আটকে/i],
  ['purchase', /import|\blcs?\b|shipment|purchase|supplier|আমদানি|এলসি|ক্রয়|শিপমেন্ট/i],
  ['money', /money|cash|bank|\bowes?\b|overdue|receivable|collect|payment|\bpaid\b|\bdue\b|bkash|nagad|টাকা|ব্যাংক|বকেয়া|পাওনা|আদায়|পেমেন্ট|বিকাশ/i],
  ['sowing', /\bsow|window|season|calendar|বপন|মৌসুম|ক্যালেন্ডার/i],
  ['team', /team|staff|attendance|absent|task|claim|target|\bhr\b|people|কর্মী|হাজিরা|দল|কাজ|দাবি|লক্ষ্য/i],
  ['system', /system|health|module|secur|unknown computer|activity|\blogs?\b|hack|সিস্টেম|মডিউল|নিরাপ|অচেনা কম্পিউটার/i],
  ['crm', /\bcalls?\b|lead|phone|crm|customer|buyer|কল|লিড|ফোন|গ্রাহক|ক্রেতা/i],
  ['stock', /stock|seed|\bkg\b|\blots?\b|run out|left|স্টক|বীজ|লট|কেজি|বাকি/i],
  ['sales', /sale|sell|sold|order|revenue|channel|বিক্রি|অর্ডার|আয়/i],
]

/** "What about this screen?" takes its meaning from the screen the asker is on. */
const HERE = /\b(here|this (screen|page))\b|এখানে|এই (পাতা|স্ক্রিন|পেজ)/i
const PAGE_AREA: Array<[string, AgentArea]> = [
  ['/purchase', 'purchase'], ['/lots/quality', 'quality'], ['/lots/recall', 'quality'], ['/lots/shown-stock', 'shown'], ['/lots', 'stock'],
  ['/packing', 'packing'], ['/sales/dispatch', 'dispatch'], ['/woo/cod', 'dispatch'], ['/sales', 'sales'], ['/woo', 'sales'],
  ['/accounts', 'money'], ['/crm', 'crm'], ['/sowing', 'sowing'], ['/hr', 'team'], ['/dashboard/approvals', 'team'], ['/settings', 'system'],
]

function topicOf(text: string, page: string | undefined): AgentArea | 'brief' | 'approvals' | null {
  const hit = TOPICS.find(([, re]) => re.test(text))?.[0]
  if (hit) return hit
  if (page && HERE.test(text)) return PAGE_AREA.find(([prefix]) => page === prefix || page.startsWith(`${prefix}/`) || page.startsWith(`${prefix}?`))?.[1] ?? 'brief'
  return null
}

function answer(session: MockSession, lang: Lang, text: string, page: string | undefined): AgentReply {
  const s = sayFor(lang)
  const base = { id: newId('ag'), at: nowIso() }
  const asks = (areas: Array<AgentArea | 'brief'>) => areas.filter((a) => a === 'brief' || visible(session, a)).map((a) => pick(s, ASK[a]))
  const topic = topicOf(text, page)

  if (topic === 'brief') {
    const r = review(session, lang)
    const count = (st: AgentAreaReview['status']) => r.areas.filter((a) => a.status === st).length
    return {
      ...base,
      area: null,
      text: `${r.headline} ${s.t(`${s.n(count('act'))} parts need action, ${s.n(count('watch'))} to watch and ${s.n(count('good'))} are fine.`, `${s.n(count('act'))}টি অংশে এখনই কাজ দরকার, ${s.n(count('watch'))}টিতে নজর রাখুন, ${s.n(count('good'))}টি ঠিক আছে।`)}`,
      blocks: [
        ...(r.todo.length ? [{ kind: 'list' as const, title: s.t('Needs you', 'আপনার দেখা দরকার'), items: r.todo.map((x) => ({ title: x.title, note: x.note, tone: x.tone, to: x.to })) }] : []),
        { kind: 'facts', items: r.areas.map((a) => fact(pick(s, NAME[a.area]), pick(s, STATUS_WORD[a.status]), a.status === 'off' ? 'watch' : a.status !== 'good' && a.status)) },
      ],
      links: session.can('tasks.view') ? [{ label: s.t('Open the approval inbox', 'অনুমোদন ইনবক্স খুলুন'), to: '/dashboard/approvals' }] : [],
      follow: r.areas.filter((a) => a.status === 'act').map((a) => a.ask).slice(0, 3),
    }
  }

  if (topic === 'approvals') {
    if (!session.can('tasks.view')) return { ...base, area: null, text: s.t('You can’t see approvals, so I can’t answer that.', 'আপনি অনুমোদন দেখতে পারেন না, তাই এর উত্তর দিতে পারছি না।'), blocks: [], links: [], follow: asks(['brief']) }
    const pending = db.approvals.filter((a) => a.status === 'pending').sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
    return {
      ...base,
      area: 'team',
      text: pending.length
        ? s.t(`${s.n(pending.length)} ${many(pending.length, 'request waits', 'requests wait')} for a decision; the oldest is from ${s.day(dhakaDay(pending[0].requestedAt))}.`, `${s.n(pending.length)}টি অনুরোধ সিদ্ধান্তের অপেক্ষায়; সবচেয়ে পুরোনোটি ${s.day(dhakaDay(pending[0].requestedAt))} তারিখের।`)
        : s.t('No request is waiting for a decision.', 'কোনো অনুরোধ সিদ্ধান্তের অপেক্ষায় নেই।'),
      blocks: pending.length
        ? [{
            kind: 'list',
            title: s.t('Oldest first', 'পুরোনোগুলো আগে'),
            items: pending.slice(0, 6).map((a) => ({
              title: `${pick(s, KIND[a.kind] ?? [a.kind, a.kind])} ${a.ref}`,
              note: [a.notes[lang][0], a.amount !== undefined ? s.money(a.amount) : a.figure?.[lang]].filter(Boolean).join(' · '),
              to: '/dashboard/approvals',
            })),
          }]
        : [],
      links: [{ label: s.t('Open the approval inbox', 'অনুমোদন ইনবক্স খুলুন'), to: '/dashboard/approvals' }],
      follow: asks(['brief', 'sales']),
    }
  }

  if (topic) {
    const screen = SCREEN[topic]
    if (!visible(session, topic)) {
      return { ...base, area: topic, text: s.t(`You can’t see ${screen.en} records, so I can’t answer that.`, `আপনি ${screen.bn}-এর রেকর্ড দেখতে পারেন না, তাই এর উত্তর দিতে পারছি না।`), blocks: [], links: [], follow: asks(['brief']) }
    }
    if (db.modulesOff.has(MODULE[topic])) {
      return { ...base, area: topic, text: s.t('That part is switched off for repair, so I can’t read it now.', 'ওই অংশটি মেরামতের জন্য বন্ধ, তাই এখন পড়তে পারছি না।'), blocks: [], links: [], follow: asks(['brief']) }
    }
    const d = detail(topic, s, session)
    return {
      ...base,
      area: topic,
      text: d.headline,
      blocks: [{ kind: 'facts', items: d.facts }, ...d.blocks],
      links: [{ label: s.t(`Open ${screen.en}`, `${screen.bn} খুলুন`), to: screen.to }],
      follow: asks(RELATED[topic]),
    }
  }

  return {
    ...base,
    area: null,
    text: s.t(
      'I answer questions about sales, dispatch, stock, money, calls, imports, packing, sowing, the team and the system. I only read the records you may see; I never change anything.',
      'আমি বিক্রি, ডিসপ্যাচ, স্টক, টাকা, কল, আমদানি, প্যাকিং, বপন, দল ও সিস্টেম নিয়ে প্রশ্নের উত্তর দিই। আমি শুধু আপনার দেখার অনুমতি থাকা রেকর্ড পড়ি; কিছুই বদলাই না।',
    ),
    blocks: [],
    links: [],
    follow: asks(['brief', 'sales', 'dispatch', 'money']),
  }
}

/** Every question and its answer is kept (FR-INS-05); the activity log shows the question. */
const kept: Array<{ at: string; by: string; question: string; area: AgentArea | null; answer: string }> = []

function aiCheck(text: string) {
  const ai = health.find((h) => h.key === 'ai')
  if (/ai\s*off/i.test(text) || (ai && ai.status !== 'working')) fail(503, 'AI_OFF', 'The AI computer is not connected.')
}

// ---------------------------------------------------------------- routes

const AGENT = { view: 'insights.agent' }

export const agentRoutes = [
  // Works from records alone, so it still answers when the AI computer is off (FR-INS-06).
  route('get', '/api/insights/agent/review', 'insights', ({ session, lang }) => review(session, lang), AGENT),

  route('post', '/api/insights/agent/ask', 'insights', async ({ session, lang, body }) => {
    const input = await body<Partial<AgentQuestion>>()
    const text = String(input.text ?? '').trim()
    check({ text: !text ? 'Ask a question.' : text.length > 500 ? 'Keep the question under 500 characters.' : false })
    aiCheck(text)
    logActivity(session.staff.name, 'ask', `AI agent: “${text.length > 90 ? `${text.slice(0, 90)}…` : text}”`)
    const reply = answer(session, lang, text, typeof input.page === 'string' ? input.page : undefined)
    kept.unshift({ at: reply.at, by: session.staff.name, question: text, area: reply.area, answer: reply.text })
    if (kept.length > 500) kept.length = 500
    return reply
  }, AGENT),

  // The office AI computer turns speech into text (Whisper, as for calls in FR-INS-07). The demo has none.
  route('post', '/api/insights/agent/listen', 'insights', () => {
    aiCheck('')
    fail(503, 'NOT_IN_DEMO', 'Speech-to-text runs on the office AI computer, which this demo does not have.')
  }, AGENT),
]
