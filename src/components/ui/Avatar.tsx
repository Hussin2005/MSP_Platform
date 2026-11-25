import { cn } from '@/lib/cn'
import { initials } from '@/utils/format'

export function Avatar({ name, src, size = 'md', className }: { name: string; src?: string | null; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const dims = size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-sm'
  if (src) return <img src={src} alt={name} className={cn('rounded-full object-cover', dims, className)} />
  return (
    <span role="img" aria-label={name} className={cn('inline-flex select-none items-center justify-center rounded-full bg-brand font-semibold text-brand-fg', dims, className)}>
      {initials(name)}
    </span>
  )
}
