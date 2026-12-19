/**
 * Fills the demo store with one coherent business: every packet traces to a batch, bag,
 * lot and arrival; every sale took real packets FIFO; every event posted balanced journals.
 * The same seed gives the same data on every load.
 */
import type { CustomerCategory } from '@/api/types'
import { addDays, dhakaDay } from '@/i18n/format'
import {
  bagMg,
  byId,
  customerMoney,
  daysAgo,
  db,
  docNo,
  isoAt,
  item,
  itemName,
  lot,
  mg,
  moveBulk,
  moveItem,
  newId,
  orderTotal,
  postJournal,
  realStock,
  sellingBatches,
  TODAY,
  YEAR,
  type ActivityRec,
  type BatchRec,
  type CustomerRec,
  type OrderRec,
  type ParcelRec,
} from './db'
import { seeded } from './rng'

const r = seeded(20261218)
const OWNER = 'staff-1'

// ---------------------------------------------------------------- people (FR-PLT-01 to 03)

const STAFF: Array<[string, string, string, string]> = [
  ['Tariqul Islam', 'tariqul', 'MD', 'Kalyanpur HQ'],
  ['Ibrahim Khalil', 'ibrahim', 'Operations Head', 'Kalyanpur HQ'],
  ['Shafiqul Alam', 'officer', 'Call Centre Officer', 'Kalyanpur HQ'],
  ['Nasrin Akter', 'nasrin', 'Call Centre Head', 'Kalyanpur HQ'],
  ['Rafiq Hasan', 'rafiq', 'Sales Coordinator', 'Kalyanpur HQ'],
  ['Mahmuda Khatun', 'mahmuda', 'Accounts Officer', 'Kalyanpur HQ'],
  ['Kamrul Hossain', 'kamrul', 'Dispatch Officer', 'Kalyanpur HQ'],
  ['Abdul Karim', 'karim', 'Packing Supervisor', 'Savar Store'],
  ['Sumaiya Rahman', 'sumaiya', 'Call Centre Officer', 'Kalyanpur HQ'],
  ['Jahid Hasan', 'jahid', 'Call Centre Officer', 'Kalyanpur HQ'],
  ['Mizanur Rahman', 'mizan', 'Field Officer', 'Rajshahi'],
  ['Habibur Rahman', 'habib', 'Field Officer', 'Bogura'],
  ['Rubina Yasmin', 'rubina', 'QC Officer', 'Savar Store'],
  ['Anwar Hossain', 'anwar', 'Purchase Officer', 'Kalyanpur HQ'],
  ['Selina Parvin', 'selina', 'HR & Admin Officer', 'Kalyanpur HQ'],
  ['Faruk Ahmed', 'faruk', 'Field Officer', 'Jashore'],
  ['Delwar Hossain', 'delwar', 'Store Keeper', 'Savar Store'],
  ['Popy Sultana', 'popy', 'Call Centre Officer', 'Kalyanpur HQ'],
]

export const PERMISSION_CATALOG: Array<{ module: string; actions: string[] }> = [
  { module: 'platform', actions: ['settings', 'staff', 'modules', 'logs'] },
  { module: 'masters', actions: ['view', 'edit', 'approve_customer', 'full_numbers', 'view_source'] },
  { module: 'stock', actions: ['view', 'edit'] },
  { module: 'availability', actions: ['view', 'manage', 'sowing'] },
  { module: 'purchasing', actions: ['view', 'edit', 'view_suppliers', 'view_costs'] },
  { module: 'sales', actions: ['view', 'create', 'confirm'] },
  { module: 'dispatch', actions: ['view', 'edit'] },
  { module: 'accounts', actions: ['view', 'post', 'reconcile', 'close_month'] },
  { module: 'crm', actions: ['view', 'edit', 'lists', 'reports'] },
  { module: 'tasks', actions: ['view', 'edit', 'approve', 'targets'] },
  { module: 'hr', actions: ['view', 'edit', 'approve'] },
  { module: 'messaging', actions: ['templates'] },
  { module: 'reports', actions: ['export'] },
  { module: 'insights', actions: ['view', 'ai', 'agent'] },
]

const ROLES: Array<[string, string, string[]]> = [
  ['role-owner', 'Owner', ['*']],
  ['role-ops', 'Operations head', ['sales.view', 'sales.create', 'sales.confirm', 'dispatch.view', 'dispatch.edit', 'stock.view', 'stock.edit', 'availability.view', 'availability.manage', 'availability.sowing', 'masters.view', 'masters.edit', 'masters.approve_customer', 'masters.full_numbers', 'purchasing.view', 'tasks.view', 'tasks.edit', 'tasks.approve', 'tasks.targets', 'reports.export', 'insights.view', 'crm.view', 'crm.reports']],
  ['role-cc-head', 'Call centre head', ['sales.view', 'sales.create', 'sales.confirm', 'crm.view', 'crm.edit', 'crm.lists', 'crm.reports', 'masters.view', 'masters.edit', 'masters.full_numbers', 'availability.view', 'tasks.view', 'tasks.edit', 'tasks.approve', 'reports.export', 'messaging.templates', 'insights.view']],
  ['role-cc', 'Call centre officer', ['sales.view', 'sales.create', 'crm.view', 'crm.edit', 'masters.view', 'availability.view', 'tasks.view', 'tasks.edit', 'dispatch.view', 'insights.view']],
  ['role-field', 'Field officer', ['sales.view', 'sales.create', 'crm.view', 'masters.view', 'availability.view', 'tasks.view', 'tasks.edit']],
  ['role-accounts', 'Accounts', ['accounts.view', 'accounts.post', 'accounts.reconcile', 'accounts.close_month', 'sales.view', 'dispatch.view', 'purchasing.view', 'purchasing.view_costs', 'purchasing.view_suppliers', 'hr.view', 'reports.export', 'masters.view']],
  ['role-dispatch', 'Dispatch', ['dispatch.view', 'dispatch.edit', 'sales.view', 'masters.view', 'masters.full_numbers']],
  ['role-store', 'Store & packing', ['stock.view', 'stock.edit', 'purchasing.view', 'masters.view']],
  ['role-qc', 'Quality control', ['stock.view', 'purchasing.view', 'purchasing.edit', 'masters.view']],
  ['role-purchase', 'Purchase', ['purchasing.view', 'purchasing.edit', 'purchasing.view_suppliers', 'purchasing.view_costs', 'stock.view', 'masters.view']],
  ['role-hr', 'HR & admin', ['hr.view', 'hr.edit', 'tasks.view', 'tasks.edit', 'masters.view']],
]

const STAFF_ROLE = ['role-owner', 'role-ops', 'role-cc', 'role-cc-head', 'role-ops', 'role-accounts', 'role-dispatch', 'role-store', 'role-cc', 'role-cc', 'role-field', 'role-field', 'role-qc', 'role-purchase', 'role-hr', 'role-field', 'role-store', 'role-cc']

const TEAMS: Array<[string, string, string | null, string | null]> = [
  ['team-hq', 'Bizpata HQ', null, 'staff-1'],
  ['team-sales', 'Sales', 'team-hq', 'staff-5'],
  ['team-cc', 'Call centre', 'team-sales', 'staff-4'],
  ['team-cc-retail', 'Retail desk', 'team-cc', 'staff-9'],
  ['team-cc-wholesale', 'Wholesale desk', 'team-cc', 'staff-10'],
  ['team-field', 'Field force', 'team-sales', 'staff-5'],
  ['team-ops', 'Operations', 'team-hq', 'staff-2'],
  ['team-store', 'Store & packing', 'team-ops', 'staff-8'],
  ['team-dispatch', 'Dispatch', 'team-ops', 'staff-7'],
  ['team-accounts', 'Accounts & HR', 'team-hq', 'staff-6'],
]

