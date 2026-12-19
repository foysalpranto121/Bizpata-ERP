import clsx from 'clsx'
import { ChevronDown, ChevronRight, LogOut, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { NavLink, useLocation } from 'react-router'
import { isLiveScreen } from '@/api/live'
import logo from '@/assets/bizpata-logo.png'
import { useAuth, useSession } from '@/auth/context'
import { Button } from '@/components/Button'
import { useI18n } from '@/i18n/context'
import { allowedPages, locate, NAV, type NavSection } from './navigation'

const OPEN_KEY = 'bizpata.sidebar.open'

/**
 * The section menu. Like the old ERP (NFR-USE-01) it opens one section at a time,
 * opens the current page's section on every page change, and remembers what was open.
 */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useI18n()
  const { can, canModule } = useAuth()
  const { pathname } = useLocation()
  const currentSection = locate(pathname)?.section.id

  const [open, setOpen] = useState<string | null>(() => currentSection ?? localStorage.getItem(OPEN_KEY))
  const [seenSection, setSeenSection] = useState(currentSection)
  if (currentSection !== seenSection) {
    setSeenSection(currentSection)
    if (currentSection) setOpen(currentSection)
  }

  useEffect(() => {
    if (open) localStorage.setItem(OPEN_KEY, open)
    else localStorage.removeItem(OPEN_KEY)
  }, [open])

  // Keep the current page's link in view when the menu is long.
  const activeLink = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    activeLink.current?.scrollIntoView({ block: 'nearest' })
  }, [pathname, open])

  // Only the pages this officer may open; a section with none is left out.
  const visible = useMemo(() => NAV.map((s) => ({ ...s, pages: allowedPages(s, can, canModule) })).filter((s) => s.pages.length > 0), [can, canModule])
  const settings = visible.find((s) => s.id === 'settings')

  const renderSection = (section: NavSection) => (
    <SectionItem
      key={section.id}
      section={section}
      isOpen={open === section.id}
      isCurrent={currentSection === section.id}
      onToggle={() => setOpen(open === section.id ? null : section.id)}
      onNavigate={onNavigate}
      activeLinkRef={activeLink}
      pathname={pathname}
    />
  )

  return (
    <div className="flex h-full w-[196px] shrink-0 flex-col gap-3">
      <LogoCard />
      <nav aria-label={t('app.name')} className="-mr-1 min-h-0 flex-1 overflow-y-auto pr-1">
        <ul className="flex flex-col gap-1.5">{visible.filter((s) => s.id !== 'settings').map(renderSection)}</ul>
      </nav>
      {settings && (
        <ul className="max-h-[40%] overflow-y-auto border-t border-line pt-3">{renderSection(settings)}</ul>
      )}
      <UserCard />
    </div>
  )
}

interface SectionItemProps {
  section: NavSection
  isOpen: boolean
  isCurrent: boolean
  onToggle: () => void
  onNavigate?: () => void
  activeLinkRef: RefObject<HTMLAnchorElement | null>
  pathname: string
}

function SectionItem({ section, isOpen, isCurrent, onToggle, onNavigate, activeLinkRef, pathname }: SectionItemProps) {
  const { t } = useI18n()
  const Icon = section.icon
  const isSettings = section.id === 'settings'
  const Chevron = isOpen ? ChevronDown : ChevronRight
  const listId = `nav-${section.id}`

  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={onToggle}
        className={clsx(
          'flex h-8 w-full items-center gap-2 rounded-full border px-3 text-left text-[12px] font-medium transition-colors',
          isCurrent
            ? 'border-brand bg-brand text-white'
            : isSettings
              ? 'border-teal-strong bg-teal text-ink hover:border-brand/50'
              : 'border-line bg-inset text-ink hover:border-brand/50',
        )}
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{t(section.label)}</span>
        {isSettings && !isCurrent && !isOpen ? (
          <SlidersHorizontal aria-hidden className="size-3.5 shrink-0 text-ink-2" />
        ) : (
          (isOpen || isCurrent) && (
            <Chevron aria-hidden className={clsx('size-3.5 shrink-0', isCurrent ? 'text-white' : 'text-ink-3')} />
          )
        )}
      </button>

      {isOpen && (
        <ul id={listId} className="mt-1 mb-1.5 ml-4 flex flex-col gap-0.5 border-l border-line pl-2">
          {section.pages.map((page) => {
            const here = pathname === page.path
            return (
              <li key={page.id}>
                <NavLink
                  to={page.path}
                  end
                  ref={here ? activeLinkRef : undefined}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] leading-tight transition-colors',
                      isActive ? 'bg-brand-soft font-semibold text-primary' : 'text-ink-2 hover:bg-inset hover:text-ink',
                    )
                  }
                >
                  <span className="min-w-0 flex-1 truncate">{t(page.label)}</span>
                  {isLiveScreen(page.path) && (
                    <span title={t('app.liveBadgeHint')} className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[9.5px] font-semibold tracking-wide text-white">
                      {t('app.liveBadge')}
                      <span className="sr-only">: {t('app.liveBadgeHint')}</span>
                    </span>
                  )}
                </NavLink>
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

function LogoCard() {
  const { t, lang } = useI18n()
  return (
    <div className="rounded-2xl border border-line bg-inset px-2.5 pt-2.5 pb-2">
      {/* The logo file has a white ground: multiply lets the card's colour show through it, so no white box. */}
      <img src={logo} alt="বীজপাতা: কৃষকের আস্থা" className="mx-auto h-[60px] w-auto object-contain mix-blend-multiply" />
      <p className="mt-1 flex items-center justify-center gap-2 font-semibold text-primary">
        <span aria-hidden className="h-px w-6 bg-brand/50" />
        {/* Spaced capitals suit English only; the negative margin takes back the space after the last letter so the label stays centred. */}
        <span className={lang === 'en' ? '-mr-[0.18em] text-[10px] tracking-[0.18em] uppercase' : 'text-[11px]'}>{t('app.erpSystem')}</span>
        <span aria-hidden className="h-px w-6 bg-brand/50" />
      </p>
    </div>
  )
}

function UserCard() {
  const { t } = useI18n()
  const { logout } = useAuth()
  const { staff } = useSession()
  const initials = staff.name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <div className="rounded-2xl border border-line bg-inset p-2.5">
      <div className="flex items-center gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-white">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{staff.name}</p>
          <p className="truncate text-[11px] text-ink-2">
            {staff.roleTitle} · {staff.location}
          </p>
        </div>
      </div>
      <Button variant="outline" size="sm" className="mt-2 w-full" onClick={logout}>
        <LogOut aria-hidden className="size-3.5" />
        {t('common.logout')}
      </Button>
    </div>
  )
}
