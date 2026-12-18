import { useQueryClient } from '@tanstack/react-query'
import { Check, ExternalLink, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { approvalsApi, LIST } from '@/api/endpoints'
import type { Approval, ApprovalDecision, ApprovalKind } from '@/api/types'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { DetailList } from '@/components/Card'
import { DataTable, type Column } from '@/components/DataTable'
import { CheckboxField } from '@/components/form'
import { Modal } from '@/components/Modal'
import { ReasonDialog } from '@/components/ReasonDialog'
import { StatusBadge } from '@/components/StatusBadge'
import { useToast } from '@/components/toast'
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/Toolbar'
import { useI18n } from '@/i18n/context'
import { useOpenParam, usePagedList } from '../common/hooks'
import { ExportButton, History, ListPager, Money, Stack, Sub } from '../common/ui'
import { useDecider } from './approvalRules'
import { approvalKindLabel } from './labels'

const KINDS: readonly ApprovalKind[] = ['dealer_credit', 'no_advance', 'lc', 'new_customer', 'sample', 'claim', 'ai_sowing']
const STATUSES = ['pending', 'approved', 'declined', 'all'] as const
const DEFAULTS = { status: 'pending' }

/**
 * The approval inbox (FR-TSK-06): credit, no-advance orders, LCs, new customers, samples,
 * claims and AI sowing changes in one list. Nobody decides their own request, and every
 * decision is kept with the name, time and note.
 */
export function ApprovalsPage() {
  const { t, tk } = useI18n()
  const { params, query } = usePagedList('approvals-inbox', approvalsApi.list, DEFAULTS)
  const [openId, setOpenId] = useOpenParam()
  const [deciding, setDeciding] = useState<{ item: Approval; decision: ApprovalDecision } | null>(null)
  const rows = query.data?.items ?? []
  const open = rows.find((a) => a.id === openId) ?? null
  const { mayDecide } = useDecider()

  const columns: Column<Approval>[] = [
    {
      key: 'request',
      header: t('appr.request'),
      cell: (a) => (
        <>
          <span className="font-semibold">{tk(approvalKindLabel(a.kind))}</span> <span className="tabular text-ink-2">{a.ref}</span>
          <Sub>{a.requestedBy && a.requestedAt ? <When by={a.requestedBy} at={a.requestedAt} /> : null}</Sub>
        </>
      ),
    },
    { key: 'figure', header: t('appr.figure'), align: 'right', nowrap: true, cell: (a) => (a.amount !== undefined ? <Money value={a.amount} strong /> : <span className="font-medium">{a.figure ?? ''}</span>) },
    {
      key: 'notes',
      header: t('f.note'),
      cell: (a) => (
        <div className="max-w-[380px] text-xs leading-snug text-ink-2">
          {a.notes.slice(0, 2).map((n) => (
            <p key={n} className="line-clamp-1">{n}</p>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('f.status'),
      cell: (a) => (
        <>
          <StatusBadge status={a.status ?? 'pending'} />
          {a.decidedBy && a.decidedAt && <Sub><When by={a.decidedBy} at={a.decidedAt} /></Sub>}
        </>
      ),
    },
    {
      key: 'act',
      header: <span className="sr-only">{t('common.actions')}</span>,
      align: 'right',
      cell: (a) =>
        a.status === 'pending' && mayDecide(a) ? (
          <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
            <Button size="sm" onClick={() => setDeciding({ item: a, decision: 'approve' })} aria-label={`${t('common.approve')}: ${a.ref}`}>
              {t('common.approve')}
            </Button>
            <Button size="sm" variant="danger" onClick={() => setDeciding({ item: a, decision: 'decline' })} aria-label={`${t('common.decline')}: ${a.ref}`}>
              {t('common.decline')}
            </Button>
          </div>
        ) : null,
    },
  ]

  return (
    <Stack>
      <section className="card p-4">
        <Stack>
          <Toolbar>
            <SearchBox value={params.get('q')} onChange={(q) => params.set({ q })} placeholder={t('appr.search')} />
            <FilterSelect
              label={t('f.status')}
              value={params.get('status')}
              onChange={(status) => params.set({ status })}
              options={STATUSES.map((s) => ({ value: s, label: s === 'all' ? t('common.all') : tk(`status.${s}`) }))}
            />
            <FilterSelect label={t('f.type')} value={params.get('kind')} onChange={(kind) => params.set({ kind })} allLabel="" options={KINDS.map((k) => ({ value: k, label: tk(approvalKindLabel(k)) }))} />
            <DateRange from={params.get('from')} to={params.get('to')} onChange={({ from, to }) => params.set({ from, to })} />
            <CheckboxField label={t('appr.mine')} checked={params.get('mine') === '1'} onChange={(on) => params.set({ mine: on ? '1' : '' })} />
            <div className="ml-auto flex items-end gap-2">
              <ExportButton path={LIST.approvals} fileName="approvals" query={{ ...params.query, paged: 'true' }} />
            </div>
          </Toolbar>
          <p className="text-xs text-ink-3">{t('appr.rule')}</p>
          <DataTable
            label={t('nav.dashboard.approvals')}
            columns={columns}
            rows={query.data?.items}
            rowKey={(a) => a.id}
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
            onRowClick={(a) => setOpenId(a.id)}
            rowClassName={(a) => (a.status !== 'pending' ? 'text-ink-2' : undefined)}
            minWidth={860}
          />
          <ListPager page={params.page} total={query.data?.total} onPage={params.setPage} />
        </Stack>
      </section>
      {open && <ApprovalDrawer item={open} onClose={() => setOpenId(null)} onDecide={(decision) => setDeciding({ item: open, decision })} />}
      {deciding && <DecideDialog item={deciding.item} decision={deciding.decision} onClose={() => setDeciding(null)} />}
    </Stack>
  )
}

function When({ by, at }: { by: string; at: string }) {
  const { fmt } = useI18n()
  return (
    <>
      {by} · {fmt.dateTime(at)}
    </>
  )
}


function ApprovalDrawer({ item: a, onClose, onDecide }: { item: Approval; onClose: () => void; onDecide: (d: ApprovalDecision) => void }) {
  const { t, tk, fmt } = useI18n()
  const { own, mayDecide } = useDecider()
  const pending = a.status === 'pending'
  const history = [
    a.requestedBy && a.requestedAt ? { at: a.requestedAt, by: a.requestedBy, text: t('appr.asked') } : null,
    a.decidedBy && a.decidedAt ? { at: a.decidedAt, by: a.decidedBy, text: `${tk(`status.${a.status}`)}${a.decisionNote ? `: ${a.decisionNote}` : ''}` } : null,
  ].filter((h): h is { at: string; by: string; text: string } => h !== null)
  return (
    <Modal
      open
      side
      onClose={onClose}
      title={`${tk(approvalKindLabel(a.kind))} ${a.ref}`}
      footer={
        pending && mayDecide(a) ? (
          <>
            <Button variant="danger" onClick={() => onDecide('decline')}>
              <X aria-hidden className="size-4" />
              {t('common.decline')}
            </Button>
            <Button onClick={() => onDecide('approve')}>
              <Check aria-hidden className="size-4" />
              {t('common.approve')}
            </Button>
          </>
        ) : undefined
      }
    >
      <Stack>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={a.status ?? 'pending'} />
          {(a.amount !== undefined || a.figure) && (
            <span className="tabular font-display text-lg font-bold">{a.amount !== undefined ? fmt.money(a.amount) : a.figure}</span>
          )}
        </div>
        <ul className="flex flex-col gap-1.5 rounded-xl bg-inset p-3 text-[13px]">
          {a.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <DetailList
          items={[
            { label: t('appr.askedBy'), value: a.requestedBy },
            { label: t('appr.askedAt'), value: a.requestedAt ? fmt.dateTime(a.requestedAt) : null },
            a.decidedBy ? { label: t('appr.decidedBy'), value: a.decidedBy } : null,
            a.decidedAt ? { label: t('appr.decidedAt'), value: fmt.dateTime(a.decidedAt) } : null,
          ]}
        />
        {pending && own(a) && <p className="text-xs text-ink-2">{t('appr.ownRequest')}</p>}
        {pending && !own(a) && !mayDecide(a) && <p className="text-xs text-ink-2">{t('appr.notYours')}</p>}
        {a.link && (
          <Link to={a.link} className={buttonClass('outline', 'sm')}>
            <ExternalLink aria-hidden className="size-4" />
            {t('appr.openRecord')}
          </Link>
        )}
        <History entries={history} />
      </Stack>
    </Modal>
  )
}

function DecideDialog({ item, decision, onClose }: { item: Approval; decision: ApprovalDecision; onClose: () => void }) {
  const { t, tk } = useI18n()
  const toast = useToast()
  const client = useQueryClient()
  const what = `${tk(approvalKindLabel(item.kind))} ${item.ref}`
  const approve = decision === 'approve'
  return (
    <ReasonDialog
      open
      onClose={onClose}
      title={approve ? t('appr.approveTitle', { what }) : t('appr.declineTitle', { what })}
      description={approve ? t('appr.approveBody') : t('appr.declineBody')}
      confirmLabel={approve ? t('common.approve') : t('common.decline')}
      variant={approve ? 'primary' : 'danger'}
      reasonLabel={approve ? t('appr.noteOptional') : t('appr.declineReason')}
      optional={approve}
      onConfirm={async (note) => {
        await approvalsApi.decide(item.id, decision, note || undefined)
        toast.success(approve ? t('appr.approvedDone', { what }) : t('appr.declinedDone', { what }))
        for (const key of [['approvals'], ['approvals-inbox'], ['dashboard'], ['orders'], ['order'], ['customers'], ['claims']]) void client.invalidateQueries({ queryKey: key })
      }}
    />
  )
}
