import { cn } from '@/lib/cn'
import { ChevronLeftIcon, ChevronRightIcon } from '../icons'

export interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  className?: string
}

function pageList(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const out: (number | '…')[] = [1]
  const start = Math.max(2, page - 1)
  const end = Math.min(pages - 1, page + 1)
  if (start > 2) out.push('…')
  for (let p = start; p <= end; p++) out.push(p)
  if (end < pages - 1) out.push('…')
  out.push(pages)
  return out
}

export function Pagination({ page, pageSize, total, onPageChange, className }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const btn = 'inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm transition-colors disabled:opacity-40'
  return (
    <nav aria-label="Pagination" className={cn('flex flex-wrap items-center justify-between gap-3 px-4 py-3', className)}>
      <p className="text-sm text-fg-muted" aria-live="polite">
        Showing {from}–{to} of {total}
      </p>
      <ul className="flex items-center gap-1">
        <li>
          <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)} className={cn(btn, 'text-fg hover:bg-surface-2')}>
            <ChevronLeftIcon width={16} height={16} />
          </button>
        </li>
        {pageList(page, pages).map((p, i) =>
          p === '…' ? (
            <li key={`e${i}`} aria-hidden="true" className="px-1 text-fg-subtle">
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                aria-label={`Page ${p}`}
                aria-current={p === page ? 'page' : undefined}
                onClick={() => onPageChange(p)}
                className={cn(btn, p === page ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-surface-2')}
              >
                {p}
              </button>
            </li>
          ),
        )}
        <li>
          <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onPageChange(page + 1)} className={cn(btn, 'text-fg hover:bg-surface-2')}>
            <ChevronRightIcon width={16} height={16} />
          </button>
        </li>
      </ul>
    </nav>
  )
}