const STAFF_TEAM = ['team-hq', 'team-ops', 'team-cc-retail', 'team-cc', 'team-sales', 'team-accounts', 'team-dispatch', 'team-store', 'team-cc-retail', 'team-cc-wholesale', 'team-field', 'team-field', 'team-store', 'team-ops', 'team-accounts', 'team-field', 'team-store', 'team-cc-retail']

// ---------------------------------------------------------------- places (FR-MST-03, 05)

const DIVISIONS: Array<[string, string, Array<[string, string]>]> = [
  ['Rajshahi', 'রাজশাহী', [['Rajshahi', 'রাজশাহী'], ['Bogura', 'বগুড়া'], ['Natore', 'নাটোর']]],
  ['Khulna', 'খুলনা', [['Jashore', 'যশোর'], ['Kushtia', 'কুষ্টিয়া']]],
  ['Dhaka', 'ঢাকা', [['Tangail', 'টাঙ্গাইল'], ['Gazipur', 'গাজীপুর']]],
  ['Chattogram', 'চট্টগ্রাম', [['Cumilla', 'কুমিল্লা'], ['Chattogram', 'চট্টগ্রাম']]],
  ['Rangpur', 'রংপুর', [['Rangpur', 'রংপুর'], ['Dinajpur', 'দিনাজপুর']]],
  ['Mymensingh', 'ময়মনসিংহ', [['Mymensingh', 'ময়মনসিংহ']]],
  ['Sylhet', 'সিলেট', [['Sylhet', 'সিলেট']]],
  ['Barishal', 'বরিশাল', [['Barishal', 'বরিশাল']]],
]

/** Territory officers: field officers for their regions, call centre desks elsewhere. */
const TERRITORY_OFFICER: Record<string, string> = {
  Rajshahi: 'staff-11', Natore: 'staff-11', Bogura: 'staff-12', Rangpur: 'staff-12', Dinajpur: 'staff-12',
  Jashore: 'staff-16', Kushtia: 'staff-16', Barishal: 'staff-16',
}

// ---------------------------------------------------------------- products (FR-MST-04)

const CROPS: Array<[string, string, string, number]> = [
  // id, name, Bangla, MRP taka per gram
  ['crop-cu', 'Cucumber', 'শসা', 15],
  ['crop-ch', 'Chili', 'মরিচ', 22],
  ['crop-bg', 'Bottle gourd', 'লাউ', 8],
  ['crop-pu', 'Pumpkin', 'মিষ্টি কুমড়া', 12],
  ['crop-me', 'Melon', 'বাঙ্গি', 25],
  ['crop-to', 'Tomato', 'টমেটো', 30],
  ['crop-bi', 'Bitter gourd', 'করলা', 9],
  ['crop-wa', 'Watermelon', 'তরমুজ', 10],
  ['crop-ok', 'Okra', 'ঢেঁড়স', 1.2],
  ['crop-br', 'Brinjal', 'বেগুন', 18],
  ['crop-ra', 'Red amaranth', 'লালশাক', 0.6],
]

const SUPPLIERS: Array<[string, string]> = [
  ['sup-1', 'Green Valley Seeds (Thailand)'],
  ['sup-2', 'Sunrise Agro Genetics (India)'],
  ['sup-3', 'Lotus Seed Co. (China)'],
  ['sup-4', 'Delta Hybrid Seeds (Vietnam)'],
]

// id, crop, name, supplier code, supplier, cost per kg (taka)
const VARIETIES: Array<[string, string, string, string, string, number]> = [
  ['v-cu1', 'crop-cu', 'Beauty Super', 'GV-C114', 'sup-1', 9200],
  ['v-cu2', 'crop-cu', 'Crispy', 'SA-C07', 'sup-2', 7800],
  ['v-ch1', 'crop-ch', 'Ulka', 'LT-H08', 'sup-3', 13500],
  ['v-ch2', 'crop-ch', 'Bijli', 'SA-H22', 'sup-2', 11800],
  ['v-bg1', 'crop-bg', 'Aqaba', 'GV-B03', 'sup-1', 4600],
  ['v-pu1', 'crop-pu', 'Aqsa-1', 'DH-P19', 'sup-4', 7100],
  ['v-me1', 'crop-me', 'Honey Gold', 'GV-M11', 'sup-1', 15400],
  ['v-to1', 'crop-to', 'Ruby', 'SA-T31', 'sup-2', 19800],
  ['v-to2', 'crop-to', 'Lal Tara', 'LT-T05', 'sup-3', 16200],
  ['v-bi1', 'crop-bi', 'Tia', 'DH-K12', 'sup-4', 5200],
  ['v-wa1', 'crop-wa', 'Sugar Queen', 'LT-W02', 'sup-3', 5900],
  ['v-ok1', 'crop-ok', 'Sabuj Pari', 'SA-O09', 'sup-2', 640],
  ['v-br1', 'crop-br', 'Shingnath', 'DH-E04', 'sup-4', 10400],
  ['v-ra1', 'crop-ra', 'Lal Teer', 'GV-A01', 'sup-1', 320],
]

// id, crop, selling name, variety packed under it (null: sells other names' packets as an alias), pack sizes, code stem
const SELLING: Array<[string, string, string, string | null, number[], string]> = [
  ['sn-cu1', 'crop-cu', 'Cucumber Beauty Super', 'v-cu1', [10, 25, 50], 'C14'],
  ['sn-cu2', 'crop-cu', 'Cucumber Green Star', 'v-cu1', [10, 25], 'C15'],
  ['sn-cu3', 'crop-cu', 'Cucumber Crispy F1', 'v-cu2', [10, 25], 'C07'],
  ['sn-ch1', 'crop-ch', 'Chili Ulka F1', 'v-ch1', [10, 25], 'U08'],
  ['sn-ch2', 'crop-ch', 'Chili Agni Plus', null, [10], 'U09'],
  ['sn-ch3', 'crop-ch', 'Chili Bijli', 'v-ch2', [10], 'H22'],
  ['sn-bg1', 'crop-bg', 'Bottle Gourd Aqaba', 'v-bg1', [25, 50], 'B03'],
  ['sn-bg2', 'crop-bg', 'Bottle Gourd Lau Sabuj', null, [25], 'B04'],
  ['sn-pu1', 'crop-pu', 'Pumpkin Aqsa-1 F1', 'v-pu1', [10, 50], 'P19'],
  ['sn-me1', 'crop-me', 'Melon Honey Gold', 'v-me1', [10], 'M11'],
  ['sn-to1', 'crop-to', 'Tomato Ruby F1', 'v-to1', [10], 'T31'],
  ['sn-to2', 'crop-to', 'Tomato Lal Tara', 'v-to2', [10], 'T05'],
  ['sn-bi1', 'crop-bi', 'Bitter Gourd Tia', 'v-bi1', [25, 50], 'K12'],
  ['sn-wa1', 'crop-wa', 'Watermelon Sugar Queen', 'v-wa1', [25, 100], 'W02'],
  ['sn-ok1', 'crop-ok', 'Okra Sabuj Pari', 'v-ok1', [100, 500], 'O09'],
  ['sn-br1', 'crop-br', 'Brinjal Shingnath', 'v-br1', [10], 'E04'],
  ['sn-ra1', 'crop-ra', 'Red Amaranth Lal Teer', 'v-ra1', [100, 500], 'A01'],
]

/** Rounds taka to the nearest 5 and returns poisha. */
const price5 = (taka: number) => Math.max(5, Math.round(taka / 5) * 5) * 100

