import { cn } from '@/lib/cn'

/** Placeholder wordmark until branding is provided. */
export function Logo({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-fg" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 22V10l5 7 5-7v12M23 10v12" />
        </svg>
      </span>
      {!collapsed && (
        <span className="text-base font-semibold tracking-tight text-fg">
          MSP <span className="font-normal text-fg-muted">Platform</span>
        </span>
      )}
      {collapsed && <span className="sr-only">MSP Platform</span>}
    </span>
  )
}
