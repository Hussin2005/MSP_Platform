import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { EmptyState } from './EmptyState'
import { Skeleton } from './Skeleton'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'start' | 'end' | 'center'
  className?: string
}

export interface DataTableProps<T> {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  caption: string
  loading?: boolean
  emptyTitle?: string
  emptyDescription?: string
  className?: string
}

const alignClass = { start: 'text-start', end: 'text-end', center: 'text-center' }

/** Presentational data table with loading and empty states. Scrolls horizontally on small screens. */
export function DataTable<T>({ columns, rows, rowKey, caption, loading, emptyTitle = 'Nothing here yet', emptyDescription, className }: DataTableProps<T>) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[32rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border">
            {columns.map((c) => (
              <Th key={c.key} className={cn(alignClass[c.align ?? 'start'], c.className)}>
                {c.header}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading &&
            Array.from({ length: 4 }, (_, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                {columns.map((c) => (
                  <Td key={c.key}>
                    <Skeleton className="h-4 w-3/4" />
                  </Td>
                ))}
              </tr>
            ))}
          {!loading &&
            rows.map((row) => (
              <tr key={rowKey(row)} className="border-b border-border transition-colors last:border-0 hover:bg-surface-2/60">
                {columns.map((c) => (
                  <Td key={c.key} className={cn(alignClass[c.align ?? 'start'], c.className)}>
                    {c.cell(row)}
                  </Td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {loading && <span className="sr-only" role="status">Loading</span>}
      {!loading && rows.length === 0 && <EmptyState title={emptyTitle} description={emptyDescription} />}
    </div>
  )
}

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('px-4 py-3 text-xs font-semibold uppercase tracking-wide text-fg-muted', className)} {...rest} />
}
export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 align-middle text-fg', className)} {...rest} />
}
export function TableToolbar({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3', className)} {...rest} />
}
