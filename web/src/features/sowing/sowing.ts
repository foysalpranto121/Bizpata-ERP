/** Helpers the sowing calendar screens share (FR-AVL-06 to 08). */

/** A yearly month-day such as "10-15". */
export const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** The columns the bulk upload reads (FR-AVL-06); the list's CSV export uses the same ones. */
export const TEMPLATE_HEADER = 'variety,district,start,end,margin_days,open_days,close_days,note'

/** 0 for 1 January, 365 for 31 December (in a leap year), for placing a window on a year strip. */
export function dayOfYear(monthDay: string): number {
  const [m, d] = monthDay.split('-').map(Number)
  return Math.round((Date.UTC(2000, m - 1, d) - Date.UTC(2000, 0, 1)) / 86_400_000)
}
