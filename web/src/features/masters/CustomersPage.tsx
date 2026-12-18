import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, PhoneCall, Plus, ShieldAlert, UserPen } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { LIST, mastersApi } from '@/api/endpoints'
import type { Customer, CustomerCategory, CustomerInput } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, MoneyField, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { parseTakaInput, poishaToInput } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useAreaOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

const CATEGORIES: CustomerCategory[] = ['dealer', 'retailer', 'agent', 'farmer']

/** Customer list with masked phones, approval of new customers and changes with a reason (FR-MST-01, 02, FR-PLT-08). */
export function CustomersPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList('customers', mastersApi.customers)
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const districts = useAreaOptions('district')
  const masked = !can(PERM.fullNumbers)

  const columns: Column<Customer>[] = [
    { key: 'code', header: t('f.code'), cell: (c) => <Code>{c.code}</Code>, nowrap: true },
    { key: 'name', header: t('f.name'), cell: (c) => (<><span className="font-semibold">{c.name}</span><Sub>{fmt.digits(c.phone)}</Sub></>) },
    { key: 'category', header: t('f.category'), cell: (c) => (<>{tk(`enum.category.${c.category}`)}<Sub>{tk(`enum.trade.${c.trade}`)}</Sub></>) },
    { key: 'district', header: t('f.district'), cell: (c) => (<>{c.district.name}<Sub>{c.territory?.name ?? '—'}</Sub></>) },
    { key: 'officer', header: t('f.officer'), cell: (c) => c.officer?.name ?? '—' },
    { key: 'status', header: t('f.status'), cell: (c) => <StatusBadge status={c.status} /> },
    { key: 'limit', header: t('f.creditLimit'), align: 'right', cell: (c) => <Money value={c.creditLimit} /> },
    { key: 'due', header: t('f.due'), align: 'right', cell: (c) => (<><Money value={c.due} strong={Number(c.due) > 0} />{Number(c.overdue) > 0 && <Sub><span className="text-danger">{t('f.overdue')} {fmt.money(c.overdue)}</span></Sub>}</>) },
    { key: 'last', header: t('cust.lastOrder'), nowrap: true, cell: (c) => (c.lastOrderOn ? fmt.date(c.lastOrderOn) : '—') },
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Toolbar className="mb-3">
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('cust.search')} />
          <FilterSelect label={t('f.category')} value={params.get('category')} onChange={(category) => params.set({ category })} allLabel="" options={CATEGORIES.map((c) => ({ value: c, label: tk(`enum.category.${c}`) }))} />
          <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={['new', 'approved', 'blocked'].map((s) => ({ value: s, label: tk(`status.${s}`) }))} />
          <FilterSelect label={t('f.district')} value={params.get('districtId')} onChange={(districtId) => params.set({ districtId })} allLabel="" options={districts} />
          <FilterSelect label={t('cust.money')} value={params.get('due')} onChange={(due) => params.set({ due })} allLabel="" options={[{ value: 'due', label: t('cust.owes') }, { value: 'overdue', label: t('f.overdue') }]} />
          <div className="ml-auto flex gap-2">
            <ExportButton path={LIST.customers} fileName="customers" query={params.query} />
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden className="size-4" />
              {t('cust.add')}
            </Button>
          </div>
        </Toolbar>
        {masked && <Note className="mb-3">{t('cust.maskedNote')}</Note>}
        <DataTable label={t('nav.crm.customers')} columns={columns} rows={query.data?.items} rowKey={(c) => c.id} loading={query.isFetching} error={query.error} onRetry={() => void query.refetch()} onRowClick={(c) => setOpen(c.id)} minWidth={1040} />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </section>
      {open && <CustomerDrawer id={open} onClose={() => setOpen(null)} />}
      {adding && <CustomerForm onClose={() => setAdding(false)} onOpen={(id) => { setAdding(false); setOpen(id) }} />}
    </Stack>
  )
}

function CustomerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { data: c, error, refetch } = useQuery({ queryKey: ['customer', id], queryFn: () => mastersApi.customer(id) })
  const [editing, setEditing] = useState(false)
  const approve = useAction(() => mastersApi.approveCustomer(id), { success: t('cust.approved'), invalidate: [['customers'], ['customer', id], ['approvals']] })
  return (
    <Modal open side onClose={onClose} title={c ? `${c.name}` : t('common.loading')} description={c && <Code>{c.code}</Code>}>
      {error ? (
        <Note tone="bad">{error instanceof ApiError ? error.message : String(error)} <button className="underline" onClick={() => void refetch()}>{t('common.retry')}</button></Note>
      ) : !c ? (
        <p className="text-sm text-ink-3">{t('common.loading')}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} />
            <StatusBadge status={c.level === 'good' ? 'on_track' : c.level === 'weak' ? 'behind' : 'new'} label={tk(`enum.level.${c.level}`)} />
            {c.status === 'blocked' && <span className="inline-flex items-center gap-1 text-xs text-danger"><ShieldAlert aria-hidden className="size-3.5" />{t('error.CUSTOMER_BLOCKED')}</span>}
          </div>
          <DetailList
            items={[
              { label: t('f.phone'), value: <span className="tabular">{fmt.digits(c.phone)}</span> },
              { label: t('f.category'), value: `${tk(`enum.category.${c.category}`)} · ${tk(`enum.trade.${c.trade}`)}` },
              { label: t('f.division'), value: c.division.name },
              { label: t('f.district'), value: c.district.name },
              { label: t('f.territory'), value: c.territory?.name },
              { label: t('f.officer'), value: c.officer?.name },
              { label: t('f.creditLimit'), value: <Money value={c.creditLimit} /> },
              { label: t('f.creditDays'), value: t('common.daysCount', { n: c.creditDays }) },
              { label: t('f.due'), value: <Money value={c.due} strong /> },
              { label: t('f.overdue'), value: <Money value={c.overdue} className={Number(c.overdue) > 0 ? 'text-danger' : ''} /> },
              { label: t('f.advance'), value: <Money value={c.advance} /> },
              { label: t('cust.lastOrder'), value: c.lastOrderOn ? fmt.date(c.lastOrderOn) : '—' },
              { label: t('f.shopAddress'), value: c.shopAddress || '—' },
              { label: t('f.deliveryAddress'), value: c.deliveryAddress || '—' },
              { label: t('f.bestCallTimes'), value: c.bestCallTimes || '—' },
              { label: t('f.addedBy'), value: `${c.addedBy} · ${fmt.dateTime(c.createdAt)}` },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {c.status === 'new' && can(PERM.approveCustomer) && (
              <Button onClick={() => approve.mutate()} disabled={approve.isPending}>
                <CheckCircle2 aria-hidden className="size-4" />
                {t('cust.approve')}
              </Button>
            )}
            {can(PERM.editMasters) && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <UserPen aria-hidden className="size-4" />
                {t('common.edit')}
              </Button>
            )}
            {can('crm.view') && (
              <Link to={`/crm/desk?customer=${c.id}`} className={buttonClass('outline')}>
                <PhoneCall aria-hidden className="size-4" />
                {t('cust.callDesk')}
              </Link>
            )}
            {can('sales.create') && c.status !== 'blocked' && (
              <Link to={`/sales/orders?new=${c.id}`} className={buttonClass('outline')}>
                <Plus aria-hidden className="size-4" />
                {t('cust.newOrder')}
              </Link>
            )}
          </div>
          {c.status === 'new' && <Note tone="warn">{t('cust.newNote')}</Note>}
        </div>
      )}
      {editing && c && <CustomerForm customer={c} onClose={() => setEditing(false)} />}
    </Modal>
  )
}

/**
 * Adds a customer, or changes one with a reason. The call desk opens it with the caller's number
 * already typed (`initialPhone`) and goes to the new customer's screen afterwards (`onAdded`).
 */
