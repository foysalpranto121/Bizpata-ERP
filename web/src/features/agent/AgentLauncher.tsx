import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent } from 'react'
import { agentApi } from '@/api/endpoints'
import { useAuth, useSession } from '@/auth/context'
import { PERM } from '@/auth/permissions'
import { Button } from '@/components/Button'
import { useI18n } from '@/i18n/context'
import { AgentOrb } from './AgentOrb'
import { partOfDay, type AgentTab } from './areas'

const loadPanel = () => import('./AgentPanel')
const AgentPanel = lazy(() => loadPanel().then((m) => ({ default: m.AgentPanel })))

const PLACE_KEY = 'bizpata.agent.place'
const WIDE_KEY = 'bizpata.agent.wide'
const NUDGED_KEY = 'bizpata.agent.nudged'
const SIZE = 60
const MARGIN = 16
/** Above the sticky save bars at the foot of long forms. */
const DEFAULT_BOTTOM = 96

interface Place {
  side: 'left' | 'right'
  bottom: number
}

function readPlace(): Place {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE_KEY) ?? '') as Partial<Place>
    if ((saved.side === 'left' || saved.side === 'right') && typeof saved.bottom === 'number') return { side: saved.side, bottom: saved.bottom }
  } catch {
    // Not moved yet.
  }
  return { side: 'right', bottom: DEFAULT_BOTTOM }
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))

/**
 * The MD's floating AI agent (FR-INS-05, 09): a seed that floats over every screen, shows how
 * many things need the MD, and opens the review, the flow diagram and the chat. Only people
 * with the "use the AI agent" permission see it.
 */
export function AgentLauncher() {
  const { can } = useAuth()
  return can(PERM.useAgent) ? <Launcher /> : null
}

function Launcher() {
  const { t, lang, fmt } = useI18n()
  const { staff } = useSession()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<AgentTab>('review')
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE_KEY) === '1')
  const [place, setPlace] = useState(readPlace)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const [nudge, setNudge] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const gesture = useRef<{ pointer: number; dx: number; dy: number; x0: number; y0: number; moved: boolean } | null>(null)

  // Worked out from the records alone, so it still answers when the AI computer is off.
  const review = useQuery({ queryKey: ['agent', 'review', lang], queryFn: agentApi.review, staleTime: 60_000, refetchInterval: 5 * 60_000 })
  const urgent = review.data?.todo.filter((x) => x.tone === 'act').length ?? 0

  // Once a browser session, say what needs attention.
  useEffect(() => {
    if (!urgent || open || sessionStorage.getItem(NUDGED_KEY)) return
    const timer = window.setTimeout(() => {
      sessionStorage.setItem(NUDGED_KEY, '1')
      setNudge(true)
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [urgent, open])
  useEffect(() => {
    if (!nudge) return
    const timer = window.setTimeout(() => setNudge(false), 15_000)
    return () => window.clearTimeout(timer)
  }, [nudge])

  const show = (next: AgentTab = tab) => {
    setTab(next)
    setNudge(false)
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => button.current?.focus())
  }
  const changeWide = (next: boolean) => {
    localStorage.setItem(WIDE_KEY, next ? '1' : '0')
    setWide(next)
  }

  // Drag to move; let go and it settles on the nearer side. A short press is a click.
  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    gesture.current = { pointer: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top, x0: e.clientX, y0: e.clientY, moved: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId) return
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 6) return
      g.moved = true
      e.currentTarget.setPointerCapture(e.pointerId)
      setNudge(false)
    }
    setDrag({ x: clamp(e.clientX - g.dx, MARGIN, window.innerWidth - SIZE - MARGIN), y: clamp(e.clientY - g.dy, MARGIN, window.innerHeight - SIZE - MARGIN) })
  }
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId) return
    if (g.moved && drag) {
      const next: Place = { side: drag.x + SIZE / 2 < window.innerWidth / 2 ? 'left' : 'right', bottom: Math.round(window.innerHeight - drag.y - SIZE) }
      localStorage.setItem(PLACE_KEY, JSON.stringify(next))
      setPlace(next)
    }
    setDrag(null)
    // The click that follows a drag is not a click.
    gesture.current = g.moved ? { ...g, pointer: -1 } : null
  }
  const onClick = () => {
    if (gesture.current?.moved) {
      gesture.current = null
      return
    }
    show()
  }

  const style = drag ? { left: drag.x, top: drag.y } : { [place.side]: MARGIN, bottom: `min(${place.bottom}px, calc(100dvh - ${SIZE + MARGIN}px))` }
  const greeting = { morning: t('agent.hello.morning'), afternoon: t('agent.hello.afternoon'), evening: t('agent.hello.evening') }[partOfDay()]

  return (
    <>
      <div className={clsx('fixed z-30 print:hidden', open && 'hidden')} style={style}>
        {nudge && review.data && (
          <div role="status" className={clsx('agent-pop absolute bottom-full mb-3 w-[min(300px,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-3 shadow-xl', place.side === 'right' ? 'right-0' : 'left-0')}>
            <p className="text-xs text-ink-3">
              {greeting}, {staff.name.split(' ')[0]}
            </p>
            <p className="mt-0.5 text-[13px] font-semibold">{review.data.headline}</p>
            <div className="mt-2.5 flex gap-1.5">
              <Button size="sm" onClick={() => show('review')}>
                {t('agent.nudge.show')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNudge(false)}>
                {t('agent.nudge.later')}
              </Button>
            </div>
          </div>
        )}
        <button
          ref={button}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={urgent ? t('agent.openUrgent', { count: urgent }) : t('agent.open')}
          title={t('agent.launcherHint')}
          onClick={onClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            gesture.current = null
            setDrag(null)
          }}
          onPointerEnter={() => void loadPanel()}
          onFocus={() => void loadPanel()}
          className={clsx(
            'relative grid touch-none place-items-center rounded-full border border-line bg-surface shadow-[0_10px_28px_rgba(20,83,45,0.28)] transition-transform select-none hover:scale-105 active:scale-95',
            drag ? 'cursor-grabbing' : 'cursor-pointer',
          )}
          style={{ width: SIZE, height: SIZE }}
        >
          <AgentOrb size={50} alert={urgent > 0} />
          {urgent > 0 && (
            <span aria-hidden className="tabular absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ring-2 ring-surface">
              {fmt.number(urgent)}
            </span>
          )}
        </button>
      </div>

      {open && (
        <Suspense fallback={<Opening side={place.side} />}>
          <AgentPanel review={review} tab={tab} onTab={setTab} wide={wide} onWide={changeWide} side={place.side} onClose={close} />
        </Suspense>
      )}
    </>
  )
}

/** Stands where the panel will open while its code loads. */
function Opening({ side }: { side: 'left' | 'right' }) {
  const { t } = useI18n()
  return (
    <div role="status" className={clsx('agent-pop fixed bottom-4 z-30 flex items-center gap-3 rounded-[20px] border border-line bg-surface px-4 py-3 shadow-xl', side === 'right' ? 'right-4' : 'left-4')}>
      <AgentOrb size={36} mood="thinking" />
      <span className="text-[13px] text-ink-2">{t('agent.loading')}</span>
    </div>
  )
}
