import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { Button } from './Button'
import { FormError } from './form'
import { Modal } from './Modal'

interface ConfirmDialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  confirmLabel: string
  variant?: 'primary' | 'danger'
  children?: ReactNode
  onConfirm: () => Promise<unknown>
}

/** "Sure?" before a change that needs no written reason; the server still logs it. */
export function ConfirmDialog({ open, onClose, title, description, confirmLabel, variant = 'primary', children, onConfirm }: ConfirmDialogProps) {
  const { t } = useI18n()
  const run = useMutation({ mutationFn: onConfirm, onSuccess: () => close() })
  function close() {
    run.reset()
    onClose()
  }
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button variant={variant} disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? t('common.saving') : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {children}
        <FormError error={run.error} />
      </div>
    </Modal>
  )
}
