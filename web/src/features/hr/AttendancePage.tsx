import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download, FileUp, PenLine, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { errorMessage } from '@/api/errorMessage'
import { hrApi } from '@/api/endpoints'
import type { AttendanceDay, AttendanceMonth, AttendancePerson, AttendanceStatus } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { Stat, StatGrid } from '@/components/StatTiles'
import { StatusBadge } from '@/components/StatusBadge'
import { SearchBox } from '@/components/Toolbar'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'
import { formatWeekday, todayInDhaka } from '@/i18n/format'
import { XlsxError, xlsxToCsv } from '../accounts/xlsx'
import { FormModal } from '../common/FormModal'
import { Note, Stack } from '../common/ui'
import { ChoiceField } from '../crm/parts'
import { csvCell, downloadText, hoursText, monthRange, useMonthParam } from './hr'
import { MonthStepper } from './parts'

const MAX_FILE = 10 * 1024 * 1024
const TEMPLATE = 'ID,Date,In,Out'

const CELL: Record<AttendanceStatus, string> = {
  present: 'bg-brand-soft text-primary',
  absent: 'bg-danger/10 text-danger',
  leave: 'bg-lilac text-[#4c3bb0]',
  missing: 'border border-dashed border-amber bg-warm text-[#8a5a00]',
}

/**
 * Attendance (FR-HR-01): the RiseNova export for a month, one row per person and one box per
 * working day (Friday is the weekly holiday). Days typed by hand are marked; days with no
 * record are flagged for a look, and never cut from pay. An approved month takes no changes.
 */
