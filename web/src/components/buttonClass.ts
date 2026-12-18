import clsx from 'clsx'

export type Variant = 'primary' | 'danger' | 'outline' | 'ghost'
export type Size = 'sm' | 'md'

const variants: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-hover disabled:bg-primary/60',
  danger: 'bg-danger text-white hover:bg-danger-hover disabled:bg-danger/60',
  outline: 'border border-line bg-surface text-ink hover:bg-inset disabled:text-ink-3',
  ghost: 'text-ink-2 hover:bg-inset hover:text-ink disabled:text-ink-3',
}

const sizes: Record<Size, string> = {
  sm: 'h-7 px-3 text-xs',
  md: 'h-8 px-3.5 text-[13px]',
}

/** Class names for a pill button, for links that should look like buttons. */
export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string) {
  return clsx(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed',
    variants[variant],
    sizes[size],
    className,
  )
}
