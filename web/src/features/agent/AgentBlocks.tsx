import clsx from 'clsx'
import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { AgentBarItem, AgentBlock, AgentFact, AgentTone } from '@/api/types'
import { useI18n } from '@/i18n/context'
import { STATUS_ICON, STATUS_STYLE, type AgentStatus } from './areas'

/** The status as a word with its own shape and colour, so it never rests on colour alone. */
export function StatusWord({ status, className }: { status: AgentStatus; className?: string }) {
  const { tk } = useI18n()
  const Icon = STATUS_ICON[status]
  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold whitespace-nowrap', STATUS_STYLE[status].badge, className)}>
      <Icon aria-hidden className="size-3" />
      {tk(`agent.status.${status}`)}
    </span>
  )
}

/** Just the status shape, for tight spaces; the word is its label and tooltip. */
export function StatusIcon({ status, className }: { status: AgentStatus; className?: string }) {
  const { tk } = useI18n()
  const Icon = STATUS_ICON[status]
  const word = tk(`agent.status.${status}`)
  return (
    <span title={word} className={clsx('inline-grid shrink-0 place-items-center', STATUS_STYLE[status].text, className)}>
      <Icon role="img" aria-label={word} className="size-4" />
    </span>
  )
}

/** A mark beside a figure that needs attention. */
export function ToneMark({ tone }: { tone?: AgentTone }) {
  if (!tone || tone === 'good') return null
  return <StatusIcon status={tone} className="[&_svg]:size-3.5" />
}

/** The figures, small charts and lists under an answer. */
export function AgentBlocks({ blocks, onFollow }: { blocks: AgentBlock[]; onFollow: () => void }) {
  return (
    <div className="grid gap-2">
      {blocks.map((block, i) =>
        block.kind === 'facts' ? (
          <Facts key={i} items={block.items} />
        ) : block.kind === 'bars' ? (
          <Bars key={i} title={block.title} items={block.items} />
        ) : block.kind === 'trend' ? (
          <Trend key={i} title={block.title} points={block.points} />
        ) : (
          <List key={i} title={block.title} items={block.items} onFollow={onFollow} />
        ),
      )}
    </div>
  )
}

export function Facts({ items, columns = 2 }: { items: AgentFact[]; columns?: 2 | 4 }) {
  return (
    <dl className={clsx('grid gap-1.5', columns === 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2')}>
      {items.map((fact) => (
        <div key={fact.label} className="min-w-0 rounded-xl bg-inset px-2.5 py-1.5">
          <dt className="text-[11px] leading-tight text-ink-3">{fact.label}</dt>
          <dd className={clsx('tabular flex items-center gap-1 text-[13px] font-semibold', fact.tone === 'act' && 'text-danger', fact.tone === 'watch' && 'text-[#8a5a00]')}>
            <span className="min-w-0 truncate">{fact.value}</span>
            <ToneMark tone={fact.tone} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** One series of horizontal bars; each value is written beside its bar. */
function Bars({ title, items }: { title: string; items: AgentBarItem[] }) {
  const max = Math.max(1, ...items.map((x) => x.value))
  return (
    <figure className="rounded-xl border border-line p-2.5">
      <figcaption className="mb-1.5 text-[11px] font-semibold text-ink-2">{title}</figcaption>
      <ul className="grid gap-1.5">
        {items.map((x) => (
          <li key={x.label} className="grid grid-cols-[minmax(0,8rem)_minmax(2rem,1fr)_auto] items-center gap-2 text-xs">
            <span className="truncate text-ink-2" title={x.label}>
              {x.label}
            </span>
            <span className="h-2 rounded-full bg-inset">
              <span className="block h-2 rounded-full bg-primary" style={{ width: x.value > 0 ? `${Math.max(3, (x.value / max) * 100)}%` : 0 }} />
            </span>
            <span className="tabular font-semibold">{x.text}</span>
          </li>
        ))}
      </ul>
    </figure>
  )
}

const TREND_W = 300
const TREND_H = 64
const TREND_PAD = 6

/** A line over days; pointing at a day shows its figure, the last day shows by default. */
function Trend({ title, points }: { title: string; points: AgentBarItem[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (!points.length) return null
  const max = Math.max(1, ...points.map((p) => p.value))
  const step = (TREND_W - 2 * TREND_PAD) / Math.max(1, points.length - 1)
  const x = (i: number) => TREND_PAD + i * step
  const y = (value: number) => TREND_H - TREND_PAD - (value / max) * (TREND_H - 2 * TREND_PAD)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ')
  const shown = hover ?? points.length - 1
  return (
    <figure className="rounded-xl border border-line p-2.5">
      <figcaption className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="font-semibold text-ink-2">{title}</span>
        <span className="text-ink-3">
          {points[shown].label}: <b className="tabular text-ink">{points[shown].text}</b>
        </span>
      </figcaption>
      <div className="relative mt-1 h-20">
        <svg
          viewBox={`0 0 ${TREND_W} ${TREND_H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full touch-none overflow-visible"
          role="img"
          aria-label={`${title}: ${points.map((p) => `${p.label} ${p.text}`).join(', ')}`}
          onPointerLeave={() => setHover(null)}
        >
          <path d={`${line} L${x(points.length - 1)} ${TREND_H - TREND_PAD} L${x(0)} ${TREND_H - TREND_PAD} Z`} fill="#166534" opacity={0.08} />
          <path d={line} fill="none" stroke="#166534" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TREND_PAD} y2={TREND_H - TREND_PAD} stroke="#18181b" strokeOpacity={0.3} vectorEffect="non-scaling-stroke" />}
          {points.map((p, i) => (
            <rect key={p.label + i} x={x(i) - step / 2} y={0} width={step} height={TREND_H} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />
          ))}
        </svg>
        <span
          aria-hidden
          className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-white"
          style={{ left: `${(x(shown) / TREND_W) * 100}%`, top: `${(y(points[shown].value) / TREND_H) * 100}%` }}
        />
      </div>
      <div className="flex justify-between text-[10px] text-ink-3">
        <span>{points[0].label}</span>
        <span>{points[points.length - 1].label}</span>
      </div>
    </figure>
  )
}

function List({ title, items, onFollow }: { title: string; items: Extract<AgentBlock, { kind: 'list' }>['items']; onFollow: () => void }) {
  return (
    <div className="rounded-xl border border-line p-2.5">
      <p className="mb-1 text-[11px] font-semibold text-ink-2">{title}</p>
      <ul className="divide-y divide-line">
        {items.map((item, i) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-[13px] font-medium">
                <ToneMark tone={item.tone} />
                <span className="min-w-0 truncate">{item.title}</span>
              </span>
              {item.note && <span className="block text-[11px] text-ink-3">{item.note}</span>}
            </>
          )
          return (
            <li key={item.title + i}>
              {item.to ? (
                <Link to={item.to} onClick={onFollow} className="group flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-inset">
                  <span className="min-w-0 flex-1">{body}</span>
                  <ArrowUpRight aria-hidden className="size-3.5 shrink-0 text-ink-3 group-hover:text-primary" />
                </Link>
              ) : (
                <div className="px-1 py-1.5">{body}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
