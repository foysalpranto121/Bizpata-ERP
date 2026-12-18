import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { errorMessage } from '@/api/errorMessage'
import { hrApi } from '@/api/endpoints'
import type { PayRecord, Poisha, SalaryLine, SalarySheet } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { DataTable, type Column } from '@/components/DataTable'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { Tabs } from '@/components/Tabs'
import { SearchBox } from '@/components/Toolbar'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { addPoisha, formatMonthLong, poishaToInput } from '@/i18n/format'
import { useTabParam } from '../common/hooks'
import { useMe } from '../common/lookups'
import { Money, Note, Stack, Sub } from '../common/ui'
import { csvCell, downloadText, useMonthParam } from './hr'
import { MonthStepper } from './parts'

const VIEWS = ['sheet', 'records'] as const
type View = (typeof VIEWS)[number]

/**
 * Payroll (FR-HR-02 to 04): the month's salary sheet worked out from pay records, attendance and
 * loan cuts, approved by someone other than its maker, and each person's pay record.
 */
export function PayrollPage() {
  const { t } = useI18n()
  const [view, setView] = useTabParam<View>(VIEWS, 'sheet')
  return (
    <Stack>
      <Tabs
        label={t('pay.views')}
        value={view}
        onChange={setView}
        tabs={[
          { id: 'sheet', label: t('pay.v.sheet') },
          { id: 'records', label: t('pay.v.records') },
        ]}
      >
        {view === 'sheet' ? <SheetView /> : <RecordsView />}
      </Tabs>
    </Stack>
  )
}

/** What approval posts, worked out the way the server does (FR-HR-04). */
function postingOf(sheet: SalarySheet) {
  const expense = addPoisha(...sheet.lines.map((l) => addPoisha(l.gross, `-${l.unpaidCut}`, l.otPay)))
  const loans = addPoisha(...sheet.lines.map((l) => l.loanCut))
  return { expense, loans, payable: addPoisha(expense, `-${loans}`) }
}

