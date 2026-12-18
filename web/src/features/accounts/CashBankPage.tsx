import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeftRight, Landmark, Receipt, Smartphone, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { accountsApi } from '@/api/endpoints'
import type { BookBalance, BookKind, BookLine } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { DataTable, type Column } from '@/components/DataTable'
import { MoneyField, SelectField, TextAreaField, TextField } from '@/components/form'
import { Stat } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { DateRange } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { comparePoisha, parseTakaInput, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useChart } from '../common/lookups'
import { Code, ExportButton, Money, Stack, Sub } from '../common/ui'
import { useDocLabel } from './docTypes'

const ICON: Record<BookKind, typeof Wallet> = { cash: Wallet, bank: Landmark, bkash: Smartphone, nagad: Smartphone }
const INVALIDATE = [['books'], ['book'], ['day-book'], ['reconciliation'], ['report']]

/**
 * Cash and bank books (FR-ACC-05, 07): cash in hand, the bank and the bKash and Nagad wallets, each
 * with its running balance. Daily expenses (with the receipt) and transfers between books are
 * entered here; both post their journal lines at once.
 */
export function CashBankPage() {
  const { t, fmt } = useI18n()
  const { can } = useAuth()
  const post = can(PERM.postVoucher)
  const docLabel = useDocLabel()
  const [params, setParams] = useSearchParams()
  const books = useQuery({ queryKey: ['books'], queryFn: accountsApi.books })
  const code = params.get('book') || '1100'
  const today = todayInDhaka()
  const from = params.get('from') || `${today.slice(0, 7)}-01`
  const to = params.get('to') || today
  const book = useQuery({ queryKey: ['book', code, from, to], queryFn: () => accountsApi.cashBook(code, { from, to }), placeholderData: keepPreviousData })
  const [form, setForm] = useState<null | 'expense' | 'transfer'>(null)
  const b = book.data
  const reconciles = b ? b.account.book !== 'cash' : false

  const set = (patch: Record<string, string>) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v)
        else next.delete(k)
      }
      return next
    }, { replace: true })

  const columns: Column<BookLine>[] = [
    { key: 'date', header: t('f.date'), nowrap: true, cell: (l) => <span className="tabular">{fmt.date(l.date)}</span> },
    { key: 'doc', header: t('book.document'), cell: (l) => <><span className="block text-xs font-semibold text-ink-2">{docLabel(l.doc.type)}</span><Code>{l.doc.number}</Code></> },
    { key: 'memo', header: t('f.note'), cell: (l) => <span className="line-clamp-2 max-w-[280px]">{l.memo}</span> },
    { key: 'in', header: t('f.in'), align: 'right', cell: (l) => (comparePoisha(l.moneyIn, 0) > 0 ? <Money value={l.moneyIn} className="text-primary" /> : '') },
    { key: 'out', header: t('f.out'), align: 'right', cell: (l) => (comparePoisha(l.moneyOut, 0) > 0 ? <Money value={l.moneyOut} /> : '') },
    { key: 'balance', header: t('f.balance'), align: 'right', cell: (l) => <Money value={l.balance} strong /> },
    ...(reconciles ? [{ key: 'rec', header: t('book.bankMatch'), cell: (l: BookLine) => <StatusBadge status={l.reconciled ? 'reconciled' : 'unreconciled'} /> }] : []),
  ]

  return (
    <Stack>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label={t('book.books')}>
        {(books.data ?? []).map((x) => (
          <BookTile key={x.account.code} book={x} active={x.account.code === code} onClick={() => set({ book: x.account.code })} />
        ))}
      </div>

      <section className="card p-4">
        <Stack>
          <div className="flex flex-wrap items-end gap-3">
            <DateRange from={from} to={to} max={today} onChange={(r) => set({ from: r.from, to: r.to })} />
            <div className="ml-auto flex flex-wrap items-end gap-2">
              {post && (
                <>
                  <Button variant="outline" onClick={() => setForm('transfer')}>
                    <ArrowLeftRight aria-hidden className="size-4" />
                    {t('book.transfer')}
                  </Button>
                  <Button onClick={() => setForm('expense')}>
                    <Receipt aria-hidden className="size-4" />
                    {t('book.expense')}
                  </Button>
                </>
              )}
              <ExportButton path={`/api/accounts/books/${code}`} fileName={`book-${code}`} query={{ from, to }} />
            </div>
          </div>
          {b && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t('f.opening')} value={fmt.money(b.opening)} hint={t('rec.onDay', { date: fmt.date(from) })} />
              <Stat label={t('book.moneyIn')} value={fmt.money(b.totalIn)} tone="good" />
              <Stat label={t('book.moneyOut')} value={fmt.money(b.totalOut)} tone="warm" />
              <Stat label={t('f.closing')} value={fmt.money(b.closing)} hint={t('rec.onDay', { date: fmt.date(to) })} tone={comparePoisha(b.closing, 0) < 0 ? 'bad' : 'plain'} />
            </div>
          )}
          <DataTable label={b ? `${b.account.code} · ${b.account.name}` : t('nav.accounts.cashBank')} columns={columns} rows={b?.lines} rowKey={(l) => l.id} loading={book.isLoading} error={book.error} onRetry={() => void book.refetch()} />
        </Stack>
      </section>

      {form === 'expense' && <ExpenseForm bookCode={code} books={books.data ?? []} onClose={() => setForm(null)} />}
      {form === 'transfer' && <TransferForm fromCode={code} books={books.data ?? []} onClose={() => setForm(null)} />}
    </Stack>
  )
}

