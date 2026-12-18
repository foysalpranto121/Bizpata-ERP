/** Hooks every list screen shares: paged queries with filters in the address bar, ?open= and ?tab=. */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import type { ListQuery, Page } from '@/api/types'
import { useListParams } from '@/hooks/useListParams'

const NO_DEFAULTS: Record<string, string> = {}

/**
 * One page of a list from the API. `defaults` must be a constant (module level), because the
 * address-bar helper compares against it on every render.
 */
export function usePagedList<T, S = Record<string, never>>(
  key: string,
  fetcher: (query: ListQuery) => Promise<Page<T, S>>,
  defaults: Record<string, string> = NO_DEFAULTS,
  prefix = '',
) {
  const params = useListParams(defaults, prefix)
  const query = useQuery({ queryKey: [key, params.query], queryFn: () => fetcher(params.query), placeholderData: keepPreviousData })
  return { params, query }
}

/** The record open in a side drawer, kept in ?open= so a link can open it directly. */
export function useOpenParam(name = 'open') {
  const [params, setParams] = useSearchParams()
  const open = params.get(name)
  const setOpen = useCallback(
    (id: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (id) next.set(name, id)
          else next.delete(name)
          return next
        },
        { replace: true },
      ),
    [setParams, name],
  )
  return [open, setOpen] as const
}

/** The active tab, kept in ?tab= so reloads and links keep it. */
export function useTabParam<T extends string>(tabs: readonly T[], fallback: T) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') as T | null
  const tab = raw && tabs.includes(raw) ? raw : fallback
  const setTab = useCallback(
    (next: T) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams()
          // A new tab starts with its own filters.
          for (const [k, v] of prev) if (k === 'open') p.set(k, v)
          if (next !== fallback) p.set('tab', next)
          return p
        },
        { replace: true },
      ),
    [setParams, fallback],
  )
  return [tab, setTab] as const
}
