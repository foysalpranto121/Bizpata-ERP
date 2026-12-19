/**
 * Hybrid demo: modules named in VITE_LIVE_MODULES are answered by the real backend, every other
 * screen keeps the in-browser demo data. Today only the Seed Lots & QC module has a backend
 * (FastAPI, backend/): VITE_LIVE_MODULES=lots-qc.
 */

export type LiveModule = 'lots-qc'

const KNOWN: readonly LiveModule[] = ['lots-qc']

/** "lots-qc, other" → the known module names in it. Unknown names are ignored. */
export function parseLiveModules(value: string | undefined): Set<LiveModule> {
  const names = (value ?? '').split(',').map((name) => name.trim().toLowerCase())
  return new Set(KNOWN.filter((module) => names.includes(module)))
}

const LIVE = parseLiveModules(import.meta.env.VITE_LIVE_MODULES)

/** True when this module's calls go to the real backend instead of the demo data. */
export const isLive = (module: LiveModule) => LIVE.has(module)

/** True when any module is live (sign-in then goes to the real backend too). */
export const anyLive = () => LIVE.size > 0

/** The app paths of the screens a live module serves, for the "Live" badge in the menu. */
export const LIVE_SCREENS: Record<LiveModule, readonly string[]> = {
  'lots-qc': ['/lots/lots', '/lots/quality', '/lots/recall'],
}

export const isLiveScreen = (path: string) => [...LIVE].some((module) => LIVE_SCREENS[module].some((screen) => path.startsWith(screen)))
