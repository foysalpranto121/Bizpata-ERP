/** Queries the settings screens share; the bulk print screen reads the same settings key. */
import { useQuery } from '@tanstack/react-query'
import { platformApi } from '@/api/endpoints'
import { toAsciiDigits } from '@/i18n/format'

export const SETTINGS_KEY = ['settings'] as const

export function useSettings() {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: platformApi.settings, staleTime: 300_000 })
}

/** Whole numbers typed in English or Bangla digits, inside a range; null when not. */
export function wholeIn(text: string, min: number, max: number): number | null {
  const cleaned = toAsciiDigits(text).trim().replace(/,/g, '')
  if (!/^\d+$/.test(cleaned)) return null
  const n = Number(cleaned)
  return n >= min && n <= max ? n : null
}

/** A web address for a customer to open: http(s) and no spaces. */
export function isLink(text: string): boolean {
  return /^https?:\/\/[^\s/]+\S*$/.test(text.trim())
}
