import clsx from 'clsx'
import { useId } from 'react'
import type { OrbMood } from './areas'

interface AgentOrbProps {
  mood?: OrbMood
  size?: number
  /** Microphone loudness from 0 to 1 while listening. */
  level?: number
  /** Something needs the MD: a ring pings around the seed. */
  alert?: boolean
  className?: string
}

/**
 * The agent's face: a seed with a sprouting leaf, since Bizpata sells seed. It breathes and
 * blinks when idle, spins a ring and wags its leaf while thinking, glows with the voice
 * while listening and moves its mouth while speaking. Decorative: whatever holds it says
 * what it does in words.
 */
export function AgentOrb({ mood = 'idle', size = 56, level = 0, alert = false, className }: AgentOrbProps) {
  const id = useId()
  const body = `${id}-body`
  const leaf = `${id}-leaf`
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden focusable="false" className={clsx('shrink-0 overflow-visible', className)}>
      <defs>
        <radialGradient id={body} cx="36%" cy="30%" r="78%">
          <stop offset="0%" stopColor="#9bd04f" />
          <stop offset="50%" stopColor="#4c9a2a" />
          <stop offset="100%" stopColor="#14532d" />
        </radialGradient>
        <linearGradient id={leaf} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#4c9a2a" />
          <stop offset="100%" stopColor="#9bd04f" />
        </linearGradient>
      </defs>

      {alert && mood === 'idle' && <circle cx="32" cy="37" r="22" fill="none" stroke="#dc2626" strokeWidth="2" className="agent-ping" />}
      {mood === 'listening' && (
        <circle
          cx="32"
          cy="37"
          r="23"
          fill="#6ca61d"
          opacity={0.28}
          style={{ transform: `scale(${1 + level * 0.5})`, transformBox: 'fill-box', transformOrigin: 'center', transition: 'transform 90ms linear' }}
        />
      )}
      {mood === 'thinking' && <circle cx="32" cy="37" r="26.5" fill="none" stroke="#6ca61d" strokeWidth="2.5" strokeDasharray="9 7" strokeLinecap="round" className="agent-spin" />}

      <g className={mood === 'idle' ? 'agent-breathe' : undefined}>
        <path d="M32 17 V12.5" stroke="#14532d" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M32 13 C30.5 7 35 2 44.5 1.5 C45 9 39.5 13.5 32 13 Z" fill={`url(#${leaf})`} className={clsx('agent-sway', mood === 'thinking' && 'agent-sway-fast')} />
        <circle cx="32" cy="37" r="21" fill={`url(#${body})`} />
        <ellipse cx="24.5" cy="27.5" rx="7" ry="4" fill="#fff" opacity="0.24" transform="rotate(-28 24.5 27.5)" />
        <g transform={mood === 'thinking' ? 'translate(2 -2.5)' : mood === 'listening' ? 'translate(0 -1)' : undefined}>
          <g className="agent-blink">
            <rect x="23" y="31.5" width="4.6" height="7.4" rx="2.3" fill="#fff" />
            <rect x="36.4" y="31.5" width="4.6" height="7.4" rx="2.3" fill="#fff" />
          </g>
        </g>
        {mood === 'speaking' ? (
          <ellipse cx="32" cy="45" rx="4.2" ry="2.8" fill="#fff" className="agent-talk" />
        ) : mood === 'listening' ? (
          <circle cx="32" cy="45" r="2.2" fill="#fff" />
        ) : (
          <path d="M27.5 43.5 Q32 47 36.5 43.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        )}
      </g>
    </svg>
  )
}
