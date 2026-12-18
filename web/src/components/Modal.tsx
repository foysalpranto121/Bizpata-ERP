import clsx from 'clsx'
import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  /** Buttons along the bottom edge. */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** Slides in from the right edge (record details) instead of sitting in the middle. */
  side?: boolean
}

const WIDTH = { sm: 'sm:w-[420px]', md: 'sm:w-[560px]', lg: 'sm:w-[760px]', xl: 'sm:w-[1040px]' }

/**
 * A native <dialog>: focus stays inside, Esc and the dimmed backdrop close it, and its
 * content only renders while open (so forms start fresh each time).
 */
export function Modal({ open, onClose, title, description, children, footer, size = 'md', side = false }: ModalProps) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className={clsx(
        'max-w-none overflow-visible bg-transparent p-0 text-ink backdrop:bg-ink/35',
        side ? 'mt-0 mr-0 mb-0 ml-auto h-dvh max-h-none w-full sm:w-[600px]' : clsx('m-auto w-[calc(100%-1.5rem)] max-h-[calc(100dvh-1.5rem)]', WIDTH[size]),
      )}
    >
      {open && (
        <div
          className={clsx(
            'flex flex-col border border-line bg-surface',
            side ? 'h-full rounded-l-[var(--radius-card)]' : 'max-h-[calc(100dvh-1.5rem)] rounded-[var(--radius-card)]',
          )}
        >
          <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="font-display text-[17px] font-semibold">
                {title}
              </h2>
              {description && <div className="mt-0.5 text-xs text-ink-2">{description}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="-mr-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-inset hover:text-ink"
            >
              <X aria-hidden className="size-4" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}
