import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import { todayInDhaka, type IsoDate } from '@/i18n/format'

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * The day the dashboard shows. Any past day can be picked (FR-INS-01); it lives in the
 * address (?date=2026-12-10) so a reload or a shared link shows the same day.
 */
export function useDashboardDate(): [IsoDate, (day: IsoDate) => void, IsoDate] {
  const [params, setParams] = useSearchParams()
  const today = todayInDhaka()
  const asked = params.get('date')
  const date = asked && ISO_DAY.test(asked) && asked <= today ? asked : today

  const setDate = useCallback(
    (day: IsoDate) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (!day || day >= today) next.delete('date')
          else next.set('date', day)
          return next
        },
        { replace: true },
      )
    },
    [setParams, today],
  )

  return [date, setDate, today]
}
