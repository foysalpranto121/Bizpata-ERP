import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

/**
 * One open order in the workspace. `key` is what the address bar shows (?open=): the order's id
 * once saved, or "new-…" before. `uid` never changes, so a tab keeps its screen when a new order
 * gets its number; `from` remembers the key it had until the address bar catches up.
 */
export interface OrderTab {
  uid: string
  key: string
  orderId: string | null
  customerId: string | null
  from?: string
}

const STORE = 'bizpata.orderTabs'
const MAX_TABS = 8
const uid = () => Math.random().toString(36).slice(2, 10)

function readTabs(): OrderTab[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return (raw as OrderTab[]).filter((t) => typeof t?.key === 'string' && typeof t?.uid === 'string').slice(-MAX_TABS)
  } catch {
    return []
  }
}

/**
 * Order screens open in tabs (FR-SAL-11), so a quotation or an old invoice opens without
 * losing the order being taken. The open tab is in ?open= (links from approvals land there);
 * ?new=<customerId> starts an order for that customer. Tabs last for the browser tab's session.
 */
export function useOrderTabs() {
  const [params, setParams] = useSearchParams()
  const [tabs, setTabs] = useState<OrderTab[]>(readTabs)
  const newFor = params.get('new')
  const openKey = newFor !== null ? `new-for-${newFor}` : params.get('open')
  const found = openKey ? tabs.find((t) => t.key === openKey || t.from === openKey) : undefined

  // Adjusting state while rendering (no effect): a link may name an order or customer with no
  // tab yet, and a saved tab forgets its old key once the address bar has moved on.
  if (openKey && !found) {
    const tab: OrderTab = newFor !== null ? { uid: uid(), key: openKey, orderId: null, customerId: newFor || null } : { uid: uid(), key: openKey, orderId: openKey, customerId: null }
    setTabs([...tabs, tab].slice(-MAX_TABS))
  } else if (tabs.some((t) => t.from && t.from !== openKey)) {
    setTabs(tabs.map((t) => (t.from && t.from !== openKey ? { ...t, from: undefined } : t)))
  }

  useEffect(() => {
    sessionStorage.setItem(STORE, JSON.stringify(tabs))
  }, [tabs])

  const show = useCallback(
    (key: string | null, replace = false) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          p.delete('new')
          if (key) p.set('open', key)
          else p.delete('open')
          return p
        },
        { replace },
      ),
    [setParams],
  )

  const open = useCallback(
    (orderId: string) => {
      setTabs((prev) => (prev.some((t) => t.key === orderId) ? prev : [...prev, { uid: uid(), key: orderId, orderId, customerId: null }].slice(-MAX_TABS)))
      show(orderId)
    },
    [show],
  )

  const startNew = useCallback(() => {
    const key = `new-${uid()}`
    setTabs((prev) => [...prev, { uid: uid(), key, orderId: null, customerId: null }].slice(-MAX_TABS))
    show(key)
  }, [show])

  const close = useCallback(
    (tab: OrderTab) => {
      setTabs((prev) => prev.filter((t) => t.uid !== tab.uid))
      if (tab.key === openKey || tab.from === openKey) show(null)
    },
    [openKey, show],
  )

  /** A new order got its number: the same tab now follows the saved order. */
  const saved = useCallback(
    (tab: OrderTab, orderId: string) => {
      setTabs((prev) => prev.filter((t) => t.key !== orderId || t.uid === tab.uid).map((t) => (t.uid === tab.uid ? { ...t, key: orderId, orderId, customerId: null, from: t.key } : t)))
      // Replace, so Back does not reopen an empty "new order" for the same customer.
      show(orderId, true)
    },
    [show],
  )

  return { tabs, current: found ?? null, open, startNew, close, saved, show }
}
