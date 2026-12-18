import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Plus, RotateCcw, Scale, X } from 'lucide-react'
import { useState } from 'react'
import { accountsApi, LIST } from '@/api/endpoints'
import type { Account, AccountKind, Voucher } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { inputClass } from '@/components/styles'
import { useToast } from '@/components/toast'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { addDays, addPoisha, comparePoisha, parseTakaInput, poishaToInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useChart } from '../common/lookups'
import { Code, ExportButton, ListPager, Money, Note, Stack, Sub } from '../common/ui'

type VoucherType = Voucher['type']
const TYPES: readonly VoucherType[] = ['journal', 'contra']
const KINDS: readonly AccountKind[] = ['asset', 'liability', 'equity', 'income', 'expense']

/** "5880 → 1510": the accounts debited, then the accounts credited. */
function flow(v: Voucher) {
  const debits = v.lines.filter((l) => comparePoisha(l.debit, 0) > 0).map((l) => l.account.code)
  const credits = v.lines.filter((l) => comparePoisha(l.credit, 0) > 0).map((l) => l.account.code)
  return `${debits.join(', ')} → ${credits.join(', ')}`
}

/**
 * Journal and contra vouchers (FR-ACC-01, 02, 04): every voucher has a reason and a maker and
 * balances, or the server refuses it. Posted lines are never changed or deleted; a mistake is put
 * right by a reversing voucher.
 */
export function VouchersPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const post = can(PERM.postVoucher)
  const { params, query } = usePagedList('vouchers', accountsApi.vouchers)
  const [openId, setOpenId] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const rows = query.data?.items ?? []
  const open = rows.find((v) => v.id === openId) ?? null

  const columns: Column<Voucher>[] = [
    { key: 'number', header: t('vch.number'), cell: (v) => <><Code>{v.number}</Code><Sub>{fmt.date(v.date)}</Sub></> },
    { key: 'type', header: t('f.type'), cell: (v) => <span className="text-xs font-semibold text-ink-2">{tk(`vch.type.${v.type}`)}</span> },
    {
      key: 'reason',
      header: t('f.reason'),
      cell: (v) => (
        <>
          <span className="line-clamp-2 max-w-[360px]">{v.reason}</span>
          <Sub><span className="tabular">{flow(v)}</span></Sub>
        </>
      ),
    },
    { key: 'total', header: t('f.amount'), align: 'right', cell: (v) => <Money value={v.total} strong /> },
    {
      key: 'status',
      header: t('f.status'),
      cell: (v) => (
        <>
          <StatusBadge status={v.status} />
          {v.reversedBy && <Sub>{t('vch.reversedBy', { number: v.reversedBy })}</Sub>}
          {v.reverses && <Sub>{t('vch.reverses', { number: v.reverses })}</Sub>}
        </>
      ),
    },
    { key: 'maker', header: t('f.maker'), cell: (v) => <span className="text-xs text-ink-2">{v.maker}</span> },
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('vch.search')} />
            <FilterSelect label={t('f.type')} value={params.get('type')} onChange={(type) => params.set({ type })} allLabel="" options={TYPES.map((x) => ({ value: x, label: tk(`vch.type.${x}`) }))} />
            <FilterSelect label={t('f.status')} value={params.get('status')} onChange={(status) => params.set({ status })} allLabel="" options={['posted', 'reversed'].map((x) => ({ value: x, label: tk(`status.${x}`) }))} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <div className="ml-auto flex items-end gap-2">
              {post && (
                <Button onClick={() => setAdding(true)}>
                  <Plus aria-hidden className="size-4" />
                  {t('vch.new')}
                </Button>
              )}
              <ExportButton path={LIST.vouchers} fileName="vouchers" query={params.query} />
            </div>
          </Toolbar>
          <p className="text-xs text-ink-3">{t('vch.rule')}</p>
          <DataTable
            label={t('nav.accounts.vouchers')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(v) => v.id}
            loading={query.isLoading}
            error={query.error}
            onRowClick={(v) => setOpenId(v.id)}
            rowClassName={(v) => (v.status === 'reversed' ? 'text-ink-3' : undefined)}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>
      {open && <VoucherDrawer voucher={open} canPost={post} onClose={() => setOpenId(null)} onReversed={(v) => setOpenId(v.id)} />}
      {adding && <VoucherForm onClose={() => setAdding(false)} onDone={(v) => setOpenId(v.id)} />}
    </Stack>
  )
}

