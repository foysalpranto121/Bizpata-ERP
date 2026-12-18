import { CircleAlert, PlugZap, RotateCw } from 'lucide-react'
import { ApiError } from '@/api/client'
import { errorMessage } from '@/api/errorMessage'
import { useI18n } from '@/i18n/context'
import { Button } from './Button'

interface ErrorCardProps {
  error: unknown
  onRetry?: () => void
  retrying?: boolean
}

/** What a panel shows instead of its content when its request fails. */
export function ErrorCard({ error, onRetry, retrying }: ErrorCardProps) {
  const i18n = useI18n()
  const { t } = i18n
  const switchedOff = error instanceof ApiError && (error.code === 'MODULE_OFF' || error.code === 'AI_OFF')
  const Icon = switchedOff ? PlugZap : CircleAlert

  return (
    <div role="alert" className="tile flex flex-1 flex-col items-start gap-3 bg-inset p-4">
      <div className="flex items-start gap-2 text-sm text-ink-2">
        <Icon aria-hidden className={switchedOff ? 'mt-0.5 size-4 shrink-0 text-ink-3' : 'mt-0.5 size-4 shrink-0 text-danger'} />
        <p>{errorMessage(error, i18n)}</p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          <RotateCw aria-hidden className={retrying ? 'size-3.5 animate-spin' : 'size-3.5'} />
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}
