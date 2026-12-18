import type { LucideIcon } from 'lucide-react'
import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

export function EmptyState({ icon: Icon = Inbox, title, children }: { icon?: LucideIcon; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-inset text-ink-3">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      {children && <div className="max-w-sm text-xs text-ink-2">{children}</div>}
    </div>
  )
}
