import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { I18nContext, type I18n, type MessageVars } from './context'
import {
  formatDate,
  formatDateTime,
  formatPackSize,
  formatTime,
  localDigits,
  formatKg,
  formatMoney,
  formatMoneyCompact,
  formatMonthShort,
  formatNumber,
  formatPercent,
  LANGS,
  toAsciiDigits,
  type Lang,
} from './format'
import { messages, type MessageKey } from './messages'

const STORAGE_KEY = 'bizpata.lang'

/**
 * <html lang> drives screen readers, the font stack and the API's Accept-Language header.
 * It is set at the moment the language changes, not in an effect: screens refetch in the
 * same render, and their requests must already carry the new language.
 */
function applyLang(lang: Lang) {
  document.documentElement.lang = lang
}

function readSavedLang(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY)
  const lang = LANGS.includes(saved as Lang) ? (saved as Lang) : 'en'
  applyLang(lang)
  return lang
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readSavedLang)

  const queryClient = useQueryClient()
  const setLang = useCallback(
    (next: Lang) => {
      localStorage.setItem(STORAGE_KEY, next)
      applyLang(next)
      setLangState(next)
      // Crop, district and other names come from the server in the officer's language
      // (Accept-Language), so answers already on screen are fetched again.
      void queryClient.invalidateQueries()
    },
    [queryClient],
  )

  const value = useMemo<I18n>(() => {
    const plural = new Intl.PluralRules(lang === 'bn' ? 'bn-BD' : 'en')
    const fill = (text: string, vars?: MessageVars) => {
      if (!vars) return text
      // "one|other" forms (English) are picked by the {n} or {count} value.
      if (text.includes('|')) {
        const raw = vars.n ?? vars.count
        const count = typeof raw === 'number' ? raw : Number(toAsciiDigits(String(raw ?? '')).replace(/[^\d.-]/g, ''))
        const [one, other = one] = text.split('|')
        text = plural.select(count) === 'one' ? one : other
      }
      for (const [name, raw] of Object.entries(vars)) {
        const shown = typeof raw === 'number' ? formatNumber(raw, lang) : raw
        text = text.replaceAll(`{${name}}`, shown)
      }
      return text
    }
    const table = messages as Record<string, { en: string; bn: string }>
    const t = (key: MessageKey, vars?: MessageVars) => fill(messages[key][lang], vars)
    const tk = (key: string, vars?: MessageVars) => fill(table[key]?.[lang] ?? key, vars)
    const has = (key: string) => key in table

    return {
      lang,
      setLang,
      t,
      tk,
      has,
      fmt: {
        number: (v, o) => formatNumber(v, lang, o),
        percent: (v, d) => formatPercent(v, lang, d),
        money: (v) => formatMoney(v, lang),
        moneyCompact: (v) => formatMoneyCompact(v, lang),
        kg: (v) => formatKg(v, lang),
        packSize: (g) => formatPackSize(g, lang),
        date: (d) => formatDate(d, lang),
        dateTime: (m) => formatDateTime(m, lang),
        time: (m) => formatTime(m, lang),
        monthShort: (m) => formatMonthShort(m, lang),
        digits: (text) => localDigits(String(text), lang),
      },
    }
  }, [lang, setLang])

  return <I18nContext value={value}>{children}</I18nContext>
}
