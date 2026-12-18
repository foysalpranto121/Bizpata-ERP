import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'

export const PAGE_SIZE = 25

/**
 * A list's page, search and filters live in the address bar, so a filtered list can be
 * bookmarked, shared and survives a reload. `prefix` keeps two lists on one page apart.
 */
export function useListParams(defaults: Record<string, string> = {}, prefix = '') {
  const [params, setParams] = useSearchParams()

  const get = useCallback((name: string) => params.get(prefix + name) ?? defaults[name] ?? '', [params, prefix, defaults])

  const set = useCallback(
    (patch: Record<string, string | number | undefined>, keepPage = false) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [name, value] of Object.entries(patch)) {
            const key = prefix + name
            if (value === undefined || value === '' || String(value) === defaults[name]) next.delete(key)
            else next.set(key, String(value))
          }
          if (!keepPage && !('page' in patch)) next.delete(`${prefix}page`)
          return next
        },
        { replace: true },
      )
    },
    [setParams, prefix, defaults],
  )

  const page = Math.max(1, Number.parseInt(get('page'), 10) || 1)

  /** Everything to send to the API: filters plus page and pageSize. */
  const query = useMemo(() => {
    const result: Record<string, string | number> = { page, pageSize: PAGE_SIZE }
    const names = new Set([...Object.keys(defaults), ...[...params.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))])
    for (const name of names) {
      if (name === 'page' || name === 'tab' || name === 'open') continue
      const value = get(name)
      if (value) result[name] = value
    }
    return result
  }, [params, prefix, defaults, get, page])

  return { get, set, page, setPage: (p: number) => set({ page: p }, true), query }
}