// ---------------------------------------------------------------- customers (FR-MST-01)

const FIRST = ['Abdul', 'Md. Rafiqul', 'Jamal', 'Kamal', 'Shahidul', 'Anisur', 'Nurul', 'Motiur', 'Delowar', 'Golam', 'Harun', 'Azizul', 'Mostafa', 'Shamsul', 'Rezaul', 'Monir', 'Sohel', 'Babul', 'Liton', 'Ruhul', 'Ayesha', 'Shirin', 'Rokeya', 'Hasina']
const LAST = ['Hossain', 'Rahman', 'Islam', 'Uddin', 'Mia', 'Sarkar', 'Mondal', 'Ali', 'Haque', 'Akand', 'Sheikh', 'Pramanik', 'Talukder', 'Khatun', 'Begum']
const SHOPS = ['Beej Bhandar', 'Krishi Ghar', 'Seed House', 'Traders', 'Krishi Bitan', 'Agro Center', 'Bij Bitan', 'Enterprise']

let phoneSerial = 0
function phone(): string {
  phoneSerial++
  const op = r.pick(['3', '4', '5', '7', '8', '9'])
  return `01${op}${String(10000000 + ((phoneSerial * 7919 + r.int(0, 999)) % 89999999)).padStart(8, '0')}`
}

// ---------------------------------------------------------------- seed

export function seed() {
  // People
  STAFF.forEach(([name, login, post, location], i) =>
    db.staff.push({ id: `staff-${i + 1}`, name, login, phone: phone(), riseNovaId: `RN-${1001 + i}`, post, location, active: true }),
  )
  for (const [id, name, permissions] of ROLES) db.roles.push({ id, name, permissions })
  for (const [id, name, parentId, headId] of TEAMS) db.teams.push({ id, name, parentId, headId })
  db.staff.forEach((s, i) => {
    db.assignments.push({ id: newId('as'), staffId: s.id, kind: 'role', refId: STAFF_ROLE[i], areaId: null, from: daysAgo(400 - i * 7), to: null })
    db.assignments.push({ id: newId('as'), staffId: s.id, kind: 'team', refId: STAFF_TEAM[i], areaId: null, from: daysAgo(400 - i * 7), to: null })
  })
  // A past assignment, kept for history (assignments end; nothing is deleted).
  db.assignments.push({ id: newId('as'), staffId: 'staff-9', kind: 'team', refId: 'team-cc-wholesale', areaId: null, from: daysAgo(420), to: daysAgo(260) })

  // Places
  for (const [division, divisionBn, districts] of DIVISIONS) {
    const divisionId = `area-${division.toLowerCase()}`
    db.areas.push({ id: divisionId, level: 'division', name: division, nameBn: divisionBn, parentId: null, officerId: null })
    for (const [district, districtBn] of districts) {
      const key = district.toLowerCase()
      const districtId = `dist-${key}${district === division ? '-d' : ''}`
      db.areas.push({ id: districtId, level: 'district', name: district, nameBn: districtBn, parentId: divisionId, officerId: null })
      db.areas.push({ id: `ar-${key}`, level: 'area', name: `${district} Sadar`, nameBn: `${districtBn} সদর`, parentId: districtId, officerId: null })
      db.areas.push({ id: `ter-${key}`, level: 'territory', name: `${district} Territory`, nameBn: `${districtBn} টেরিটরি`, parentId: `ar-${key}`, officerId: TERRITORY_OFFICER[district] ?? null })
      db.areas.push({ id: `beat-${key}`, level: 'beat', name: `${district} Bazar beat`, nameBn: `${districtBn} বাজার বিট`, parentId: `ter-${key}`, officerId: null })
    }
  }
  const LOCATIONS: Array<[string, string, 'rack' | 'room' | 'cold']> = [
    ['W1-R1', 'Main store, rack 1', 'rack'], ['W1-R2', 'Main store, rack 2', 'rack'], ['W1-R3', 'Main store, rack 3', 'rack'],
    ['W1-R4', 'Main store, rack 4', 'rack'], ['COLD-1', 'Cold room 1', 'cold'], ['COLD-2', 'Cold room 2', 'cold'], ['W2-FL', 'Store 2, floor', 'room'],
  ]
  LOCATIONS.forEach(([code, name, kind], i) => db.locations.push({ id: `loc-${i + 1}`, code, name, kind, active: true }))

  // Products
  for (const [id, name] of SUPPLIERS) db.suppliers.push({ id, name })
  for (const [id, name, nameBn] of CROPS) db.crops.push({ id, name, nameBn })
  for (const [id, cropId, name, code, supplierId] of VARIETIES) db.varieties.push({ id, cropId, name, code, supplierId })
  for (const [id, cropId, name, , sizes, stem] of SELLING) {
    db.sellingNames.push({ id, cropId, name })
    const perGram = CROPS.find((c) => c[0] === cropId)![3]
    for (const size of sizes) {
      const bulk = size >= 100 ? 0.85 : size >= 50 ? 0.9 : size >= 25 ? 0.95 : 1
      const mrp = price5(perGram * size * bulk)
      db.items.push({
        id: `it-${id.slice(3)}-${size}`,
        code: `BP-${stem}-${size}`,
        sellingNameId: id,
        packSize: size,
        mrp,
        retail: Math.min(mrp, price5((mrp / 100) * 0.93)),
        tp: Math.min(mrp, price5((mrp / 100) * 0.8)),
        active: true,
      })
    }
  }

  seedLotsAndPacking()
  seedCustomers()
  seedOrders()
  seedApprovals()
  seedBooks()
  seedLogs()
  // Books are closed through the end of the month before last (FR-ACC-06).
  const [y, m] = TODAY.split('-').map(Number)
  db.closedThrough = new Date(Date.UTC(y, m - 2, 0)).toISOString().slice(0, 10)
  db.closeHistory.push({ at: isoAt(daysAgo(14), 17), action: 'close', through: db.closedThrough, by: 'Mahmuda Khatun', reason: 'Month checked against bank and stock count.' })
}

// ---------------------------------------------------------------- lots, bags, tests, packing (FR-PUR-02, FR-STK)

/** Estimated landed cost per kg, kept for the books (taka). */
export const COST_PER_KG = new Map(VARIETIES.map((v) => [v[0], v[5]]))

