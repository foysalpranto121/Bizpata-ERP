import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useToast } from '@/components/toast'

interface ActionOptions<V, R> {
  /** Toast after success. */
  success?: string | ((result: R, vars: V) => string)
  /** Lists to reload after success, e.g. [['orders'], ['stock']]. */
  invalidate?: QueryKey[]
  onSuccess?: (result: R, vars: V) => void
  /** The screen shows the error itself (e.g. inside a form) instead of a toast. */
  quietError?: boolean
}

/** A write to the API with a toast on success or failure and fresh lists afterwards. */
export function useAction<V = void, R = unknown>(fn: (vars: V) => Promise<R>, options: ActionOptions<V, R> = {}) {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, vars) => {
      for (const queryKey of options.invalidate ?? []) void queryClient.invalidateQueries({ queryKey })
      const { success } = options
      if (success) toast.success(typeof success === 'function' ? success(result, vars) : success)
      options.onSuccess?.(result, vars)
    },
    onError: (error) => {
      if (!options.quietError) toast.error(error)
    },
  })
}
