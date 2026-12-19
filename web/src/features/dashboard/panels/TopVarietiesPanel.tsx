import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Bean, Citrus, Flower2, Leaf, Sprout, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { dashboardApi } from '@/api/endpoints'
import { buttonClass } from '@/components/buttonClass'
import { Panel } from '@/components/Panel'
import { QueryState } from '@/components/QueryState'
import { Skeleton } from '@/components/Skeleton'
import { useI18n } from '@/i18n/context'
import type { IsoDate } from '@/i18n/format'
import { lotStatusLabel } from '../labels'
import { toneCircle, type Tone } from '../tones'

/** Decorative crop icons; anything not listed gets a sprout. */
const CROP_ICON: Record<string, LucideIcon> = {
  cucumber: Sprout,
  chili: Flower2,
  'bottle gourd': Leaf,
  pumpkin: Bean,
  melon: Citrus,
}
const TONES: Tone[] = ['teal', 'warm', 'lilac']

/** Part 06: best sellers by kg ("top 5 varieties by kg", SRS 2.5), with lot status and germination. */
export function TopVarietiesPanel({ date }: { date: IsoDate }) {
  const { t, fmt } = useI18n()
  const query = useQuery({
    queryKey: ['dashboard', 'topVarieties', date],
    queryFn: () => dashboardApi.topVarieties(date),
  })

  return (
    <Panel
      part="06"
      title={t('dash.topVarieties')}
      action={
        <Link to="/lots/real-stock" className={buttonClass('primary', 'sm')}>
          {t('common.seeAll')}
        </Link>
      }
    >
      <QueryState
        query={query}
        skeleton={
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-[58px]" />
            ))}
          </div>
        }
      >
        {(rows) => (
          <ol className="flex flex-col gap-2">
            {rows.map((row, i) => {
              const Icon = CROP_ICON[row.crop.toLowerCase()] ?? Sprout
              const warn = row.lotStatus !== 'open'
              return (
                <li key={row.id} className="tile flex items-center gap-3 bg-inset p-2.5">
                  <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full', toneCircle(TONES[i % TONES.length]))}>
                    <Icon aria-hidden className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold">{row.sellingName}</p>
                    <p className={clsx('text-[11.5px] leading-snug', warn ? 'text-[#9a5b12]' : 'text-ink-2')}>
                      {row.germinationPct === null
                        ? t('dash.varietyLineUntested', { kg: fmt.kg(row.kgSold), status: t(lotStatusLabel(row.lotStatus)) })
                        : t('dash.varietyLine', { kg: fmt.kg(row.kgSold), status: t(lotStatusLabel(row.lotStatus)), germ: fmt.percent(row.germinationPct) })}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[11px] font-medium">
                    {row.code}
                  </span>
                </li>
              )
            })}
          </ol>
        )}
      </QueryState>
    </Panel>
  )
}
