/**
 * Number, money, weight and date formatting for both languages.
 *
 * - Money arrives from the API as whole poisha (1/100 taka) and is never divided as a
 *   floating-point number (SRS 2.4, NFR-INT-04). Grouping is South Asian: 4,82,500.
 * - Every date is shown in Asia/Dhaka time, whatever the computer's own clock says.
 * - Bangla shows Bangla digits (FR-ACC-10).
 */

export type Lang = 'en' | 'bn'
export const LANGS: readonly Lang[] = ['en', 'bn']
export const DHAKA_TZ = 'Asia/Dhaka'

const localeOf = (lang: Lang) => (lang === 'bn' ? 'bn-BD' : 'en-IN')

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

/** Swaps 0-9 for Bangla digits when the language is Bangla. */
export function localDigits(text: string, lang: Lang): string {
  return lang === 'bn' ? text.replace(/[0-9]/g, (d) => BANGLA_DIGITS[Number(d)]) : text
}

export function formatNumber(value: number | bigint, lang: Lang, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(localeOf(lang), options).format(value)
}

/** 14.2 -> "14.2%" (the API sends percentages as plain numbers). */
export function formatPercent(value: number, lang: Lang, fractionDigits = 1): string {
  return formatNumber(value / 100, lang, { style: 'percent', maximumFractionDigits: fractionDigits })
}

// ---------------------------------------------------------------- money

/** Whole poisha as the API sends it: a JSON number (safe integer) or a digit string. */
export type Poisha = number | string | bigint

export function toPoisha(value: Poisha): bigint {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new RangeError(`Money must be whole poisha, got ${value}`)
    return BigInt(value)
  }
  if (!/^-?\d+$/.test(value)) throw new RangeError(`Money must be whole poisha, got "${value}"`)
  return BigInt(value)
}

const currencyPrefix = (lang: Lang) => (lang === 'bn' ? '৳' : 'BDT ')

/**
 * 48250000 poisha -> "BDT 4,82,500" (en) or "৳৪,৮২,৫০০" (bn).
 * Poisha show only when they are not zero.
 */
export function formatMoney(value: Poisha, lang: Lang): string {
  const poisha = toPoisha(value)
  const negative = poisha < 0n
  const abs = negative ? -poisha : poisha
  const taka = abs / 100n
  const rest = abs % 100n

  let text = formatNumber(taka, lang)
  if (rest !== 0n) text += '.' + localDigits(rest.toString().padStart(2, '0'), lang)
  return `${negative ? '−' : ''}${currencyPrefix(lang)}${text}`
}

/**
 * Short money for tight spaces, in lakh and crore: "BDT 4.82L", "৳১.২৫ কোটি".
 * Cuts (never rounds up) to two decimals, using whole-number arithmetic only.
 */
export function formatMoneyCompact(value: Poisha, lang: Lang): string {
  const poisha = toPoisha(value)
  const negative = poisha < 0n
  const taka = (negative ? -poisha : poisha) / 100n

  const units: Array<{ size: bigint; en: string; bn: string }> = [
    { size: 10_000_000n, en: 'Cr', bn: ' কোটি' },
    { size: 100_000n, en: 'L', bn: ' লাখ' },
  ]
  const unit = units.find((u) => taka >= u.size)
  if (!unit) return formatMoney(value, lang)

  const hundredths = (taka * 100n) / unit.size
  const whole = hundredths / 100n
  const fraction = (hundredths % 100n).toString().padStart(2, '0').replace(/0+$/, '')
  const number = localDigits(fraction ? `${whole}.${fraction}` : `${whole}`, lang)
  return `${negative ? '−' : ''}${currencyPrefix(lang)}${number}${unit[lang]}`
}

/** For chart scales only: poisha to taka as a plain number. Never use it to add up money. */
export function poishaToChartTaka(value: Poisha): number {
  return Number(toPoisha(value) / 100n)
}

// ---------------------------------------------------------------- weight

