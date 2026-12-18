import { useQuery } from '@tanstack/react-query'
import { Bell, CalendarDays, Leaf, Menu } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { dashboardApi } from '@/api/endpoints'
import { useSession } from '@/auth/context'
import { LanguageSwitch } from '@/components/LanguageSwitch'
import { seasonLabel } from '@/features/dashboard/labels'
import { useDashboardDate } from '@/features/dashboard/useDashboardDate'
import { useI18n } from '@/i18n/context'
import { todayInDhaka } from '@/i18n/format'
import { locate } from './navigation'


/** Page title on the left, live status pills on the right (Figma top row). */
export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { t } = useI18n()
  const { staff } = useSession()
  const { pathname } = useLocation()
  const here = locate(pathname)
  const isDashboard = pathname === '/dashboard'
  const Icon = isDashboard || !here ? Leaf : here.section.icon

  const title = isDashboard
    ? t('shell.welcome', { name: staff.name.split(/\s+/)[0] })
    : here
      ? t(here.page.label)
      : t('notFound.title')
  const subtitle = isDashboard ? t('shell.welcomeSub') : here ? t(here.section.label) : ''

  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={t('common.openMenu')}
          className="card grid size-11 shrink-0 place-items-center lg:hidden"
        >
          <Menu aria-hidden className="size-5" />
        </button>
        <div className="card flex min-w-0 items-center gap-3 px-4 py-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-brand-soft text-brand">
            <Icon aria-hidden className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-bold sm:text-2xl">{title}</h1>
            {subtitle && <p className="truncate text-xs text-ink-2">{subtitle}</p>}
          </div>
        </div>
      </div>
      <StatusPills showDate={isDashboard} />
    </header>
  )
}

function StatusPills({ showDate }: { showDate: boolean }) {
  const { t, fmt } = useI18n()
  const today = todayInDhaka()
  // Live status always describes today, whatever day the dashboard is showing.
  const status = useQuery({
    queryKey: ['dashboard', 'status', today],
    queryFn: () => dashboardApi.status(today),
    refetchInterval: 60_000,
  })
  const data = status.data
  const pill = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap'

  return (
    <div className="card flex flex-wrap items-center gap-2 rounded-3xl! p-1.5 sm:rounded-full!">
      {showDate && <DayPicker />}
      {data && (
        <Link to="/lots/quality" className={`${pill} bg-brand text-white hover:bg-brand/90`}>
          <span aria-hidden className="size-2 rounded-full bg-white" />
          {t('shell.liveStock', { count: data.qcAlerts })}
        </Link>
      )}
      <LanguageSwitch />
      {data && (
        <span className={`${pill} bg-primary text-white`}>
          {t('shell.season', { season: t(seasonLabel(data.season.key)), days: data.season.daysLeft })}
        </span>
      )}
      <Link
        to="/dashboard/approvals"
        aria-label={t('common.notifications', { count: data?.notifications ?? 0 })}
        className="relative grid size-8 place-items-center rounded-full border border-line bg-surface hover:bg-inset"
      >
        <Bell aria-hidden className="size-4" />
        {!!data?.notifications && (
          <span className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-white">
            {fmt.number(data.notifications)}
          </span>
        )}
      </Link>
    </div>
  )
}

/** Picks which day the dashboard shows; today or any past day. */
function DayPicker() {
  const { t } = useI18n()
  const [date, setDate, today] = useDashboardDate()
  return (
    <label className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold">
      <CalendarDays aria-hidden className="size-3.5 text-ink-2" />
      <span className="sr-only">{t('common.showingDay')}</span>
      <input
        type="date"
        value={date}
        max={today}
        onChange={(e) => setDate(e.target.value)}
        className="tabular bg-transparent outline-none"
      />
    </label>
  )
}
