import { useState, type HTMLAttributes, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from 'react'
import { cn } from '@/lib/cn'
import { nextSort, sortRows, type SortAccessors, type SortDirection, type SortState, type SortValue } from '@/lib/sort'
import { SortAscIcon, SortDescIcon, SortIcon } from '../icons'
import { EmptyState } from './EmptyState'
import { Skeleton } from './Skeleton'

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /**
   * Makes the column sortable: clicking its header sorts the table by this value.
   * Return the value to compare (text, number, ISO date or boolean), never formatted text.
   */
  sortValue?: (row: T) => SortValue
  /** Which way the first click sorts. Dates and numbers usually read best newest/highest first. */
  sortFirst?: SortDirection
  /** Accessible name for the sort button when the header is not plain text. */
  sortLabel?: string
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
  /** The order to start with, before anyone clicks a header. */
  defaultSort?: SortState | null
  /** Pass with onSortChange to sort the rows yourself (needed when you paginate before rendering). */
  sort?: SortState | null
  onSortChange?: (sort: SortState) => void
  /** The rows are already in the right order (the server sorted them): show the headers, never reorder. */
  manualSort?: boolean
}

const alignClass = { start: 'text-start', end: 'text-end', center: 'text-center' }

function ariaSort(sort: SortState | null | undefined, key: string): 'ascending' | 'descending' | 'none' {
  if (!sort || sort.key !== key) return 'none'
  return sort.direction === 'asc' ? 'ascending' : 'descending'
}

/** Presentational data table with loading and empty states. Scrolls horizontally on small screens. */
export function DataTable<T>({ columns, rows, rowKey, caption, loading, emptyTitle = 'Nothing here yet', emptyDescription, className, defaultSort = null, sort, onSortChange, manualSort = false }: DataTableProps<T>) {
  const [ownSort, setOwnSort] = useState<SortState | null>(defaultSort)
  const active = sort === undefined ? ownSort : sort
  const accessors: SortAccessors<T> = {}
  for (const c of columns) if (c.sortValue) accessors[c.key] = c.sortValue
  const ordered = manualSort ? rows : sortRows(rows, accessors, active)

  function change(column: Column<T>) {
    const next = nextSort(active, column.key, column.sortFirst ?? 'asc')
    if (sort === undefined) setOwnSort(next)
    onSortChange?.(next)
  }

  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[32rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border">
            {columns.map((c) => (
              <Th key={c.key} className={cn(alignClass[c.align ?? 'start'], c.className)} aria-sort={c.sortValue ? ariaSort(active, c.key) : undefined}>
                {c.sortValue ? (
                  <button
                    type="button"
                    onClick={() => change(c)}
                    title={`Sort by ${c.sortLabel ?? (typeof c.header === 'string' ? c.header : c.key)}`}
                    className={cn(
                      'inline-flex items-center gap-1 rounded uppercase tracking-wide transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
                      active?.key === c.key && 'text-fg',
                    )}
                  >
                    <span>{c.header}</span>
                    {active?.key === c.key ? (
                      active.direction === 'asc' ? <SortAscIcon width={12} height={12} /> : <SortDescIcon width={12} height={12} />
                    ) : (
                      <SortIcon width={12} height={12} className="text-fg-subtle" />
                    )}
                  </button>
                ) : (
                  c.header
                )}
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
            ordered.map((row) => (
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
