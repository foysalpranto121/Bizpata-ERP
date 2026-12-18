/** Masters: customers, areas, warehouse, crops, varieties, selling names, items (FR-MST-01 to 05). */
import type { Area, Customer, Item, Variety } from '@/api/types'
import { toAsciiDigits } from '@/i18n/format'
import {
  area,
  areaUp,
  bagMg,
  byId,
  crop,
  customerMoney,
  db,
  logActivity,
  logChange,
  newId,
  nowIso,
  sellingName,
  staffName,
  type AreaRec,
  type CustomerRec,
  type ItemRec,
} from '../db'
import { check, fail, list, phoneFor, requirePermission, route, supplierFor, takaText, type Lang, type MockSession } from '../util'

export const areaName = (a: AreaRec | undefined, lang: Lang) => (a ? (lang === 'bn' ? a.nameBn : a.name) : '—')
export const cropName = (cropId: string, lang: Lang) => {
  const c = crop(cropId)
  return lang === 'bn' ? c.nameBn : c.name
}

export function customerOut(s: MockSession, c: CustomerRec, lang: Lang): Customer {
  const district = area(c.districtId)
  const division = areaUp(c.districtId, 'division')
  const territory = area(c.territoryId)
  const money = customerMoney(c.id)
  const last = db.orders
    .filter((o) => o.customerId === c.id && o.status === 'confirmed')
    .reduce<string | null>((max, o) => (!max || o.date > max ? o.date : max), null)
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    phone: phoneFor(s, c.phone),
    category: c.category,
    trade: c.trade,
    level: c.level,
    status: c.status,
    division: { id: division?.id ?? '', name: areaName(division, lang) },
    district: { id: c.districtId, name: areaName(district, lang) },
    territory: territory ? { id: territory.id, name: areaName(territory, lang) } : null,
    officer: c.officerId ? { id: c.officerId, name: staffName(c.officerId) } : null,
    creditLimit: c.creditLimit,
    creditDays: c.creditDays,
    due: money.due,
    overdue: money.overdue,
    advance: money.advance,
    shopAddress: c.shopAddress,
    deliveryAddress: c.deliveryAddress,
    bestCallTimes: c.bestCallTimes,
    addedBy: c.addedBy,
    createdAt: c.createdAt,
    lastOrderOn: last,
  }
}

export const normalisePhone = (text: string) => {
  const digits = toAsciiDigits(text).replace(/[^0-9]/g, '')
  return digits.startsWith('880') ? digits.slice(2) : digits
}

export function itemOut(it: ItemRec, lang: Lang): Item {
  const sn = sellingName(it.sellingNameId)
  return {
    id: it.id,
    code: it.code,
    sellingName: { id: sn.id, name: sn.name },
    crop: { id: sn.cropId, name: cropName(sn.cropId, lang) },
    packSize: it.packSize,
    tp: it.tp,
    retail: it.retail,
    mrp: it.mrp,
    active: it.active,
  }
}

/** TP ≤ retail ≤ MRP (FR-MST-04). */
function checkPrices(tp: number, retail: number, mrp: number) {
  if (!(tp > 0 && tp <= retail && retail <= mrp)) fail(422, 'PRICE_ORDER', 'Prices must follow TP ≤ retail ≤ MRP.')
}

const poisha = (text: unknown) => {
  const value = String(text ?? '')
  return /^\d+$/.test(value) ? Number(value) : NaN
}