function SheetView() {
  const i18n = useI18n()
  const { t, fmt, lang } = i18n
  const { can } = useAuth()
  const me = useMe()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [month, setMonth, thisMonth] = useMonthParam()
  const { data, error, isPending, isFetching, refetch } = useQuery({ queryKey: ['salary-sheet', month], queryFn: () => hrApi.salarySheet(month), placeholderData: keepPreviousData })
  const [confirming, setConfirming] = useState(false)
  const sheet = data?.month === month ? data : undefined
  const lines = sheet?.lines ?? []
  const isMaker = !!sheet && sheet.maker === me?.name
  const flagged = lines.filter((l) => l.missingDays > 0)
  const sum = (pick: (l: SalaryLine) => Poisha) => addPoisha(...lines.map(pick))
  const cuts = addPoisha(sum((l) => l.unpaidCut), sum((l) => l.loanCut), sum((l) => l.otherCut))
  const posting = sheet ? postingOf(sheet) : null

  const approve = async () => {
    await hrApi.approveSheet(month)
    for (const queryKey of [['salary-sheet'], ['attendance'], ['loans']]) void queryClient.invalidateQueries({ queryKey })
    toast.success(t('pay.approved', { month: formatMonthLong(month, lang) }))
  }

  const exportSheet = () => {
    const head = ['Person', 'Gross', 'Unpaid days', 'Unpaid cut', 'Overtime', 'Loan cut', 'Other cut', 'Net', 'Days with no record']
    const rows = lines.map((l) => [l.staff.name, poishaToInput(l.gross), l.unpaidDays, poishaToInput(l.unpaidCut), poishaToInput(l.otPay), poishaToInput(l.loanCut), poishaToInput(l.otherCut), poishaToInput(l.net), l.missingDays])
    downloadText(`salary-sheet-${month}.csv`, [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'))
  }

  const columns: Column<SalaryLine>[] = [
    { key: 'person', header: t('pay.person'), cell: (l) => <span className="font-semibold">{l.staff.name}</span> },
    { key: 'gross', header: t('pay.gross'), align: 'right', cell: (l) => <Money value={l.gross} /> },
    {
      key: 'unpaid',
      header: t('pay.unpaid'),
      align: 'right',
      cell: (l) =>
        l.unpaidDays > 0 ? (
          <>
            <Money value={`-${l.unpaidCut}`} className="text-danger" />
            <Sub>{t('pay.unpaidDays', { count: l.unpaidDays })}</Sub>
          </>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    { key: 'ot', header: t('pay.ot'), align: 'right', cell: (l) => (Number(l.otPay) > 0 ? <Money value={l.otPay} /> : <span className="text-ink-3">—</span>) },
    { key: 'loan', header: t('pay.loanCut'), align: 'right', cell: (l) => (Number(l.loanCut) > 0 ? <Money value={`-${l.loanCut}`} /> : <span className="text-ink-3">—</span>) },
    { key: 'other', header: t('pay.otherCut'), align: 'right', cell: (l) => (Number(l.otherCut) > 0 ? <Money value={`-${l.otherCut}`} /> : <span className="text-ink-3">—</span>) },
    { key: 'net', header: t('pay.net'), align: 'right', cell: (l) => <Money value={l.net} strong /> },
    {
      key: 'flag',
      header: t('pay.flag'),
      className: 'min-w-[150px]',
      cell: (l) =>
        l.missingDays > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8a5a00]">
            <TriangleAlert aria-hidden className="size-3.5" />
            {t('pay.missing', { count: l.missingDays })}
          </span>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthStepper month={month} onChange={setMonth} max={thisMonth} />
        {sheet && <StatusBadge status={sheet.status} />}
        {sheet && (
          <p className="text-xs text-ink-3">
            {t('pay.madeBy', { name: sheet.maker })}
            {sheet.approvedBy && <> · {t('pay.approvedBy', { name: sheet.approvedBy })}</>}
          </p>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {can(PERM.export) && (
            <Button variant="outline" onClick={exportSheet} disabled={!sheet}>
              <Download aria-hidden className="size-4" />
              {t('common.export')}
            </Button>
          )}
          {can(PERM.approvePayroll) && sheet?.status === 'draft' && (
            <Button onClick={() => setConfirming(true)} disabled={isMaker} title={isMaker ? t('pay.makerCannot') : undefined}>
              <CheckCircle2 aria-hidden className="size-4" />
              {t('pay.approve')}
            </Button>
          )}
        </div>
      </div>
      {isMaker && sheet?.status === 'draft' && <Note>{t('pay.makerCannot')}</Note>}
      <StatGrid>
        <Stat label={t('pay.s.people')} value={fmt.number(lines.length)} />
        <Stat label={t('pay.s.gross')} value={<Money value={sum((l) => l.gross)} />} />
        <Stat label={t('pay.s.cuts')} value={<Money value={cuts} />} tone="warm" hint={t('pay.s.cutsHint')} />
        <Stat label={t('pay.s.net')} value={<Money value={sheet?.totalNet ?? 0} />} tone="good" hint={t('pay.s.otHint', { amount: fmt.money(sum((l) => l.otPay)) })} />
      </StatGrid>
      <Note>{t('pay.formula')}</Note>
      {flagged.length > 0 && sheet?.status === 'draft' && (
        <Note tone="warn">
          {t('pay.flagged', { count: flagged.length })}{' '}
          <Link to={`/hr/attendance${month === thisMonth ? '' : `?month=${month}`}`} className="font-semibold underline">
            {t('pay.openAttendance')}
          </Link>
        </Note>
      )}
      {error ? (
        <Note tone="bad">
          {errorMessage(error, i18n)}{' '}
          <button className="underline" onClick={() => void refetch()}>
            {t('common.retry')}
          </button>
        </Note>
      ) : (
        <DataTable
          label={t('pay.v.sheet')}
          columns={columns}
          rows={sheet ? lines : undefined}
          rowKey={(l) => l.staff.id}
          loading={isPending || isFetching}
          minWidth={960}
          empty={t('pay.none')}
          foot={
            <tr>
              <td className="px-3 py-2">{t('f.total')}</td>
              <td className="px-3 py-2 text-right">
                <Money value={sum((l) => l.gross)} />
              </td>
              <td className="px-3 py-2 text-right">
                <Money value={`-${sum((l) => l.unpaidCut)}`} />
              </td>
              <td className="px-3 py-2 text-right">
                <Money value={sum((l) => l.otPay)} />
              </td>
              <td className="px-3 py-2 text-right">
                <Money value={`-${sum((l) => l.loanCut)}`} />
              </td>
              <td className="px-3 py-2 text-right">
                <Money value={`-${sum((l) => l.otherCut)}`} />
              </td>
              <td className="px-3 py-2 text-right">
                <Money value={sheet?.totalNet ?? 0} strong />
              </td>
              <td className="px-3 py-2" />
            </tr>
          }
        />
      )}
      {sheet && posting && (
        <ConfirmDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          title={t('pay.approveTitle', { month: formatMonthLong(month, lang) })}
          description={t('pay.approveHint')}
          confirmLabel={t('pay.approve')}
          onConfirm={approve}
        >
          <table className="w-full text-[13px]">
            <caption className="sr-only">{t('pay.posting')}</caption>
            <thead className="text-[11px] tracking-wide text-ink-3 uppercase">
              <tr>
                <th scope="col" className="py-1 text-left font-semibold">
                  {t('pay.account')}
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  {t('pay.debit')}
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  {t('pay.credit')}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line">
                <td className="py-1.5">5400 · {t('pay.acc5400')}</td>
                <td className="py-1.5 text-right">
                  <Money value={posting.expense} />
                </td>
                <td />
              </tr>
              <tr className="border-t border-line">
                <td className="py-1.5">2400 · {t('pay.acc2400')}</td>
                <td />
                <td className="py-1.5 text-right">
                  <Money value={posting.payable} />
                </td>
              </tr>
              {Number(posting.loans) > 0 && (
                <tr className="border-t border-line">
                  <td className="py-1.5">1220 · {t('pay.acc1220')}</td>
                  <td />
                  <td className="py-1.5 text-right">
                    <Money value={posting.loans} />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {flagged.length > 0 && <Note tone="warn" className="mt-3">{t('pay.flagged', { count: flagged.length })}</Note>}
        </ConfirmDialog>
      )}
    </div>
  )
}

function RecordsView() {
  const { t, tk, fmt } = useI18n()
  const { data, error, isPending, refetch } = useQuery({ queryKey: ['pay-records'], queryFn: hrApi.payRecords })
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const rows = data?.filter((r) => !needle || `${r.staff.name} ${r.post}`.toLowerCase().includes(needle))
  const columns: Column<PayRecord>[] = [
    {
      key: 'person',
      header: t('pay.person'),
      cell: (r) => (
        <>
          <span className="font-semibold">{r.staff.name}</span>
          <Sub>{r.post}</Sub>
        </>
      ),
    },
    { key: 'joined', header: t('pay.joined'), nowrap: true, cell: (r) => (<>{fmt.date(r.joinedOn)}{r.leftOn && <Sub>{t('pay.left', { date: fmt.date(r.leftOn) })}</Sub>}</>) },
    { key: 'basic', header: t('pay.basic'), align: 'right', cell: (r) => <Money value={r.basic} /> },
    { key: 'allow', header: t('pay.allowances'), align: 'right', cell: (r) => <Money value={r.allowances} /> },
    { key: 'gross', header: t('pay.gross'), align: 'right', cell: (r) => <Money value={addPoisha(r.basic, r.allowances)} strong /> },
    { key: 'ot', header: t('pay.otRate'), align: 'right', cell: (r) => <Money value={r.otRatePerHour} /> },
    { key: 'days', header: t('pay.workingDays'), align: 'right', cell: (r) => fmt.number(r.workingDays) },
    { key: 'method', header: t('pay.method'), cell: (r) => tk(`enum.payMethod.${r.method}`) },
  ]
  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} placeholder={t('pay.search')} />
        <p className="text-xs text-ink-3">{t('pay.recordsHint')}</p>
      </div>
      <DataTable
        label={t('pay.v.records')}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.staff.id}
        loading={isPending}
        error={error}
        onRetry={() => void refetch()}
        minWidth={900}
        empty={t('pay.noRecords')}
      />
    </section>
  )
}
