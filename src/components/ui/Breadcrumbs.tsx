import { Link } from 'react-router-dom'
import { ChevronRightIcon } from '../icons'
import type { Crumb } from '@/types/nav'

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  if (items.length === 0) return null
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-fg-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1
          return (
            <li key={`${c.label}-${i}`} className="inline-flex items-center gap-1">
              {c.to && !last ? (
                <Link to={c.to} className="rounded hover:text-fg hover:underline">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? 'page' : undefined} className={last ? 'font-medium text-fg' : undefined}>
                  {c.label}
                </span>
              )}
              {!last && <ChevronRightIcon width={14} height={14} className="text-fg-subtle" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
