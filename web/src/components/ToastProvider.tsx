import clsx from 'clsx'
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { errorMessage } from '@/api/errorMessage'
import { useI18n } from '@/i18n/context'
import { ToastContext, type ToastApi } from './toast'

interface Toast {
  id: number
  tone: 'success' | 'error' | 'info'
  text: string
}

let nextId = 1

/** Short confirmations ("Saved", "Booked 10 parcels") and failures, read out by screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const i18n = useI18n()
  const [toasts, setToasts] = useState<Toast[]>([])

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const push = useCallback(
    (tone: Toast['tone'], text: string) => {
      const id = nextId++
      setToasts((all) => [...all.slice(-3), { id, tone, text }])
      setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 4000)
    },
    [dismiss],
  )

  const api = useMemo<ToastApi>(
    () => ({
      success: (text) => push('success', text),
      info: (text) => push('info', text),
      error: (error) => push('error', errorMessage(error, i18n)),
    }),
    [push, i18n],
  )

  return (
    <ToastContext value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-3 bottom-3 z-[60] flex w-[min(380px,calc(100%-1.5rem))] flex-col gap-2 print:hidden">
        {toasts.map((toast) => {
          const Icon = toast.tone === 'success' ? CircleCheck : toast.tone === 'error' ? CircleAlert : Info
          return (
            <div
              key={toast.id}
              role={toast.tone === 'error' ? 'alert' : 'status'}
              className={clsx(
                'pointer-events-auto flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-[13px] shadow-lg',
                toast.tone === 'error' ? 'border-danger/30 bg-[#fff5f5] text-danger' : 'border-line bg-surface text-ink',
              )}
            >
              <Icon aria-hidden className={clsx('mt-0.5 size-4 shrink-0', toast.tone === 'success' && 'text-primary', toast.tone === 'info' && 'text-violet')} />
              <p className="min-w-0 flex-1">{toast.text}</p>
              <button type="button" onClick={() => dismiss(toast.id)} aria-label={i18n.t('common.close')} className="rounded-full p-0.5 text-ink-3 hover:text-ink">
                <X aria-hidden className="size-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext>
  )
}
