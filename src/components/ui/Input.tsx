import { forwardRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { ChevronDownIcon } from '../icons'

const base =
  'w-full rounded-md border bg-surface text-fg placeholder:text-fg-subtle transition-colors ' +
  'hover:border-fg-subtle focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:opacity-60'
const state = (invalid?: boolean) => (invalid ? 'border-danger' : 'border-border-strong')

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
  leadingIcon?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ invalid, leadingIcon, className, ...rest }, ref) {
  if (leadingIcon) {
    return (
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-fg-subtle">{leadingIcon}</span>
        <input ref={ref} className={cn(base, state(invalid), 'h-10 ps-10 pe-3 text-sm', className)} {...rest} />
      </div>
    )
  }
  return <input ref={ref} className={cn(base, state(invalid), 'h-10 px-3 text-sm', className)} {...rest} />
})

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ invalid, className, rows = 4, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={cn(base, state(invalid), 'px-3 py-2 text-sm', className)} {...rest} />
})

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean
  options: { value: string; label: string; disabled?: boolean }[]
  placeholder?: string
}

/** Native select (best accessibility and mobile behaviour) with consistent styling. */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ invalid, options, placeholder, className, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} className={cn(base, state(invalid), 'h-10 appearance-none ps-3 pe-9 text-sm', className)} {...rest}>
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-fg-subtle">
        <ChevronDownIcon width={16} height={16} />
      </span>
    </div>
  )
})

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox({ label, className, ...rest }, ref) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-sm text-fg', className)}>
      <input ref={ref} type="checkbox" className="h-4 w-4 rounded border-border-strong accent-[rgb(var(--brand))]" {...rest} />
      {label}
    </label>
  )
})