/** Weights arrive in kg with up to 3 decimals: "4820.000" -> "4,820 kg". */
export function formatKg(value: number | string, lang: Lang): string {
  const n = formatNumber(Number(value), lang, { maximumFractionDigits: 3 })
  return lang === 'bn' ? `${n} কেজি` : `${n} kg`
}

// ---------------------------------------------------------------- dates (Asia/Dhaka)

/** A calendar day as the API uses it: "2026-12-18". */
export type IsoDate = string

/** Today's date in Dhaka, whatever the computer's time zone. */
export function todayInDhaka(): IsoDate {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Noon UTC is the same calendar day in Dhaka (UTC+6), so a bare date never shifts. */
const fromIsoDate = (day: IsoDate) => new Date(`${day}T12:00:00Z`)

/** A missing or broken date from the API shows as it came (or "—") instead of breaking the screen. */
function formatSafely(format: Intl.DateTimeFormat, moment: Date, raw: unknown): string {
  return Number.isNaN(moment.getTime()) ? String(raw ?? '').trim() || '—' : format.format(moment)
}

export function formatDate(day: IsoDate, lang: Lang): string {
  return formatSafely(
    new Intl.DateTimeFormat(localeOf(lang), {
      timeZone: DHAKA_TZ,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    fromIsoDate(day),
    day,
  )
}

/** A yearly month-day such as a sowing window's "10-15" -> "15 Oct" / "১৫ অক্টো". */
export function formatMonthDay(monthDay: string, lang: Lang): string {
  // 2000 is a leap year, so "02-29" is a real day too.
  return new Intl.DateTimeFormat(localeOf(lang), { timeZone: DHAKA_TZ, day: 'numeric', month: 'short' }).format(fromIsoDate(`2000-${monthDay}`))
}

/** "2026-03" -> "Mar" / "মার্চ". */
export function formatMonthShort(month: string, lang: Lang): string {
  return new Intl.DateTimeFormat(localeOf(lang), { timeZone: DHAKA_TZ, month: 'short' }).format(
    fromIsoDate(`${month}-15`),
  )
}

/** "2026-03" -> "March 2026" / "মার্চ ২০২৬". */
export function formatMonthLong(month: string, lang: Lang): string {
  return new Intl.DateTimeFormat(localeOf(lang), { timeZone: DHAKA_TZ, month: 'long', year: 'numeric' }).format(fromIsoDate(`${month}-15`))
}

/** A day's short weekday name: "Sat" / "শনি". */
export function formatWeekday(day: IsoDate, lang: Lang): string {
  return formatSafely(new Intl.DateTimeFormat(localeOf(lang), { timeZone: DHAKA_TZ, weekday: 'short' }), fromIsoDate(day), day)
}

/** A moment (Date or ISO timestamp from the API) in Dhaka time: "18 Dec 2026, 3:05 pm". */
export function formatDateTime(moment: Date | string, lang: Lang): string {
  return formatSafely(
    new Intl.DateTimeFormat(localeOf(lang), {
      timeZone: DHAKA_TZ,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
    typeof moment === 'string' ? new Date(moment) : moment,
    moment,
  )
}

/** Clock time only, in Dhaka: "3:05 pm". */
export function formatTime(moment: Date | string, lang: Lang): string {
  return formatSafely(new Intl.DateTimeFormat(localeOf(lang), { timeZone: DHAKA_TZ, hour: 'numeric', minute: '2-digit' }), typeof moment === 'string' ? new Date(moment) : moment, moment)
}

/** Whole days from one calendar day to another (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** The calendar day `days` after (or before, when negative) the given day. */
export function addDays(day: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** The Dhaka calendar day of a moment. */
export function dhakaDay(moment: Date | string): IsoDate {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    typeof moment === 'string' ? new Date(moment) : moment,
  )
}

// ---------------------------------------------------------------- typed input
// Officers may type Bangla digits in any number box; money and weights never pass
// through floating point.

const BANGLA_ZERO = '০'.charCodeAt(0)

/** "১২৫০" -> "1250". */
export function toAsciiDigits(text: string): string {
  return text.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO))
}

/**
 * Taka typed by an officer -> whole poisha as a digit string, or null when it is not an
 * amount: "1,250.5" -> "125050". At most two decimals; string arithmetic only.
 */
export function parseTakaInput(text: string): string | null {
  const cleaned = toAsciiDigits(text).trim().replace(/^(৳|BDT)\s*/i, '').replace(/[,\s]/g, '')
  const match = /^(-?)(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned)
  if (!match) return null
  const [, sign, whole, fraction = ''] = match
  const poisha = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  return poisha === 0n ? '0' : `${sign}${poisha}`
}

/** Whole poisha -> what an input box shows: 125050 -> "1250.50", 125000 -> "1250". */
export function poishaToInput(value: Poisha): string {
  const poisha = toPoisha(value)
  const negative = poisha < 0n
  const abs = negative ? -poisha : poisha
  const rest = abs % 100n
  const text = rest === 0n ? `${abs / 100n}` : `${abs / 100n}.${rest.toString().padStart(2, '0')}`
  return negative ? `-${text}` : text
}

/** Adds money exactly; the answer is whole poisha as a digit string. */
export function addPoisha(...values: Poisha[]): string {
  return values.reduce<bigint>((sum, v) => sum + toPoisha(v), 0n).toString()
}

/** Price × count, exactly. The count must be a whole number (packets, bags). */
export function mulPoisha(value: Poisha, count: number | bigint): string {
  if (typeof count === 'number' && !Number.isSafeInteger(count)) throw new RangeError(`Count must be whole, got ${count}`)
  return (toPoisha(value) * BigInt(count)).toString()
}

/** Compares two amounts: -1, 0 or 1. */
export function comparePoisha(a: Poisha, b: Poisha): number {
  const x = toPoisha(a)
  const y = toPoisha(b)
  return x < y ? -1 : x > y ? 1 : 0
}

/** "12.5" -> "12.500" (kg, at most 3 decimals), or null when it is not a weight. */
export function parseKgInput(text: string): string | null {
  const cleaned = toAsciiDigits(text).trim().replace(/\s*(kg|কেজি)$/i, '').replace(/[,\s]/g, '')
  const match = /^(\d+)(?:\.(\d{0,3}))?$/.exec(cleaned)
  if (!match) return null
  const [, whole, fraction = ''] = match
  return `${BigInt(whole)}.${fraction.padEnd(3, '0')}`
}

/** Weights are whole milligrams in code (NFR-INT-04): "12.500" -> 12500000n. */
export function kgToMg(kg: string | number): bigint {
  const text = typeof kg === 'number' ? kg.toFixed(3) : kg
  const match = /^(-?)(\d+)(?:\.(\d{0,6}))?$/.exec(text.trim())
  if (!match) throw new RangeError(`Not a weight: "${kg}"`)
  const [, sign, whole, fraction = ''] = match
  const mg = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0'))
  return sign ? -mg : mg
}

/** 12500000n -> "12.500" (kg with 3 decimals; anything below a gram is cut). */
export function mgToKg(mg: bigint): string {
  const negative = mg < 0n
  const abs = negative ? -mg : mg
  const grams = abs / 1000n
  return `${negative ? '-' : ''}${grams / 1000n}.${(grams % 1000n).toString().padStart(3, '0')}`
}

/** Pack sizes are grams: 10 -> "10 g", 1000 -> "1 kg" (Bangla: "১০ গ্রাম"). */
export function formatPackSize(grams: number, lang: Lang): string {
  if (grams >= 1000 && grams % 1000 === 0) return lang === 'bn' ? `${formatNumber(grams / 1000, lang)} কেজি` : `${grams / 1000} kg`
  return lang === 'bn' ? `${formatNumber(grams, lang)} গ্রাম` : `${formatNumber(grams, lang)} g`
}
