import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, PhoneCall, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { crmApi, LIST } from '@/api/endpoints'
import type { Lead, LeadStage } from '@/api/types'
import { useAuth } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { useOpenParam, usePagedList } from '../common/hooks'
import { useAreaOptions, useStaffOptions } from '../common/lookups'
import { ExportButton, ListPager, Note, Stack, Sub } from '../common/ui'
import { LEAD_STAGES, LEAD_TYPES, nextStage, PURPOSES } from './crm'
import { CallList, LeadForm, MoveLeadDialog } from './parts'

/** Open leads first; "all" is an explicit value because the list helper drops a value equal to its default. */
const DEFAULTS = { stage: 'open' }

/**
 * One lead table for every purpose (FR-CRM-04): farmers, dealers and bulk buyers move from new to
 * repeat or lost, each open lead with an owner and a next call; overdue ones stand out.
 */
export function LeadsPage() {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { params, query } = usePagedList<Lead, Record<string, number>>('leads', crmApi.leads, DEFAULTS)
  const [open, setOpen] = useOpenParam()
  const [adding, setAdding] = useState(false)
  const [moving, setMoving] = useState<{ lead: Lead; stage?: LeadStage } | null>(null)
  const staff = useStaffOptions()
  const districts = useAreaOptions('district')
  const counts = query.data?.summary ?? {}
  const canEdit = can(PERM.editCrm)
  const stage = params.get('stage')
  const overdueOnly = params.get('overdue') === '1'

  const columns: Column<Lead>[] = [
    { key: 'name', header: t('f.name'), cell: (l) => (<><span className="font-semibold">{l.name}</span><Sub>{fmt.digits(l.phone)}</Sub></>) },
    { key: 'type', header: t('lead.purpose'), cell: (l) => (<>{tk(`enum.purpose.${l.purpose}`)}<Sub>{tk(`enum.leadType.${l.type}`)}</Sub></>) },
    { key: 'stage', header: t('lead.stage'), cell: (l) => (<><StatusBadge status={l.stage} />{l.lostReason && <Sub>{l.lostReason}</Sub>}</>) },
    { key: 'owner', header: t('lead.owner'), cell: (l) => l.owner.name },
    {
      key: 'next',
      header: t('lead.nextOn'),
      nowrap: true,
      cell: (l) => (l.nextOn ? (<span className={clsx('tabular', l.overdue && 'font-semibold text-danger')}>{fmt.date(l.nextOn)}{l.overdue && <Sub><span className="text-danger">{t('status.overdue')}</span></Sub>}</span>) : <span className="text-ink-3">—</span>),
    },
    { key: 'district', header: t('f.district'), cell: (l) => l.district },
    { key: 'note', header: t('f.note'), className: 'min-w-[200px]', cell: (l) => l.note || <span className="text-ink-3">—</span> },
    ...(canEdit
      ? [
          {
            key: 'move',
            header: <span className="sr-only">{t('lead.move')}</span>,
            align: 'right' as const,
            nowrap: true,
            cell: (l: Lead) => {
              const next = nextStage(l.stage)
              return next ? (
                <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setMoving({ lead: l, stage: next }) }} aria-label={t('lead.moveTo', { name: l.name, stage: tk(`status.${next}`) })}>
                  {tk(`status.${next}`)}
                  <ArrowRight aria-hidden className="size-3.5" />
                </Button>
              ) : null
            },
          },
        ]
      : []),
  ]

  return (
    <Stack>
      <section className="card p-4" aria-label={t('lead.stages')}>
        <div className="flex flex-wrap gap-2">
          {LEAD_STAGES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={stage === s}
              onClick={() => params.set({ stage: stage === s ? 'open' : s, overdue: '' })}
              className={clsx('tile flex min-w-[92px] flex-col items-start px-3 py-2 text-left transition-colors', stage === s ? 'border-primary bg-brand-soft' : 'hover:border-ink-3/40')}
            >
              <span className="text-[11px] font-semibold text-ink-2">{tk(`status.${s}`)}</span>
              <span className="tabular font-display text-lg leading-tight font-bold text-ink">{fmt.number(counts[s] ?? 0)}</span>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={overdueOnly}
            onClick={() => params.set({ overdue: overdueOnly ? '' : '1', stage: 'open' })}
            className={clsx('tile flex min-w-[92px] flex-col items-start border-danger/25 px-3 py-2 text-left transition-colors', overdueOnly ? 'bg-danger/10' : 'bg-danger/5 hover:border-danger/50')}
          >
            <span className="text-[11px] font-semibold text-danger">{t('status.overdue')}</span>
            <span className="tabular font-display text-lg leading-tight font-bold text-danger">{fmt.number(counts.overdue ?? 0)}</span>
          </button>
        </div>
      </section>
      <section className="card p-4">
        <Toolbar className="mb-3">
          <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('lead.search')} />
          <FilterSelect
            label={t('lead.stage')}
            value={stage}
            onChange={(v) => params.set({ stage: v })}
            options={[{ value: 'open', label: t('lead.openStages') }, { value: 'all', label: t('lead.allStages') }, ...LEAD_STAGES.map((s) => ({ value: s, label: tk(`status.${s}`) }))]}
          />
          <FilterSelect label={t('lead.purpose')} value={params.get('purpose')} onChange={(purpose) => params.set({ purpose })} allLabel="" options={PURPOSES.map((p) => ({ value: p, label: tk(`enum.purpose.${p}`) }))} />
          <FilterSelect label={t('lead.type')} value={params.get('type')} onChange={(type) => params.set({ type })} allLabel="" options={LEAD_TYPES.map((p) => ({ value: p, label: tk(`enum.leadType.${p}`) }))} />
          <FilterSelect label={t('lead.owner')} value={params.get('owner')} onChange={(owner) => params.set({ owner })} allLabel="" options={[{ value: 'me', label: t('lead.mine') }, ...staff]} />
          <FilterSelect label={t('f.district')} value={params.get('districtId')} onChange={(districtId) => params.set({ districtId })} allLabel="" options={districts} />
          <div className="ml-auto flex gap-2">
            <ExportButton path={LIST.leads} fileName="leads" query={params.query} />
            {canEdit && (
              <Button onClick={() => setAdding(true)}>
                <Plus aria-hidden className="size-4" />
                {t('lead.add')}
              </Button>
            )}
          </div>
        </Toolbar>
        {overdueOnly && <Note tone="bad" className="mb-3">{t('lead.overdueNote')}</Note>}
        <DataTable
          label={t('nav.crm.leads')}
          columns={columns}
          rows={query.data?.items}
          rowKey={(l) => l.id}
          loading={query.isFetching}
          error={query.error}
          onRetry={() => void query.refetch()}
          onRowClick={(l) => setOpen(l.id)}
          rowClassName={(l) => (l.overdue ? 'bg-danger/[0.03]' : undefined)}
          minWidth={1080}
          empty={t('lead.none')}
        />
        <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
      </section>
      {open && <LeadDrawer id={open} onClose={() => setOpen(null)} onMove={(lead) => setMoving({ lead })} />}
      {adding && <LeadForm onClose={() => setAdding(false)} onDone={(lead) => setOpen(lead.id)} />}
      {moving && <MoveLeadDialog lead={moving.lead} initialStage={moving.stage} onClose={() => setMoving(null)} />}
    </Stack>
  )
}

