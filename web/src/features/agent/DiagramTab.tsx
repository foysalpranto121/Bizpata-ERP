import type { UseQueryResult } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowUpRight, Maximize2, MessageCircle, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { AgentArea, AgentAreaReview, AgentFlow, AgentReview } from '@/api/types'
import { Button } from '@/components/Button'
import { buttonClass } from '@/components/buttonClass'
import { ErrorCard } from '@/components/ErrorCard'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import { Facts, StatusIcon, StatusWord } from './AgentBlocks'
import { AREA_ICON, FLOW_SECONDS, STATUS_STYLE, TALL, WIDE, type Cell } from './areas'

interface DiagramTabProps {
  review: UseQueryResult<AgentReview>
  wide: boolean
  onWide: () => void
  onAsk: (question: string) => void
  onFollow: () => void
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

interface Geometry {
  compact: boolean
  /** Drawing size before scaling to the space there is. */
  width: number
  height: number
  scale: number
  rect: (cell: Cell) => Rect
}

/** Below this width the diagram runs top to bottom instead of across. */
const WIDE_FROM = 700
const W = { node: 200, tall: 96, gapX: 36, gapY: 54, pad: 24, cols: 4, rows: 3 }
const T = { tall: 74, gapX: 36, gapY: 32, pad: 6, rows: 9 }

function geometry(space: number): Geometry {
  if (space >= WIDE_FROM) {
    const width = 2 * W.pad + W.cols * W.node + (W.cols - 1) * W.gapX
    const height = 2 * W.pad + W.rows * W.tall + (W.rows - 1) * W.gapY
    return {
      compact: false,
      width,
      height,
      scale: Math.min(1, space / width),
      rect: ({ col, row }) => ({ x: W.pad + col * (W.node + W.gapX), y: W.pad + row * (W.tall + W.gapY), w: W.node, h: W.tall }),
    }
  }
  const node = Math.max(120, (space - 2 * T.pad - T.gapX) / 2)
  return {
    compact: true,
    width: 2 * T.pad + 2 * node + T.gapX,
    height: 2 * T.pad + T.rows * T.tall + (T.rows - 1) * T.gapY,
    scale: 1,
    rect: ({ col, row }) => ({ x: T.pad + col * (node + T.gapX), y: T.pad + row * (T.tall + T.gapY), w: node, h: T.tall }),
  }
}

/** The arrow between two neighbouring boxes, from the facing sides. */
function connect(a: Rect, b: Rect) {
  const ax = a.x + a.w / 2
  const ay = a.y + a.h / 2
  const bx = b.x + b.w / 2
  const by = b.y + b.h / 2
  if (Math.abs(ay - by) < 1) {
    const right = bx > ax
    return { x1: right ? a.x + a.w : a.x, y1: ay, x2: right ? b.x - 3 : b.x + b.w + 3, y2: by }
  }
  if (Math.abs(ax - bx) < 1) {
    const down = by > ay
    return { x1: ax, y1: down ? a.y + a.h : a.y, x2: bx, y2: down ? b.y - 3 : b.y + b.h + 3 }
  }
  return { x1: ax, y1: ay, x2: bx, y2: by }
}

/**
 * How the business flows, part to part (FR-INS-09): seed comes in, is tested, stored, packed,
 * shown and sold, then dispatched and paid for. Each arrow carries a live count and moves
 * faster where something needs attention; a box opens its details. The same flows are
 * listed in words under the drawing.
 */
export function DiagramTab({ review, wide, onWide, onAsk, onFollow }: DiagramTabProps) {
  const { t, tk } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState(0)
  const [picked, setPicked] = useState<AgentArea | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setSpace(Math.floor(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const areas = review.data?.areas ?? []
  const flows = review.data?.flows ?? []
  const chosen = areas.find((a) => a.area === picked)

  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-56 text-xs text-ink-3">{t('agent.diagram.hint')}</p>
        <div className="flex items-center gap-1.5">
          {(['good', 'watch', 'act'] as const).map((status) => (
            <StatusWord key={status} status={status} />
          ))}
        </div>
        {!wide && (
          <Button size="sm" variant="outline" className="max-sm:hidden" onClick={onWide}>
            <Maximize2 aria-hidden className="size-3.5" />
            {t('agent.diagram.wide')}
          </Button>
        )}
      </div>

      <div ref={box}>
        {review.isPending ? (
          <Skeleton className="h-96" />
        ) : review.isError ? (
          <ErrorCard error={review.error} onRetry={() => void review.refetch()} retrying={review.isFetching} />
        ) : (
          space > 0 && <Drawing areas={areas} flows={flows} geo={geometry(space)} picked={picked} onPick={(area) => setPicked(area === picked ? null : area)} />
        )}
      </div>

      {chosen && <Details area={chosen} roomy={space >= WIDE_FROM} onClose={() => setPicked(null)} onAsk={() => onAsk(chosen.ask)} onFollow={onFollow} />}

      {flows.length > 0 && (
        <details className="mt-4 rounded-xl border border-line px-3 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-ink-2">{t('agent.diagram.asList')}</summary>
          <ul className="mt-2 grid gap-1.5 pb-1">
            {flows.map((flow) => (
              <li key={`${flow.from}-${flow.to}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold">
                  {tk(`agent.area.${flow.from}`)} → {tk(`agent.area.${flow.to}`)}
                </span>
                <span className="text-ink-2">{flow.label}</span>
                <StatusWord status={flow.tone} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

interface DrawingProps {
  areas: AgentAreaReview[]
  flows: AgentFlow[]
  geo: Geometry
  picked: AgentArea | null
  onPick: (area: AgentArea) => void
}

function Drawing({ areas, flows, geo, picked, onPick }: DrawingProps) {
  const marker = useId()
  const cells = geo.compact ? TALL : WIDE
  const rectOf = (area: AgentArea) => geo.rect(cells[area])
  return (
    <div className="relative" style={{ height: geo.height * geo.scale }}>
      <div className="absolute top-0 left-0 origin-top-left" style={{ width: geo.width, height: geo.height, transform: geo.scale < 1 ? `scale(${geo.scale})` : undefined }}>
        <svg width={geo.width} height={geo.height} className="absolute inset-0 overflow-visible" aria-hidden focusable="false">
          <defs>
            {(['good', 'watch', 'act'] as const).map((tone) => (
              <marker key={tone} id={`${marker}-${tone}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 Z" fill={STATUS_STYLE[tone].stroke} />
              </marker>
            ))}
          </defs>
          {flows.map((flow) => (
            <Edge key={`${flow.from}-${flow.to}`} flow={flow} from={rectOf(flow.from)} to={rectOf(flow.to)} marker={`${marker}-${flow.tone}`} />
          ))}
        </svg>
        {areas.map((area) => (
          <Node key={area.area} area={area} rect={rectOf(area.area)} compact={geo.compact} picked={picked === area.area} onPick={() => onPick(area.area)} />
        ))}
      </div>
    </div>
  )
}

function Edge({ flow, from, to, marker }: { flow: AgentFlow; from: Rect; to: Rect; marker: string }) {
  const { fmt } = useI18n()
  const { x1, y1, x2, y2 } = connect(from, to)
  const stroke = STATUS_STYLE[flow.tone].stroke
  const count = fmt.number(flow.count)
  const badge = 14 + count.length * 7
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeOpacity={0.22} strokeWidth={2} />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={stroke} strokeWidth={2} markerEnd={`url(#${marker})`} className="agent-flow" style={{ animationDuration: `${FLOW_SECONDS[flow.tone]}s` }} />
      <g transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})`}>
        <title>{flow.label}</title>
        <rect x={-badge / 2} y={-9} width={badge} height={18} rx={9} fill="#ffffff" stroke={stroke} strokeWidth={1.5} />
        <text textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={700} fill="#18181b">
          {count}
        </text>
      </g>
    </g>
  )
}

function Node({ area, rect, compact, picked, onPick }: { area: AgentAreaReview; rect: Rect; compact: boolean; picked: boolean; onPick: () => void }) {
  const { tk } = useI18n()
  const Icon = AREA_ICON[area.area]
  const style = STATUS_STYLE[area.status]
  const first = area.facts[0]
  return (
    <>
      {area.status === 'act' && (
        <span aria-hidden className="pointer-events-none absolute animate-pulse rounded-[17px] border-2 border-danger/45" style={{ left: rect.x - 4, top: rect.y - 4, width: rect.w + 8, height: rect.h + 8 }} />
      )}
      <button
        type="button"
        aria-pressed={picked}
        onClick={onPick}
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
        className={clsx(
          'absolute flex flex-col justify-between overflow-hidden rounded-[14px] border border-l-4 border-line bg-surface py-2 text-left shadow-sm transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-md',
          compact ? 'px-2' : 'px-2.5',
          style.edge,
          picked && 'ring-2 ring-brand ring-offset-1',
          area.status === 'off' && 'opacity-70',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={clsx('grid size-6 shrink-0 place-items-center rounded-full', style.tile)}>
            <Icon aria-hidden className="size-3.5" />
          </span>
          <span className={clsx('font-semibold', compact ? 'line-clamp-2 text-xs leading-tight' : 'truncate text-[12.5px]')}>{tk(`agent.area.${area.area}`)}</span>
        </span>
        {!compact && first && <span className="truncate text-[11px] text-ink-3">{first.label}</span>}
        <span className="flex min-w-0 items-center justify-between gap-1.5">
          <span className="tabular min-w-0 truncate text-[13px] font-bold">{first?.value ?? '—'}</span>
          {compact ? <StatusIcon status={area.status} /> : <StatusWord status={area.status} />}
        </span>
      </button>
    </>
  )
}

/** The chosen box's review, kept in view at the foot of the panel. */
function Details({ area, roomy, onClose, onAsk, onFollow }: { area: AgentAreaReview; roomy: boolean; onClose: () => void; onAsk: () => void; onFollow: () => void }) {
  const { t, tk } = useI18n()
  const Icon = AREA_ICON[area.area]
  return (
    <section aria-label={tk(`agent.area.${area.area}`)} className="agent-pop sticky bottom-0 z-10 mt-3 grid gap-2 rounded-2xl border border-line bg-surface p-3 shadow-[0_-8px_24px_rgba(24,24,27,0.10)]">
      <div className="flex items-center gap-2">
        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full', STATUS_STYLE[area.status].tile)}>
          <Icon aria-hidden className="size-4" />
        </span>
        <p className={clsx('min-w-0 flex-1 text-sm font-semibold', !roomy && 'truncate')}>
          {tk(`agent.area.${area.area}`)}
          {roomy && <span className="ml-2 text-[13px] font-normal text-ink-2">{area.headline}</span>}
        </p>
        <StatusWord status={area.status} />
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="grid size-7 place-items-center rounded-full text-ink-3 hover:bg-inset hover:text-ink">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {!roomy && <p className="text-[13px] text-ink-2">{area.headline}</p>}
      {area.facts.length > 0 && <Facts items={area.facts} columns={roomy ? 4 : 2} />}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={onAsk}>
          <MessageCircle aria-hidden className="size-3.5" />
          {t('agent.askMore')}
        </Button>
        <Link to={area.to} onClick={onFollow} className={buttonClass('outline', 'sm')}>
          {t('common.open')}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </Link>
      </div>
    </section>
  )
}
