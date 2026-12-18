import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { ErrorCard } from './ErrorCard'

interface QueryStateProps<T> {
  query: UseQueryResult<T>
  /** Shown while the first answer loads. */
  skeleton: ReactNode
  children: (data: T) => ReactNode
}

/**
 * Loading, error and data states for one panel. Each panel runs its own query, so a slow
 * or failing panel never blocks the others (FR-INS-01, NFR-PRF-02).
 */
export function QueryState<T>({ query, skeleton, children }: QueryStateProps<T>) {
  if (query.isPending) return <>{skeleton}</>
  if (query.isError) return <ErrorCard error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
  return <>{children(query.data)}</>
}
