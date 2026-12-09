import { cn } from '@/lib/cn'
import { Select } from './Input'

export interface SortOption {
  value: string
  label: string
}

export interface SortSelectProps {
  value: string
  options: SortOption[]
  onChange: (value: string) => void
  className?: string
  label?: string
}

/** A labelled "Sort by" picker for card and list layouts that have no table header to click. */
export function SortSelect({ value, options, onChange, className, label = 'Sort by' }: SortSelectProps) {
  return (
    <label className={cn('inline-flex items-center gap-2 text-sm text-fg-muted', className)}>
      <span className="whitespace-nowrap">{label}</span>
      <Select aria-label={label} className="h-9 w-52" value={value} options={options} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
