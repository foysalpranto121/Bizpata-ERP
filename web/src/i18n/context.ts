import { createContext, useContext } from 'react'
import type { IsoDate, Lang, Poisha } from './format'
import type { MessageKey } from './messages'

export type MessageVars = Record<string, string | number>

export interface I18n {
  lang: Lang
  setLang: (lang: Lang) => void
  /** Looks up a screen word; numbers in `vars` are formatted for the current language. */
  t: (key: MessageKey, vars?: MessageVars) => string
  /**
   * Looks up a key built at run time, such as `status.${parcel.stage}`. A missing key shows
   * the key itself, so a gap is visible instead of silently blank.
   */
  tk: (key: string, vars?: MessageVars) => string
  /** True when the translation file has this key. */
  has: (key: string) => boolean
  fmt: {
    number: (value: number | bigint, options?: Intl.NumberFormatOptions) => string
    percent: (value: number, fractionDigits?: number) => string
    money: (value: Poisha) => string
    moneyCompact: (value: Poisha) => string
    kg: (value: number | string) => string
    /** Pack size in grams: "10 g", "1 kg". */
    packSize: (grams: number) => string
    date: (day: IsoDate) => string
    dateTime: (moment: Date | string) => string
    time: (moment: Date | string) => string
    monthShort: (month: string) => string
    /** Digits only, in the current language (codes, counts inside text). */
    digits: (text: string | number) => string
  }
}

export const I18nContext = createContext<I18n | null>(null)

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>')
  return value
}
