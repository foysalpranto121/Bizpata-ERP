/**
 * Keeps the login token (a signed JWT, valid 12 hours per FR-PLT-01) and tells the app
 * when it changes, so a 401 anywhere sends the officer back to the login page.
 */

const KEY = 'bizpata.token'
type Listener = (token: string | null) => void
const listeners = new Set<Listener>()

/** Reads the token's expiry without trusting it for anything else (the server checks the signature). */
function isExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number }
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()
  } catch {
    return false
  }
}

export const tokenStore = {
  get(): string | null {
    const token = localStorage.getItem(KEY)
    if (token && isExpired(token)) {
      localStorage.removeItem(KEY)
      return null
    }
    return token
  },
  set(token: string) {
    localStorage.setItem(KEY, token)
    listeners.forEach((listener) => listener(token))
  },
  clear() {
    if (localStorage.getItem(KEY) === null) return
    localStorage.removeItem(KEY)
    listeners.forEach((listener) => listener(null))
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
