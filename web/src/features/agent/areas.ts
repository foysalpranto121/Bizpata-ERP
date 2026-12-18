import { Banknote, CircleCheck, Eye, FlaskConical, Headset, Package, PackageOpen, PowerOff, ShieldCheck, Ship, ShoppingCart, Sprout, TriangleAlert, Truck, Users, type LucideIcon } from 'lucide-react'
import type { AgentArea, AgentAreaReview } from '@/api/types'

export type AgentStatus = AgentAreaReview['status']

export type AgentTab = 'review' | 'diagram' | 'chat'

/** What the agent's face is doing. */
export type OrbMood = 'idle' | 'thinking' | 'listening' | 'speaking'

/** Morning, afternoon or evening in Dhaka, for the greeting. */
export function partOfDay(now = new Date()): 'morning' | 'afternoon' | 'evening' {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Dhaka' }).format(now))
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

/** On a phone the panel fills the screen, so following a link closes it. */
export const isPhone = () => window.matchMedia('(max-width: 639px)').matches

export const AREA_ICON: Record<AgentArea, LucideIcon> = {
  purchase: Ship,
  quality: FlaskConical,
  stock: Package,
  packing: PackageOpen,
  shown: Eye,
  sales: ShoppingCart,
  dispatch: Truck,
  money: Banknote,
  crm: Headset,
  sowing: Sprout,
  team: Users,
  system: ShieldCheck,
}

/**
 * Colours by status. The status word always shows beside them, so meaning never rests on
 * colour alone. Strokes are SVG hex values; amber is darkened so a thin line stays visible.
 */
export const STATUS_STYLE: Record<AgentStatus, { badge: string; text: string; edge: string; tile: string; stroke: string }> = {
  good: { badge: 'border-primary/25 bg-brand-soft text-primary', text: 'text-primary', edge: 'border-l-primary', tile: 'bg-brand-soft text-primary', stroke: '#3d7a4c' },
  watch: { badge: 'border-amber/40 bg-warm text-[#8a5a00]', text: 'text-[#8a5a00]', edge: 'border-l-amber', tile: 'bg-warm-strong text-[#8a5a00]', stroke: '#c28417' },
  act: { badge: 'border-danger/25 bg-danger/5 text-danger', text: 'text-danger', edge: 'border-l-danger', tile: 'bg-danger/10 text-danger', stroke: '#dc2626' },
  off: { badge: 'border-line bg-inset text-ink-2', text: 'text-ink-3', edge: 'border-l-ink-3', tile: 'bg-inset text-ink-3', stroke: '#a1a1aa' },
}

/** A shape per status, so it reads without colour too. */
export const STATUS_ICON: Record<AgentStatus, LucideIcon> = { good: CircleCheck, watch: Eye, act: TriangleAlert, off: PowerOff }

/** Faster dashes on the arrows that need attention. */
export const FLOW_SECONDS: Record<AgentStatus, number> = { act: 0.7, watch: 1.1, good: 1.8, off: 0 }

export interface Cell {
  col: number
  row: number
}

/**
 * The wide diagram: seed comes in at the top left, is tested, stored and packed, turns
 * down into shown stock and runs right to left through sales and dispatch into money.
 * Sowing windows and calls feed sales from below; the team and the system stand apart.
 */
export const WIDE: Record<AgentArea, Cell> = {
  purchase: { col: 0, row: 0 },
  quality: { col: 1, row: 0 },
  stock: { col: 2, row: 0 },
  packing: { col: 3, row: 0 },
  money: { col: 0, row: 1 },
  dispatch: { col: 1, row: 1 },
  sales: { col: 2, row: 1 },
  shown: { col: 3, row: 1 },
  team: { col: 0, row: 2 },
  system: { col: 1, row: 2 },
  crm: { col: 2, row: 2 },
  sowing: { col: 3, row: 2 },
}

/** The narrow diagram for the small panel and phones: one column top to bottom, feeders beside it. */
export const TALL: Record<AgentArea, Cell> = {
  purchase: { col: 0, row: 0 },
  quality: { col: 0, row: 1 },
  stock: { col: 0, row: 2 },
  packing: { col: 0, row: 3 },
  shown: { col: 0, row: 4 },
  sales: { col: 0, row: 5 },
  dispatch: { col: 0, row: 6 },
  money: { col: 0, row: 7 },
  team: { col: 0, row: 8 },
  sowing: { col: 1, row: 4 },
  crm: { col: 1, row: 5 },
  system: { col: 1, row: 8 },
}

/** The parts in the order seed moves through them. */
export const ORDER: AgentArea[] = ['purchase', 'quality', 'stock', 'packing', 'shown', 'sales', 'dispatch', 'money', 'crm', 'sowing', 'team', 'system']
