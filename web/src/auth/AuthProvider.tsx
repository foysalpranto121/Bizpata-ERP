import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { authApi } from '@/api/endpoints'
import { tokenStore } from '@/api/tokenStore'
import { AuthContext, type Auth, type AuthState } from './context'

/** "*" is how the mock owner account (and an all-powerful admin) holds every permission. */
const ALL = '*'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<AuthState>(() =>
    tokenStore.get() ? { status: 'checking' } : { status: 'signedOut' },
  )

  // On page load with a saved token, ask the server who we are. Permissions are
  // re-read here because the server reloads them on every request (FR-PLT-02).
  useEffect(() => {
    if (state.status !== 'checking') return
    let cancelled = false
    authApi
      .me()
      .then((session) => !cancelled && setState({ status: 'signedIn', session }))
      .catch(() => {
        if (cancelled) return
        tokenStore.clear()
        setState({ status: 'signedOut' })
      })
    return () => {
      cancelled = true
    }
  }, [state.status])

  // Any 401 clears the token; forget the session and every cached answer.
  useEffect(
    () =>
      tokenStore.subscribe((token) => {
        if (token) return
        queryClient.clear()
        setState({ status: 'signedOut' })
      }),
    [queryClient],
  )

  const login = useCallback(async (login: string, password: string) => {
    const { token, ...session } = await authApi.login(login, password)
    tokenStore.set(token)
    setState({ status: 'signedIn', session })
  }, [])

  const logout = useCallback(() => tokenStore.clear(), [])

  const value = useMemo<Auth>(() => {
    const permissions = state.status === 'signedIn' ? state.session.permissions : []
    return {
      state,
      login,
      logout,
      can: (permission) => permissions.includes(ALL) || permissions.includes(permission),
      canModule: (module) => permissions.includes(ALL) || permissions.some((p) => p.startsWith(`${module}.`)),
    }
  }, [state, login, logout])

  return <AuthContext value={value}>{children}</AuthContext>
}
