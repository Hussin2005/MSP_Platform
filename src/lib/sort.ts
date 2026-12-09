/**
 * Sorting shared by every list: the sortable column headers of DataTable and the "Sort by"
 * pickers on card lists. One comparator, so a table and a card list always agree on the order.
 */

export type SortDirection = 'asc' | 'desc'

/** The active sort: which column, and which way. */
export interface SortState {
  key: string
  direction: SortDirection
}

export type SortValue = string | number | boolean | Date | null | undefined
export type SortAccessors<T> = Record<string, (row: T) => SortValue>

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Blank values (null, undefined, empty string) always sort last, whichever direction is active. */
export function isEmptySortValue(value: SortValue): boolean {
  return value === null || value === undefined || value === ''
}

function timeOf(value: SortValue): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value === 'string' && /\d{4}-\d{2}-\d{2}/.test(value)) {
    const t = Date.parse(value)
    return Number.isNaN(t) ? null : t
  }
  return null
}

/** Compare two non-blank values: numbers numerically, dates chronologically, everything else as text. */
export function compareSortValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? -1 : 1
  const ta = timeOf(a)
  const tb = timeOf(b)
  if (ta !== null && tb !== null) return ta - tb
  return collator.compare(String(a), String(b))
}

/** Sort a copy of the rows by one accessor. No sort (or an unknown key) leaves the order untouched. */
export function sortRows<T>(rows: T[], accessors: SortAccessors<T>, sort: SortState | null | undefined): T[] {
  if (!sort) return rows
  const get = accessors[sort.key]
  if (!get) return rows
  const sign = sort.direction === 'desc' ? -1 : 1
  return [...rows].sort((x, y) => {
    const a = get(x)
    const b = get(y)
    const aBlank = isEmptySortValue(a)
    const bBlank = isEmptySortValue(b)
    if (aBlank || bBlank) return aBlank && bBlank ? 0 : aBlank ? 1 : -1
    return compareSortValues(a, b) * sign
  })
}

/**
 * The sort state after clicking a header: a new column starts at its own first direction,
 * and clicking the active column flips it.
 */
export function nextSort(current: SortState | null | undefined, key: string, first: SortDirection = 'asc'): SortState {
  if (current && current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  return { key, direction: first }
}

/** "Newest first" style labels for a two-state sort picker. */
export function directionLabel(direction: SortDirection, asc: string, desc: string): string {
  return direction === 'asc' ? asc : desc
}
