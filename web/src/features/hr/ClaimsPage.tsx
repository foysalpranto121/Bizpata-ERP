import { Check, Paperclip, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { hrApi, LIST } from '@/api/endpoints'
import type { Claim, Loan } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ReasonDialog } from '@/components/ReasonDialog'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField, FormGrid, MoneyField, SelectField, TextField } from '@/components/form'
import { StatusBadge } from '@/components/StatusBadge'
import { labelClass } from '@/components/styles'
import { Tabs } from '@/components/Tabs'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useAction } from '@/hooks/useAction'
import { useI18n } from '@/i18n/context'
import { addPoisha, parseTakaInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList, useTabParam } from '../common/hooks'
import { useMe, useStaffOptions } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'
import { ChoiceField } from '../crm/parts'
import { CLAIM_HEADS, CLAIM_STATUSES, storedLabel } from './hr'

const VIEWS = ['claims', 'loans'] as const
type View = (typeof VIEWS)[number]

/** Claims and loans (FR-HR-05): expense claims with receipts, approved and then paid; staff loans and salary advances cut monthly. */
export function ClaimsPage() {
  const { t } = useI18n()
  const [view, setView] = useTabParam<View>(VIEWS, 'claims')
  return (
    <Stack>
      <Tabs
        label={t('clm.views')}
        value={view}
        onChange={setView}
        tabs={[
          { id: 'claims', label: t('clm.v.claims') },
          { id: 'loans', label: t('clm.v.loans') },
        ]}
      >
        {view === 'claims' ? <ClaimsView /> : <LoansView />}
      </Tabs>
    </Stack>
  )
}

// ---------------------------------------------------------------- claims