function BookTile({ book, active, onClick }: { book: BookBalance; active: boolean; onClick: () => void }) {
  const { fmt } = useI18n()
  const Icon = ICON[book.account.book ?? 'cash']
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx('tile flex items-start gap-3 p-3 text-left transition-colors', active ? 'border-primary bg-brand-soft' : 'border-line bg-surface hover:bg-inset')}
    >
      <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full', active ? 'bg-primary text-white' : 'bg-inset text-ink-2')}>
        <Icon aria-hidden className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs text-ink-2">
          <span className="tabular">{book.account.code}</span> · {book.account.name}
        </span>
        <span className={clsx('tabular mt-0.5 block font-display text-lg font-bold', comparePoisha(book.balance, 0) < 0 ? 'text-danger' : 'text-ink')}>{fmt.money(book.balance)}</span>
      </span>
    </button>
  )
}

/** A daily expense paid from a book, with its receipt (FR-ACC-07). */
function ExpenseForm({ bookCode, books, onClose }: { bookCode: string; books: BookBalance[]; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const chart = useChart()
  const heads = (chart.data ?? []).filter((a) => a.kind === 'expense' && a.code !== '5100')
  const [date, setDate] = useState(todayInDhaka())
  const [accountCode, setAccountCode] = useState(bookCode)
  const [expenseCode, setExpenseCode] = useState('5600')
  const [amountText, setAmountText] = useState('')
  const [note, setNote] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const amount = amountText.trim() ? parseTakaInput(amountText) : null
  return (
    <FormModal
      onClose={onClose}
      title={t('book.expenseTitle')}
      description={t('book.expenseBody')}
      submitLabel={t('book.expenseSave')}
      success={t('book.expenseDone')}
      invalidate={INVALIDATE}
      disabled={!amount || amount.startsWith('-') || amount === '0'}
      onSubmit={() => accountsApi.addExpense({ date, accountCode, expenseCode, amount: amount ?? '', note, receiptName: receipt?.name ?? null })}
    >
      {({ errors }) => (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('f.date')} type="date" value={date} onChange={setDate} max={todayInDhaka()} required error={errors.date} />
            <MoneyField label={t('f.amount')} value={amountText} onChange={setAmountText} required error={errors.amount ?? (amountText.trim() && !amount ? t('vch.badAmount') : undefined)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t('book.paidFrom')} value={accountCode} onChange={setAccountCode} options={books.map((b) => ({ value: b.account.code, label: `${b.account.name} · ${fmt.money(b.balance)}` }))} error={errors.accountCode} />
            <SelectField label={t('rec.expenseHead')} value={expenseCode} onChange={setExpenseCode} options={heads.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }))} error={errors.expenseCode} />
          </div>
          <TextAreaField label={t('book.whatFor')} value={note} onChange={setNote} rows={2} required error={errors.note} />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-ink-2">{t('book.receipt')}</span>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line bg-inset/50 px-3 py-2.5 text-[13px] hover:bg-inset">
              <Receipt aria-hidden className="size-4 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{receipt ? `${receipt.name} · ${fmt.number(Math.ceil(receipt.size / 1024))} KB` : t('book.receiptPick')}</span>
              <input type="file" accept="image/*,application/pdf" capture="environment" className="sr-only" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
            </label>
            <Sub>{t('book.receiptHint')}</Sub>
          </div>
        </>
      )}
    </FormModal>
  )
}

/** Money moved between cash, bank, bKash and Nagad (FR-ACC-07). */
function TransferForm({ fromCode, books, onClose }: { fromCode: string; books: BookBalance[]; onClose: () => void }) {
  const { t, fmt } = useI18n()
  const [date, setDate] = useState(todayInDhaka())
  const [from, setFrom] = useState(fromCode)
  const [to, setTo] = useState(books.find((b) => b.account.code !== fromCode)?.account.code ?? '')
  const [amountText, setAmountText] = useState('')
  const [note, setNote] = useState('')
  const amount = amountText.trim() ? parseTakaInput(amountText) : null
  const options = books.map((b) => ({ value: b.account.code, label: `${b.account.name} · ${fmt.money(b.balance)}` }))
  return (
    <FormModal
      onClose={onClose}
      title={t('book.transferTitle')}
      description={t('book.transferBody')}
      submitLabel={t('book.transfer')}
      success={t('book.transferDone')}
      invalidate={INVALIDATE}
      disabled={!amount || amount.startsWith('-') || amount === '0' || from === to}
      onSubmit={() => accountsApi.transfer({ date, fromCode: from, toCode: to, amount: amount ?? '', note })}
    >
      {({ errors }) => (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t('book.transferFrom')} value={from} onChange={setFrom} options={options} error={errors.fromCode} />
            <SelectField label={t('book.transferTo')} value={to} onChange={setTo} options={options.map((o) => ({ ...o, disabled: o.value === from }))} error={errors.toCode} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('f.date')} type="date" value={date} onChange={setDate} max={todayInDhaka()} required error={errors.date} />
            <MoneyField label={t('f.amount')} value={amountText} onChange={setAmountText} required error={errors.amount} />
          </div>
          <TextAreaField label={t('f.note')} value={note} onChange={setNote} rows={2} />
        </>
      )}
    </FormModal>
  )
}
