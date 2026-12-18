import type { UseQueryResult } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, MessageCircle } from 'lucide-react'
import { Link } from 'react-router'
import type { AgentAreaReview, AgentReview, AgentTodo } from '@/api/types'
import { useSession } from '@/auth/context'
import { buttonClass } from '@/components/buttonClass'
import { ErrorCard } from '@/components/ErrorCard'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import { StatusIcon, StatusWord, ToneMark } from './AgentBlocks'
import { AREA_ICON, partOfDay, STATUS_STYLE } from './areas'

interface ReviewTabProps {
  review: UseQueryResult<AgentReview>
  wide: boolean
  onAsk: (question: string) => void
  onFollow: () => void
}

/** The morning brief: what needs the MD, then every part of the business at a glance. */
export function ReviewTab({ review, wide, onAsk, onFollow }: ReviewTabProps) {
  const { t, fmt } = useI18n()
  const { staff } = useSession()

  if (review.isPending) {
    return (
      <div className="grid gap-3 p-4">
        <Skeleton className="h-14" />
        <Skeleton className="h-28" />
        <Skeleton className="h-48" />
      </div>
    )
  }
  if (review.isError) {
    return (
      <div className="p-4">
        <ErrorCard error={review.error} onRetry={() => void review.refetch()} retrying={review.isFetching} />
      </div>
    )
  }

  const r = review.data
  const askFor = (todo: AgentTodo) => (todo.to === '/dashboard/approvals' ? t('agent.q.approvals') : (r.areas.find((a) => a.area === todo.area)?.ask ?? t('agent.q.brief')))
  const greeting = { morning: t('agent.hello.morning'), afternoon: t('agent.hello.afternoon'), evening: t('agent.hello.evening') }[partOfDay()]

  return (
    <div className="grid gap-5 p-4">
      <div>
        <p className="text-xs text-ink-3">
          {greeting}, {staff.name.split(' ')[0]} · {t('agent.updated', { time: fmt.time(r.at) })}
        </p>
        <p className="mt-0.5 font-display text-lg leading-snug font-bold">{r.headline}</p>
      </div>

      {r.todo.length > 0 && (
        <section aria-labelledby="agent-needs">
          <h3 id="agent-needs" className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">
            {t('agent.needsYou')}
          </h3>
          <ul className="grid gap-2">
            {r.todo.map((todo, i) => (
              <TodoRow key={todo.title + i} todo={todo} onAsk={() => onAsk(askFor(todo))} onFollow={onFollow} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="agent-parts">
        <h3 id="agent-parts" className="mb-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">
          {t('agent.allParts')}
        </h3>
        <ul className={clsx('grid gap-2', wide ? 'sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1')}>
          {r.areas.map((area) => (
            <AreaCard key={area.area} area={area} onAsk={() => onAsk(area.ask)} onFollow={onFollow} />
          ))}
        </ul>
      </section>
    </div>
  )
}

function TodoRow({ todo, onAsk, onFollow }: { todo: AgentTodo; onAsk: () => void; onFollow: () => void }) {
  const { t } = useI18n()
  return (
    <li className={clsx('tile flex items-start gap-3 border-l-4 bg-surface p-3', STATUS_STYLE[todo.tone].edge)}>
      <StatusIcon status={todo.tone} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold">{todo.title}</p>
        {todo.note && <p className="mt-0.5 text-xs text-ink-2">{todo.note}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Link to={todo.to} onClick={onFollow} className={buttonClass('outline', 'sm')}>
            {t('common.open')}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
          <button type="button" onClick={onAsk} className={buttonClass('ghost', 'sm')}>
            <MessageCircle aria-hidden className="size-3.5" />
            {t('agent.ask')}
          </button>
        </div>
      </div>
    </li>
  )
}

function AreaCard({ area, onAsk, onFollow }: { area: AgentAreaReview; onAsk: () => void; onFollow: () => void }) {
  const { t, tk } = useI18n()
  const Icon = AREA_ICON[area.area]
  const style = STATUS_STYLE[area.status]
  return (
    <li className={clsx('tile flex flex-col gap-2 bg-surface p-3', area.status === 'off' && 'opacity-75')}>
      <div className="flex items-center gap-2">
        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', style.tile)}>
          <Icon aria-hidden className="size-4" />
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] font-semibold">{tk(`agent.area.${area.area}`)}</p>
        <StatusWord status={area.status} />
      </div>
      <p className="text-xs leading-relaxed text-ink-2">{area.headline}</p>
      {area.facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          {area.facts.slice(0, 4).map((fact) => (
            <div key={fact.label} className="min-w-0">
              <dt className="truncate text-[11px] text-ink-3">{fact.label}</dt>
              <dd className={clsx('tabular flex items-center gap-1 text-[13px] font-semibold', fact.tone === 'act' && 'text-danger', fact.tone === 'watch' && 'text-[#8a5a00]')}>
                <span className="min-w-0 truncate">{fact.value}</span>
                <ToneMark tone={fact.tone} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
        <button type="button" onClick={onAsk} className={buttonClass('ghost', 'sm', '-ml-2')}>
          <MessageCircle aria-hidden className="size-3.5" />
          {t('agent.ask')}
        </button>
        <Link to={area.to} onClick={onFollow} className={buttonClass('ghost', 'sm')}>
          {t('common.open')}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
      </div>
    </li>
  )
}
