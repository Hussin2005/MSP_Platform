import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DataTable, type Column } from '@/components/ui'
import { sortRows, type SortState } from '@/lib/sort'

interface Row { id: string; name: string; when: string | null; score: number }
const rows: Row[] = [
  { id: '1', name: 'Item 10', when: '2026-12-03T10:00:00Z', score: 3 },
  { id: '2', name: 'Item 2', when: '2026-12-01T10:00:00Z', score: 9 },
  { id: '3', name: 'item 1', when: null, score: 1 },
]

const columns: Column<Row>[] = [
  { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => r.name },
  { key: 'when', header: 'When', sortValue: (r) => r.when, sortFirst: 'desc', cell: (r) => r.when ?? '-' },
  { key: 'score', header: 'Score', sortValue: (r) => r.score, cell: (r) => String(r.score) },
  { key: 'plain', header: 'Plain', cell: () => 'fixed' },
]

interface Extra { manualSort?: boolean; sort?: SortState | null; onSortChange?: (s: SortState) => void }
const table = (extra: Extra = {}) =>
  render(<DataTable caption="Rows" columns={columns} rows={rows} rowKey={(r) => r.id} {...extra} />)

/** The cells of one column, in the order the rows are shown. */
const columnText = (index: number) =>
  screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[index].textContent)

describe('sortRows', () => {
  it('compares text with numbers in it as numbers', () => {
    const out = sortRows(rows, { name: (r) => r.name }, { key: 'name', direction: 'asc' })
    expect(out.map((r) => r.name)).toEqual(['item 1', 'Item 2', 'Item 10'])
  })

  it('sorts dates chronologically and keeps blanks at the end in both directions', () => {
    const asc = sortRows(rows, { when: (r) => r.when }, { key: 'when', direction: 'asc' })
    expect(asc.map((r) => r.when)).toEqual(['2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z', null])
    const desc = sortRows(rows, { when: (r) => r.when }, { key: 'when', direction: 'desc' })
    expect(desc.map((r) => r.when)).toEqual(['2026-12-03T10:00:00Z', '2026-12-01T10:00:00Z', null])
  })

  it('leaves the order alone when there is no sort or the column is unknown', () => {
    expect(sortRows(rows, {}, null)).toBe(rows)
    expect(sortRows(rows, { name: (r) => r.name }, { key: 'nope', direction: 'asc' })).toBe(rows)
  })
})

describe('DataTable sorting', () => {
  it('keeps the given order until a sortable heading is clicked', () => {
    table()
    expect(columnText(0)).toEqual(['Item 10', 'Item 2', 'item 1'])
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'none')
  })

  it('sorts ascending on the first click and flips on the second', async () => {
    table()
    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(columnText(0)).toEqual(['item 1', 'Item 2', 'Item 10'])
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending')
    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(columnText(0)).toEqual(['Item 10', 'Item 2', 'item 1'])
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending')
  })

  it('starts a date column newest first and keeps the blank date last', async () => {
    table()
    await userEvent.click(screen.getByRole('button', { name: 'When' }))
    expect(columnText(1)).toEqual(['2026-12-03T10:00:00Z', '2026-12-01T10:00:00Z', '-'])
    expect(screen.getByRole('columnheader', { name: 'When' })).toHaveAttribute('aria-sort', 'descending')
  })

  it('sorts numbers by value, not by text', async () => {
    table()
    await userEvent.click(screen.getByRole('button', { name: 'Score' }))
    expect(columnText(2)).toEqual(['1', '3', '9'])
  })

  it('offers no sort on a column without a sort value', () => {
    table()
    expect(within(screen.getByRole('columnheader', { name: 'Plain' })).queryByRole('button')).toBeNull()
  })

  it('reports the sort instead of reordering when the rows are already sorted elsewhere', async () => {
    const onSortChange = vi.fn()
    table({ manualSort: true, sort: null, onSortChange })
    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', direction: 'asc' })
    expect(columnText(0)).toEqual(['Item 10', 'Item 2', 'item 1'])
  })
})
