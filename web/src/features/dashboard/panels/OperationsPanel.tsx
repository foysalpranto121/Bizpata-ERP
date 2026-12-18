import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, Bot, SendHorizontal } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import bkash from '@/assets/partners/bkash.jpg'
import nagad from '@/assets/partners/nagad.jpg'
import pathao from '@/assets/partners/pathao.png'
import redx from '@/assets/partners/redx.png'
import rocket from '@/assets/partners/rocket.png'
import steadfast from '@/assets/partners/steadfast.jpg'
import sundarban from '@/assets/partners/sundarban.png'
import upay from '@/assets/partners/upay.jpg'
import { askApi, dashboardApi } from '@/api/endpoints'
import { errorMessage } from '@/api/errorMessage'
import type { AskTopic } from '@/api/types'
import { Button } from '@/components/Button'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import type { IsoDate } from '@/i18n/format'
import type { MessageKey } from '@/i18n/messages'
import { toneTile } from '../tones'

const COURIERS = [
  { name: 'Pathao', logo: pathao },
  { name: 'Sundarban', logo: sundarban },
  { name: 'Steadfast', logo: steadfast },
  { name: 'REDX', logo: redx },
]
const PAYMENTS = [
  { name: 'bKash', logo: bkash },
  { name: 'Nagad', logo: nagad },
  { name: 'Rocket', logo: rocket },
  { name: 'upay', logo: upay },
]

/** Part 07: integrations, money and packing figures, and "Ask the ERP". */
export function OperationsPanel({ date, className }: { date: IsoDate; className?: string }) {
  const { t, fmt } = useI18n()
  const query = useQuery({
    queryKey: ['dashboard', 'operations', date],
    queryFn: () => dashboardApi.operations(date),
  })

  return (
    <Panel
      part="07"
      title={t('dash.operations')}
      className={className}
      action={<span className="text-xs text-ink-2">{t('dash.liveIntegrations')}</span>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <PartnerTile tone="teal" title={t('dash.courier')} partners={COURIERS} to="/sales/dispatch" />
        <PartnerTile tone="lilac" title={t('dash.payments')} partners={PAYMENTS} to="/accounts/cash-bank" />
      </div>

      <div className="mt-3">
        <QueryState
          query={query}
          skeleton={
            <div className="grid gap-3 sm:grid-cols-3">
              <Skeleton className="h-[68px]" />
              <Skeleton className="h-[68px]" />
              <Skeleton className="h-[68px]" />
            </div>
          }
        >
          {(d) => (
            <dl className="grid gap-3 sm:grid-cols-3">
              <Figure label={t('dash.importLcs', { days: d.importLeadDays })} value={fmt.money(d.importLcs)} />
              <Figure
                label={t('dash.packing')}
                value={t('dash.packets', { made: d.packetsMade, repacked: d.packetsRepacked })}
              />
              <Figure label={t('dash.receivables')} value={fmt.money(d.receivablesDue)} strong />
            </dl>
          )}
        </QueryState>
      </div>

      <AskTheErp />
    </Panel>
  )
}

function PartnerTile({
  tone,
  title,
  partners,
  to,
}: {
  tone: 'teal' | 'lilac'
  title: string
  partners: Array<{ name: string; logo: string }>
  to: string
}) {
  const { t } = useI18n()
  return (
    <div className={clsx('tile p-3', toneTile(tone))}>
      <div className="flex items-start justify-between gap-2">
        <ul className="flex flex-wrap gap-1.5">
          {partners.map((p) => (
            <li key={p.name} className="grid size-10 place-items-center overflow-hidden rounded-xl border border-line bg-surface p-1">
              <img src={p.logo} alt={p.name} className="size-full object-contain" loading="lazy" />
            </li>
          ))}
        </ul>
        <Link to={to} aria-label={`${t('common.open')}: ${title}`} className="rounded-full p-1 text-ink-2 hover:bg-surface/70 hover:text-ink">
          <ArrowUpRight aria-hidden className="size-4" />
        </Link>
      </div>
      <p className="mt-3 text-[11px] text-ink-2">{title}</p>
      <p className="text-[13px] font-semibold">{partners.map((p) => p.name).join(' · ')}</p>
    </div>
  )
}

function Figure({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="tile bg-surface p-3">
      <dt className="text-[11px] text-ink-2">{label}</dt>
      <dd className={clsx('tabular mt-1 font-display text-lg font-bold', strong ? 'text-primary' : 'text-ink')}>{value}</dd>
    </div>
  )
}

type Question = { topic: AskTopic } | { text: string }

const TOPICS: Array<{ topic: AskTopic; label: MessageKey }> = [
  { topic: 'whoToCall', label: 'ask.whoToCall' },
  { topic: 'retest', label: 'ask.retest' },
  { topic: 'payments', label: 'ask.payments' },
  { topic: 'sowing', label: 'ask.sowing' },
]

/**
 * Read-only questions in plain language (FR-INS-05). With the AI computer off the server
 * answers AI_OFF and this box says "not connected"; nothing else on the page is affected.
 */
function AskTheErp() {
  const i18n = useI18n()
  const { t, lang } = i18n
  const [question, setQuestion] = useState<Question>({ topic: 'whoToCall' })
  const [draft, setDraft] = useState('')

  const answer = useQuery({
    queryKey: ['ask', question, lang],
    queryFn: () => askApi.ask(question),
    staleTime: Infinity,
    retry: false,
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (text) setQuestion({ text })
  }

  return (
    <section aria-label={t('dash.askErp')} className="tile mt-3 bg-inset p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 text-[13px] font-semibold">
          <span className="grid size-7 place-items-center rounded-full bg-brand-soft text-brand">
            <Bot aria-hidden className="size-4" />
          </span>
          {t('dash.askErp')}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {TOPICS.map(({ topic, label }) => {
            const active = 'topic' in question && question.topic === topic
            return (
              <button
                key={topic}
                type="button"
                aria-pressed={active}
                onClick={() => setQuestion({ topic })}
                className={clsx(
                  'h-7 rounded-full border px-3 text-[11px] font-semibold transition-colors',
                  active ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary/40',
                )}
              >
                {t(label)}
              </button>
            )
          })}
        </div>
      </div>

      <div aria-live="polite" className="mt-3 min-h-[52px] rounded-xl border border-line bg-surface px-3 py-2.5 text-[13px] leading-relaxed text-ink-2">
        {answer.isPending ? (
          <span className="animate-pulse">{t('ask.thinking')}</span>
        ) : answer.isError ? (
          <span className="text-ink-2">{errorMessage(answer.error, i18n)}</span>
        ) : (
          answer.data.answer
        )}
      </div>

      <form onSubmit={submit} className="mt-2 flex gap-2">
        <label className="sr-only" htmlFor="ask-erp-input">
          {t('dash.askErp')}
        </label>
        <input
          id="ask-erp-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t('ask.placeholder')}
          maxLength={300}
          className="h-8 min-w-0 flex-1 rounded-full border border-line bg-surface px-3 text-[13px] placeholder:text-ink-3 focus:border-brand focus:outline-none"
        />
        <Button type="submit" size="md" disabled={!draft.trim()}>
          <SendHorizontal aria-hidden className="size-3.5" />
          {t('common.ask')}
        </Button>
      </form>
      <p className="mt-1.5 text-[11px] text-ink-3">{t('ask.readOnly')}</p>
    </section>
  )
}