export function AttendancePage() {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const { can } = useAuth()
  const [month, setMonth, thisMonth] = useMonthParam()
  const { data, error, isPending, isFetching, refetch } = useQuery({ queryKey: ['attendance', month], queryFn: () => hrApi.attendance(month), placeholderData: keepPreviousData })
  const [q, setQ] = useState('')
  const [importing, setImporting] = useState(false)
  const [typing, setTyping] = useState<{ staffId?: string; date?: string } | null>(null)
  const shown = data?.month === month ? data : undefined
  const canEdit = can(PERM.editHr) && !!shown && !shown.approved
  const needle = q.trim().toLowerCase()
  const people = (shown?.people ?? []).filter((p) => !needle || p.staff.name.toLowerCase().includes(needle) || p.riseNovaId.toLowerCase().includes(needle))
  const all = shown?.people ?? []
  const sum = (pick: (p: AttendancePerson) => number) => all.reduce((s, p) => s + pick(p), 0)
  const typed = all.reduce((s, p) => s + p.days.filter((d) => d.typed).length, 0)

  const exportMonth = () => {
    if (!shown) return
    const head = ['Person', 'RiseNova ID', ...shown.days, 'Present', 'Absent', 'Leave', 'No record', 'Late (min)', 'Overtime (min)']
    const rows = shown.people.map((p) => [p.staff.name, p.riseNovaId, ...p.days.map((d) => `${d.status}${d.in ? ` ${d.in}-${d.out ?? ''}` : ''}${d.typed ? ' (typed)' : ''}`), p.present, p.absent, p.leave, p.missing, p.lateMin, p.otMin])
    downloadText(`attendance-${month}.csv`, [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'))
  }

  return (
    <Stack>
      <div className="flex flex-wrap items-center gap-3">
        <MonthStepper month={month} onChange={setMonth} max={thisMonth} />
        {shown && (shown.approved ? <StatusBadge status="approved" label={t('att.locked')} /> : <StatusBadge status="running" label={t('att.open')} />)}
        <div className="ml-auto flex flex-wrap gap-2">
          {can(PERM.export) && (
            <Button variant="outline" onClick={exportMonth} disabled={!shown}>
              <Download aria-hidden className="size-4" />
              {t('common.export')}
            </Button>
          )}
          {canEdit && (
            <>
              <Button variant="outline" onClick={() => setTyping({})}>
                <PenLine aria-hidden className="size-4" />
                {t('att.type')}
              </Button>
              <Button onClick={() => setImporting(true)}>
                <Upload aria-hidden className="size-4" />
                {t('att.import')}
              </Button>
            </>
          )}
        </div>
      </div>
      {shown?.approved && <Note>{t('att.lockedNote')}</Note>}
      <StatGrid>
        <Stat label={t('att.s.people')} value={fmt.number(all.length)} hint={t('att.s.days', { count: shown?.days.length ?? 0 })} />
        <Stat label={t('att.s.absent')} value={fmt.number(sum((p) => p.absent))} tone="bad" hint={t('att.s.leave', { n: sum((p) => p.leave) })} />
        <Stat label={t('att.s.missing')} value={fmt.number(sum((p) => p.missing))} tone="warm" hint={t('att.s.missingHint')} />
        <Stat label={t('att.s.late')} value={fmt.digits(hoursText(sum((p) => p.lateMin)))} tone="lilac" hint={t('att.s.typed', { count: typed })} />
      </StatGrid>
      <section className="card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <SearchBox value={q} onChange={setQ} placeholder={t('att.search')} />
          <Legend />
        </div>
        {error ? (
          <Note tone="bad">
            {errorMessage(error, i18n)}{' '}
            <button className="underline" onClick={() => void refetch()}>
              {t('common.retry')}
            </button>
          </Note>
        ) : isPending || !shown ? (
          <p className="text-sm text-ink-3">{t('common.loading')}</p>
        ) : shown.days.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-3">{t('att.noDays')}</p>
        ) : (
          <Grid data={shown} people={people} busy={isFetching} onDay={canEdit ? (staffId, date) => setTyping({ staffId, date }) : undefined} />
        )}
      </section>
      {importing && <ImportDialog month={month} onClose={() => setImporting(false)} />}
      {typing && shown && <TypeDayDialog data={shown} initial={typing} onClose={() => setTyping(null)} />}
    </Stack>
  )
}

function Legend() {
  const { t, tk } = useI18n()
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2" aria-label={t('att.legend')}>
      {(['present', 'absent', 'leave', 'missing'] as const).map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={clsx('grid size-5 place-items-center rounded text-[10px] font-bold', CELL[s])}>
            {tk(`att.short.${s}`)}
          </span>
          {tk(`status.${s}`)}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className="relative grid size-5 place-items-center rounded bg-brand-soft text-[10px] font-bold text-primary">
          {t('att.short.present')}
          <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-surface bg-ink" />
        </span>
        {t('att.typedMark')}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className="relative grid size-5 place-items-center rounded bg-brand-soft text-[10px] font-bold text-primary">
          {t('att.short.present')}
          <span className="absolute right-0.5 bottom-0.5 left-0.5 h-0.5 rounded bg-amber" />
        </span>
        {t('att.lateMark')}
      </li>
    </ul>
  )
}

function dayText(day: AttendanceDay, tk: ReturnType<typeof useI18n>['tk'], t: ReturnType<typeof useI18n>['t']) {
  const parts = [tk(`status.${day.status}`)]
  if (day.in) parts.push(`${day.in}–${day.out ?? '…'}`)
  if (day.lateMin) parts.push(t('att.lateBy', { n: day.lateMin }))
  if (day.otMin) parts.push(t('att.otBy', { n: day.otMin }))
  if (day.typed) parts.push(t('att.typedMark'))
  return parts.join(' · ')
}

function Grid({ data, people, busy, onDay }: { data: AttendanceMonth; people: AttendancePerson[]; busy: boolean; onDay?: (staffId: string, date: string) => void }) {
  const { t, tk, fmt, lang } = useI18n()
  return (
    <div className={clsx('overflow-x-auto rounded-xl border border-line', busy && 'opacity-70')}>
      <table className="w-max min-w-full border-collapse text-xs">
        <caption className="sr-only">{t('att.caption')}</caption>
        <thead>
          <tr className="bg-inset">
            <th scope="col" className="sticky left-0 z-10 bg-inset px-3 py-2 text-left font-semibold text-ink-2">
              {t('att.person')}
            </th>
            {data.days.map((d) => (
              <th key={d} scope="col" className="px-0.5 py-1.5 text-center font-semibold text-ink-2">
                <span className="block text-[10px] font-medium text-ink-3">{formatWeekday(d, lang)}</span>
                <span className="tabular">{fmt.number(Number(d.slice(8)))}</span>
              </th>
            ))}
            {(['present', 'absent', 'leave', 'missing'] as const).map((s) => (
              <th key={s} scope="col" className="border-l border-line px-2 py-1.5 text-center font-semibold whitespace-nowrap text-ink-2">
                <abbr title={tk(`status.${s}`)} className="no-underline">
                  {tk(`att.short.${s}`)}
                </abbr>
              </th>
            ))}
            <th scope="col" className="px-2 py-1.5 text-center font-semibold whitespace-nowrap text-ink-2">
              {t('att.late')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-center font-semibold whitespace-nowrap text-ink-2">
              {t('att.ot')}
            </th>
          </tr>
        </thead>
        <tbody>
          {people.length === 0 && (
            <tr>
              <td colSpan={data.days.length + 7} className="px-3 py-6 text-center text-sm text-ink-3">
                {t('att.nobody')}
              </td>
            </tr>
          )}
          {people.map((p) => (
            <tr key={p.staff.id} className="border-t border-line">
              <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-left font-semibold whitespace-nowrap">
                {p.staff.name}
                <span className="block text-[10px] font-normal text-ink-3">{p.riseNovaId}</span>
              </th>
              {p.days.map((day) => {
                const label = `${p.staff.name}, ${fmt.date(day.date)}: ${dayText(day, tk, t)}`
                const box = (
                  <>
                    {tk(`att.short.${day.status}`)}
                    {day.typed && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-surface bg-ink" />}
                    {day.lateMin > 0 && <span aria-hidden className="absolute right-0.5 bottom-0.5 left-0.5 h-0.5 rounded bg-amber" />}
                  </>
                )
                const cls = clsx('relative grid size-6 place-items-center rounded text-[10px] font-bold', CELL[day.status])
                return (
                  <td key={day.date} className="px-0.5 py-1 text-center">
                    {onDay ? (
                      <button type="button" className={clsx(cls, 'mx-auto hover:ring-2 hover:ring-primary/40')} title={label} aria-label={label} onClick={() => onDay(p.staff.id, day.date)}>
                        {box}
                      </button>
                    ) : (
                      <span className={clsx(cls, 'mx-auto')} title={label} role="img" aria-label={label}>
                        {box}
                      </span>
                    )}
                  </td>
                )
              })}
              <td className="tabular border-l border-line px-2 text-center">{fmt.number(p.present)}</td>
              <td className={clsx('tabular px-2 text-center', p.absent > 0 && 'font-semibold text-danger')}>{fmt.number(p.absent)}</td>
              <td className="tabular px-2 text-center">{fmt.number(p.leave)}</td>
              <td className={clsx('tabular px-2 text-center', p.missing > 0 && 'font-semibold text-[#8a5a00]')}>{fmt.number(p.missing)}</td>
              <td className="tabular px-2 text-center">{fmt.digits(hoursText(p.lateMin))}</td>
              <td className="tabular px-2 text-center">{fmt.digits(hoursText(p.otMin))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- RiseNova import

function ImportDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const toast = useToast()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const upload = useMutation({
    mutationFn: ({ name, text }: { name: string; text: string }) => hrApi.importAttendance(month, name, text),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['attendance'] })
      void queryClient.invalidateQueries({ queryKey: ['salary-sheet'] })
      toast.success(t('att.imported', { matched: r.matched, rows: r.rows }))
    },
    onError: (error) => setProblem(errorMessage(error, i18n)),
  })
  const result = upload.data

  const read = async (file: File) => {
    setProblem(null)
    upload.reset()
    if (file.size > MAX_FILE) return setProblem(t('rec.tooLarge'))
    if (/\.xls$/i.test(file.name)) return setProblem(t('rec.oldExcel'))
    try {
      const text = /\.xlsx$/i.test(file.name) ? await xlsxToCsv(await file.arrayBuffer()) : await file.text()
      upload.mutate({ name: file.name, text })
    } catch (error) {
      setProblem(error instanceof XlsxError ? t('rec.excelUnreadable') : t('error.STATEMENT_FORMAT'))
    }
  }

  const { from } = monthRange(month)
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('att.importTitle')}
      description={t('att.importHint')}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-ink-2">{t('att.columns')}</p>
        <code className="block overflow-x-auto rounded-lg bg-inset px-3 py-2 font-mono text-xs text-ink">{TEMPLATE}</code>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadText('risenova-template.csv', `${TEMPLATE}\nRN-1003,${from},09:05,18:10\n`)}>
            <Download aria-hidden className="size-4" />
            {t('att.template')}
          </Button>
          <Button onClick={() => input.current?.click()} disabled={upload.isPending}>
            <FileUp aria-hidden className="size-4" />
            {upload.isPending ? t('common.saving') : t('att.chooseFile')}
          </Button>
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv"
            className="sr-only"
            tabIndex={-1}
            aria-label={t('att.chooseFile')}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void read(file)
            }}
          />
        </div>
        {problem && <Note tone="bad">{problem}</Note>}
        {result && (
          <div className="flex flex-col gap-2">
            <Note tone={result.unknownIds.length ? 'warn' : 'good'}>{t('att.result', { matched: result.matched, rows: result.rows })}</Note>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
              {Object.entries(result.columns).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{t('att.columnFor', { field: k })}</dt>
                  <dd className="font-medium">“{v}”</dd>
                </div>
              ))}
            </dl>
            {result.unknownIds.length > 0 && (
              <p className="text-[13px] text-ink-2">
                {t('att.unknown', { count: result.unknownIds.length })} <span className="font-mono text-xs">{result.unknownIds.join(', ')}</span>
              </p>
            )}
            <p className="text-xs text-ink-3">{t('att.keepsTyped')}</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- one typed day

function TypeDayDialog({ data, initial, onClose }: { data: AttendanceMonth; initial: { staffId?: string; date?: string }; onClose: () => void }) {
  const { t, tk, fmt } = useI18n()
  const today = todayInDhaka()
  const { from, to } = monthRange(data.month)
  const last = to < today ? to : today
  const [staffId, setStaffId] = useState(initial.staffId ?? '')
  const [date, setDate] = useState(initial.date ?? data.days.at(-1) ?? last)
  // Edits stay empty until touched, so a new person or day shows its own record.
  const [edit, setEdit] = useState<{ status?: AttendanceStatus; in?: string; out?: string }>({})
  const [reason, setReason] = useState('')
  const person = data.people.find((p) => p.staff.id === staffId)
  const current = person?.days.find((d) => d.date === date)
  const status = edit.status ?? (current && current.status !== 'missing' ? current.status : 'present')
  const inTime = edit.in ?? current?.in ?? ''
  const outTime = edit.out ?? current?.out ?? ''
  return (
    <FormModal
      onClose={onClose}
      title={t('att.typeTitle')}
      description={t('att.typeHint')}
      submitLabel={t('att.save')}
      onSubmit={() => hrApi.typeAttendance({ staffId, date, status, in: status === 'present' ? inTime || undefined : undefined, out: status === 'present' ? outTime || undefined : undefined, reason: reason.trim() })}
      success={t('att.saved', { name: person?.staff.name ?? '', date: fmt.date(date) })}
      invalidate={[['attendance'], ['salary-sheet']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField
              label={t('att.person')}
              value={staffId}
              onChange={(v) => {
                setStaffId(v)
                setEdit({})
              }}
              options={data.people.map((p) => ({ value: p.staff.id, label: `${p.staff.name} · ${p.riseNovaId}` }))}
              placeholder={t('common.choose')}
              error={errors.staffId}
              required
            />
            <TextField
              type="date"
              label={t('att.day')}
              value={date}
              onChange={(v) => {
                setDate(v)
                setEdit({})
              }}
              min={from}
              max={last}
              error={errors.date}
              required
            />
          </FormGrid>
          {current && (
            <Note tone={current.status === 'missing' ? 'warn' : 'info'}>
              {t('att.now', { text: dayText(current, tk, t) })}
            </Note>
          )}
          <ChoiceField<AttendanceStatus>
            label={t('att.status')}
            value={status}
            onChange={(v) => setEdit({ ...edit, status: v })}
            options={(['present', 'absent', 'leave'] as const).map((s) => ({ value: s, label: tk(`status.${s}`) }))}
          />
          {status === 'present' && (
            <FormGrid>
              <TextField type="time" label={t('att.in')} value={inTime} onChange={(v) => setEdit({ ...edit, in: v })} error={errors.in} hint={t('att.inHint')} />
              <TextField type="time" label={t('att.out')} value={outTime} onChange={(v) => setEdit({ ...edit, out: v })} error={errors.out} hint={t('att.outHint')} />
            </FormGrid>
          )}
          <TextAreaField label={t('att.reason')} value={reason} onChange={setReason} rows={2} error={errors.reason} placeholder={t('att.reasonHint')} required />
        </>
      )}
    </FormModal>
  )
}
