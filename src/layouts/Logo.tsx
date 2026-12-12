import { cn } from '@/lib/cn'

/**
 * The MSP-CU mark, as supplied (a tile with its own dark background), plus the wordmark.
 * The tile is drawn with rounded corners and a hairline ring so it reads as one deliberate
 * mark on both themes instead of a dark square sitting in the bar. The supplied image is
 * 200px, so it stays sharp at the 32px header size.
 */
export function Logo({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <img
        src="/brand/mark.png"
        alt=""
        width={32}
        height={32}
        aria-hidden="true"
        className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/15"
      />
      {!collapsed && (
        <span className="text-base font-semibold tracking-tight text-fg">
          MSP <span className="font-normal text-fg-muted">Platform</span>
        </span>
      )}
      {collapsed && <span className="sr-only">MSP Platform</span>}
    </span>
  )
}