function ClaimsView() {
  const i18n = useI18n()
  const { t, tk, fmt } = i18n
  const { can } = useAuth()
  const me = useMe()
  const { params, query } = usePagedList<Claim>('claims', hrApi.claims)
  const staff = useStaffOptions()
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState<{ claim: Claim; kind: 'decline' | 'pay' } | null>(null)
  const KEYS = [['claims'], ['approvals'], ['approvals-inbox'], ['dashboard']]
  const approve = useAction((c: Claim) => hrApi.decideClaim(c.id, 'approve'), { success: (c) => t('clm.approvedOne', { number: c.number }), invalidate: KEYS })
  // The confirm dialog shows its own error, so this one stays quiet.
  const decide = useAction((v: { claim: Claim; kind: 'decline' | 'pay'; note?: string }) => hrApi.decideClaim(v.claim.id, v.kind, v.note), {
    success: (c, v) => (v.kind === 'pay' ? t('clm.paidOne', { number: c.number }) : t('clm.declinedOne', { number: c.number })),
    invalidate: KEYS,
    quietError: true,
  })
  const canDecide = can(PERM.approvePayroll)
  const canPay = can(PERM.postVoucher)

  const columns: Column<Claim>[] = [
    {
      key: 'number',
      header: t('clm.claim'),
      nowrap: true,
      cell: (c) => (
        <>
          <Code>{c.number}</Code>
          <Sub>{fmt.date(c.date)}</Sub>
        </>
      ),
    },
    { key: 'staff', header: t('clm.staff'), cell: (c) => <span className="font-semibold">{c.staff.name}</span> },
    {
      key: 'lines',
      header: t('clm.costs'),
      className: 'min-w-[240px]',
      cell: (c) => (
        <ul className="flex flex-col gap-0.5">
          {c.lines.map((l, i) => (
            <li key={i} className="flex items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1">{storedLabel(i18n, 'claimHead', l.head)}</span>
              <Money value={l.amount} className="text-ink-2" />
              {l.receipt ? (
                <span title={t('clm.receipt')} className="text-primary">
                  <Paperclip aria-hidden className="size-3.5" />
                  <span className="sr-only">{t('clm.receipt')}</span>
                </span>
              ) : (
                <span title={t('clm.noReceipt')} className="text-[11px] font-semibold text-[#8a5a00]">
                  {t('clm.noReceiptShort')}
                </span>
              )}
            </li>
          ))}
        </ul>
      ),
    },
    { key: 'total', header: t('clm.total'), align: 'right', cell: (c) => <Money value={c.total} strong /> },
    {
      key: 'status',
      header: t('clm.status'),
      cell: (c) => (
        <>
          <StatusBadge status={c.status} />
          {c.approver && <Sub>{c.status === 'declined' ? t('clm.declinedBy', { name: c.approver }) : t('clm.approvedBy', { name: c.approver })}</Sub>}
          {c.status === 'declined' && c.note && <Sub>“{c.note}”</Sub>}
        </>
      ),
    },
    {
      key: 'act',
      header: <span className="sr-only">{t('clm.actions')}</span>,
      align: 'right',
      nowrap: true,
      cell: (c) => {
        const own = c.staff.id === me?.id
        if (c.status === 'pending' && canDecide && !own)
          return (
            <span className="inline-flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setAsking({ claim: c, kind: 'decline' })} aria-label={t('clm.declineOne', { number: c.number })}>
                <X aria-hidden className="size-3.5" />
                {t('clm.decline')}
              </Button>
              <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate(c)} aria-label={t('clm.approveOne', { number: c.number })}>
                <Check aria-hidden className="size-3.5" />
                {t('clm.approve')}
              </Button>
            </span>
          )
        if (c.status === 'pending' && own) return <span className="text-xs text-ink-3">{t('clm.notOwn')}</span>
        if (c.status === 'approved' && canPay)
          return (
            <Button size="sm" onClick={() => setAsking({ claim: c, kind: 'pay' })} aria-label={t('clm.payOne', { number: c.number })}>
              {t('clm.pay')}
            </Button>
          )
        return null
      },
    },
  ]

  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('clm.search')} />
        <FilterSelect label={t('clm.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={CLAIM_STATUSES.map((s) => ({ value: s, label: tk(`status.${s}`) }))} />
        <FilterSelect label={t('clm.staff')} value={params.get('staffId')} onChange={(staffId) => params.set({ staffId })} allLabel="" options={[{ value: 'me', label: t('task.me') }, ...staff]} />
        <DateRange from={params.get('from')} to={params.get('to')} onChange={(range) => params.set(range)} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.claims} fileName="claims" query={params.query} />
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t('clm.add')}
          </Button>
        </div>
      </Toolbar>
      <DataTable
        label={t('clm.v.claims')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(c) => c.id}
        loading={query.isFetching}
        error={query.error}
        onRetry={() => void query.refetch()}
        minWidth={980}
        empty={t('clm.none')}
      />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <ClaimForm onClose={() => setAdding(false)} />}
      {asking?.kind === 'decline' && (
        <ReasonDialog
          open
          onClose={() => setAsking(null)}
          variant="danger"
          title={t('clm.declineTitle', { number: asking.claim.number })}
          description={t('clm.declineHint', { name: asking.claim.staff.name, amount: fmt.money(asking.claim.total) })}
          reasonLabel={t('clm.declineReason')}
          confirmLabel={t('clm.decline')}
          onConfirm={(note) => decide.mutateAsync({ ...asking, note })}
        />
      )}
      {asking?.kind === 'pay' && (
        <ConfirmDialog
          open
          onClose={() => setAsking(null)}
          title={t('clm.payTitle', { number: asking.claim.number })}
          description={t('clm.payHint', { name: asking.claim.staff.name, amount: fmt.money(asking.claim.total) })}
          confirmLabel={t('clm.pay')}
          onConfirm={() => decide.mutateAsync(asking)}
        />
      )}
    </section>
  )
}

interface ClaimLine {
  head: string
  amount: string
  receipt: boolean
}