function seedLotsAndPacking() {
  let lotSerial = 601
  let bagSerial = 1
  let receiptSerial = 0
  const smallSeed = new Set(['crop-ch', 'crop-to', 'crop-br', 'crop-me'])

  for (const [varietyId, cropId] of VARIETIES) {
    // Two lots per variety: an older one (packed first, FIFO) and a newer one.
    for (const age of [r.int(150, 230), r.int(40, 110)]) {
      const lotId = newId('lot')
      db.lots.push({ id: lotId, lotNo: `L-26${lotSerial++}`, varietyId, status: 'open', statusNote: '' })
      const arrivals = r.chance(0.3) ? 2 : 1
      for (let a = 0; a < arrivals; a++) {
        receiptSerial++
        const date = daysAgo(age - a * 12)
        const arrivalId = newId('arr')
        db.arrivals.push({ id: arrivalId, lotId, receiptId: `gr-${receiptSerial}`, receiptNo: `GR-${YEAR}-${String(receiptSerial).padStart(4, '0')}`, date })
        const bags = r.int(2, 4)
        for (let b = 0; b < bags; b++) {
          const kgEach = smallSeed.has(cropId) ? r.int(4, 12) : cropId === 'crop-ok' || cropId === 'crop-ra' ? r.int(40, 60) : r.int(12, 30)
          const bagId = newId('bag')
          db.bags.push({ id: bagId, bagNo: `BG-${String(bagSerial++).padStart(5, '0')}`, lotId, arrivalId, locationId: `loc-${r.int(1, 7)}`, receivedMg: mg(kgEach), parentBagId: null })
          db.bulkMoves.push({ bagId, mg: mg(kgEach), doc: `GR-${YEAR}-${String(receiptSerial).padStart(4, '0')}`, date })
        }
      }
      // Quality tests (FR-PUR-05).
      // Seed is tested on arrival and retested every 90 days, a few days before it falls due.
      let testedOn = daysAgo(age - 3)
      let germination = 84 + r.int(0, 110) / 10
      for (;;) {
        const retestOn = addDays(testedOn, 90)
        db.tests.push({ id: newId('qt'), lotId, germinationPct: germination, purityPct: 97 + r.int(0, 25) / 10, moisturePct: 5 + r.int(0, 25) / 10, testedOn, tester: 'Rubina Yasmin', retestOn, note: '' })
        if (retestOn > TODAY) break
        testedOn = addDays(retestOn, -r.int(1, 6))
        germination = Math.max(80.5, Math.round((germination - r.int(0, 20) / 10) * 10) / 10)
      }
    }
  }

  // Story lots for the dashboard and QC screens.
  const ulkaNew = db.lots.filter((l) => l.varietyId === 'v-ch1')[1]
  db.tests.push({ id: newId('qt'), lotId: ulkaNew.id, germinationPct: 74.2, purityPct: 98.1, moisturePct: 6.2, testedOn: daysAgo(84), tester: 'Rubina Yasmin', retestOn: daysAgo(-6), note: 'Germination fell; retest before more packing.' })
  const bijliOld = db.lots.filter((l) => l.varietyId === 'v-ch2')[0]
  bijliOld.status = 'stopped'
  bijliOld.statusNote = 'Farmer complaint in Bogura: weak germination. Stopped until the retest.'
  const tomatoOld = db.lots.filter((l) => l.varietyId === 'v-to2')[0]
  db.tests.push({ id: newId('qt'), lotId: tomatoOld.id, germinationPct: 84.5, purityPct: 98.6, moisturePct: 5.8, testedOn: daysAgo(94), tester: 'Rubina Yasmin', retestOn: daysAgo(4), note: '' })
  // The story tests are the latest for their lots: drop the regular ones made after them.
  for (const [lotId, day] of [[ulkaNew.id, daysAgo(84)], [tomatoOld.id, daysAgo(94)]] as const) {
    db.tests = db.tests.filter((t) => t.lotId !== lotId || t.testedOn <= day)
  }

  // Packing jobs made every batch (FR-STK-04, 05).
  let jobSerial = 0
  let batchSerial = 100
  for (const [snId, , , varietyId, sizes] of SELLING) {
    if (!varietyId) continue
    for (const size of sizes) {
      const itemId = `it-${snId.slice(3)}-${size}`
      const lots = db.lots.filter((l) => l.varietyId === varietyId)
      const jobs = size <= 25 ? 2 : 1
      for (let j = 0; j < jobs; j++) {
        const lotRec = lots[Math.min(j, lots.length - 1)]
        const firstArrival = db.arrivals.filter((a) => a.lotId === lotRec.id).sort((a, b) => a.date.localeCompare(b.date))[0]
        const packedOn = daysAgo(Math.max(8, Math.round((Date.parse(`${TODAY}T00:00:00Z`) - Date.parse(`${firstArrival.date}T00:00:00Z`)) / 86_400_000) - r.int(5, 20)))
        const bagsInLot = db.bags.filter((b) => b.lotId === lotRec.id && bagMg(b.id) > 0)
        const available = bagsInLot.reduce((s, b) => s + bagMg(b.id), 0)
        const wantPackets = size >= 100 ? r.int(60, 140) : size >= 50 ? r.int(120, 260) : r.int(260, 620)
        const made = Math.min(wantPackets, Math.floor((available * 0.6) / (size * 1000 * 1.02)))
        if (made < 20) continue
        jobSerial++
        const jobNo = `PJ-${YEAR}-${String(jobSerial).padStart(4, '0')}`
        const issueMg = Math.round(made * size * 1000 * 1.015)
        const returnMg = Math.round(made * size * 1000 * 0.004)
        let toIssue = issueMg
        const entries = []
        for (const bag of bagsInLot) {
          if (toIssue <= 0) break
          const take = Math.min(toIssue, bagMg(bag.id))
          moveBulk(bag.id, -take, jobNo, packedOn)
          entries.push({ id: newId('en'), at: isoAt(packedOn, 9), kind: 'issue_seed' as const, mg: take, packets: null, bagId: bag.id, by: 'Abdul Karim' })
          toIssue -= take
        }
        moveBulk(bagsInLot[0].id, returnMg, jobNo, packedOn)
        entries.push({ id: newId('en'), at: isoAt(packedOn, 9, 5), kind: 'issue_packets' as const, mg: null, packets: made + 12, bagId: null, by: 'Abdul Karim' })
        entries.push({ id: newId('en'), at: isoAt(packedOn, 16), kind: 'return_seed' as const, mg: returnMg, packets: null, bagId: bagsInLot[0].id, by: 'Abdul Karim' })
        entries.push({ id: newId('en'), at: isoAt(packedOn, 16, 5), kind: 'return_packets' as const, mg: null, packets: 7, bagId: null, by: 'Abdul Karim' })
        const batchId = newId('pb')
        const costPerKg = Math.round((COST_PER_KG.get(varietyId)! * 1.04 + 180) * 100)
        db.batches.push({ id: batchId, number: `PB-${YEAR}-${String(++batchSerial).padStart(4, '0')}`, itemId, lotId: lotRec.id, packedOn, made, costPerKg })
        db.itemMoves.push({ batchId, packets: made, doc: jobNo, date: packedOn })
        db.packingJobs.push({ id: newId('pj'), number: jobNo, lotId: lotRec.id, itemId, status: 'finished', startedOn: packedOn, finishedOn: packedOn, officer: 'Abdul Karim', entries, made, batchId })
      }
    }
  }

  // "Also show as": one shared pool under two names (FR-ONE-01, FR-STK-07).
  const alias = (fromItem: string, toItem: string, which: 'oldest' | 'newest') => {
    const list = db.batches.filter((b) => b.itemId === fromItem).sort((a, b) => a.packedOn.localeCompare(b.packedOn))
    const batch = which === 'oldest' ? list[0] : list[list.length - 1]
    if (batch) db.aliases.push({ batchId: batch.id, itemId: toItem, addedBy: 'Ibrahim Khalil', addedAt: isoAt(daysAgo(20), 12) })
  }
  alias('it-cu1-10', 'it-cu2-10', 'newest')
  alias('it-cu1-25', 'it-cu2-25', 'oldest')
  alias('it-ch1-10', 'it-ch2-10', 'newest')
  alias('it-bg1-25', 'it-bg2-25', 'newest')

  // One packing job still open: it holds seed, so costing that lot waits (FR-PUR-04).
  const pumpkinLot = db.lots.filter((l) => l.varietyId === 'v-pu1')[1]
  const bag = db.bags.find((b) => b.lotId === pumpkinLot.id && bagMg(b.id) > mg(6))
  if (bag) {
    jobSerial++
    const jobNo = `PJ-${YEAR}-${String(jobSerial).padStart(4, '0')}`
    moveBulk(bag.id, -mg(5), jobNo, TODAY)
    db.packingJobs.push({
      id: 'pj-open',
      number: jobNo,
      lotId: pumpkinLot.id,
      itemId: 'it-pu1-10',
      status: 'open',
      startedOn: TODAY,
      finishedOn: null,
      officer: 'Abdul Karim',
      made: 0,
      batchId: null,
      entries: [
        { id: newId('en'), at: isoAt(TODAY, 9, 10), kind: 'issue_seed', mg: mg(5), packets: null, bagId: bag.id, by: 'Abdul Karim' },
        { id: newId('en'), at: isoAt(TODAY, 9, 15), kind: 'issue_packets', mg: null, packets: 520, bagId: null, by: 'Abdul Karim' },
      ],
    })
  }
}

