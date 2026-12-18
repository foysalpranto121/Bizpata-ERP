import clsx from 'clsx'
import { Leaf, LogOut, Settings } from 'lucide-react'
import { NavLink, useLocation } from 'react-router'
import { useAuth } from '@/auth/context'
import { useI18n } from '@/i18n/context'
import { allowedPages, findSection, locate, RAIL_SECTIONS } from './navigation'

interface IconRailProps {
  collapsed: boolean
  onToggle: () => void
}

/** The narrow column of quick-jump icons on the far left (Figma). The leaf hides or shows the menu. */
export function IconRail({ collapsed, onToggle }: IconRailProps) {
  const { t } = useI18n()
  const { can, canModule, logout } = useAuth()
  const current = locate(useLocation().pathname)?.section.id
  const settings = findSection('settings')
  const settingsPage = settings && allowedPages(settings, can, canModule)[0]

  const iconClass = (active: boolean) =>
    clsx(
      'grid size-8 place-items-center rounded-xl border transition-colors',
      active ? 'border-brand/30 bg-brand-soft text-brand' : 'border-line bg-surface text-ink-2 hover:text-ink',
    )

  return (
    <div className="flex h-full w-11 shrink-0 flex-col items-center gap-2 rounded-2xl border border-line bg-inset py-2">
      <button
        type="button"
        onClick={onToggle}
        aria-label={t(collapsed ? 'common.expandSidebar' : 'common.collapseSidebar')}
        aria-pressed={!collapsed}
        className="grid size-8 place-items-center rounded-xl bg-brand text-white hover:bg-brand/90"
      >
        <Leaf aria-hidden className="size-4" />
      </button>
      <span aria-hidden className="my-0.5 h-px w-6 bg-line" />

      {RAIL_SECTIONS.map((id) => {
        const section = findSection(id)
        const first = section && allowedPages(section, can, canModule)[0]
        if (!section || !first) return null
        const Icon = section.icon
        const label = t(section.label)
        return (
          <NavLink key={id} to={first.path} aria-label={label} title={label} className={iconClass(current === id)}>
            <Icon aria-hidden className="size-4" />
          </NavLink>
        )
      })}

      <div className="mt-auto flex flex-col items-center gap-2">
        {settingsPage && (
          <NavLink
            to={settingsPage.path}
            aria-label={t('nav.settings')}
            title={t('nav.settings')}
            className={iconClass(current === 'settings')}
          >
            <Settings aria-hidden className="size-4" />
          </NavLink>
        )}
        <button type="button" onClick={logout} aria-label={t('common.logout')} title={t('common.logout')} className={iconClass(false)}>
          <LogOut aria-hidden className="size-4" />
        </button>
      </div>
    </div>
  )
}
