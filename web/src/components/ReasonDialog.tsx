import { useMutation } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/context'
import { Button } from './Button'
import { FormError, TextAreaField } from './form'
import { Modal } from './Modal'

interface ReasonDialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  confirmLabel: string
  variant?: 'primary' | 'danger'
  reasonLabel?: string
  /** Most changes need a reason for the change log (FR-PLT-05); a few make it optional. */
  optional?: boolean
  /** Extra fields shown above the reason box. */
  children?: ReactNode
  onConfirm: (reason: string) => Promise<unknown>
}

/** Asks "why?" before a change that the change log must explain (hold, cancel, reopen…). */
export function ReasonDialog({ open, onClose, title, description, confirmLabel, variant = 'primary', reasonLabel, optional, children, onConfirm }: ReasonDialogProps) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const save = useMutation({ mutationFn: onConfirm, onSuccess: () => close() })
  const missing = !optional && reason.trim().length < 3

  const close = () => {
    setReason('')
    setTouched(false)
    save.reset()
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
          <Button
            variant={variant}
            disabled={save.isPending}
            onClick={() => {
              setTouched(true)
              if (!missing) save.mutate(reason.trim())
            }}
          >
            {save.isPending ? t('common.saving') : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {children}
        <TextAreaField
          label={reasonLabel ?? t('f.reason')}
          value={reason}
          onChange={setReason}
          required={!optional}
          error={touched && missing ? t('common.reasonNeeded') : undefined}
          hint={t('common.reasonHint')}
        />
        <FormError error={save.error} />
      </div>
    </Modal>
  )
}