// ---------------------------------------------------------------- customers

function seedCustomers() {
  const districts = db.areas.filter((a) => a.level === 'district')
  const weights: Array<[CustomerCategory, number]> = [['dealer', 0.25], ['retailer', 0.35], ['agent', 0.1], ['farmer', 0.3]]
  for (let i = 0; i < 150; i++) {
    let roll = r.next()
    const category = weights.find(([, w]) => (roll -= w) < 0)?.[0] ?? 'farmer'
    const district = districts[i % 3 === 0 ? r.int(0, 2) : r.int(0, districts.length - 1)]
    const key = district.id.replace(/^dist-/, '').replace(/-d$/, '')
    const person = `${r.pick(FIRST)} ${r.pick(LAST)}`
    const name =
      category === 'dealer' || category === 'retailer'
        ? `${r.chance(0.5) ? person.split(' ').slice(-1)[0] : district.name} ${r.pick(SHOPS)}`
        : person
    const wholesale = category === 'dealer' || category === 'agent'
    const limitTaka = category === 'dealer' ? r.int(5, 30) * 10000 : category === 'agent' ? r.int(2, 10) * 10000 : category === 'retailer' ? r.int(1, 5) * 10000 : 0
    const level = r.chance(0.6) ? 'good' : r.chance(0.6) ? 'weak' : 'new'
    const territory = db.areas.find((a) => a.id === `ter-${key}`)
    db.customers.push({
      id: `cus-${i + 1}`,
      code: `C-${String(1001 + i)}`,
      name: name.replace(/^Md\. Rafiqul (\w+) /, 'Rafiq $1 '),
      phone: i === 0 ? '01712345678' : phone(),
      category,
      trade: wholesale ? 'wholesale' : 'retail',
      level,
      status: i >= 142 ? 'new' : i === 141 ? 'blocked' : 'approved',
      districtId: district.id,
      territoryId: territory?.id ?? null,
      officerId: territory?.officerId ?? 'staff-9',
      creditLimit: limitTaka * 100,
      creditDays: category === 'dealer' ? 30 : category === 'agent' ? 21 : category === 'retailer' ? 15 : 0,
      shopAddress: `${r.pick(['Station Road', 'Kacha Bazar', 'Thana Road', 'Bus Stand', 'College Road', 'Hat Para'])}, ${district.name}`,
      deliveryAddress: `${r.pick(['Station Road', 'Kacha Bazar', 'Thana Road', 'Bus Stand', 'College Road', 'Hat Para'])}, ${district.name} Sadar, ${district.name}`,
      bestCallTimes: r.pick(['10:00–12:00', '15:00–17:00', '19:00–21:00', 'After Asr', 'Morning before 10']),
      addedBy: r.pick(['Sumaiya Rahman', 'Jahid Hasan', 'Mizanur Rahman', 'Habibur Rahman', 'Popy Sultana']),
      createdAt: isoAt(daysAgo(i >= 142 ? r.int(0, 3) : r.int(40, 700)), 12),
    })
  }
}

// ---------------------------------------------------------------- orders, parcels, payments (FR-SAL, FR-DSP)

const COURIER_FEE = { pathao: [8000, 13000], sundarban: [10000, 15000], hand: [0, 0] } as const

/** Takes packets oldest first, own stickers before aliases (FR-SAL-09). Returns what it could take. */
export function allocate(o: OrderRec): boolean {
  for (const line of o.lines) {
    if (realStock(line.itemId) < line.qty) return false
  }
  for (const line of o.lines) {
    let need = line.qty
    line.batches = []
    for (const { batch, viaAlias } of sellingBatches(line.itemId)) {
      if (need <= 0) break
      const left = db.itemMoves.reduce((s, m) => (m.batchId === batch.id ? s + m.packets : s), 0)
      const take = Math.min(left, need)
      if (take <= 0) continue
      moveItem(batch.id, -take, o.number, o.date)
      line.batches.push({ batchId: batch.id, qty: take, viaAlias })
      need -= take
    }
  }
  return true
}

function seedOrders() {
  const approved = db.customers.filter((c) => c.status === 'approved')
  const sellable = db.items.filter((it) => realStock(it.id) > 0 || sellingBatches(it.id).length > 0)
  const makers: Array<[string, string]> = [['staff-9', 'Sumaiya Rahman'], ['staff-10', 'Jahid Hasan'], ['staff-18', 'Popy Sultana'], ['staff-5', 'Rafiq Hasan'], ['staff-3', 'Shafiqul Alam']]

  for (let age = 75; age >= 0; age--) {
    const count = age <= 4 ? r.int(11, 14) : age <= 20 ? r.int(3, 6) : r.int(2, 4)
    for (let k = 0; k < count; k++) {
      const date = daysAgo(age)
      const c = r.pick(approved)
      const wholesale = c.category === 'dealer' || c.category === 'agent'
      const lineCount = r.int(1, wholesale ? 4 : 2)
      const picked = new Set<string>()
      const lines = []
      for (let l = 0; l < lineCount; l++) {
        const it = r.pick(sellable)
        if (picked.has(it.id)) continue
        picked.add(it.id)
        const qty = c.category === 'dealer' ? r.int(10, 40) : c.category === 'agent' ? r.int(6, 25) : c.category === 'retailer' ? r.int(4, 16) : r.int(1, 4)
        lines.push({ id: newId('ol'), itemId: it.id, qty, price: wholesale ? it.tp : it.retail, batches: [] })
      }
      const [makerId, maker] = r.pick(makers)
      const terms = wholesale && c.creditLimit > 0 && r.chance(0.75) ? 'credit' : 'cash'
      const channel = c.category === 'dealer' ? 'dealers' : r.chance(0.25) ? 'web' : r.chance(0.35) ? 'field' : 'callCentre'
      const roll = r.next()
      let status: OrderRec['status'] = 'confirmed'
      if (roll < 0.04) status = 'cancelled'
      else if (roll < (age <= 5 ? 0.13 : 0.06)) status = 'draft'
      else if (age <= 3 && roll < 0.16) status = 'waiting_approval'
      const created = isoAt(date, 9 + r.int(0, 8), r.int(0, 59))
      const o: OrderRec = {
        id: newId('ord'),
        number: docNo('INV'),
        date,
        status,
        customerId: c.id,
        channel,
        terms,
        courier: r.chance(0.65) ? 'pathao' : r.chance(0.6) ? 'sundarban' : 'hand',
        deliveryOn: null,
        lines,
        advancePaid: terms === 'cash' && c.level !== 'good' ? r.int(2, 20) * 10000 : 0,
        note: '',
        maker,
        makerId,
        createdAt: created,
        updatedAt: created,
        draftReason: status === 'draft' && age > 2 ? r.pick(['Customer will confirm after checking cash', 'Waiting for the dealer to send the advance', 'Customer asked to wait for the new price list']) : null,
        stockEmpty: false,
        printCount: 0,
        approvalId: null,
        history: [{ at: created, by: maker, text: 'Order made' }],
      }
      if (status === 'confirmed' && !allocate(o)) {
        // Officers order what they can see, so most short orders were cut to real stock; a few
        // recent ones still wait for admin (FR-ONE-03), and one with nothing left was cancelled.
        const waiting = db.orders.filter((x) => x.status === 'waiting_stock').length
        if (age <= 6 && waiting < 5) o.status = 'waiting_stock'
        else {
          o.lines = o.lines.map((l) => ({ ...l, qty: Math.min(l.qty, realStock(l.itemId)) })).filter((l) => l.qty > 0)
          if (o.lines.length && allocate(o)) o.history.push({ at: isoAt(date, 12), by: maker, text: 'Packets cut to real stock with the customer' })
          else {
            o.lines = lines
            o.status = 'cancelled'
            o.history.push({ at: isoAt(date, 12), by: maker, text: 'Cancelled: out of stock' })
          }
        }
      }
      if (o.status === 'confirmed') o.history.push({ at: isoAt(date, 18), by: 'Rafiq Hasan', text: 'Confirmed; packets taken FIFO' })
      if (o.status === 'waiting_approval') o.history.push({ at: isoAt(date, 18), by: maker, text: 'Asked to send without advance' })
      db.orders.push(o)
      if (o.status === 'confirmed') seedParcel(o, age)
    }
  }

  // A stock-empty draft for the drafts screen (FR-SAL-03).
  const emptyDraft = db.orders.find((o) => o.status === 'draft' && o.date >= daysAgo(2))
  if (emptyDraft) {
    emptyDraft.stockEmpty = true
    emptyDraft.draftReason = 'Item out of stock; senior notified'
  }
}

