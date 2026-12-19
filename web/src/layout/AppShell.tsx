import { X } from 'lucide-react'
import { useRef, useState, type MouseEvent } from 'react'
import { Outlet } from 'react-router'
import { anyLive } from '@/api/live'
import { useSession } from '@/auth/context'
import { AgentLauncher } from '@/features/agent/AgentLauncher'
import { useI18n } from '@/i18n/context'
import { IconRail } from './IconRail'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import { Watermark } from './Watermark'

const COLLAPSED_KEY = 'bizpata.sidebar.collapsed'
const USING_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true'

/**
 * The frame around every signed-in screen. One web app serves PC and phone browsers
 * (NFR-USE-02): from 1024px wide the menu sits on the left; below that it opens as a drawer.
 */
export function AppShell() {
  const { t } = useI18n()
  const { staff } = useSession()
  const drawer = useRef<HTMLDialogElement>(null)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1')

  const toggleCollapsed = () => {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '0' : '1')
    setCollapsed(!collapsed)
  }
  const closeDrawer = () => drawer.current?.close()
  // A click on the dimmed backdrop (the <dialog> itself, not its panel) closes the drawer.
  const onDrawerClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) closeDrawer()
  }

  return (
    <div className="min-h-dvh p-3 lg:p-4">
      {USING_MOCKS && <DemoStrip />}
      <div className="flex items-start gap-4">
        <aside className="card sticky top-4 hidden h-[calc(100dvh-2rem)] shrink-0 gap-2.5 p-2 lg:flex">
          <IconRail collapsed={collapsed} onToggle={toggleCollapsed} />
          {!collapsed && <Sidebar />}
        </aside>

        <main className="min-w-0 flex-1">
          <TopBar onOpenMenu={() => drawer.current?.showModal()} />
          <Outlet />
        </main>
      </div>

      <dialog
        ref={drawer}
        onClick={onDrawerClick}
        aria-label={t('app.name')}
        className="m-0 h-dvh max-h-none w-fit max-w-none overflow-visible bg-transparent p-3 backdrop:bg-ink/30"
      >
        <div className="card relative flex h-full p-2.5">
          <Sidebar onNavigate={closeDrawer} />
          <button
            type="button"
            onClick={closeDrawer}
            aria-label={t('common.closeMenu')}
            className="absolute top-2 -right-12 grid size-10 place-items-center rounded-full bg-surface"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
      </dialog>

      <AgentLauncher />
      <Watermark name={staff.name} />
    </div>
  )
}

/**
 * Says plainly that the numbers are demo data, without covering any content. In the hybrid
 * demo (VITE_LIVE_MODULES) it says which module runs on the live server instead.
 */
function DemoStrip() {
  const { t } = useI18n()
  const hybrid = anyLive()
  return (
    <p
      role="note"
      className={`-mx-3 -mt-3 mb-3 px-3 py-1 text-center text-[11px] font-medium text-white lg:-mx-4 lg:-mt-4 lg:mb-4 ${hybrid ? 'bg-primary' : 'bg-ink'}`}
    >
      {t(hybrid ? 'app.hybridBanner' : 'app.demoBanner')}
    </p>
  )
}
