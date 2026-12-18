import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { CalendarClock, CalendarX2, Globe, Sprout, type LucideIcon } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { availabilityApi } from '@/api/endpoints'
import type { SuitabilityRow } from '@/api/types'
import { Card } from '@/components/Card'
import { EmptyState } from '@/components/EmptyState'
import { ErrorCard } from '@/components/ErrorCard'
import { SelectField, TextField } from '@/components/form'
import { Skeleton } from '@/components/Skeleton'
import { labelClass } from '@/components/styles'
import { useI18n } from '@/i18n/context'
import { formatMonthDay, todayInDhaka } from '@/i18n/format'
import { useAreaOptions } from '../common/lookups'
import { Stack } from '../common/ui'
import { Segmented } from '../dashboard/parts'

type Range = '7' | '15' | 'month'
type Fit = SuitabilityRow['fit']
const RANGES: Range[] = ['7', '15', 'month']
const GROUPS: Array<{ fit: Fit; icon: LucideIcon; tone: string }> = [
  { fit: 'in_season', icon: Sprout, tone: 'bg-brand-soft text-primary' },
  { fit: 'upcoming', icon: CalendarClock, tone: 'bg-lilac text-[#5b45c4]' },
  { fit: 'late', icon: CalendarX2, tone: 'bg-warm text-[#8a5a00]' },
]

/**
 * What can be sown in a district around a date (FR-AVL-08): in season now, starting within the
 * chosen reach, or just past. Order takers use it on the phone; the website's sowing guide page
 * reads the same answer (FR-WEB-02).
 */
export function SowingLookupPage() {
  const { t, tk, fmt, lang } = useI18n()
  const [params, setParams] = useSearchParams()
  const districts = useAreaOptions('district')
  const today = todayInDhaka()
  const districtId = params.get('districtId') ?? ''
  const date = params.get('date') || today
  const rawRange = params.get('range') as Range | null
  const range: Range = rawRange && RANGES.includes(rawRange) ? rawRange : '15'
  const set = (patch: Record<string, string>) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(patch)) {
          if (!v || (k === 'date' && v === today) || (k === 'range' && v === '15')) p.delete(k)
          else p.set(k, v)
        }
        return p
      },
      { replace: true },
    )
  const query = useQuery({
    queryKey: ['suitability', districtId, date, range],
    queryFn: () => availabilityApi.suitability({ districtId, date, range }),
    enabled: !!districtId,
    placeholderData: keepPreviousData,
  })
  const rows = query.data ?? []
  const district = districts.find((d) => d.value === districtId)?.label

  return (
    <Stack>
      <section className="card flex flex-wrap items-end gap-3 p-4" aria-label={t('look.ask')}>
        <SelectField className="w-56" label={t('f.district')} value={districtId} onChange={(v) => set({ districtId: v })} options={districts} placeholder={t('common.choose')} required />
        <TextField className="w-44" label={t('look.date')} type="date" value={date} onChange={(v) => set({ date: v })} />
        <div className="flex flex-col gap-1">
          <span className={labelClass}>{t('look.reach')}</span>
          <Segmented<Range> label={t('look.reach')} value={range} onChange={(v) => set({ range: v })} options={RANGES.map((r) => ({ value: r, label: tk(`look.range.${r}`) }))} />
        </div>
      </section>
      {!districtId ? (
        <section className="card">
          <EmptyState icon={Sprout} title={t('look.pick')}>
            {t('look.pickHint')}
          </EmptyState>
        </section>
      ) : query.error ? (
        <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !query.data ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <p className="text-[13px] text-ink-2" aria-live="polite">
            {t('look.summary', { district: district ?? '', date: fmt.date(date), n: rows.filter((r) => r.fit === 'in_season').length })}
          </p>
          <div className={clsx('grid min-w-0 gap-4 lg:grid-cols-3', query.isFetching && 'opacity-60')}>
            {GROUPS.map(({ fit, icon: Icon, tone }) => {
              const mine = rows.filter((r) => r.fit === fit)
              return (
                <Card
                  key={fit}
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span className={clsx('grid size-7 place-items-center rounded-full', tone)}>
                        <Icon aria-hidden className="size-3.5" />
                      </span>
                      {tk(`look.fit.${fit}`)}
                      <span className="tabular text-ink-3">{fmt.number(mine.length)}</span>
                    </span>
                  }
                  description={tk(`look.fitHint.${fit}`, { reach: tk(`look.range.${range}`) })}
                >
                  {mine.length ? (
                    <ul className="flex flex-col divide-y divide-line">
                      {mine.map((r) => (
                        <li key={`${r.variety.id}-${r.window.start}`} className="flex items-start justify-between gap-3 py-2 text-[13px]">
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{r.variety.name}</p>
                            <p className="text-xs text-ink-2">
                              {r.crop.name} · {formatMonthDay(r.window.start, lang)} – {formatMonthDay(r.window.end, lang)}
                            </p>
                          </div>
                          <span className="tabular shrink-0 text-xs font-semibold text-ink-2">
                            {fit === 'in_season' ? t('look.marginShort', { n: r.window.marginDays }) : fit === 'upcoming' ? t('look.inDays', { n: r.daysAway }) : t('look.agoDays', { n: -r.daysAway })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-2 text-[13px] text-ink-3">{t('look.noneHere')}</p>
                  )}
                </Card>
              )
            })}
          </div>
          <Card title={<span className="inline-flex items-center gap-2"><Globe aria-hidden className="size-4 text-ink-3" />{t('look.webTitle')}</span>} description={t('look.webHint')}>
            <code className="block overflow-x-auto rounded-lg bg-inset px-3 py-2 font-mono text-xs whitespace-nowrap text-ink">
              GET /api/availability/suitability?districtId={districtId}&amp;date={date}&amp;range={range}
            </code>
          </Card>
        </>
      )}
    </Stack>
  )
}