function seedParcel(o: OrderRec, age: number) {
  const c = byId(db.customers, o.customerId)!
  let stage: ParcelRec['stage']
  const x = r.next()
  if (age === 0) stage = x < 0.8 ? 'waiting' : 'printed'
  else if (age <= 2) stage = x < 0.6 ? 'waiting' : x < 0.8 ? 'printed' : 'packed'
  else if (age <= 5) stage = x < 0.2 ? 'printed' : x < 0.4 ? 'packed' : 'sent'
  else if (age <= 10) stage = x < 0.35 ? 'sent' : x < 0.92 ? 'delivered' : 'returned'
  else stage = x < 0.9 ? 'delivered' : x < 0.95 ? 'partial' : 'returned'

  const booked = o.courier === 'pathao' && ['sent', 'delivered', 'partial', 'returned'].includes(stage)
  const sundarbanSent = o.courier === 'sundarban' && ['sent', 'delivered', 'partial', 'returned'].includes(stage)
  const p: ParcelRec = {
    id: newId('par'),
    orderId: o.id,
    stage,
    held: false,
    holdReason: null,
    booking: booked ? 'booked' : 'none',
    attempts: booked ? 1 : 0,
    nextTryAt: null,
    consignmentNo: booked ? `DP${o.date.replaceAll('-', '').slice(2)}${String(r.int(10000, 99999))}` : sundarbanSent ? `SB-${r.int(100000, 999999)}` : null,
    courier: o.courier,
    address: c.deliveryAddress,
    deliveryOn: null,
    codCollected: 0,
    fee: 0,
    deliveredOn: null,
    settlementId: null,
    events: [{ at: isoAt(o.date, 18, 30), by: 'system', text: 'Invoice confirmed; parcel waiting' }],
  }
  if (stage !== 'waiting') o.printCount = 1
  if (['sent', 'delivered', 'partial', 'returned'].includes(stage)) {
    p.events.push({ at: isoAt(daysAgo(Math.max(0, age - 1)), 15), by: 'Kamrul Hossain', text: `Handed to ${o.courier}${p.consignmentNo ? ` · ${p.consignmentNo}` : ''}` })
  }
  if (stage === 'delivered' || stage === 'partial') {
    const deliveredAge = Math.max(0, age - r.int(1, 3))
    p.deliveredOn = daysAgo(deliveredAge)
    const [lo, hi] = COURIER_FEE[o.courier]
    p.fee = o.courier === 'hand' ? 0 : r.int(lo / 100, hi / 100) * 100
    const collect = Math.floor((orderTotal(o) - o.advancePaid) / 100) * 100
    if (o.terms === 'cash' && collect > 0) {
      p.codCollected = stage === 'partial' ? Math.floor(collect * 0.6 / 100) * 100 : collect
      db.payments.push({ id: newId('pay'), customerId: o.customerId, orderId: o.id, date: p.deliveredOn, amount: p.codCollected, method: o.courier === 'hand' ? 'cash' : 'cod' })
    }
    p.events.push({ at: isoAt(p.deliveredOn, 17), by: o.courier === 'hand' ? 'Kamrul Hossain' : `${o.courier} status`, text: stage === 'partial' ? 'Partly delivered' : 'Delivered' })
  }
  if (stage === 'returned') p.events.push({ at: isoAt(daysAgo(Math.max(0, age - 3)), 16), by: `${o.courier} status`, text: 'Customer refused; returned to store' })
  db.parcels.push(p)

  // Credit customers pay most invoices by bank or bKash some days later.
  if (o.terms === 'credit' && age > 12 && r.chance(0.8)) {
    db.payments.push({ id: newId('pay'), customerId: o.customerId, orderId: o.id, date: daysAgo(age - r.int(5, 12)), amount: orderTotal(o), method: r.chance(0.6) ? 'bank' : 'bkash' })
  }
}

// ---------------------------------------------------------------- approvals (FR-TSK-06)

