import type { ChannelKey } from '@/api/types'

/**
 * Chart colours (same values as the theme in styles/index.css; SVG needs plain hex).
 * The four series colours passed the colour-blind and contrast checks together.
 * Amber is low-contrast on white, so every chart using it also shows its numbers as text.
 */
export const CHART = {
  orders: '#e5a93c',
  profit: '#6d5bd0',
  grid: '#e4e4e7',
  axis: '#71717a',
  cursor: '#18181b',
  surface: '#ffffff',
} as const

/** Each channel keeps its colour whatever else is shown (colour follows the entity). */
export const CHANNEL_COLOR: Record<ChannelKey, string> = {
  dealers: '#166534',
  web: '#e5a93c',
  field: '#6d5bd0',
  callCentre: '#0891b2',
}