function ClaimForm({ onClose }: { onClose: () => void }) {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const { can } = useAuth()
  const me = useMe()
  const staff = useStaffOptions()
  const today = todayInDhaka()
  const forOthers = can(PERM.editHr)
  const [staffId, setStaffId] = useState(me?.id ?? '')
  const [date, setDate] = useState(today)
  const [lines, setLines] = useState<ClaimLine[]>([{ head: CLAIM_HEADS[0], amount: '', receipt: true }])
  const setLine = (i: number, patch: Partial<ClaimLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const total = addPoisha(...lines.map((l) => parseTakaInput(l.amount) ?? '0'))
  const people = forOthers ? staff : staff.filter((s) => s.value === me?.id)
  return (
    <FormModal
      size="lg"
      onClose={onClose}
      title={t('clm.add')}
      description={t('clm.addHint')}
      submitLabel={t('clm.send')}
      onSubmit={() => hrApi.addClaim({ staffId, date, lines: lines.map((l) => ({ head: l.head.trim(), amount: parseTakaInput(l.amount) ?? '', receipt: l.receipt })) })}
      success={(c) => t('clm.sent', { number: c.number })}
      invalidate={[['claims'], ['approvals'], ['approvals-inbox'], ['dashboard']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField label={t('clm.staff')} value={staffId} onChange={setStaffId} options={people} disabled={!forOthers} error={errors.staffId} required />
            <TextField type="date" label={t('clm.date')} value={date} onChange={setDate} max={today} error={errors.date} required />
          </FormGrid>
          <fieldset className="flex flex-col gap-2">
            <legend className={labelClass}>{t('clm.costs')}</legend>
            {lines.map((l, i) => (
              <div key={i} className="grid items-start gap-2 rounded-xl border border-line p-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto_auto]">
                <SelectField label={<span className="sr-only">{t('clm.headN', { n: i + 1 })}</span>} value={l.head} onChange={(head) => setLine(i, { head })} options={CLAIM_HEADS.map((h) => ({ value: h, label: storedLabel(i18n, 'claimHead', h) }))} />
                <MoneyField label={<span className="sr-only">{t('clm.amountN', { n: i + 1 })}</span>} value={l.amount} onChange={(amount) => setLine(i, { amount })} />
                <div className="pt-2">
                  <CheckboxField label={t('clm.receipt')} checked={l.receipt} onChange={(receipt) => setLine(i, { receipt })} />
                </div>
                {lines.length > 1 ? (
                  <Button variant="ghost" size="sm" className="mt-1" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={t('clm.removeN', { n: i + 1 })}>
                    <Trash2 aria-hidden className="size-4" />
                  </Button>
                ) : (
                  <span />
                )}
              </div>
            ))}
            {errors.lines && <p className="text-[11px] font-medium text-danger">{errors.lines}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {lines.length < 8 && (
                <Button variant="outline" size="sm" onClick={() => setLines([...lines, { head: CLAIM_HEADS[0], amount: '', receipt: true }])}>
                  <Plus aria-hidden className="size-3.5" />
                  {t('clm.addLine')}
                </Button>
              )}
              <p className="ml-auto text-sm">
                {t('clm.total')}: <span className="tabular font-semibold">{fmt.money(total)}</span>
              </p>
            </div>
          </fieldset>
          {lines.some((l) => !l.receipt) && <Note tone="warn">{t('clm.noReceiptNote')}</Note>}
        </>
      )}
    </FormModal>
  )
}

// ---------------------------------------------------------------- loans and advances

function LoansView() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList<Loan>('loans', hrApi.loans)
  const [adding, setAdding] = useState(false)
  const columns: Column<Loan>[] = [
    {
      key: 'number',
      header: t('loan.number'),
      nowrap: true,
      cell: (l) => (
        <>
          <Code>{l.number}</Code>
          <Sub>{t('loan.since', { date: fmt.date(l.startedOn) })}</Sub>
        </>
      ),
    },
    { key: 'staff', header: t('clm.staff'), cell: (l) => <span className="font-semibold">{l.staff.name}</span> },
    { key: 'kind', header: t('loan.kind'), cell: (l) => tk(`enum.loanKind.${l.kind}`) },
    { key: 'amount', header: t('loan.amount'), align: 'right', cell: (l) => <Money value={l.amount} /> },
    { key: 'cut', header: t('loan.monthlyCut'), align: 'right', cell: (l) => <Money value={l.monthlyCut} /> },
    {
      key: 'paid',
      header: t('loan.paidBack'),
      className: 'min-w-[200px]',
      cell: (l) => {
        const pct = Number(l.amount) > 0 ? Math.min(100, (Number(l.paid) / Number(l.amount)) * 100) : 0
        return (
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-inset" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            <span className="tabular text-xs text-ink-2">{t('loan.left', { amount: fmt.money(l.left) })}</span>
          </div>
        )
      },
    },
    { key: 'status', header: t('clm.status'), cell: (l) => <StatusBadge status={l.status} /> },
  ]
  return (
    <section className="card p-4">
      <Toolbar className="mb-3">
        <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('loan.search')} />
        <FilterSelect label={t('clm.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={(['running', 'settled'] as const).map((s) => ({ value: s, label: tk(`status.${s}`) }))} />
        <FilterSelect label={t('loan.kind')} value={params.get('kind')} onChange={(kind) => params.set({ kind })} allLabel="" options={(['loan', 'advance'] as const).map((k) => ({ value: k, label: tk(`enum.loanKind.${k}`) }))} />
        <div className="ml-auto flex gap-2">
          <ExportButton path={LIST.loans} fileName="loans" query={params.query} />
          {can(PERM.editHr) && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden className="size-4" />
              {t('loan.add')}
            </Button>
          )}
        </div>
      </Toolbar>
      <Note className="mb-3">{t('loan.hint')}</Note>
      <DataTable
        label={t('clm.v.loans')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(l) => l.id}
        loading={query.isFetching}
        error={query.error}
        onRetry={() => void query.refetch()}
        minWidth={900}
        empty={t('loan.none')}
      />
      <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      {adding && <LoanForm onClose={() => setAdding(false)} />}
    </section>
  )
}

function LoanForm({ onClose }: { onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const staff = useStaffOptions()
  const today = todayInDhaka()
  const [staffId, setStaffId] = useState('')
  const [kind, setKind] = useState<Loan['kind']>('advance')
  const [amount, setAmount] = useState('')
  const [cut, setCut] = useState('')
  const [startedOn, setStartedOn] = useState(today)
  const a = Number(parseTakaInput(amount) ?? 0)
  const c = Number(parseTakaInput(cut) ?? 0)
  const months = a > 0 && c > 0 ? Math.ceil(a / c) : 0
  return (
    <FormModal
      onClose={onClose}
      title={t('loan.add')}
      submitLabel={t('loan.save')}
      onSubmit={() => hrApi.addLoan({ staffId, kind, amount: parseTakaInput(amount) ?? '', monthlyCut: parseTakaInput(cut) ?? '', startedOn })}
      success={(l) => t('loan.saved', { name: l.staff.name, number: l.number })}
      invalidate={[['loans'], ['salary-sheet']]}
    >
      {({ errors }) => (
        <>
          <SelectField label={t('clm.staff')} value={staffId} onChange={setStaffId} options={staff} placeholder={t('common.choose')} error={errors.staffId} required />
          <ChoiceField<Loan['kind']> label={t('loan.kind')} value={kind} onChange={setKind} options={(['advance', 'loan'] as const).map((k) => ({ value: k, label: tk(`enum.loanKind.${k}`) }))} />
          <FormGrid>
            <MoneyField label={t('loan.amount')} value={amount} onChange={setAmount} error={errors.amount} required />
            <MoneyField label={t('loan.monthlyCut')} value={cut} onChange={setCut} error={errors.monthlyCut} hint={months > 0 ? t('loan.months', { count: months }) : undefined} required />
          </FormGrid>
          <TextField type="date" label={t('loan.start')} value={startedOn} onChange={setStartedOn} error={errors.startedOn} required />
          <Note>{t('loan.posts', { amount: a > 0 ? fmt.money(String(a)) : '—' })}</Note>
        </>
      )}
    </FormModal>
  )
}
