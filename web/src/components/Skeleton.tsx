import clsx from 'clsx'

/** A grey placeholder block shown while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('animate-pulse rounded-[var(--radius-tile)] bg-inset', className)} />
}