export const mastersRoutes = [
  // ---------------------------------------------------------------- customers
  route('get', '/api/masters/customers', 'masters', (ctx) =>
    list(ctx, db.customers, {
      name: 'Customers',
      map: (c) => customerOut(ctx.session, c, ctx.lang),
      search: (c) => `${c.name} ${c.code} ${c.phone} ${area(c.districtId)?.name ?? ''} ${area(c.districtId)?.nameBn ?? ''}`,
      filters: {
        category: (c, v) => c.category === v,
        status: (c, v) => c.status === v,
        level: (c, v) => c.level === v,
        trade: (c, v) => c.trade === v,
        districtId: (c, v) => c.districtId === v,
        officerId: (c, v) => c.officerId === v,
        due: (c, v) => (v === 'overdue' ? customerMoney(c.id).overdue > 0 : customerMoney(c.id).due > 0),
      },
      csv: [
        ['Code', (c) => c.code],
        ['Name', (c) => c.name],
        ['Phone', (c) => c.phone],
        ['Category', (c) => c.category],
        ['District', (c) => c.district.name],
        ['Status', (c) => c.status],
        ['Credit limit (taka)', (c) => takaText(Number(c.creditLimit))],
        ['Due (taka)', (c) => takaText(Number(c.due))],
        ['Overdue (taka)', (c) => takaText(Number(c.overdue))],
      ],
    }),
  ),

  route('get', '/api/masters/customers/search', 'masters', ({ session, q, lang }) => {
    const text = q('q').trim().toLowerCase()
    const digits = normalisePhone(text)
    return db.customers
      .filter((c) => c.status !== 'blocked')
      .filter((c) => c.name.toLowerCase().includes(text) || c.code.toLowerCase().includes(text) || (digits.length >= 4 && c.phone.includes(digits)))
      .slice(0, 8)
      .map((c) => customerOut(session, c, lang))
  }),

  route('get', '/api/masters/customers/:id', 'masters', ({ session, params, lang }) => {
    const c = byId(db.customers, params.id) ?? fail(404, 'NOT_FOUND', 'No such customer.')
    logActivity(session.staff.name, 'open', `Customer ${c.code}`)
    return customerOut(session, c, lang)
  }),

  route('post', '/api/masters/customers', 'masters', async ({ session, body, lang }) => {
    const input = await body<Record<string, string | number>>()
    const phone = normalisePhone(String(input.phone ?? ''))
    check({
      name: String(input.name ?? '').trim().length < 2 && 'Write the customer’s name.',
      phone: !/^01[3-9]\d{8}$/.test(phone) && 'A Bangladeshi mobile number has 11 digits and starts with 01.',
      districtId: !byId(db.areas, String(input.districtId)) && 'Choose a district.',
    })
    const existing = db.customers.find((c) => c.phone === phone)
    if (existing) fail(409, 'CUSTOMER_EXISTS', 'A customer with this phone already exists.', { customer: customerOut(session, existing, lang) })
    const districtId = String(input.districtId)
    const territory = db.areas.find((a) => a.level === 'territory' && areaUp(a.id, 'district')?.id === districtId)
    const c: CustomerRec = {
      id: newId('cus'),
      code: `C-${1001 + db.customers.length}`,
      name: String(input.name).trim(),
      phone,
      category: (input.category as CustomerRec['category']) ?? 'farmer',
      trade: input.trade === 'wholesale' ? 'wholesale' : 'retail',
      level: 'new',
      status: 'new',
      districtId,
      territoryId: territory?.id ?? null,
      officerId: territory?.officerId ?? session.staff.id,
      creditLimit: poisha(input.creditLimit) || 0,
      creditDays: Number(input.creditDays) || 0,
      shopAddress: String(input.shopAddress ?? ''),
      deliveryAddress: String(input.deliveryAddress ?? ''),
      bestCallTimes: String(input.bestCallTimes ?? ''),
      addedBy: session.staff.name,
      createdAt: nowIso(),
    }
    db.customers.push(c)
    db.approvals.push({
      id: newId('apr'), kind: 'new_customer', ref: c.code, notes: { en: [`${c.name} · ${c.category}`, `Added by ${c.addedBy}`], bn: [c.name, `যোগ করেছেন ${c.addedBy}`] },
      status: 'pending', requestedBy: session.staff.name, requestedById: session.staff.id, requestedAt: nowIso(),
      decidedBy: null, decidedAt: null, decisionNote: null, link: `/crm/customers?open=${c.id}`, targetId: c.id,
    })
    logChange(session.staff.name, `Customer ${c.code}`, 'created', '—', c.name, 'New customer (needs approval)')
    return customerOut(session, c, lang)
  }),

  route('put', '/api/masters/customers/:id', 'masters', async ({ session, params, body, lang }) => {
    requirePermission(session, 'masters.edit')
    const c = byId(db.customers, params.id) ?? fail(404, 'NOT_FOUND', 'No such customer.')
    const input = await body<Record<string, string | number>>()
    check({ reason: String(input.reason ?? '').trim().length < 3 && 'Write why it changed.' })
    const fields = ['name', 'category', 'trade', 'shopAddress', 'deliveryAddress', 'bestCallTimes', 'creditDays'] as const
    for (const f of fields) {
      if (input[f] !== undefined && String(input[f]) !== String(c[f])) {
        logChange(session.staff.name, `Customer ${c.code}`, f, c[f], input[f], String(input.reason))
        ;(c as unknown as Record<string, unknown>)[f] = f === 'creditDays' ? Number(input[f]) : input[f]
      }
    }
    if (input.creditLimit !== undefined && poisha(input.creditLimit) !== c.creditLimit) {
      const next = poisha(input.creditLimit)
      if (Number.isNaN(next)) fail(422, 'VALIDATION', 'Credit limit must be an amount.', { fields: { creditLimit: 'Amount' } })
      logChange(session.staff.name, `Customer ${c.code}`, 'credit limit', takaText(c.creditLimit), takaText(next), String(input.reason))
      c.creditLimit = next
    }
    if (input.districtId && input.districtId !== c.districtId) {
      logChange(session.staff.name, `Customer ${c.code}`, 'district', area(c.districtId)?.name, area(String(input.districtId))?.name, String(input.reason))
      c.districtId = String(input.districtId)
    }
    return customerOut(session, c, lang)
  }),

  route('post', '/api/masters/customers/:id/approve', 'masters', ({ session, params, lang }) => {
    requirePermission(session, 'masters.approve_customer')
    const c = byId(db.customers, params.id) ?? fail(404, 'NOT_FOUND', 'No such customer.')
    if (c.status !== 'new') fail(409, 'BAD_STATUS', 'Only new customers wait for approval.')
    c.status = 'approved'
    const approval = db.approvals.find((a) => a.kind === 'new_customer' && a.targetId === c.id && a.status === 'pending')
    if (approval) Object.assign(approval, { status: 'approved', decidedBy: session.staff.name, decidedAt: nowIso() })
    logChange(session.staff.name, `Customer ${c.code}`, 'status', 'new', 'approved', 'Customer approved')
    return customerOut(session, c, lang)
  }),

  // ---------------------------------------------------------------- areas and warehouse
  route('get', '/api/masters/areas', 'masters', ({ lang }) =>
    db.areas.map<Area>((a) => ({
      id: a.id,
      level: a.level,
      name: a.name,
      nameBn: a.nameBn,
      parentId: a.parentId,
      officer: a.officerId ? { id: a.officerId, name: staffName(a.officerId) } : null,
      customers: db.customers.filter((c) => c.districtId === a.id || c.territoryId === a.id || areaUp(c.districtId, a.level)?.id === a.id).length,
    })).map((a) => ({ ...a, name: lang === 'bn' ? a.nameBn : a.name })),
  ),

  route('post', '/api/masters/areas', 'masters', async ({ session, body }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ level: AreaRec['level']; name: string; nameBn: string; parentId: string | null }>()
    const order: AreaRec['level'][] = ['division', 'district', 'area', 'territory', 'beat']
    const parent = byId(db.areas, input.parentId)
    check({
      name: (input.name ?? '').trim().length < 2 && 'Write a name.',
      parentId: input.level !== 'division' && (!parent || order.indexOf(parent.level) !== order.indexOf(input.level) - 1) && 'Choose the level just above.',
    })
    const a: AreaRec = { id: newId('area'), level: input.level, name: input.name.trim(), nameBn: input.nameBn?.trim() || input.name.trim(), parentId: input.level === 'division' ? null : input.parentId, officerId: null }
    db.areas.push(a)
    logChange(session.staff.name, `Area ${a.name}`, 'created', '—', a.level, 'New area')
    return { ...a, officer: null, customers: 0 }
  }),

  route('post', '/api/masters/areas/:id/officer', 'masters', async ({ session, params, body }) => {
    requirePermission(session, 'masters.edit')
    const a = byId(db.areas, params.id) ?? fail(404, 'NOT_FOUND', 'No such area.')
    if (a.level !== 'territory') fail(422, 'BAD_STATUS', 'Only territories are assigned to an officer.')
    const { officerId } = await body<{ officerId: string | null }>()
    logChange(session.staff.name, `Territory ${a.name}`, 'officer', staffName(a.officerId), staffName(officerId), 'Territory reassigned')
    a.officerId = officerId
    return { ...a, officer: officerId ? { id: officerId, name: staffName(officerId) } : null, customers: 0 }
  }),

  route('get', '/api/masters/locations', 'masters', () =>
    db.locations.map((l) => {
      const bags = db.bags.filter((b) => b.locationId === l.id && bagMg(b.id) > 0)
      const total = bags.reduce((s, b) => s + bagMg(b.id), 0)
      return { ...l, bags: bags.length, kg: (total / 1_000_000).toFixed(3) }
    }),
  ),

  route('post', '/api/masters/locations', 'masters', async ({ session, body }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ code: string; name: string; kind: 'rack' | 'room' | 'cold' }>()
    const code = (input.code ?? '').trim().toUpperCase()
    check({ code: code.length < 2 && 'Write a short code.', name: (input.name ?? '').trim().length < 2 && 'Write a name.' })
    if (db.locations.some((l) => l.code === code)) fail(409, 'DUPLICATE', `Location ${code} already exists.`)
    const l = { id: newId('loc'), code, name: input.name.trim(), kind: input.kind ?? 'rack', active: true }
    db.locations.push(l)
    return { ...l, bags: 0, kg: '0.000' }
  }),

  // ---------------------------------------------------------------- crops, varieties, selling names, items
  route('get', '/api/masters/crops', 'masters', ({ lang }) =>
    db.crops.map((c) => ({
      id: c.id,
      name: lang === 'bn' ? c.nameBn : c.name,
      nameBn: c.nameBn,
      varieties: db.varieties.filter((v) => v.cropId === c.id).length,
      sellingNames: db.sellingNames.filter((s) => s.cropId === c.id).length,
    })),
  ),

  route('post', '/api/masters/crops', 'masters', async ({ session, body }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ name: string; nameBn: string }>()
    check({ name: (input.name ?? '').trim().length < 2 && 'Write the crop name.', nameBn: (input.nameBn ?? '').trim().length < 1 && 'Write the Bangla name.' })
    if (db.crops.some((c) => c.name.toLowerCase() === input.name.trim().toLowerCase())) fail(409, 'DUPLICATE', 'This crop already exists.')
    const c = { id: newId('crop'), name: input.name.trim(), nameBn: input.nameBn.trim() }
    db.crops.push(c)
    return { ...c, varieties: 0, sellingNames: 0 }
  }),

  route('get', '/api/masters/varieties', 'masters', (ctx) =>
    list(ctx, db.varieties, {
      name: 'Varieties',
      map: (v): Variety => {
        const supplier = byId(db.suppliers, v.supplierId)
        return {
          id: v.id,
          crop: { id: v.cropId, name: cropName(v.cropId, ctx.lang) },
          name: v.name,
          code: supplierFor(ctx.session, v.code),
          supplier: supplierFor(ctx.session, supplier ? { id: supplier.id, name: supplier.name } : null),
          lots: db.lots.filter((l) => l.varietyId === v.id).length,
        }
      },
      search: (v) => `${v.name} ${crop(v.cropId).name} ${crop(v.cropId).nameBn} ${ctx.session.can('purchasing.view_suppliers') ? v.code : ''}`,
      filters: { cropId: (v, value) => v.cropId === value },
      csv: [['Crop', (v) => v.crop.name], ['Variety', (v) => v.name], ['Code', (v) => v.code ?? ''], ['Supplier', (v) => v.supplier?.name ?? '']],
    }),
  ),

  route('post', '/api/masters/varieties', 'masters', async ({ session, body, lang }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ cropId: string; name: string; code: string; supplierId: string }>()
    check({ name: (input.name ?? '').trim().length < 2 && 'Write the variety name.', code: (input.code ?? '').trim().length < 2 && 'Write the supplier’s code.', supplierId: !byId(db.suppliers, input.supplierId) && 'Choose the supplier.' })
    if (db.varieties.some((v) => v.supplierId === input.supplierId && v.code.toLowerCase() === input.code.trim().toLowerCase())) {
      fail(409, 'DUPLICATE', 'This supplier already has a variety with that code.')
    }
    const v = { id: newId('var'), cropId: input.cropId, name: input.name.trim(), code: input.code.trim().toUpperCase(), supplierId: input.supplierId }
    db.varieties.push(v)
    return { id: v.id, crop: { id: v.cropId, name: cropName(v.cropId, lang) }, name: v.name, code: v.code, supplier: { id: v.supplierId, name: byId(db.suppliers, v.supplierId)!.name }, lots: 0 }
  }),

  route('get', '/api/masters/selling-names', 'masters', ({ lang }) =>
    db.sellingNames.map((s) => ({ id: s.id, crop: { id: s.cropId, name: cropName(s.cropId, lang) }, name: s.name, items: db.items.filter((i) => i.sellingNameId === s.id).length })),
  ),

  route('post', '/api/masters/selling-names', 'masters', async ({ session, body, lang }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ cropId: string; name: string }>()
    check({ name: (input.name ?? '').trim().length < 3 && 'Write the selling name.', cropId: !byId(db.crops, input.cropId) && 'Choose the crop.' })
    if (db.sellingNames.some((s) => s.cropId === input.cropId && s.name.toLowerCase() === input.name.trim().toLowerCase())) fail(409, 'DUPLICATE', 'This selling name already exists for the crop.')
    const s = { id: newId('sn'), cropId: input.cropId, name: input.name.trim() }
    db.sellingNames.push(s)
    return { id: s.id, crop: { id: s.cropId, name: cropName(s.cropId, lang) }, name: s.name, items: 0 }
  }),

  route('get', '/api/masters/items', 'masters', (ctx) =>
    list(ctx, db.items, {
      name: 'Items',
      map: (it) => itemOut(it, ctx.lang),
      search: (it) => {
        const sn = sellingName(it.sellingNameId)
        return `${sn.name} ${it.code} ${crop(sn.cropId).name} ${crop(sn.cropId).nameBn}`
      },
      filters: {
        cropId: (it, v) => sellingName(it.sellingNameId).cropId === v,
        sellingNameId: (it, v) => it.sellingNameId === v,
        packSize: (it, v) => String(it.packSize) === v,
      },
      csv: [
        ['Code', (it) => it.code],
        ['Selling name', (it) => it.sellingName.name],
        ['Pack size (g)', (it) => it.packSize],
        ['TP (taka)', (it) => takaText(Number(it.tp))],
        ['Retail (taka)', (it) => takaText(Number(it.retail))],
        ['MRP (taka)', (it) => takaText(Number(it.mrp))],
      ],
    }),
  ),

  route('post', '/api/masters/items', 'masters', async ({ session, body, lang }) => {
    requirePermission(session, 'masters.edit')
    const input = await body<{ sellingNameId: string; packSize: number; tp: string; retail: string; mrp: string }>()
    const [tp, retail, mrp] = [poisha(input.tp), poisha(input.retail), poisha(input.mrp)]
    check({ sellingNameId: !byId(db.sellingNames, input.sellingNameId) && 'Choose the selling name.', packSize: !(Number(input.packSize) > 0) && 'Pack size in grams.' })
    checkPrices(tp, retail, mrp)
    if (db.items.some((i) => i.sellingNameId === input.sellingNameId && i.packSize === Number(input.packSize))) fail(409, 'DUPLICATE', 'This selling name already has that pack size.')
    const sn = sellingName(input.sellingNameId)
    const it: ItemRec = { id: newId('it'), code: `BP-${sn.name.slice(0, 1).toUpperCase()}${db.items.length + 10}-${input.packSize}`, sellingNameId: sn.id, packSize: Number(input.packSize), tp, retail, mrp, active: true }
    db.items.push(it)
    logChange(session.staff.name, `Item ${it.code}`, 'created', '—', `${sn.name} ${it.packSize} g`, 'New item')
    return itemOut(it, lang)
  }),

  route('put', '/api/masters/items/:id/prices', 'masters', async ({ session, params, body, lang }) => {
    requirePermission(session, 'masters.edit')
    const it = byId(db.items, params.id) ?? fail(404, 'NOT_FOUND', 'No such item.')
    const input = await body<{ tp: string; retail: string; mrp: string; reason: string }>()
    const [tp, retail, mrp] = [poisha(input.tp), poisha(input.retail), poisha(input.mrp)]
    check({ reason: (input.reason ?? '').trim().length < 3 && 'Write why the price changed.' })
    checkPrices(tp, retail, mrp)
    for (const [field, before, after] of [['TP', it.tp, tp], ['retail', it.retail, retail], ['MRP', it.mrp, mrp]] as const) {
      if (before !== after) logChange(session.staff.name, `Item ${it.code}`, field, `BDT ${takaText(before)}`, `BDT ${takaText(after)}`, input.reason)
    }
    Object.assign(it, { tp, retail, mrp })
    return itemOut(it, lang)
  }),

  route('get', '/api/masters/suppliers', 'masters', ({ session }) => {
    requirePermission(session, 'purchasing.view_suppliers')
    return db.suppliers.map((s) => ({ id: s.id, name: s.name }))
  }),
]

