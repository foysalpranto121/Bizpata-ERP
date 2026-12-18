import type { Approval, ApprovalKind } from '@/api/types'
import { useAuth } from '@/auth/context'
import { useMe } from '../common/lookups'

/** Who may decide each kind; the server checks again (FR-TSK-06). */
export const DECIDER: Record<ApprovalKind, string> = {
  dealer_credit: 'tasks.approve',
  no_advance: 'tasks.approve',
  lc: 'tasks.approve',
  sample: 'tasks.approve',
  new_customer: 'masters.approve_customer',
  claim: 'hr.approve',
  ai_sowing: 'availability.sowing',
}

/** May the signed-in officer decide this request? Never their own (FR-SAL-07). */
export function useDecider() {
  const { can } = useAuth()
  const me = useMe()
  const own = (a: Approval) => !!me && a.requestedBy === me.name
  return { own, mayDecide: (a: Approval) => can(DECIDER[a.kind]) && !own(a) }
}
