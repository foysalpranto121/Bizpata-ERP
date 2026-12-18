import type { I18n } from '@/i18n/context'
import { ApiError } from './client'

/**
 * Turns any thrown error into a sentence for the officer, in their language.
 *
 * Every API error code that has an `error.<CODE>` entry in messages.ts is shown in the
 * officer's language (rule codes such as OVER_REAL_STOCK or PRICE_ORDER included). Any other
 * code shows the server's own explanation.
 */
export function errorMessage(error: unknown, i18n: Pick<I18n, 't' | 'tk' | 'has'>): string {
  if (error instanceof ApiError) {
    const key = `error.${error.code}`
    if (i18n.has(key)) return i18n.tk(key)
    if (error.message) return error.message
  }
  return i18n.t('error.generic')
}

/** Field-level problems a 422 answer may carry: details.fields = { phone: "…" }. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {}
  const details = error.details as { fields?: Record<string, string> } | null | undefined
  return details?.fields ?? {}
}