export function CustomerForm({ customer, onClose, onOpen, initialPhone = '', initialTrade = 'retail', onAdded }: { customer?: Customer; onClose: () => void; onOpen?: (id: string) => void; initialPhone?: string; initialTrade?: 'retail' | 'wholesale'; onAdded?: (customer: Customer) => void }) {
  const { t, tk } = useI18n()
  const districts = useAreaOptions('district')
  const [f, setF] = useState({
    name: customer?.name ?? '',
    phone: customer ? '' : initialPhone,
    category: (customer?.category ?? 'farmer') as CustomerCategory,
    trade: customer?.trade ?? initialTrade,
    districtId: customer?.district.id ?? '',
    creditLimit: customer ? poishaToInput(customer.creditLimit) : '0',
    creditDays: String(customer?.creditDays ?? 0),
    shopAddress: customer?.shopAddress ?? '',
    deliveryAddress: customer?.deliveryAddress ?? '',
    bestCallTimes: customer?.bestCallTimes ?? '',
    reason: '',
  })
  const [existing, setExisting] = useState<Customer | null>(null)
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }))
  const limit = parseTakaInput(f.creditLimit)

  const submit = async () => {
    const input: CustomerInput = {
      name: f.name.trim(),
      phone: f.phone.trim(),
      category: f.category,
      trade: f.trade,
      districtId: f.districtId,
      creditLimit: limit ?? 'x',
      creditDays: Number(f.creditDays) || 0,
      shopAddress: f.shopAddress.trim(),
      deliveryAddress: f.deliveryAddress.trim(),
      bestCallTimes: f.bestCallTimes.trim(),
    }
    try {
      if (customer) {
        const { phone: _phone, ...rest } = input
        return await mastersApi.updateCustomer(customer.id, { ...rest, reason: f.reason.trim() })
      }
      return await mastersApi.addCustomer(input)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CUSTOMER_EXISTS') setExisting((error.details as { customer?: Customer } | null)?.customer ?? null)
      throw error
    }
  }

  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={customer ? t('cust.editTitle', { code: customer.code }) : t('cust.addTitle')}
      description={customer ? undefined : t('cust.addHint')}
      submitLabel={customer ? t('common.save') : t('cust.add')}
      onSubmit={submit}
      success={(c: Customer) => (customer ? t('cust.updated') : t('cust.added', { code: c.code }))}
      invalidate={[['customers'], ['customer'], ['approvals']]}
      onDone={(c: Customer) => { if (!customer) onAdded?.(c) }}
    >
      {({ errors }) => (
        <>
          {existing && (
            <Note tone="warn">
              {t('cust.exists', { name: existing.name, code: existing.code })}{' '}
              {onOpen && <button type="button" className="font-semibold underline" onClick={() => onOpen(existing.id)}>{t('cust.openExisting', { code: existing.code })}</button>}
            </Note>
          )}
          <FormGrid>
            <TextField label={t('f.name')} value={f.name} onChange={(name) => set({ name })} error={errors.name} required autoFocus />
            {!customer && <TextField label={t('f.phone')} type="tel" inputMode="tel" value={f.phone} onChange={(phone) => set({ phone })} error={errors.phone} required placeholder="01XXXXXXXXX" hint={t('cust.phoneHint')} />}
            <SelectField label={t('f.category')} value={f.category} onChange={(v) => set({ category: v as CustomerCategory })} options={CATEGORIES.map((c) => ({ value: c, label: tk(`enum.category.${c}`) }))} />
            <SelectField label={t('f.trade')} value={f.trade} onChange={(v) => set({ trade: v as 'retail' | 'wholesale' })} options={['retail', 'wholesale'].map((v) => ({ value: v, label: tk(`enum.trade.${v}`) }))} />
            <SelectField label={t('f.district')} value={f.districtId} onChange={(districtId) => set({ districtId })} options={districts} placeholder={t('common.choose')} error={errors.districtId} required />
            <MoneyField label={t('f.creditLimit')} value={f.creditLimit} onChange={(creditLimit) => set({ creditLimit })} error={errors.creditLimit ?? (limit === null ? t('cust.amountHint') : undefined)} />
            <TextField label={t('f.creditDays')} inputMode="numeric" value={f.creditDays} onChange={(creditDays) => set({ creditDays })} suffix={t('common.day')} />
            <TextField label={t('f.bestCallTimes')} value={f.bestCallTimes} onChange={(bestCallTimes) => set({ bestCallTimes })} placeholder={t('cust.callTimesHint')} />
          </FormGrid>
          <FormGrid>
            <TextAreaField label={t('f.shopAddress')} value={f.shopAddress} onChange={(shopAddress) => set({ shopAddress })} rows={2} />
            <TextAreaField label={t('f.deliveryAddress')} value={f.deliveryAddress} onChange={(deliveryAddress) => set({ deliveryAddress })} rows={2} />
          </FormGrid>
          {customer && <TextAreaField label={t('f.reason')} value={f.reason} onChange={(reason) => set({ reason })} error={errors.reason} required hint={t('common.reasonHint')} rows={2} />}
        </>
      )}
    </FormModal>
  )
}