function seedApprovals() {
  const taka = (n: number) => n * 100
  const at = (d: number, h: number) => isoAt(daysAgo(d), h)
  const dealer = db.customers.find((c) => c.category === 'dealer' && c.districtId === 'dist-bogura') ?? db.customers[0]
  const waiting = db.orders.filter((o) => o.status === 'waiting_approval')
  db.approvals.push(
    { id: 'apr-1', kind: 'dealer_credit', ref: '#BP-D42', amount: taka(125000), notes: { en: ['Bogura · Rabi limit 94%', 'Pays on time'], bn: ['বগুড়া · রবি সীমা ৯৪%', 'সময়মতো পরিশোধ করেন'] }, status: 'pending', requestedBy: 'Rafiq Hasan', requestedById: 'staff-5', requestedAt: at(0, 10), decidedBy: null, decidedAt: null, decisionNote: null, link: `/crm/customers?open=${dealer.id}`, targetId: dealer.id },
    { id: 'apr-2', kind: 'no_advance', ref: waiting[0] ? `#${waiting[0].number}` : '#BP-9951', amount: waiting[0] ? orderTotal(waiting[0]) : taka(64200), notes: { en: ['No advance · Pathao', 'COD · Cumilla'], bn: ['অগ্রিম ছাড়া · পাঠাও', 'সিওডি · কুমিল্লা'] }, status: 'pending', requestedBy: waiting[0]?.maker ?? 'Sumaiya Rahman', requestedById: waiting[0]?.makerId ?? 'staff-9', requestedAt: at(0, 11), decidedBy: null, decidedAt: null, decisionNote: null, link: waiting[0] ? `/sales/orders?open=${waiting[0].id}` : null, targetId: waiting[0]?.id ?? null },
    { id: 'apr-3', kind: 'lc', ref: '#BP-2026-084', amount: taka(1840000), notes: { en: ['Chili Ulka · 120d lead time', 'Retest due in 6d'], bn: ['মরিচ উল্কা · ১২০ দিনের লিড টাইম', '৬ দিনে পুনঃপরীক্ষা'] }, status: 'pending', requestedBy: 'Anwar Hossain', requestedById: 'staff-14', requestedAt: at(1, 15), decidedBy: null, decidedAt: null, decisionNote: null, link: '/purchase/import-board', targetId: null },
    { id: 'apr-4', kind: 'ai_sowing', ref: '· Rajshahi', figure: { en: '+18% Rabi', bn: '+১৮% রবি' }, notes: { en: ['Ollama suggestion', 'Preview & undo available'], bn: ['ওলামা পরামর্শ', 'প্রিভিউ ও আনডু করা যায়'] }, status: 'pending', requestedBy: 'AI assistant', requestedById: 'ai', requestedAt: at(0, 8), decidedBy: null, decidedAt: null, decisionNote: null, link: '/dashboard/suggestions', targetId: null },
  )
  for (const o of waiting.slice(1)) {
    db.approvals.push({ id: newId('apr'), kind: 'no_advance', ref: `#${o.number}`, amount: orderTotal(o), notes: { en: ['Asked to send without advance'], bn: ['অগ্রিম ছাড়া পাঠানোর অনুরোধ'] }, status: 'pending', requestedBy: o.maker, requestedById: o.makerId, requestedAt: o.createdAt, decidedBy: null, decidedAt: null, decisionNote: null, link: `/sales/orders?open=${o.id}`, targetId: o.id })
  }
  waiting.forEach((o, i) => (o.approvalId = i === 0 ? 'apr-2' : db.approvals[db.approvals.length - waiting.length + i].id))
  for (const c of db.customers.filter((x) => x.status === 'new')) {
    db.approvals.push({ id: newId('apr'), kind: 'new_customer', ref: c.code, notes: { en: [`${c.name} · ${c.category}`, `Added by ${c.addedBy}`], bn: [`${c.name}`, `যোগ করেছেন ${c.addedBy}`] }, status: 'pending', requestedBy: c.addedBy, requestedById: 'staff-9', requestedAt: c.createdAt, decidedBy: null, decidedAt: null, decisionNote: null, link: `/crm/customers?open=${c.id}`, targetId: c.id })
  }
  // Decided requests, for the inbox history.
  const kinds = ['dealer_credit', 'no_advance', 'sample', 'claim', 'new_customer'] as const
  for (let i = 0; i < 14; i++) {
    const kind = kinds[i % kinds.length]
    const approvedIt = i % 4 !== 3
    db.approvals.push({
      id: newId('apr'), kind, ref: `#H-${2400 + i}`, amount: kind === 'new_customer' ? undefined : taka(r.int(5, 90) * 1000),
      notes: { en: ['Decided earlier'], bn: ['আগে সিদ্ধান্ত হয়েছে'] }, status: approvedIt ? 'approved' : 'declined',
      requestedBy: r.pick(['Sumaiya Rahman', 'Jahid Hasan', 'Rafiq Hasan']), requestedById: 'staff-9', requestedAt: at(2 + i, 11),
      decidedBy: 'Ibrahim Khalil', decidedAt: at(2 + i, 15), decisionNote: approvedIt ? null : 'Advance first, please.', link: null, targetId: null,
    })
  }
}

// ---------------------------------------------------------------- books (FR-ACC-01, 02)

const T = (taka: number) => taka * 100

function seedBooks() {
  const start = daysAgo(300)
  postJournal(start, 'Opening', 'OB-2026-0001', [
    { account: '1100', debit: T(450000), memo: 'Opening cash' },
    { account: '1110', debit: T(22000000), memo: 'Opening bank (City Bank)' },
    { account: '1120', debit: T(260000), memo: 'Opening bKash' },
    { account: '1130', debit: T(45000), memo: 'Opening Nagad' },
    { account: '1500', debit: T(3200000), memo: 'Office and store assets' },
    { account: '1330', debit: T(60000), memo: 'Office supplies' },
    { account: '3100', credit: T(26015000), memo: 'Owner capital' },
  ], 'Mahmuda Khatun')

  // Goods receipts at estimated landed cost: Dr 1310 bulk seed, Cr 2150 awaiting bills (FR-PUR-03).
  const receipts = new Map<string, { date: string; cost: number }>()
  for (const bag of db.bags) {
    const arrival = byId(db.arrivals, bag.arrivalId)!
    const costPerKg = COST_PER_KG.get(lot(bag.lotId).varietyId)!
    const entry = receipts.get(arrival.receiptNo) ?? { date: arrival.date, cost: 0 }
    entry.cost += Math.round((bag.receivedMg / 1_000_000) * costPerKg) * 100
    receipts.set(arrival.receiptNo, entry)
  }
  for (const [number, { date, cost }] of receipts) {
    postJournal(date, 'Goods receipt', number, [{ account: '1310', debit: cost, memo: 'Bulk seed at estimated landed cost' }, { account: '2150', credit: cost }], 'Delwar Hossain')
    if (date < daysAgo(30)) {
      postJournal(date, 'Bill', number.replace('GR', 'BL'), [{ account: '2150', debit: cost }, { account: '2100', credit: cost, memo: 'Supplier bill' }], 'Anwar Hossain')
      postJournal(date, 'Payment', number.replace('GR', 'PV'), [{ account: '2100', debit: cost }, { account: '1110', credit: cost, memo: 'Paid by LC' }], 'Mahmuda Khatun')
    }
  }

  // Packing: seed into packets at cost, wastage to 5200 (FR-STK-05).
  for (const job of db.packingJobs.filter((j) => j.status === 'finished')) {
    const batch = byId(db.batches, job.batchId)!
    const packetKg = (job.made * item(job.itemId).packSize) / 1000
    const value = Math.round(packetKg * (batch.costPerKg / 100)) * 100
    const waste = Math.max(100, Math.round(value * 0.011 / 100) * 100)
    postJournal(job.startedOn, 'Packing job', job.number, [{ account: '1320', debit: value, memo: `${itemName(job.itemId)} packets` }, { account: '5200', debit: waste, memo: 'Seed wastage' }, { account: '1310', credit: value + waste }], 'Abdul Karim')
  }

  // Sales, cost of sales, payments and courier fees.
  for (const o of db.orders.filter((x) => x.status === 'confirmed')) {
    const c = byId(db.customers, o.customerId)!
    const total = orderTotal(o)
    postJournal(o.date, 'Invoice', o.number, [{ account: '1200', debit: total, party: c.name }, { account: '4100', credit: total, memo: 'Seed sales' }], o.maker)
    if (o.advancePaid > 0) postJournal(o.date, 'Receipt', o.number.replace('INV', 'RC'), [{ account: '1120', debit: o.advancePaid, memo: 'bKash advance' }, { account: '1200', credit: o.advancePaid, party: c.name }], o.maker)
    const cost = o.lines.reduce((s, l) => s + l.batches.reduce((x, b) => {
      const batch = byId(db.batches, b.batchId)!
      return x + Math.round((b.qty * item(batch.itemId).packSize / 1000) * (batch.costPerKg / 100)) * 100
    }, 0), 0)
    if (cost > 0) postJournal(o.date, 'Invoice', o.number, [{ account: '5100', debit: cost, memo: 'Cost of packets sold' }, { account: '1320', credit: cost }], o.maker)
  }
  for (const p of db.payments) {
    const c = byId(db.customers, p.customerId)!
    const account = p.method === 'cod' ? '1210' : p.method === 'bank' ? '1110' : p.method === 'bkash' ? '1120' : p.method === 'nagad' ? '1130' : '1100'
    postJournal(p.date, 'Receipt', `RC-${p.id.slice(4).padStart(5, '0')}`, [{ account, debit: p.amount, memo: p.method === 'cod' ? 'COD collected by courier' : 'Payment received' }, { account: '1200', credit: p.amount, party: c.name }], 'Mahmuda Khatun')
  }
  for (const p of db.parcels.filter((x) => x.fee > 0)) {
    const o = byId(db.orders, p.orderId)!
    postJournal(p.deliveredOn ?? o.date, 'Delivery', `DL-${o.number.slice(9)}`, [{ account: '5300', debit: p.fee, memo: `${p.courier} fee` }, { account: '1210', credit: p.fee }], 'Kamrul Hossain')
  }

  // Monthly running costs: rent, utilities, salaries.
  for (let m = 7; m >= 0; m--) {
    const date = daysAgo(m * 30 + 3)
    postJournal(date, 'Voucher', `EX-${date.slice(0, 7)}`, [{ account: '5800', debit: T(185000), memo: 'Office rent, power, internet' }, { account: '1110', credit: T(185000), memo: 'Rent and bills paid by bank' }], 'Mahmuda Khatun')
    if (m > 0) {
      postJournal(date, 'Salary sheet', `SS-${date.slice(0, 7)}`, [{ account: '5400', debit: T(842000), memo: 'Salaries' }, { account: '2400', credit: T(842000) }], 'Selina Parvin')
      postJournal(date, 'Payment', `SP-${date.slice(0, 7)}`, [{ account: '2400', debit: T(842000) }, { account: '1110', credit: T(842000), memo: 'Salaries paid by bank' }], 'Mahmuda Khatun')
    }
  }
}

