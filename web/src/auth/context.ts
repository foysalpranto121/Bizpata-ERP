import { createContext, useContext } from 'react'
import type { Session } from '@/api/types'

export type AuthState =
  | { status: 'checking' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; session: Session }

export interface Auth {
  state: AuthState
  login: (login: string, password: string) => Promise<void>
  logout: () => void
  /** True when the officer holds this exact permission, e.g. "reports.export" (FR-PLT-02). */
  can: (permission: string) => boolean
  /** True when the officer holds any permission in a module, e.g. "sales". */
  canModule: (module: string) => boolean
}

export const AuthContext = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}

/** For screens that only render after login. */
export function useSession(): Session {
  const { state } = useAuth()
  if (state.status !== 'signedIn') throw new Error('useSession needs a signed-in officer')
  return state.session
}