function VoucherDrawer({ voucher: v, canPost, onClose, onReversed }: { voucher: Voucher; canPost: boolean; onClose: () => void; onReversed: (v: Voucher) => void }) {
  const { t, tk, fmt } = useI18n()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [reversing, setReversing] = useState(false)
  const debit = addPoisha(0, ...v.lines.map((l) => l.debit))
  const credit = addPoisha(0, ...v.lines.map((l) => l.credit))
  return (
    <Modal open side onClose={onClose} title={`${tk(`vch.type.${v.type}`)} · ${v.number}`} description={v.reason}>
      <Stack>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={v.status} />
          {v.reversedBy && <span className="text-xs text-ink-3">{t('vch.reversedBy', { number: v.reversedBy })}</span>}
          {v.reverses && <span className="text-xs text-ink-3">{t('vch.reverses', { number: v.reverses })}</span>}
        </div>
        <DetailList
          items={[
            { label: t('f.date'), value: fmt.date(v.date) },
            { label: t('f.maker'), value: v.maker },
            { label: t('f.type'), value: tk(`vch.type.${v.type}`) },
            { label: t('f.amount'), value: <Money value={v.total} strong /> },
          ]}
        />
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-[13px]">
            <thead className="bg-inset text-left text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
              <tr>
                <th className="px-3 py-2">{t('f.account')}</th>
                <th className="px-3 py-2 text-right">{t('f.debit')}</th>
                <th className="px-3 py-2 text-right">{t('f.credit')}</th>
              </tr>
            </thead>
            <tbody>
              {v.lines.map((l, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3 py-2">
                    <span className="tabular font-semibold">{l.account.code}</span> {l.account.name}
                    {l.memo && <Sub>{l.memo}</Sub>}
                  </td>
                  <td className="px-3 py-2 text-right">{comparePoisha(l.debit, 0) > 0 ? <Money value={l.debit} /> : ''}</td>
                  <td className="px-3 py-2 text-right">{comparePoisha(l.credit, 0) > 0 ? <Money value={l.credit} /> : ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line bg-inset/60 font-semibold">
              <tr>
                <td className="px-3 py-2">{t('common.total')}</td>
                <td className="px-3 py-2 text-right"><Money value={debit} /></td>
                <td className="px-3 py-2 text-right"><Money value={credit} /></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <Note>{v.reverses ? t('vch.reversalNote') : t('vch.neverChanged')}</Note>
        {canPost && v.status === 'posted' && !v.reverses && (
          <div className="border-t border-line pt-3">
            <Button variant="outline" onClick={() => setReversing(true)}>
              <RotateCcw aria-hidden className="size-4" />
              {t('vch.reverse')}
            </Button>
          </div>
        )}
      </Stack>
      <ReasonDialog
        open={reversing}
        onClose={() => setReversing(false)}
        title={t('vch.reverseTitle', { number: v.number })}
        description={t('vch.reverseBody')}
        confirmLabel={t('vch.reverse')}
        onConfirm={async (reason) => {
          const back = await accountsApi.reverseVoucher(v.id, reason)
          toast.success(t('vch.reversedDone', { number: back.number }))
          for (const key of [['vouchers'], ['day-book'], ['books'], ['book'], ['reconciliation'], ['report']]) void queryClient.invalidateQueries({ queryKey: key })
          onReversed(back)
        }}
      />
    </Modal>
  )
}

interface DraftLine {
  key: number
  accountCode: string
  memo: string
  debit: string
  credit: string
}

let nextKey = 1
const blankLine = (): DraftLine => ({ key: nextKey++, accountCode: '', memo: '', debit: '', credit: '' })
const isBlank = (l: DraftLine) => !l.accountCode && !l.debit.trim() && !l.credit.trim() && !l.memo.trim()
const amount = (text: string) => (text.trim() ? parseTakaInput(text) : '0')
const abs = (poisha: string) => (poisha.startsWith('-') ? poisha.slice(1) : poisha)

/** A new voucher. It posts only when debits equal credits; the server checks again (FR-ACC-02). */
function VoucherForm({ onClose, onDone }: { onClose: () => void; onDone: (v: Voucher) => void }) {
  const { t, tk, fmt } = useI18n()
  const chart = useChart()
  const closing = useQuery({ queryKey: ['month-close'], queryFn: accountsApi.monthClose })
  const closedThrough = closing.data?.closedThrough ?? null
  const [type, setType] = useState<VoucherType>('journal')
  const [date, setDate] = useState(todayInDhaka())
  const [reason, setReason] = useState('')
  const [lines, setLines] = useState<DraftLine[]>(() => [blankLine(), blankLine()])

  const accounts = (chart.data ?? []).filter((a) => type === 'journal' || a.book !== null)
  const filled = lines.filter((l) => !isBlank(l))
  const index = new Map(filled.map((l, i) => [l.key, i]))
  const bad = filled.some((l) => amount(l.debit) === null || amount(l.credit) === null || (amount(l.debit) ?? '').startsWith('-') || (amount(l.credit) ?? '').startsWith('-'))
  const debit = bad ? '0' : addPoisha(0, ...filled.map((l) => amount(l.debit) ?? '0'))
  const credit = bad ? '0' : addPoisha(0, ...filled.map((l) => amount(l.credit) ?? '0'))
  const gap = addPoisha(debit, `-${credit}`)
  const balanced = !bad && comparePoisha(gap, 0) === 0 && comparePoisha(debit, 0) > 0
  const lateDate = closedThrough !== null && date !== '' && date <= closedThrough

  const change = (key: number, patch: Partial<DraftLine>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const switchType = (next: VoucherType) => {
    setType(next)
    // A contra voucher only moves money between cash, bank, bKash and Nagad.
    if (next === 'contra') {
      const books = new Set((chart.data ?? []).filter((a) => a.book !== null).map((a) => a.code))
      setLines((prev) => prev.map((l) => (l.accountCode && !books.has(l.accountCode) ? { ...l, accountCode: '' } : l)))
    }
  }
  /** Puts the difference on the last empty line, or on a new one. */
  const settle = () => {
    const sign = comparePoisha(gap, 0)
    if (sign === 0) return
    const text = poishaToInput(abs(gap))
    const patch = sign > 0 ? { credit: text, debit: '' } : { debit: text, credit: '' }
    setLines((prev) => {
      const target = [...prev].reverse().find((l) => !l.debit.trim() && !l.credit.trim())
      return target ? prev.map((l) => (l.key === target.key ? { ...l, ...patch } : l)) : [...prev, { ...blankLine(), ...patch }]
    })
  }

  return (
    <FormModal
      onClose={onClose}
      size="xl"
      title={t('vch.formTitle')}
      description={t('vch.formBody')}
      submitLabel={t('vch.post')}
      disabled={!balanced}
      success={(v) => t('vch.posted', { number: v.number })}
      invalidate={[['vouchers'], ['day-book'], ['books'], ['book'], ['reconciliation'], ['report']]}
      onSubmit={() =>
        accountsApi.postVoucher({
          type,
          date,
          reason,
          lines: filled.map((l) => ({ accountCode: l.accountCode, debit: amount(l.debit) === '0' ? '' : (amount(l.debit) ?? ''), credit: amount(l.credit) === '0' ? '' : (amount(l.credit) ?? ''), memo: l.memo })),
        })
      }
      onDone={onDone}
    >
      {({ errors }) => {
        const lineError = (l: DraftLine, field: 'accountCode' | 'debit') => {
          const i = index.get(l.key)
          return i === undefined ? undefined : errors[`lines.${i}.${field}`]
        }
        return (
          <>
            <div className="grid gap-3 sm:grid-cols-[auto_200px_1fr]">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-ink-2">{t('f.type')}</span>
                <div role="radiogroup" aria-label={t('f.type')} className="inline-flex h-9 items-center rounded-full border border-line bg-surface p-0.5">
                  {TYPES.map((x) => (
                    <button
                      key={x}
                      type="button"
                      role="radio"
                      aria-checked={type === x}
                      onClick={() => switchType(x)}
                      className={clsx('h-full rounded-full px-3.5 text-xs font-semibold', type === x ? 'bg-primary text-white' : 'text-ink-2 hover:text-ink')}
                    >
                      {tk(`vch.type.${x}`)}
                    </button>
                  ))}
                </div>
              </div>
              <TextField
                label={t('f.date')}
                type="date"
                value={date}
                onChange={setDate}
                max={todayInDhaka()}
                min={closedThrough ? addDays(closedThrough, 1) : undefined}
                required
                error={errors.date ?? (lateDate ? t('error.MONTH_CLOSED') : undefined)}
                hint={closedThrough ? t('vch.closedThrough', { date: fmt.date(closedThrough) }) : undefined}
              />
              <p className="self-end pb-2 text-xs text-ink-3">{tk(`vch.typeHint.${type}`)}</p>
            </div>
            <TextAreaField label={t('f.reason')} value={reason} onChange={setReason} required rows={2} error={errors.reason} hint={t('vch.reasonHint')} />

            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[720px] text-[13px]">
                <thead className="bg-inset text-left text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                  <tr>
                    <th className="w-[34%] px-3 py-2">{t('f.account')}</th>
                    <th className="px-3 py-2">{t('vch.memo')}</th>
                    <th className="w-36 px-3 py-2 text-right">{t('f.debit')}</th>
                    <th className="w-36 px-3 py-2 text-right">{t('f.credit')}</th>
                    <th className="w-10 px-1 py-2"><span className="sr-only">{t('common.remove')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, row) => {
                    const accountError = lineError(l, 'accountCode')
                    const amountError = lineError(l, 'debit')
                    const n = fmt.digits(row + 1)
                    return (
                      <tr key={l.key} className="border-t border-line align-top">
                        <td className="px-3 py-2">
                          <select aria-label={t('vch.accountOn', { n })} aria-invalid={!!accountError} value={l.accountCode} onChange={(e) => change(l.key, { accountCode: e.target.value })} className={clsx(inputClass, 'pr-8')}>
                            <option value="">{t('common.choose')}</option>
                            <AccountOptions accounts={accounts} />
                          </select>
                          {accountError && <p className="mt-1 text-[11px] font-medium text-danger">{accountError}</p>}
                        </td>
                        <td className="px-3 py-2">
                          <input aria-label={t('vch.memoOn', { n })} value={l.memo} onChange={(e) => change(l.key, { memo: e.target.value })} className={inputClass} placeholder={t('common.optional')} />
                        </td>
                        <td className="px-3 py-2">
                          <MoneyInput label={t('vch.debitOn', { n })} value={l.debit} invalid={!!amountError || amount(l.debit) === null} onChange={(debit) => change(l.key, debit.trim() ? { debit, credit: '' } : { debit })} />
                          {amountError && <p className="mt-1 text-[11px] font-medium text-danger">{amountError}</p>}
                        </td>
                        <td className="px-3 py-2">
                          <MoneyInput label={t('vch.creditOn', { n })} value={l.credit} invalid={amount(l.credit) === null} onChange={(credit) => change(l.key, credit.trim() ? { credit, debit: '' } : { credit })} />
                        </td>
                        <td className="px-1 py-2 text-center">
                          <button
                            type="button"
                            aria-label={t('vch.removeLine', { n })}
                            disabled={lines.length <= 2}
                            onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                            className="mt-1.5 grid size-6 place-items-center rounded-full text-ink-3 hover:bg-inset hover:text-danger disabled:opacity-30"
                          >
                            <X aria-hidden className="size-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="border-t border-line bg-inset/60">
                  <tr>
                    <td className="px-3 py-2" colSpan={2}>
                      <Button size="sm" variant="ghost" onClick={() => setLines((prev) => [...prev, blankLine()])}>
                        <Plus aria-hidden className="size-4" />
                        {t('common.addLine')}
                      </Button>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold"><Money value={debit} /></td>
                    <td className="px-3 py-2 text-right font-semibold"><Money value={credit} /></td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            {errors.lines && <p className="text-xs font-medium text-danger">{errors.lines}</p>}

            <div
              className={clsx(
                'flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-[13px]',
                balanced ? 'border-primary/25 bg-brand-soft text-primary' : comparePoisha(debit, 0) > 0 || comparePoisha(credit, 0) > 0 ? 'border-amber/40 bg-warm text-[#8a5a00]' : 'border-line bg-surface text-ink-2',
              )}
              aria-live="polite"
            >
              <Scale aria-hidden className="size-4" />
              {bad ? (
                <span>{t('vch.badAmount')}</span>
              ) : balanced ? (
                <span className="font-semibold">{t('vch.balanced')}</span>
              ) : comparePoisha(debit, 0) > 0 || comparePoisha(credit, 0) > 0 ? (
                <>
                  <span>
                    {t('error.JOURNAL_UNBALANCED')} {t('vch.gap', { amount: fmt.money(abs(gap)) })}
                  </span>
                  <Button size="sm" variant="outline" className="ml-auto" onClick={settle}>
                    {t('vch.settle')}
                  </Button>
                </>
              ) : (
                <span>{t('vch.startHint')}</span>
              )}
            </div>
          </>
        )
      }}
    </FormModal>
  )
}

function AccountOptions({ accounts }: { accounts: Account[] }) {
  const { tk } = useI18n()
  return (
    <>
      {KINDS.map((kind) => {
        const group = accounts.filter((a) => a.kind === kind)
        if (group.length === 0) return null
        return (
          <optgroup key={kind} label={tk(`vch.kind.${kind}`)}>
            {group.map((a) => (
              <option key={a.code} value={a.code}>
                {a.code} · {a.name}
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}

function MoneyInput({ label, value, onChange, invalid }: { label: string; value: string; onChange: (value: string) => void; invalid: boolean }) {
  return (
    <div className="relative flex items-center">
      <span aria-hidden className="pointer-events-none absolute left-3 text-[13px] text-ink-3">৳</span>
      <input aria-label={label} aria-invalid={invalid} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} className={clsx(inputClass, 'tabular pl-7 text-right')} />
    </div>
  )
}
