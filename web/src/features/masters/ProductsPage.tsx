import { Plus, Tags } from 'lucide-react'
import { useState } from 'react'
import { LIST, mastersApi } from '@/api/endpoints'
import type { Crop, Item, SellingName, Variety } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, MoneyField, SelectField, TextAreaField, TextField } from '@/components/form'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { parseTakaInput, poishaToInput } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { useCropOptions, useCrops, useSellingNames, useSupplierOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Sub } from '../common/ui'

const TABS = ['items', 'names', 'varieties', 'crops'] as const
type Tab = (typeof TABS)[number]

/** Crops, varieties, selling names and packet items with their three prices (FR-MST-04). */
export function ProductsPage() {
  const { t } = useI18n()
  const [tab, setTab] = useTabParam(TABS, 'items')
  return (
    <section className="card p-4">
      <Tabs<Tab>
        label={t('nav.lots.products')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'items', label: t('prod.items') },
          { id: 'names', label: t('f.sellingName') },
          { id: 'varieties', label: t('f.variety') },
          { id: 'crops', label: t('f.crop') },
        ]}
      >
        {tab === 'items' && <ItemsTab />}
        {tab === 'names' && <NamesTab />}
        {tab === 'varieties' && <VarietiesTab />}
        {tab === 'crops' && <CropsTab />}
      </Tabs>
    </section>
  )
}

function ItemsTab() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const crops = useCropOptions()
  const { params, query } = usePagedList('items', mastersApi.items)
  const [adding, setAdding] = useState(false)
  const [pricing, setPricing] = useState<Item | null>(null)
  const columns: Column<Item>[] = [
    { key: 'code', header: t('f.code'), cell: (i) => <Code>{i.code}</Code>, nowrap: true },
    { key: 'name', header: t('f.sellingName'), cell: (i) => (<><span className="font-semibold">{i.sellingName.name}</span><Sub>{i.crop.name}</Sub></>) },
    { key: 'size', header: t('f.packSize'), cell: (i) => fmt.packSize(i.packSize), nowrap: true },
    { key: 'tp', header: t('f.tp'), align: 'right', cell: (i) => <Money value={i.tp} /> },
    { key: 'retail', header: t('f.retail'), align: 'right', cell: (i) => <Money value={i.retail} /> },
    { key: 'mrp', header: t('f.mrp'), align: 'right', cell: (i) => <Money value={i.mrp} strong /> },
    { key: 'active', header: t('f.status'), cell: (i) => <StatusBadge status={i.active ? 'active' : 'off'} /> },
    ...(can(PERM.editMasters)
      ? [{ key: 'act', header: '', align: 'right' as const, cell: (i: Item) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setPricing(i) }}><Tags aria-hidden className="size-3.5" />{t('prod.changePrices')}</Button> }]
      : []),
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('prod.search')} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.items} fileName="items" query={params.query} />
          {can(PERM.editMasters) && <Button onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('prod.addItem')}</Button>}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('prod.priceRule')}</Note>
      <DataTable label={t('prod.items')} columns={columns} rows={query.data?.items} rowKey={(i) => i.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} minWidth={900} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <ItemForm onClose={() => setAdding(false)} />}
      {pricing && <PriceForm item={pricing} onClose={() => setPricing(null)} />}
    </>
  )
}

function ItemForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const names = useSellingNames()
  const [f, setF] = useState({ sellingNameId: '', packSize: '', tp: '', retail: '', mrp: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  return (
    <FormModal
      onClose={onClose}
      title={t('prod.addItem')}
      submitLabel={t('common.add')}
      onSubmit={() => mastersApi.addItem({ sellingNameId: f.sellingNameId, packSize: Number(f.packSize), tp: parseTakaInput(f.tp) ?? '', retail: parseTakaInput(f.retail) ?? '', mrp: parseTakaInput(f.mrp) ?? '' })}
      success={(i: Item) => t('prod.itemAdded', { code: i.code })}
      invalidate={[['items']]}
    >
      {({ errors }) => (
        <FormGrid>
          <SelectField label={t('f.sellingName')} value={f.sellingNameId} onChange={(sellingNameId) => set({ sellingNameId })} placeholder={t('common.choose')} options={(names.data ?? []).map((n) => ({ value: n.id, label: `${n.name} · ${n.crop.name}` }))} error={errors.sellingNameId} required className="sm:col-span-2" />
          <TextField label={t('f.packSize')} inputMode="numeric" value={f.packSize} onChange={(packSize) => set({ packSize })} suffix="g" error={errors.packSize} required />
          <MoneyField label={t('f.tp')} value={f.tp} onChange={(tp) => set({ tp })} error={errors.tp} required />
          <MoneyField label={t('f.retail')} value={f.retail} onChange={(retail) => set({ retail })} error={errors.retail} required />
          <MoneyField label={t('f.mrp')} value={f.mrp} onChange={(mrp) => set({ mrp })} error={errors.mrp} required />
        </FormGrid>
      )}
    </FormModal>
  )
}

function PriceForm({ item, onClose }: { item: Item; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [f, setF] = useState({ tp: poishaToInput(item.tp), retail: poishaToInput(item.retail), mrp: poishaToInput(item.mrp), reason: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  return (
    <FormModal
      onClose={onClose}
      title={t('prod.changePrices')}
      description={`${item.sellingName.name} · ${fmt.packSize(item.packSize)} · ${item.code}`}
      submitLabel={t('common.save')}
      onSubmit={() => mastersApi.updatePrices(item.id, { tp: parseTakaInput(f.tp) ?? '', retail: parseTakaInput(f.retail) ?? '', mrp: parseTakaInput(f.mrp) ?? '', reason: f.reason.trim() })}
      success={t('prod.pricesSaved')}
      invalidate={[['items']]}
    >
      {({ errors }) => (
        <>
          <FormGrid cols={3}>
            <MoneyField label={t('f.tp')} value={f.tp} onChange={(tp) => set({ tp })} error={errors.tp} />
            <MoneyField label={t('f.retail')} value={f.retail} onChange={(retail) => set({ retail })} error={errors.retail} />
            <MoneyField label={t('f.mrp')} value={f.mrp} onChange={(mrp) => set({ mrp })} error={errors.mrp} />
          </FormGrid>
          <Note>{t('prod.priceRule')}</Note>
          <TextAreaField label={t('f.reason')} value={f.reason} onChange={(reason) => set({ reason })} error={errors.reason} required rows={2} hint={t('common.reasonHint')} />
        </>
      )}
    </FormModal>
  )
}

function NamesTab() {
  const { t } = useI18n()
  const { can } = useAuth()
  const query = useSellingNames()
  const crops = useCropOptions()
  const [adding, setAdding] = useState(false)
  const [crop, setCrop] = useState('')
  const rows = (query.data ?? []).filter((n) => !crop || n.crop.id === crop)
  const columns: Column<SellingName>[] = [
    { key: 'name', header: t('f.sellingName'), cell: (n) => <span className="font-semibold">{n.name}</span> },
    { key: 'crop', header: t('f.crop'), cell: (n) => n.crop.name },
    { key: 'items', header: t('prod.items'), align: 'right', cell: (n) => n.items },
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <FilterSelect label={t('f.crop')} value={crop} onChange={setCrop} allLabel="" options={crops} />
        {can(PERM.editMasters) && <Button className="ml-auto" onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('prod.addName')}</Button>}
      </Toolbar>
      <Note className="mb-3">{t('prod.namesNote')}</Note>
      <DataTable label={t('f.sellingName')} columns={columns} rows={query.data && rows} rowKey={(n) => n.id} loading={query.isFetching} error={query.error} minWidth={480} />
      {adding && <NameForm onClose={() => setAdding(false)} />}
    </>
  )
}

function NameForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const crops = useCropOptions()
  const [cropId, setCropId] = useState('')
  const [name, setName] = useState('')
  return (
    <FormModal onClose={onClose} title={t('prod.addName')} submitLabel={t('common.add')} size="sm" onSubmit={() => mastersApi.addSellingName({ cropId, name: name.trim() })} success={t('common.saved')} invalidate={[['selling-names']]}>
      {({ errors }) => (
        <>
          <SelectField label={t('f.crop')} value={cropId} onChange={setCropId} options={crops} placeholder={t('common.choose')} error={errors.cropId} required />
          <TextField label={t('f.sellingName')} value={name} onChange={setName} error={errors.name} required />
        </>
      )}
    </FormModal>
  )
}

function VarietiesTab() {
  const { t } = useI18n()
  const { can } = useAuth()
  const crops = useCropOptions()
  const { params, query } = usePagedList('varieties', mastersApi.varieties, undefined, 'v.')
  const [adding, setAdding] = useState(false)
  const seesSuppliers = can(PERM.viewSuppliers)
  const columns: Column<Variety>[] = [
    { key: 'name', header: t('f.variety'), cell: (v) => <span className="font-semibold">{v.name}</span> },
    { key: 'crop', header: t('f.crop'), cell: (v) => v.crop.name },
    ...(seesSuppliers
      ? [
          { key: 'code', header: t('f.varietyCode'), cell: (v: Variety) => (v.code ? <Code>{v.code}</Code> : '—') },
          { key: 'supplier', header: t('f.supplier'), cell: (v: Variety) => v.supplier?.name ?? '—' },
        ]
      : []),
    { key: 'lots', header: t('prod.lots'), align: 'right', cell: (v) => v.lots },
  ]
  return (
    <>
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} />
        <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.varieties} fileName="varieties" query={params.query} />
          {can(PERM.editMasters) && seesSuppliers && <Button onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('prod.addVariety')}</Button>}
        </div>
      </Toolbar>
      {!seesSuppliers && <Note className="mb-3">{t('prod.supplierHidden')}</Note>}
      <DataTable label={t('f.variety')} columns={columns} rows={query.data?.items} rowKey={(v) => v.id} loading={query.isFetching} error={query.error} minWidth={560} />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <VarietyForm onClose={() => setAdding(false)} />}
    </>
  )
}

function VarietyForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const crops = useCropOptions()
  const suppliers = useSupplierOptions()
  const [f, setF] = useState({ cropId: '', name: '', code: '', supplierId: '' })
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }))
  return (
    <FormModal onClose={onClose} title={t('prod.addVariety')} submitLabel={t('common.add')} onSubmit={() => mastersApi.addVariety(f)} success={t('common.saved')} invalidate={[['varieties']]}>
      {({ errors }) => (
        <FormGrid>
          <SelectField label={t('f.crop')} value={f.cropId} onChange={(cropId) => set({ cropId })} options={crops} placeholder={t('common.choose')} error={errors.cropId} required />
          <TextField label={t('f.variety')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required />
          <SelectField label={t('f.supplier')} value={f.supplierId} onChange={(supplierId) => set({ supplierId })} options={suppliers} placeholder={t('common.choose')} error={errors.supplierId} required />
          <TextField label={t('f.varietyCode')} value={f.code} onChange={(code) => set({ code })} error={errors.code} required />
        </FormGrid>
      )}
    </FormModal>
  )
}

function CropsTab() {
  const { t, lang } = useI18n()
  const { can } = useAuth()
  const query = useCrops()
  const [adding, setAdding] = useState(false)
  const columns: Column<Crop>[] = [
    { key: 'name', header: t('f.crop'), cell: (c) => <span className="font-semibold">{c.name}</span> },
    { key: 'other', header: lang === 'bn' ? 'English' : 'বাংলা', cell: (c) => (lang === 'bn' ? c.name : c.nameBn) },
    { key: 'varieties', header: t('f.variety'), align: 'right', cell: (c) => c.varieties },
    { key: 'names', header: t('f.sellingName'), align: 'right', cell: (c) => c.sellingNames },
  ]
  return (
    <>
      {can(PERM.editMasters) && (
        <Toolbar className="mb-3 justify-end">
          <Button onClick={() => setAdding(true)}><Plus aria-hidden className="size-4" />{t('prod.addCrop')}</Button>
        </Toolbar>
      )}
      <DataTable label={t('f.crop')} columns={columns} rows={query.data} rowKey={(c) => c.id} loading={query.isFetching} error={query.error} minWidth={480} />
      {adding && <CropForm onClose={() => setAdding(false)} />}
    </>
  )
}

function CropForm({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [nameBn, setNameBn] = useState('')
  return (
    <FormModal onClose={onClose} size="sm" title={t('prod.addCrop')} submitLabel={t('common.add')} onSubmit={() => mastersApi.addCrop({ name: name.trim(), nameBn: nameBn.trim() })} success={t('common.saved')} invalidate={[['crops']]}>
      {({ errors }) => (
        <>
          <TextField label="English" value={name} onChange={setName} error={errors.name} required />
          <TextField label="বাংলা" value={nameBn} onChange={setNameBn} error={errors.nameBn} required />
        </>
      )}
    </FormModal>
  )
}
