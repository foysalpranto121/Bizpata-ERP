import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { Link } from 'react-router'
import { approvalsApi } from '@/api/endpoints'
import { errorMessage } from '@/api/errorMessage'
import type { Approval, ApprovalDecision } from '@/api/types'
import { Button } from '@/components/Button'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import { useDecider } from '../approvalRules'
import { approvalKindLabel } from '../labels'

/** The newest requests shown on the dashboard; the approval inbox has the rest. */
const SHOWN = 6

/**
 * Part 03: the one pending list for credit, no-advance orders, LCs, AI changes and more
 * (FR-TSK-06). The server enforces who may decide (e.g. never your own request, FR-SAL-07).
 */
export function ApprovalsPanel() {
  const { t, lang } = useI18n()
  // The server writes the notes in the officer's language, so a language change refetches.
  const query = useQuery({ queryKey: ['approvals', 'pending', lang], queryFn: approvalsApi.pending })

  return (
    <Panel
      part="03"
      title={t('dash.approvals')}
      action={
        <span className="flex items-center gap-2 text-xs text-ink-2">
          {query.data && t('common.items', { count: query.data.length })}
          <Link to="/dashboard/approvals" className="font-semibold text-primary hover:underline">
            {t('appr.seeAll')}
          </Link>
        </span>
      }
    >
      <QueryState
        query={query}
        skeleton={
          <div className="flex flex-col gap-2">
            <Skeleton className="h-[74px]" />
            <Skeleton className="h-[74px]" />
            <Skeleton className="h-[74px]" />
          </div>
        }
      >
        {(items) =>
          items.length === 0 ? (
            <p className="tile bg-inset p-4 text-sm text-ink-2">{t('approval.empty')}</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {items.slice(0, SHOWN).map((item) => (
                  <ApprovalRow key={item.id} item={item} />
                ))}
              </ul>
              {items.length > SHOWN && (
                <Link
                  to="/dashboard/approvals"
                  className="mt-2 block rounded-xl border border-dashed border-line p-2.5 text-center text-xs font-semibold text-primary hover:bg-inset"
                >
                  {t('appr.more', { count: items.length - SHOWN })}
                </Link>
              )}
            </>
          )
        }
      </QueryState>
    </Panel>
  )
}

function ApprovalRow({ item }: { item: Approval }) {
  const i18n = useI18n()
  const { t, fmt } = i18n
  const queryClient = useQueryClient()
  const { mayDecide } = useDecider()
  const decide = useMutation({
    mutationFn: (decision: ApprovalDecision) => approvalsApi.decide(item.id, decision),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['approvals'] })
      void queryClient.invalidateQueries({ queryKey: ['approvals-inbox'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard', 'status'] })
    },
  })

  const title = `${t(approvalKindLabel(item.kind))} ${item.ref}`
  const figure = item.amount !== undefined ? fmt.money(item.amount) : item.figure

  return (
    <li className="tile bg-inset p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate text-[13px] font-semibold" title={title}>
          {title}
        </p>
        {figure && <p className="tabular shrink-0 font-mono text-[12.5px] font-medium">{figure}</p>}
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <div className="min-w-0 text-[11.5px] leading-snug text-ink-2">
          {item.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
        {decide.isSuccess ? (
          <p className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary" role="status">
            {decide.variables === 'approve' ? <Check aria-hidden className="size-3.5" /> : <X aria-hidden className="size-3.5" />}
            {t(decide.variables === 'approve' ? 'common.approved' : 'common.declined')}
          </p>
        ) : !mayDecide(item) ? (
          <p className="shrink-0 text-xs text-ink-3">{t('appr.waiting')}</p>
        ) : (
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate('approve')} aria-label={`${t('common.approve')}: ${title}`}>
              {t('common.approve')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={decide.isPending}
              onClick={() => decide.mutate('decline')}
              aria-label={`${t('common.decline')}: ${title}`}
            >
              {t('common.decline')}
            </Button>
          </div>
        )}
      </div>
      {decide.isError && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {errorMessage(decide.error, i18n)}
        </p>
      )}
    </li>
  )
}
