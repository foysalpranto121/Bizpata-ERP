import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Ban, CalendarPlus, Download, FileUp, Pencil, PlayCircle, RotateCcw, Sparkles } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { availabilityApi, LIST, mastersApi } from '@/api/endpoints'
import { errorMessage } from '@/api/errorMessage'
import type { SowingWindow, SowingWindowInput } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DataTable, type Column } from '@/components/DataTable'
import { FormGrid, SelectField, TextAreaField, TextField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { formatMonthDay, todayInDhaka } from '@/i18n/format'
import { FormModal } from '../common/FormModal'
import { usePagedList } from '../common/hooks'
import { useAreaOptions, useCropOptions } from '../common/lookups'
import { ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'
import { XlsxError, xlsxToCsv } from '../accounts/xlsx'
import { dayOfYear, MONTH_DAY, TEMPLATE_HEADER } from './sowing'

type Override = SowingWindow['override']
const MAX_FILE = 10 * 1024 * 1024

/**
 * Sowing windows per variety and district (FR-AVL-06, 07): when to sow, with a weather margin,
 * and when orders open and close. A variety is orderable only inside its order days in that
 * district, unless someone opens or stops it by hand with a reason. Bulk changes come from a
 * CSV or Excel file in the template's columns.
 */
export function SowingWindowsPage() {
  const { t, tk, fmt, lang } = useI18n()
  const { can } = useAuth()
  const canEdit = can(PERM.manageSowing)
  const { params, query } = usePagedList('sowing-windows', availabilityApi.sowingWindows)
  const crops = useCropOptions()
  const districts = useAreaOptions('district')
  const [editing, setEditing] = useState<SowingWindow | 'new' | null>(null)
  const [overriding, setOverriding] = useState<{ window: SowingWindow; to: Override } | null>(null)
  const [uploading, setUploading] = useState(false)
  const toast = useToast()
  const override = useMutation({
    mutationFn: ({ window, to, reason }: { window: SowingWindow; to: Override; reason: string }) => availabilityApi.overrideWindow(window.id, to, reason),
    onSuccess: (w) => {
      void query.refetch()
      toast.success(t(w.override === 'none' ? 'sow.backToDates' : w.override === 'force_open' ? 'sow.openedNow' : 'sow.stoppedNow', { name: `${w.variety.name} · ${w.district.name}` }))
    },
  })

  const columns: Column<SowingWindow>[] = [
    { key: 'variety', header: t('sow.variety'), cell: (w) => (<><span className="font-semibold">{w.variety.name}</span><Sub>{w.crop.name}</Sub></>) },
    { key: 'district', header: t('f.district'), cell: (w) => w.district.name },
    {
      key: 'window',
      header: t('sow.window'),
      cell: (w) => (
        <div className="min-w-[150px]">
          <span className="whitespace-nowrap">{formatMonthDay(w.start, lang)} – {formatMonthDay(w.end, lang)}</span>
          <YearStrip start={w.start} end={w.end} />
          <Sub>{t('sow.margin', { n: w.marginDays })}</Sub>
        </div>
      ),
    },
    {
      key: 'orders',
      header: t('sow.orders'),
      className: 'min-w-[190px]',
      cell: (w) => (<><span className="tabular whitespace-nowrap">{fmt.date(w.opensOn)} → {fmt.date(w.closesOn)}</span><Sub>{t('sow.orderDays', { open: w.openDaysBefore, close: w.closeDaysBefore })}</Sub></>),
    },
    {
      key: 'state',
      header: t('sow.now'),
      cell: (w) => (
        <span className="flex flex-wrap gap-1">
          <StatusBadge status={w.orderable ? 'in_season' : 'off'} label={w.orderable ? t('sow.orderable') : t('sow.notOrderable')} />
          {w.override !== 'none' && <StatusBadge status={w.override === 'force_open' ? 'typed' : 'stopped'} label={tk(`sow.override.${w.override}`)} />}
        </span>
      ),
    },
    { key: 'note', header: t('f.note'), className: 'min-w-[110px]', cell: (w) => w.note || <span className="text-ink-3">—</span> },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">{t('common.actions')}</span>,
            align: 'right' as const,
            nowrap: true,
            cell: (w: SowingWindow) => {
              const to: Override = w.override !== 'none' ? 'none' : w.orderable ? 'force_closed' : 'force_open'
              const Icon = to === 'none' ? RotateCcw : to === 'force_open' ? PlayCircle : Ban
              return (
                <span className="inline-flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(w)} aria-label={t('sow.editOf', { name: `${w.variety.name} · ${w.district.name}` })} title={t('common.edit')}>
                    <Pencil aria-hidden className="size-3.5" />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setOverriding({ window: w, to })}>
                    <Icon aria-hidden className="size-3.5" />
                    {tk(`sow.action.${to}`)}
                  </Button>
                </span>
              )
            },
          },
        ]
      : []),
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Toolbar className="mb-3">
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('sow.search')} />
          <FilterSelect label={t('f.crop')} value={params.get('cropId')} onChange={(cropId) => params.set({ cropId })} allLabel="" options={crops} />
          <FilterSelect label={t('f.district')} value={params.get('districtId')} onChange={(districtId) => params.set({ districtId })} allLabel="" options={districts} />
          <FilterSelect label={t('sow.now')} value={params.get('orderable')} onChange={(orderable) => params.set({ orderable })} allLabel="" options={[{ value: '1', label: t('sow.orderable') }, { value: '0', label: t('sow.notOrderable') }]} />
          <div className="ml-auto flex flex-wrap gap-2">
            <ExportButton path={LIST.sowingWindows} fileName="sowing-windows" query={params.query} />
            {canEdit && (
              <>
                <Button variant="outline" onClick={() => setUploading(true)}>
                  <FileUp aria-hidden className="size-4" />
                  {t('sow.upload')}
                </Button>
                <Button onClick={() => setEditing('new')}>
                  <CalendarPlus aria-hidden className="size-4" />
                  {t('sow.add')}
                </Button>
              </>
            )}
          </div>
        </Toolbar>
        {canEdit && (
          <Note className="mb-3">
            {t('sow.aiNote')}{' '}
            <Link to="/dashboard/suggestions" className="inline-flex items-center gap-1 font-semibold underline">
              <Sparkles aria-hidden className="size-3.5" />
              {t('sow.aiLink')}
            </Link>
          </Note>
        )}
        <DataTable
          label={t('nav.sowing.windows')}
          columns={columns}
          rows={query.data?.items}
          rowKey={(w) => w.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowClassName={(w) => (w.override !== 'none' ? 'bg-warm/40' : undefined)}
          minWidth={1000}
          empty={t('sow.none')}
        />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </section>
      {editing && <WindowForm window={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {uploading && <UploadDialog example={query.data?.items[0]} onClose={() => setUploading(false)} />}
      <ReasonDialog
        open={!!overriding}
        onClose={() => setOverriding(null)}
        title={overriding ? tk(`sow.confirm.${overriding.to}`, { name: `${overriding.window.variety.name} · ${overriding.window.district.name}` }) : ''}
        description={overriding ? tk(`sow.confirmHint.${overriding.to}`) : undefined}
        confirmLabel={overriding ? tk(`sow.action.${overriding.to}`) : ''}
        variant={overriding?.to === 'force_closed' ? 'danger' : 'primary'}
        onConfirm={async (reason) => {
          if (overriding) await override.mutateAsync({ window: overriding.window, to: overriding.to, reason })
        }}
      />
    </Stack>
  )
}

/** Where the window sits in the year, with today marked; the dates beside it say the same in words. */
function YearStrip({ start, end }: { start: string; end: string }) {
  const s = dayOfYear(start)
  const e = dayOfYear(end)
  const today = dayOfYear(todayInDhaka().slice(5))
  const spans = e >= s ? [[s, e]] : [[s, 365], [0, e]]
  return (
    <span aria-hidden className="relative mt-1 block h-1.5 w-36 overflow-hidden rounded-full bg-inset">
      {spans.map(([a, b]) => (
        <span key={a} className="absolute inset-y-0 rounded-full bg-primary/70" style={{ left: `${(a / 366) * 100}%`, width: `${(Math.max(b - a, 2) / 366) * 100}%` }} />
      ))}
      <span className="absolute inset-y-[-2px] w-0.5 bg-danger" style={{ left: `${(today / 366) * 100}%` }} />
    </span>
  )
}

function WindowForm({ window: w, onClose }: { window: SowingWindow | null; onClose: () => void }) {
  const { t, lang } = useI18n()
  const districts = useAreaOptions('district')
  const varieties = useQuery({ queryKey: ['varieties', 'all'], queryFn: () => mastersApi.varieties({ pageSize: 500 }), staleTime: 5 * 60_000 })
  const varietyOptions = useMemo(() => (varieties.data?.items ?? []).map((v) => ({ value: v.id, label: `${v.crop.name} · ${v.name}` })).sort((a, b) => a.label.localeCompare(b.label)), [varieties.data])
  const [f, setF] = useState({
    varietyId: w?.variety.id ?? '',
    districtId: w?.district.id ?? '',
    start: w?.start ?? '',
    end: w?.end ?? '',
    marginDays: String(w?.marginDays ?? 7),
    openDaysBefore: String(w?.openDaysBefore ?? 30),
    closeDaysBefore: String(w?.closeDaysBefore ?? 10),
    note: w?.note ?? '',
  })
  const set = (patch: Partial<typeof f>) => setF((prev) => ({ ...prev, ...patch }))
  const num = (text: string) => (text.trim() === '' ? Number.NaN : Number(text))
  const badDay = (text: string) => (text && !MONTH_DAY.test(text) ? t('sow.monthDayHint') : undefined)
  return (
    <FormModal
      onClose={onClose}
      size="lg"
      title={w ? t('sow.editTitle', { name: `${w.variety.name} · ${w.district.name}` }) : t('sow.addTitle')}
      description={t('sow.formHint')}
      submitLabel={w ? t('common.save') : t('sow.add')}
      onSubmit={() => {
        const input: SowingWindowInput & { id?: string } = { id: w?.id, varietyId: f.varietyId, districtId: f.districtId, start: f.start.trim(), end: f.end.trim(), marginDays: num(f.marginDays), openDaysBefore: num(f.openDaysBefore), closeDaysBefore: num(f.closeDaysBefore), note: f.note.trim() }
        return availabilityApi.saveWindow(input)
      }}
      success={(saved: SowingWindow) => t('sow.saved', { name: `${saved.variety.name} · ${saved.district.name}` })}
      invalidate={[['sowing-windows'], ['crm-screen']]}
    >
      {({ errors }) => (
        <>
          <FormGrid>
            <SelectField label={t('sow.variety')} value={f.varietyId} onChange={(varietyId) => set({ varietyId })} options={varietyOptions} placeholder={t('common.choose')} error={errors.varietyId} required disabled={!!w} />
            <SelectField label={t('f.district')} value={f.districtId} onChange={(districtId) => set({ districtId })} options={districts} placeholder={t('common.choose')} error={errors.districtId} required disabled={!!w} />
            <TextField label={t('sow.start')} value={f.start} onChange={(start) => set({ start })} placeholder="10-15" error={errors.start ?? badDay(f.start)} hint={f.start && MONTH_DAY.test(f.start) ? formatMonthDay(f.start, lang) : t('sow.monthDayHint')} required />
            <TextField label={t('sow.end')} value={f.end} onChange={(end) => set({ end })} placeholder="12-31" error={errors.end ?? badDay(f.end)} hint={f.end && MONTH_DAY.test(f.end) ? formatMonthDay(f.end, lang) : t('sow.monthDayHint')} required />
          </FormGrid>
          <FormGrid cols={3}>
            <TextField label={t('sow.marginDays')} inputMode="numeric" value={f.marginDays} onChange={(marginDays) => set({ marginDays })} suffix={t('common.day')} error={errors.marginDays} hint={t('sow.marginHint')} />
            <TextField label={t('sow.openDays')} inputMode="numeric" value={f.openDaysBefore} onChange={(openDaysBefore) => set({ openDaysBefore })} suffix={t('common.day')} error={errors.openDaysBefore} hint={t('sow.openHint')} />
            <TextField label={t('sow.closeDays')} inputMode="numeric" value={f.closeDaysBefore} onChange={(closeDaysBefore) => set({ closeDaysBefore })} suffix={t('common.day')} error={errors.closeDaysBefore} hint={t('sow.closeHint')} />
          </FormGrid>
          <TextAreaField label={t('f.note')} value={f.note} onChange={(note) => set({ note })} rows={2} placeholder={t('sow.notePlaceholder')} />
        </>
      )}
    </FormModal>
  )
}

function UploadDialog({ example, onClose }: { example?: SowingWindow; onClose: () => void }) {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const toast = useToast()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const upload = useMutation({
    mutationFn: (csv: string) => availabilityApi.uploadWindows(csv),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['sowing-windows'] })
      toast.success(t('sow.uploaded', { added: r.added, updated: r.updated }))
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
      upload.mutate(text)
    } catch (error) {
      setProblem(error instanceof XlsxError ? t('rec.excelUnreadable') : t('error.STATEMENT_FORMAT'))
    }
  }

  const template = () => {
    const row = example ? [example.variety.name, example.district.name, example.start, example.end, example.marginDays, example.openDaysBefore, example.closeDaysBefore, ''].join(',') : ''
    const blob = new Blob([`\uFEFF${TEMPLATE_HEADER}\n${row}\n`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sowing-windows-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('sow.uploadTitle')}
      description={t('sow.uploadHint')}
      footer={
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-ink-2">{t('sow.columns')}</p>
        <code className="block overflow-x-auto rounded-lg bg-inset px-3 py-2 font-mono text-xs text-ink">{TEMPLATE_HEADER}</code>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass('outline')} onClick={template}>
            <Download aria-hidden className="size-4" />
            {t('sow.template')}
          </button>
          <Button onClick={() => input.current?.click()} disabled={upload.isPending}>
            <FileUp aria-hidden className="size-4" />
            {upload.isPending ? t('common.saving') : t('sow.chooseFile')}
          </Button>
          <input
            ref={input}
            type="file"
            accept=".csv,.xlsx,text/csv"
            className="sr-only"
            tabIndex={-1}
            aria-label={t('sow.chooseFile')}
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
            <Note tone={result.rejected.length ? 'warn' : 'good'}>{t('sow.result', { added: result.added, updated: result.updated, rejected: result.rejected.length })}</Note>
            {result.rejected.length > 0 && (
              <ul className="max-h-48 overflow-y-auto rounded-lg border border-line text-[13px]">
                {result.rejected.map((r) => (
                  <li key={r.row} className={clsx('flex gap-3 px-3 py-1.5', 'border-b border-line last:border-0')}>
                    <span className="tabular w-16 shrink-0 text-ink-3">{t('sow.row', { n: fmt.number(r.row) })}</span>
                    <span className="text-danger">{r.reason}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
