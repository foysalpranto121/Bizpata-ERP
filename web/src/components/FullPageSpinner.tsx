import { LoaderCircle } from 'lucide-react'
import { useI18n } from '@/i18n/context'

export function FullPageSpinner() {
  const { t } = useI18n()
  return (
    <div className="grid min-h-dvh place-items-center" role="status">
      <LoaderCircle aria-label={t('common.loading')} className="size-8 animate-spin text-brand" />
    </div>
  )
}
