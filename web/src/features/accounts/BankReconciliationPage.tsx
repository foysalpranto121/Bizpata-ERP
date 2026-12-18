import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, FileUp, Link2, Link2Off, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import { errorMessage } from '@/api/errorMessage'
import { accountsApi } from '@/api/endpoints'
import type { BankReconciliation, BookLine, StatementLine } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { CheckboxField, MoneyField, SelectField, TextAreaField, TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { Stat } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { addPoisha, comparePoisha, daysBetween, parseTakaInput, poishaToInput, type Poisha } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { useChart } from '../common/lookups'
import { Code, Note, Stack, Sub } from '../common/ui'
import { XlsxError, xlsxToCsv } from './xlsx'

const MAX_FILE = 10 * 1024 * 1024
const net = (b: BookLine): string => addPoisha(b.moneyIn, `-${String(b.moneyOut)}`)
const abs = (value: Poisha): string => {
  const text = String(value)
  return text.startsWith('-') ? text.slice(1) : text
}

/**
 * Bank reconciliation (FR-ONE-07): upload the bank's statement (CSV or Excel), match its lines to
 * the book and mark them reconciled; the difference still open is always on screen. Matches the
 * computer finds (same amount within 3 days) are only offered, never applied on their own.
 */
export function BankReconciliationPage() {
  const { t, fmt } = useI18n()
  const i18n = useI18n()
  const { can } = useAuth()
  const edit = can(PERM.reconcile)
  const canBook = can(PERM.postVoucher)
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const books = useQuery({ queryKey: ['books'], queryFn: accountsApi.books, staleTime: 60_000 })
  const banks = (books.data ?? []).filter((b) => b.account.book !== null && b.account.book !== 'cash')
  const code = params.get('book') || '1110'
  const rec = useQuery({ queryKey: ['reconciliation', code], queryFn: () => accountsApi.reconciliation(code) })
  const [picked, setPicked] = useState<string | null>(null)
  const [openOnly, setOpenOnly] = useState(true)
  const [busy, setBusy] = useState(false)
  const [fileProblem, setFileProblem] = useState<string | null>(null)
  const [charging, setCharging] = useState<StatementLine | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const r = rec.data

  const chooseBook = (next: string) => {
    setPicked(null)
    setFileProblem(null)
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      p.set('book', next)
      return p
    }, { replace: true })
  }

  async function act(work: () => Promise<BankReconciliation>, done: (result: BankReconciliation) => string) {
    setBusy(true)
    try {
      const result = await work()
      queryClient.setQueryData(['reconciliation', code], result)
      void queryClient.invalidateQueries({ queryKey: ['book'] })
      toast.success(done(result))
      return true
    } catch (error) {
      toast.error(error)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function upload(file: File) {
    setFileProblem(null)
    if (file.size > MAX_FILE) return setFileProblem(t('rec.tooLarge'))
    if (/\.xls$/i.test(file.name)) return setFileProblem(t('rec.oldExcel'))
    let content: string
    try {
      content = /\.xlsx$/i.test(file.name) ? await xlsxToCsv(await file.arrayBuffer()) : await file.text()
    } catch (error) {
      return setFileProblem(error instanceof XlsxError ? t('rec.excelUnreadable') : t('error.STATEMENT_FORMAT'))
    }
    setBusy(true)
    try {
      const result = await accountsApi.uploadStatement(code, file.name, content)
      queryClient.setQueryData(['reconciliation', code], result)
      setPicked(null)
      toast.success(t('rec.uploaded', { count: fmt.number(result.statementLines.length) }))
    } catch (error) {
      const rows = error instanceof ApiError ? (error.details as { rows?: string[] } | null)?.rows : undefined
      setFileProblem(rows?.length ? `${errorMessage(error, i18n)} ${t('rec.badRows', { rows: rows.slice(0, 5).map((x) => fmt.digits(x.replace(/\D/g, ''))).join(', ') })}` : errorMessage(error, i18n))
    } finally {
      setBusy(false)
    }
  }

  const statementLines = (r?.statementLines ?? []).filter((l) => !openOnly || l.status === 'unreconciled')
  const bookById = new Map((r?.bookLines ?? []).map((b) => [b.id, b]))
  const suggested = new Map((r?.suggestions ?? []).map((s) => [s.statementLineId, s.bookLineId]))
  const pickedLine = r?.statementLines.find((l) => l.id === picked && l.status === 'unreconciled') ?? null
  const after = (b: BookLine) => !!r?.statement && b.date > r.statement.to
  const before = (b: BookLine) => !!r?.statement && b.date < r.statement.from
  const openBook = (r?.bookLines ?? []).filter((b) => !b.reconciled)
  const candidates = pickedLine
    ? openBook.filter((b) => comparePoisha(net(b), pickedLine.amount) === 0).sort((a, b) => Math.abs(daysBetween(a.date, pickedLine.date)) - Math.abs(daysBetween(b.date, pickedLine.date)))
    : []
  const candidateIds = new Set(candidates.map((b) => b.id))
  const bookRows = pickedLine
    ? [...candidates, ...openBook.filter((b) => !candidateIds.has(b.id))]
    : (r?.bookLines ?? []).filter((b) => !openOnly || !b.reconciled)
  const openStatementCount = (r?.statementLines ?? []).filter((l) => l.status === 'unreconciled').length
  const openBookCount = openBook.filter((b) => !after(b) && !before(b)).length

  const match = (statementLineId: string, bookLineId: string) =>
    act(() => accountsApi.reconcile(code, [{ statementLineId, bookLineId }]), () => t('rec.matched', { count: fmt.number(1) })).then((ok) => ok && setPicked(null))

  return (
    <Stack>
      <section className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            className="w-64"
            label={t('rec.book')}
            value={code}
            onChange={chooseBook}
            options={banks.length ? banks.map((b) => ({ value: b.account.code, label: `${b.account.code} · ${b.account.name}` })) : [{ value: code, label: code }]}
          />
          <div className="min-w-0 flex-1 pb-1 text-[13px]">
            {r?.statement ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Code>{r.statement.name}</Code>
                  <span className="text-ink-2">{t('rec.period', { from: fmt.date(r.statement.from), to: fmt.date(r.statement.to) })}</span>
                </div>
                <Sub>{t('rec.uploadedAt', { when: fmt.dateTime(r.statement.uploadedAt) })}</Sub>
              </>
            ) : (
              r && <span className="text-ink-3">{t('rec.noStatement')}</span>
            )}
          </div>
          {edit && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void upload(file)
                }}
              />
              <Button variant={r?.statement ? 'outline' : 'primary'} disabled={busy} onClick={() => fileInput.current?.click()}>
                <FileUp aria-hidden className="size-4" />
                {t('rec.upload')}
              </Button>
            </>
          )}
        </div>
        <p className="mt-2 text-[11px] text-ink-3">{t('rec.formatHint')}</p>
        {fileProblem && <Note tone="bad" className="mt-3">{fileProblem}</Note>}
      </section>

      {rec.isLoading ? (
        <Skeleton className="h-64" />
      ) : rec.error ? (
        <ErrorCard error={rec.error} onRetry={() => void rec.refetch()} retrying={rec.isFetching} />
      ) : !r?.statement ? (
        <section className="card p-4">
          <EmptyState icon={FileUp} title={t('rec.emptyTitle', { book: r?.account.name ?? code })}>
            {t('rec.emptyBody')}
          </EmptyState>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label={t('rec.statementBalance')} value={fmt.money(r.statementBalance)} hint={t('rec.onDay', { date: fmt.date(r.statement.to) })} />
            <Stat label={t('rec.bookBalance')} value={fmt.money(r.bookBalance)} hint={t('rec.onDay', { date: fmt.date(r.statement.to) })} />
            <Stat label={t('rec.notInBook')} value={fmt.money(r.unreconciledStatement)} hint={t('rec.lines', { count: fmt.number(openStatementCount) })} tone={openStatementCount ? 'warm' : 'plain'} />
            <Stat label={t('rec.notOnStatement')} value={fmt.money(r.unreconciledBook)} hint={t('rec.lines', { count: fmt.number(openBookCount) })} tone={openBookCount ? 'lilac' : 'plain'} />
            <Stat
              label={t('rec.difference')}
              value={fmt.money(r.difference)}
              hint={comparePoisha(r.difference, 0) === 0 ? t('rec.differenceNone') : t('rec.differenceHint')}
              tone={comparePoisha(r.difference, 0) === 0 ? 'good' : 'bad'}
            />
          </div>

          {edit && r.suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-violet/25 bg-lilac px-4 py-3 text-[13px]">
              <Sparkles aria-hidden className="size-4 text-violet" />
              <span>{t('rec.suggestions', { count: fmt.number(r.suggestions.length) })}</span>
              <Button
                size="sm"
                className="ml-auto"
                disabled={busy}
                onClick={() => act(() => accountsApi.reconcile(code, r.suggestions), (x) => t('rec.matched', { count: fmt.number(r.suggestions.length - x.suggestions.length) }))}
              >
                <Check aria-hidden className="size-4" />
                {t('rec.acceptAll', { count: fmt.number(r.suggestions.length) })}
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <CheckboxField label={t('rec.openOnly')} checked={openOnly} onChange={setOpenOnly} />
            {pickedLine && (
              <span className="text-xs text-ink-2">
                {t('rec.pickedHint', { amount: fmt.money(pickedLine.amount) })}{' '}
                <button type="button" className="font-semibold text-primary underline" onClick={() => setPicked(null)}>
                  {t('common.clearSelection')}
                </button>
              </span>
            )}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <section className="card min-w-0 p-0" aria-labelledby="statement-lines">
              <h2 id="statement-lines" className="border-b border-line px-4 py-3 text-sm font-semibold">
                {t('rec.statementLines')} <span className="font-normal text-ink-3">· {fmt.number(statementLines.length)}</span>
              </h2>
              {statementLines.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-ink-3">{t('rec.allMatched')}</p>
              ) : (
                <ul className="max-h-[640px] divide-y divide-line overflow-y-auto">
                  {statementLines.map((l) => {
                    const matchedTo = l.bookLineId ? bookById.get(l.bookLineId) : undefined
                    const hint = suggested.get(l.id)
                    const hinted = hint ? bookById.get(hint) : undefined
                    const active = l.id === picked
                    return (
                      <li key={l.id} className={clsx('flex items-start gap-3 px-4 py-2.5', active && 'bg-brand-soft', l.status === 'reconciled' && 'text-ink-3')}>
                        {l.status === 'unreconciled' && edit ? (
                          <input
                            type="radio"
                            name="statement-line"
                            className="mt-1 size-4 accent-primary"
                            checked={active}
                            onChange={() => setPicked(l.id)}
                            aria-label={t('rec.pickLine', { description: l.description })}
                          />
                        ) : (
                          <span className="mt-0.5 grid size-4 place-items-center text-primary">{l.status === 'reconciled' && <Check aria-hidden className="size-4" />}</span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-[13px] font-medium" title={l.description}>{l.description}</span>
                            <Amount value={l.amount} />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
                            <span className="tabular">{fmt.date(l.date)}</span>
                            {matchedTo && (
                              <>
                                <span>· {t('rec.matchedTo', { doc: `${matchedTo.doc.type} ${matchedTo.doc.number}` })}</span>
                                {edit && (
                                  <button type="button" disabled={busy} className="inline-flex items-center gap-1 font-semibold text-ink-2 hover:text-danger" onClick={() => act(() => accountsApi.unmatch(code, l.id), () => t('rec.unmatched'))}>
                                    <Link2Off aria-hidden className="size-3" />
                                    {t('rec.unmatch')}
                                  </button>
                                )}
                              </>
                            )}
                            {hinted && l.status === 'unreconciled' && (
                              <>
                                <span className="text-violet">· {t('rec.suggested', { doc: `${hinted.doc.type} ${hinted.doc.number}`, date: fmt.date(hinted.date) })}</span>
                                {edit && (
                                  <button type="button" disabled={busy} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" onClick={() => void match(l.id, hinted.id)}>
                                    <Check aria-hidden className="size-3" />
                                    {t('rec.accept')}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>

            <section className="card min-w-0 p-0" aria-labelledby="book-lines">
              <h2 id="book-lines" className="border-b border-line px-4 py-3 text-sm font-semibold">
                {t('rec.bookLines', { book: r.account.name })} <span className="font-normal text-ink-3">· {fmt.number(bookRows.length)}</span>
              </h2>
              {pickedLine && candidates.length === 0 && (
                <div className="border-b border-line px-4 py-3">
                  <Note tone="warn">
                    {t('rec.noCandidate')}
                    {canBook && comparePoisha(pickedLine.amount, 0) < 0 && (
                      <Button size="sm" variant="outline" className="mt-2 flex" onClick={() => setCharging(pickedLine)}>
                        {t('rec.bookCharge')}
                      </Button>
                    )}
                  </Note>
                </div>
              )}
              {bookRows.length === 0 ? (
                <p className="px-4 py-8 text-center text-[13px] text-ink-3">{t('rec.allMatched')}</p>
              ) : (
                <ul className="max-h-[640px] divide-y divide-line overflow-y-auto">
                  {bookRows.map((b) => {
                    const candidate = candidateIds.has(b.id)
                    return (
                      <li key={b.id} className={clsx('flex items-start gap-3 px-4 py-2.5', candidate && 'bg-brand-soft/60', (b.reconciled || after(b) || before(b) || (pickedLine && !candidate)) && 'text-ink-3')}>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-[13px] font-medium" title={b.memo}>{b.memo}</span>
                            <Amount value={net(b)} muted={!!pickedLine && !candidate} />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
                            <span className="tabular">{fmt.date(b.date)}</span>
                            <span>· {b.doc.type} <span className="tabular">{b.doc.number}</span></span>
                            {b.reconciled && <StatusBadge status="reconciled" />}
                            {after(b) && <span>· {t('rec.afterStatement')}</span>}
                            {before(b) && <span>· {t('rec.beforeStatement')}</span>}
                          </div>
                        </div>
                        {pickedLine && candidate && edit && (
                          <Button size="sm" disabled={busy} onClick={() => void match(pickedLine.id, b.id)}>
                            <Link2 aria-hidden className="size-3.5" />
                            {t('rec.match')}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {charging && (
        <BankChargeForm
          line={charging}
          bookCode={code}
          onClose={() => setCharging(null)}
          onDone={() => {
            void queryClient.invalidateQueries({ queryKey: ['reconciliation', code] })
            void queryClient.invalidateQueries({ queryKey: ['books'] })
          }}
        />
      )}
    </Stack>
  )
}

function Amount({ value, muted }: { value: Poisha; muted?: boolean }) {
  const { fmt } = useI18n()
  const out = comparePoisha(value, 0) < 0
  return <span className={clsx('tabular shrink-0 text-[13px] font-semibold whitespace-nowrap', muted ? 'text-ink-3' : out ? 'text-danger' : 'text-primary')}>{out ? fmt.money(value) : `+${fmt.money(value)}`}</span>
}

/** A bank-only line (charges, excise duty) is booked as an expense first, then matched (FR-ACC-07). */
function BankChargeForm({ line, bookCode, onClose, onDone }: { line: StatementLine; bookCode: string; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const chart = useChart()
  const heads = (chart.data ?? []).filter((a) => a.kind === 'expense')
  const [expenseCode, setExpenseCode] = useState('5900')
  const [amountText, setAmountText] = useState(poishaToInput(abs(line.amount)))
  const [date, setDate] = useState(line.date)
  const [note, setNote] = useState(line.description)
  const amount = parseTakaInput(amountText)
  return (
    <FormModal
      onClose={onClose}
      title={t('rec.chargeTitle')}
      description={t('rec.chargeBody')}
      submitLabel={t('rec.bookCharge')}
      disabled={!amount || amount.startsWith('-') || amount === '0'}
      success={t('rec.chargeBooked')}
      onSubmit={() => accountsApi.addExpense({ date, accountCode: bookCode, expenseCode, amount: amount ?? '', note, receiptName: null })}
      onDone={onDone}
    >
      {({ errors }) => (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('f.date')} type="date" value={date} onChange={setDate} required error={errors.date} />
            <MoneyField label={t('f.amount')} value={amountText} onChange={setAmountText} required error={errors.amount} />
          </div>
          <SelectField label={t('rec.expenseHead')} value={expenseCode} onChange={setExpenseCode} options={heads.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` }))} error={errors.expenseCode} />
          <TextAreaField label={t('f.note')} value={note} onChange={setNote} rows={2} required error={errors.note} />
        </>
      )}
    </FormModal>
  )
}
