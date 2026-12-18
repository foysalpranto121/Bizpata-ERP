/** Short lists many screens use for their choices, cached for a few minutes. */
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { accountsApi, mastersApi, tasksApi } from '@/api/endpoints'
import type { Area, AreaLevel } from '@/api/types'
import { useAuth } from '@/auth/context'
import type { Option } from '@/components/form'

const LONG = 5 * 60_000

export function useAreas() {
  return useQuery({ queryKey: ['areas'], queryFn: mastersApi.areas, staleTime: LONG })
}

/** Areas of one level as choices, optionally only those under a parent. */
export function useAreaOptions(level: AreaLevel, parentId?: string): Option[] {
  const { data } = useAreas()
  return useMemo(() => {
    const all = data ?? []
    const under = (a: Area): boolean => {
      if (!parentId) return true
      let p = all.find((x) => x.id === a.parentId)
      while (p) {
        if (p.id === parentId) return true
        p = all.find((x) => x.id === p!.parentId)
      }
      return false
    }
    return all
      .filter((a) => a.level === level && under(a))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((a) => ({ value: a.id, label: a.name }))
  }, [data, level, parentId])
}

export function useStaffOptions() {
  const { data } = useQuery({ queryKey: ['staff-options'], queryFn: tasksApi.staffOptions, staleTime: LONG })
  return useMemo(() => (data ?? []).map((s) => ({ value: s.id, label: `${s.name} · ${s.post}` })), [data])
}

export function useCrops() {
  return useQuery({ queryKey: ['crops'], queryFn: mastersApi.crops, staleTime: LONG })
}

export function useCropOptions(): Option[] {
  const { data } = useCrops()
  return useMemo(() => (data ?? []).map((c) => ({ value: c.id, label: c.name })), [data])
}

export function useSellingNames() {
  return useQuery({ queryKey: ['selling-names'], queryFn: mastersApi.sellingNames, staleTime: LONG })
}

export function useItemOptions(): Option[] {
  const { data } = useQuery({ queryKey: ['items', 'all'], queryFn: () => mastersApi.items({ pageSize: 500 }), staleTime: LONG })
  return useMemo(() => (data?.items ?? []).map((i) => ({ value: i.id, label: `${i.sellingName.name} · ${i.code}` })), [data])
}

/** Suppliers only for officers allowed to see them (NFR-SEC-02). */
export function useSupplierOptions(): Option[] {
  const { can } = useAuth()
  const allowed = can('purchasing.view_suppliers')
  const { data } = useQuery({ queryKey: ['suppliers'], queryFn: mastersApi.suppliers, staleTime: LONG, enabled: allowed })
  return useMemo(() => (data ?? []).map((s) => ({ value: s.id, label: s.name })), [data])
}

export function useLocations() {
  return useQuery({ queryKey: ['locations'], queryFn: mastersApi.locations, staleTime: LONG })
}

export function useChart() {
  return useQuery({ queryKey: ['chart'], queryFn: accountsApi.accounts, staleTime: LONG })
}

/** Cash and bank books as choices (1100 cash, 11xx banks and wallets). */
export function useBookOptions(): Option[] {
  const { data } = useQuery({ queryKey: ['books'], queryFn: accountsApi.books, staleTime: 60_000 })
  return useMemo(() => (data ?? []).map((b) => ({ value: b.account.code, label: `${b.account.code} · ${b.account.name}` })), [data])
}

/** The signed-in officer, or null while signing in. */
export function useMe() {
  const { state } = useAuth()
  return state.status === 'signedIn' ? state.session.staff : null
}