function LeadDrawer({ id, onClose, onMove }: { id: string; onClose: () => void; onMove: (lead: Lead) => void }) {
  const { t, tk, fmt } = useI18n()
  const { can } = useAuth()
  const { data: lead, error, refetch } = useQuery({ queryKey: ['leads', 'one', id], queryFn: () => crmApi.lead(id) })
  const customerId = lead?.customer?.id
  const calls = useQuery({ queryKey: ['calls', 'customer', customerId], queryFn: () => crmApi.calls({ customerId: customerId!, pageSize: 5 }), enabled: !!customerId })
  return (
    <Modal open side onClose={onClose} title={lead?.name ?? t('common.loading')} description={lead && <span className="tabular">{fmt.digits(lead.phone)}</span>}>
      {error ? (
        <Note tone="bad">
          {error instanceof ApiError ? error.message : String(error)}{' '}
          <button className="underline" onClick={() => void refetch()}>
            {t('common.retry')}
          </button>
        </Note>
      ) : !lead ? (
        <p className="text-sm text-ink-3">{t('common.loading')}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={lead.stage} />
            {lead.overdue && <StatusBadge status="overdue" />}
          </div>
          <DetailList
            items={[
              { label: t('lead.purpose'), value: tk(`enum.purpose.${lead.purpose}`) },
              { label: t('lead.type'), value: tk(`enum.leadType.${lead.type}`) },
              { label: t('lead.owner'), value: lead.owner.name },
              { label: t('lead.nextOn'), value: lead.nextOn ? <span className={lead.overdue ? 'font-semibold text-danger' : undefined}>{fmt.date(lead.nextOn)}</span> : '—' },
              { label: t('f.district'), value: lead.district },
              { label: t('f.customer'), value: lead.customer?.name ?? t('lead.notCustomer') },
              { label: t('lead.since'), value: fmt.dateTime(lead.createdAt) },
              lead.lostReason ? { label: t('lead.lostReason'), value: lead.lostReason } : null,
            ]}
          />
          {lead.note && <p className="rounded-xl bg-inset p-3 text-[13px] text-ink-2">{lead.note}</p>}
          <div className="flex flex-wrap gap-2">
            {can(PERM.editCrm) && (
              <Button onClick={() => onMove(lead)}>
                <ArrowRight aria-hidden className="size-4" />
                {t('lead.move')}
              </Button>
            )}
            {lead.customer && (
              <Link to={`/crm/desk?customer=${lead.customer.id}`} className={buttonClass('outline')}>
                <PhoneCall aria-hidden className="size-4" />
                {t('cust.callDesk')}
              </Link>
            )}
          </div>
          {lead.customer && (
            <div>
              <h3 className="mb-1 text-xs font-semibold tracking-wide text-ink-3 uppercase">{t('desk.calls')}</h3>
              {calls.data ? <CallList calls={calls.data.items} empty={t('desk.noCalls')} /> : <p className="text-sm text-ink-3">{t('common.loading')}</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
