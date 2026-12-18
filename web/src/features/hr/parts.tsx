/** Small pieces the HR screens share. */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/Button'
import { useI18n } from '@/i18n/context'
import { formatMonthLong } from '@/i18n/format'
import { shiftMonth } from './hr'

/** Previous and next month around the month's name; never past `max`. */
export function MonthStepper({ month, onChange, max }: { month: string; onChange: (month: string) => void; max: string }) {
  const { t, lang } = useI18n()
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="sm" onClick={() => onChange(shiftMonth(month, -1))} aria-label={t('task.prevMonth')}>
        <ChevronLeft aria-hidden className="size-4" />
      </Button>
      <h2 className="min-w-[150px] text-center font-display text-base font-bold" aria-live="polite">
        {formatMonthLong(month, lang)}
      </h2>
      <Button variant="outline" size="sm" onClick={() => onChange(shiftMonth(month, 1))} disabled={month >= max} aria-label={t('task.nextMonth')}>
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </div>
  )
}
