import { useCallback } from 'react'
import { useI18n } from '@/i18n/context'

/** Document types the books post (FR-ACC-02), as the API names them; used to filter the day book. */
export const DOC_TYPES = [
  'Invoice',
  'Invoice cancelled',
  'Receipt',
  'Return',
  'Delivery',
  'COD settlement',
  'Goods receipt',
  'Bill',
  'Payment',
  'Costing run',
  'Packing job',
  'Re-sticker job',
  'Stock adjustment',
  'Expense',
  'Transfer',
  'Journal voucher',
  'Contra voucher',
  'Voucher',
  'Salary sheet',
  'Claim paid',
  'Staff loan',
  'Asset bought',
  'Sales summary',
  'Opening',
] as const

const slug = (type: string) => type.toLowerCase().replace(/[^a-z0-9]+/g, '_')

/** The document type in the officer's language, or as the API wrote it when it is new to us. */
export function useDocLabel() {
  const { tk, has } = useI18n()
  return useCallback((type: string) => (has(`doc.${slug(type)}`) ? tk(`doc.${slug(type)}`) : type), [tk, has])
}
