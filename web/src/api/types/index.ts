/**
 * Shapes of what the API returns and accepts, one file per module. Money is whole poisha
 * (number or digit string); weights are kg strings with 3 decimals; days are "YYYY-MM-DD"
 * in Asia/Dhaka (SRS 2.4, NFR-INT-04).
 */
export type * from './core'
export type * from './common'
export type * from './masters'
export type * from './stock'
export type * from './qc'
export type * from './sales'
export type * from './purchasing'
export type * from './accounts'
export type * from './crm'
export type * from './work'
export type * from './platform'
export type * from './agent'
