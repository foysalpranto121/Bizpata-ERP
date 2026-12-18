import { Outlet } from 'react-router'
import { useAuth } from '@/auth/context'
import { NoAccessPage } from '@/features/module/PlannedPage'
import { allowedPages, type NavPage, type NavSection } from '@/layout/navigation'

/** Opens a menu page only for officers whose role includes it; a typed link lands here too. */
export function PageGate({ section, page }: { section: NavSection; page: NavPage }) {
  const { can, canModule } = useAuth()
  return allowedPages(section, can, canModule).includes(page) ? <Outlet /> : <NoAccessPage />
}
