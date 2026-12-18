import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query'
import type { FormEvent, ReactNode } from 'react'
import { fieldErrors } from '@/api/errorMessage'
import { Button } from '@/components/Button'
import { FormError } from '@/components/form'
import { Modal } from '@/components/Modal'
import { useToast } from '@/components/toast'
import { useI18n } from '@/i18n/context'

interface FormModalProps<R> {
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  submitLabel: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  variant?: 'primary' | 'danger'
  /** Sends the form; a thrown API error stays on the form with its field messages. */
  onSubmit: () => Promise<R>
  success?: string | ((result: R) => string)
  invalidate?: QueryKey[]
  onDone?: (result: R) => void
  /** Keeps the dialog open after saving (e.g. to show a result). */
  stayOpen?: boolean
  disabled?: boolean
  /** Extra buttons on the left of the footer. */
  extra?: ReactNode
  children: (state: { errors: Record<string, string>; pending: boolean }) => ReactNode
}

/**
 * A dialog holding one form. Mount it only while open (`{adding && <FormModal …/>}`), so each
 * opening starts with fresh fields. Field problems from a 422 answer appear under their boxes.
 */
export function FormModal<R>({ onClose, title, description, submitLabel, size = 'md', variant = 'primary', onSubmit, success, invalidate, onDone, stayOpen, disabled, extra, children }: FormModalProps<R>) {
  const { t } = useI18n()
  const toast = useToast()
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: onSubmit,
    onSuccess: (result) => {
      for (const queryKey of invalidate ?? []) void queryClient.invalidateQueries({ queryKey })
      if (success) toast.success(typeof success === 'function' ? success(result) : success)
      onDone?.(result)
      if (!stayOpen) onClose()
    },
  })
  const errors = fieldErrors(save.error)
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!save.isPending) save.mutate()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      footer={
        <>
          {extra && <div className="mr-auto flex flex-wrap gap-2">{extra}</div>}
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant={variant} onClick={() => submit()} disabled={save.isPending || disabled}>
            {save.isPending ? t('common.saving') : submitLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        {children({ errors, pending: save.isPending })}
        {save.error && Object.keys(errors).length === 0 ? <FormError error={save.error} /> : null}
        {Object.keys(errors).length > 0 && <FormError error={t('error.VALIDATION')} />}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