// ---------------------------------------------------------------- logs (FR-PLT-05, 06)

function seedLogs() {
  const officers = ['Sumaiya Rahman', 'Jahid Hasan', 'Popy Sultana', 'Kamrul Hossain', 'Rafiq Hasan', 'Mahmuda Khatun', 'Abdul Karim']
  const actions = [
    ['open', 'Customer C-1042'], ['search', 'Customers “bogura”'], ['edit', 'Order INV-2026-00231'], ['print', '12 invoices'],
    ['open', 'Dispatch queue'], ['copy', 'Phone of C-1019'], ['export', 'Customers CSV (48 rows)'], ['open', 'Shown stock: Retail desk'],
  ] as const
  for (let i = 0; i < 160; i++) {
    const [action, target] = r.pick(actions)
    const d = r.int(0, 3)
    db.activity.push({
      id: newId('ac'), at: isoAt(daysAgo(d), 9 + r.int(0, 9), r.int(0, 59)), officer: r.pick(officers), action, target,
      computer: r.pick(['PC-HQ-03', 'PC-HQ-05', 'PC-HQ-07', 'PC-STORE-01', 'PHONE-SFA-11']), refused: action === 'export' && r.chance(0.3),
    })
  }
  // Each officer's day starts with a sign-in from the computer they used first.
  const firstOfDay = new Map<string, ActivityRec>()
  for (const a of db.activity) {
    const key = `${a.officer}|${dhakaDay(a.at)}`
    const first = firstOfDay.get(key)
    if (!first || a.at < first.at) firstOfDay.set(key, a)
  }
  for (const a of firstOfDay.values()) {
    const at = new Date(Date.parse(a.at) - r.int(2, 9) * 60_000).toISOString()
    db.activity.push({ id: newId('ac'), at, officer: a.officer, action: 'login', target: a.computer.startsWith('PHONE') ? 'Phone app' : 'Web app', computer: a.computer, refused: false })
  }

  // A day worth replaying (FR-PLT-06, 13): customers opened and numbers copied in a burst, a
  // refused customer list and export, then a late sign-in from a computer the company does not know.
  const yesterday = daysAgo(1)
  for (let i = db.activity.length - 1; i >= 0; i--) if (db.activity[i].officer === 'Popy Sultana' && dhakaDay(db.activity[i].at) === yesterday) db.activity.splice(i, 1)
  const popy: Array<[number, number, ActivityRec['action'], string, string?, boolean?]> = [
    [9, 4, 'login', 'Web app'], [9, 12, 'open', 'My day'], [9, 31, 'open', 'Customer C-1019'], [9, 48, 'edit', 'Order INV-2026-00214'],
    [10, 2, 'open', 'Customer C-1031'], [10, 3, 'copy', 'Phone of C-1031'], [10, 6, 'open', 'Customer C-1044'], [10, 7, 'copy', 'Phone of C-1044'],
    [10, 9, 'open', 'Customer C-1052'], [10, 11, 'open', 'Customer C-1058'], [10, 12, 'copy', 'Phone of C-1058'], [10, 15, 'open', 'Customer C-1063'],
    [10, 17, 'open', 'Customer C-1071'], [10, 18, 'copy', 'Phone of C-1071'], [10, 21, 'open', 'Customer C-1079'], [12, 34, 'search', 'Customers “dealer”'],
    [14, 10, 'open', 'Shown stock: Retail desk'], [16, 5, 'print', 'Customer list (48 rows)', 'PC-HQ-05', true], [17, 58, 'export', 'Customers CSV (48 rows)', 'PC-HQ-05', true],
    [23, 40, 'login', 'Web app', 'UNKNOWN-PC'], [23, 41, 'open', 'Customers', 'UNKNOWN-PC'], [23, 42, 'export', 'Customers CSV (900 rows)', 'UNKNOWN-PC', true],
  ]
  for (const [hour, minute, action, target, computer = 'PC-HQ-05', refused = false] of popy) {
    db.activity.push({ id: newId('ac'), at: isoAt(yesterday, hour, minute), officer: 'Popy Sultana', action, target, computer, refused })
  }
  db.activity.sort((a, b) => b.at.localeCompare(a.at))

  const changes: Array<[number, string, string, string, string, string, string]> = [
    [0, 'Ibrahim Khalil', 'Item BP-U08-10', 'MRP', 'BDT 220', 'BDT 230', 'New price list for Rabi'],
    [0, 'Kamrul Hossain', 'Parcel INV-2026-00198', 'held', 'no', 'yes', 'Customer asked to deliver after Friday'],
    [1, 'Ibrahim Khalil', 'Shown stock · Retail desk · Chili Ulka F1 10 g', 'shown', '420', '300', 'Keep stock for dealers this week'],
    [1, 'Nasrin Akter', 'Customer C-1077', 'credit limit', 'BDT 50,000', 'BDT 80,000', 'Paid on time for two seasons'],
    [2, 'Rubina Yasmin', 'Lot L-26607', 'status', 'open', 'stopped', 'Farmer complaint in Bogura: weak germination'],
    [3, 'Tariqul Islam', 'Role Call centre officer', 'permissions', '10', '11', 'Officers may view dispatch status'],
    [4, 'Selina Parvin', 'Staff Popy Sultana', 'team', 'Wholesale desk', 'Retail desk', 'Moved for Rabi rush'],
  ]
  for (const [d, who, record, field, before, after, why] of changes) {
    db.changes.push({ id: newId('ch'), at: isoAt(daysAgo(d), 12 + d), who, record, field, before, after, why })
  }
  db.changes.push(
    { id: newId('ch'), at: isoAt(daysAgo(9), 11, 20), who: 'Tariqul Islam', record: 'Settings', field: 'OTP minutes', before: '3 minutes', after: '5 minutes', why: 'Village customers need more time to read the code' },
    { id: newId('ch'), at: isoAt(daysAgo(21), 16, 5), who: 'Tariqul Islam', record: 'Settings', field: 'Stale draft days', before: '5 days', after: '3 days', why: 'Drafts were left too long in the Rabi rush' },
  )
}

/** Customers' money position, used by several routes. */
export { customerMoney }
export type { BatchRec, CustomerRec }
export { OWNER }
