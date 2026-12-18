import clsx from 'clsx'
import { CircleAlert, Minus, Plus } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { errorMessage } from '@/api/errorMessage'
import { useI18n } from '@/i18n/context'
import { toAsciiDigits } from '@/i18n/format'
import { inputClass, labelClass } from './styles'

interface ShellProps {
  label: ReactNode
  error?: string
  hint?: ReactNode
  required?: boolean
  className?: string
  children: (control: { id: string; describedBy?: string; invalid: boolean }) => ReactNode
}

/** Label above, hint or error below, all wired to the control for screen readers. */
function FieldShell({ label, error, hint, required, className, children }: ShellProps) {
  const id = useId()
  const hintId = hint && !error ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className={clsx('flex min-w-0 flex-col gap-1', className)}>
      <label htmlFor={id} className={labelClass}>
        {label}
        {required && (
          <span aria-hidden className="text-danger">
            {' '}*
          </span>
        )}
      </label>
      {children({ id, describedBy: hintId ?? errorId, invalid: !!error })}
      {hintId && (
        <p id={hintId} className="text-[11px] text-ink-3">
          {hint}
        </p>
      )}
      {errorId && (
        <p id={errorId} className="text-[11px] font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

interface TextFieldProps {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: ReactNode
  required?: boolean
  className?: string
  type?: 'text' | 'search' | 'tel' | 'email' | 'date' | 'month' | 'time' | 'password' | 'number'
  placeholder?: string
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'search'
  /** Shown inside the box on the left, e.g. "৳". */
  prefix?: string
  suffix?: string
  disabled?: boolean
  readOnly?: boolean
  autoFocus?: boolean
  min?: string
  max?: string
  maxLength?: number
  autoComplete?: string
}

export function TextField({ label, error, hint, required, className, prefix, suffix, onChange, ...input }: TextFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <div className="relative flex items-center">
          {prefix && <span className="pointer-events-none absolute left-3 text-[13px] text-ink-3">{prefix}</span>}
          <input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            required={required}
            onChange={(e) => onChange(e.target.value)}
            className={clsx(inputClass, prefix && 'pl-7', suffix && 'pr-12', input.type === 'date' && 'tabular')}
            {...input}
          />
          {suffix && <span className="pointer-events-none absolute right-3 text-xs text-ink-3">{suffix}</span>}
        </div>
      )}
    </FieldShell>
  )
}

/** Taka box: the screen keeps the typed text and turns it into poisha with parseTakaInput. */
export function MoneyField(props: Omit<TextFieldProps, 'prefix' | 'inputMode' | 'type'>) {
  return <TextField {...props} prefix="৳" inputMode="decimal" />
}

export interface Option {
  value: string
  label: string
  disabled?: boolean
}

interface SelectFieldProps {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  options: Option[]
  /** First, empty choice such as "Choose…". */
  placeholder?: string
  error?: string
  hint?: ReactNode
  required?: boolean
  disabled?: boolean
  className?: string
}

export function SelectField({ label, value, onChange, options, placeholder, error, hint, required, disabled, className }: SelectFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          required={required}
          disabled={disabled}
          className={clsx(inputClass, 'pr-8')}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  )
}

interface TextAreaFieldProps {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  error?: string
  hint?: ReactNode
  required?: boolean
  rows?: number
  placeholder?: string
  className?: string
  maxLength?: number
}

export function TextAreaField({ label, value, onChange, error, hint, required, rows = 3, placeholder, className, maxLength }: TextAreaFieldProps) {
  return (
    <FieldShell label={label} error={error} hint={hint} required={required} className={className}>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          value={value}
          rows={rows}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          required={required}
          className={clsx(inputClass, 'h-auto py-2 leading-snug')}
        />
      )}
    </FieldShell>
  )
}

interface CheckboxFieldProps {
  label: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  hint?: ReactNode
  disabled?: boolean
  className?: string
}

export function CheckboxField({ label, checked, onChange, hint, disabled, className }: CheckboxFieldProps) {
  return (
    <label className={clsx('flex items-start gap-2 text-[13px]', disabled ? 'text-ink-3' : 'cursor-pointer', className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-[11px] text-ink-3">{hint}</span>}
      </span>
    </label>
  )
}

/** Two columns on wider screens, one on phones. */
export function FormGrid({ children, cols = 2, className }: { children: ReactNode; cols?: 2 | 3 | 4; className?: string }) {
  return (
    <div
      className={clsx(
        'grid gap-3',
        cols === 2 && 'sm:grid-cols-2',
        cols === 3 && 'sm:grid-cols-2 lg:grid-cols-3',
        cols === 4 && 'sm:grid-cols-2 lg:grid-cols-4',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** The answer from a failed save, in the officer's language. */
export function FormError({ error, className }: { error: unknown; className?: string }) {
  const i18n = useI18n()
  if (!error) return null
  return (
    <p role="alert" className={clsx('flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[13px] text-danger', className)}>
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{typeof error === 'string' ? error : errorMessage(error, i18n)}</span>
    </p>
  )
}

interface QtyStepperProps {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  /** Accessible name, e.g. "Packets of Chili Ulka F1 10 g". */
  label: string
  disabled?: boolean
  size?: 'sm' | 'md'
}

/** Minus, typed number, plus (FR-FLD-02, FR-AVL-04). Bangla digits may be typed. */
export function QtyStepper({ value, onChange, min = 0, max, label, disabled, size = 'md' }: QtyStepperProps) {
  const { t, fmt } = useI18n()
  const [text, setText] = useState<string | null>(null)
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(max, n))
  const commit = (raw: string) => {
    setText(null)
    const n = Number.parseInt(toAsciiDigits(raw), 10)
    if (Number.isFinite(n)) onChange(clamp(n))
  }
  const button = clsx(
    'grid shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:bg-inset hover:text-ink disabled:opacity-40',
    size === 'sm' ? 'size-6' : 'size-7',
  )
  return (
    <div role="group" aria-label={label} className="inline-flex items-center gap-1">
      <button type="button" className={button} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))} aria-label={t('common.less')}>
        <Minus aria-hidden className="size-3.5" />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        disabled={disabled}
        value={text ?? fmt.digits(value)}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && commit(e.currentTarget.value)}
        className={clsx(
          'tabular rounded-lg border border-line bg-surface text-center text-[13px] font-semibold focus:border-brand',
          size === 'sm' ? 'h-6 w-12' : 'h-7 w-14',
        )}
      />
      <button type="button" className={button} disabled={disabled || (max !== undefined && value >= max)} onClick={() => onChange(clamp(value + 1))} aria-label={t('common.more')}>
        <Plus aria-hidden className="size-3.5" />
      </button>
    </div>
  )
}
