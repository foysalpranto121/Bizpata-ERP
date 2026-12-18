import { createContext, useContext } from 'react'

export interface ToastApi {
  success: (text: string) => void
  /** Shows a thrown error in the officer's language. */
  error: (error: unknown) => void
  info: (text: string) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside <ToastProvider>')
  return value
}
