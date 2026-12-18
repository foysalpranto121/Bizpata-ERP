import { describe, expect, it } from 'vitest'
import {
  addDays,
  addPoisha,
  daysBetween,
  formatDate,
  formatDateTime,
  formatPackSize,
  kgToMg,
  mgToKg,
  mulPoisha,
  parseKgInput,
  parseTakaInput,
  poishaToInput,
  toAsciiDigits,
  formatKg,
  formatMoney,
  formatMoneyCompact,
  formatNumber,
  formatPercent,
  localDigits,
  toPoisha,
} from './format'

describe('money is whole poisha (SRS 2.4, NFR-INT-04)', () => {
  it('accepts a safe integer, a digit string or a bigint', () => {
    expect(toPoisha(48250000)).toBe(48250000n)
    expect(toPoisha('48250000')).toBe(48250000n)
    expect(toPoisha(48250000n)).toBe(48250000n)
  })

  it('refuses fractions and non-numbers instead of guessing', () => {
    expect(() => toPoisha(12.5)).toThrow(RangeError)
    expect(() => toPoisha('12.50')).toThrow(RangeError)
    expect(() => toPoisha('BDT 10')).toThrow(RangeError)
    expect(() => toPoisha(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError)
  })

  it('keeps amounts beyond float precision exact', () => {
    // 9,007,199,254,740,993 poisha cannot be held exactly in a JS number.
    expect(formatMoney('900719925474099312', 'en')).toBe('BDT 9,00,71,99,25,47,40,993.12')
  })
})

describe('formatMoney', () => {
  it('uses South Asian grouping, as in the Figma design', () => {
    expect(formatMoney(48250000, 'en')).toBe('BDT 4,82,500')
    expect(formatMoney(184000000, 'en')).toBe('BDT 18,40,000')
  })

  it('shows poisha only when there are some', () => {
    expect(formatMoney(1205, 'en')).toBe('BDT 12.05')
    expect(formatMoney(1200, 'en')).toBe('BDT 12')
  })

  it('writes Bangla with the taka sign and Bangla digits', () => {
    expect(formatMoney(48250000, 'bn')).toBe('৳৪,৮২,৫০০')
    expect(formatMoney(1205, 'bn')).toBe('৳১২.০৫')
  })

  it('marks negative amounts', () => {
    expect(formatMoney(-150000, 'en')).toBe('−BDT 1,500')
  })
})

describe('formatMoneyCompact (lakh and crore)', () => {
  it('cuts to two decimals without rounding up', () => {
    expect(formatMoneyCompact(48250000, 'en')).toBe('BDT 4.82L')
    expect(formatMoneyCompact(48299999, 'en')).toBe('BDT 4.82L')
    expect(formatMoneyCompact(12500000000, 'en')).toBe('BDT 12.5Cr')
  })

  it('drops trailing zeros and falls back below one lakh', () => {
    expect(formatMoneyCompact(10000000, 'en')).toBe('BDT 1L')
    expect(formatMoneyCompact(9650000, 'en')).toBe('BDT 96,500')
  })

  it('uses Bangla words in Bangla', () => {
    expect(formatMoneyCompact(48250000, 'bn')).toBe('৳৪.৮২ লাখ')
  })
})

describe('numbers, weights and dates', () => {
  it('groups numbers and swaps digits in Bangla', () => {
    expect(formatNumber(1160, 'en')).toBe('1,160')
    expect(formatNumber(1160, 'bn')).toBe('১,১৬০')
    expect(localDigits('BP-C14 · 2026', 'bn')).toBe('BP-C১৪ · ২০২৬')
  })

  it('formats percentages from plain numbers', () => {
    expect(formatPercent(14.2, 'en')).toBe('14.2%')
    expect(formatPercent(91.5, 'bn')).toBe('৯১.৫%')
  })

  it('shows kg with up to three decimals', () => {
    expect(formatKg('4820.000', 'en')).toBe('4,820 kg')
    expect(formatKg('0.125', 'en')).toBe('0.125 kg')
    expect(formatKg('4820.000', 'bn')).toBe('৪,৮২০ কেজি')
  })

  it('shows a missing or broken date as a dash or as it came, never throwing', () => {
    expect(formatDate('', 'en')).toBe('—')
    expect(formatDate('soon', 'bn')).toBe('soon')
    expect(formatDateTime('', 'en')).toBe('—')
  })

  it('shows a calendar day without shifting it across time zones', () => {
    expect(formatDate('2026-12-18', 'en')).toBe('18 Dec 2026')
    expect(formatDate('2026-01-01', 'en')).toBe('1 Jan 2026')
  })
})

describe('typed amounts never pass through floating point', () => {
  it('reads taka with commas, a currency sign or Bangla digits', () => {
    expect(parseTakaInput('1,250.5')).toBe('125050')
    expect(parseTakaInput('৳ ১২৫০')).toBe('125000')
    expect(parseTakaInput('BDT 0.07')).toBe('7')
    expect(parseTakaInput('0')).toBe('0')
    expect(parseTakaInput('-20')).toBe('-2000')
  })

  it('refuses text that is not an amount, and a third decimal', () => {
    expect(parseTakaInput('')).toBeNull()
    expect(parseTakaInput('12.345')).toBeNull()
    expect(parseTakaInput('1e5')).toBeNull()
    expect(parseTakaInput('abc')).toBeNull()
  })

  it('shows poisha back in an input box', () => {
    expect(poishaToInput(125050)).toBe('1250.50')
    expect(poishaToInput('125000')).toBe('1250')
    expect(poishaToInput(-7)).toBe('-0.07')
  })

  it('adds and multiplies exactly, even past 2^53', () => {
    expect(addPoisha(10, '20', 30n)).toBe('60')
    expect(addPoisha('9007199254740993', 1)).toBe('9007199254740994')
    expect(mulPoisha(12000, 15)).toBe('180000')
    expect(() => mulPoisha(12000, 1.5)).toThrow(RangeError)
  })

  it('turns Bangla digits into ASCII', () => {
    expect(toAsciiDigits('০১৭১২')).toBe('01712')
  })
})

describe('weights are kg with 3 decimals, milligrams in code', () => {
  it('reads typed weights', () => {
    expect(parseKgInput('12.5')).toBe('12.500')
    expect(parseKgInput('১২ কেজি')).toBe('12.000')
    expect(parseKgInput('0.0005')).toBeNull()
    expect(parseKgInput('-1')).toBeNull()
  })

  it('converts between kg and milligrams', () => {
    expect(kgToMg('12.500')).toBe(12_500_000n)
    expect(kgToMg(4820)).toBe(4_820_000_000n)
    expect(mgToKg(12_500_000n)).toBe('12.500')
    expect(mgToKg(2_500n)).toBe('0.002')
    expect(mgToKg(-1_000_000n)).toBe('-1.000')
  })

  it('names pack sizes in grams, or whole kg', () => {
    expect(formatPackSize(10, 'en')).toBe('10 g')
    expect(formatPackSize(1000, 'en')).toBe('1 kg')
    expect(formatPackSize(25, 'bn')).toBe('২৫ গ্রাম')
  })
})

describe('calendar days', () => {
  it('counts and moves days without time-zone drift', () => {
    expect(daysBetween('2026-12-01', '2026-12-18')).toBe(17)
    expect(daysBetween('2026-12-18', '2026-12-01')).toBe(-17)
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})
