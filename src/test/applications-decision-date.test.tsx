import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The list page asks the database for the reviewer list and the imported (legacy) applications. */
const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/services/db', () => ({
  db: () => ({ rpc }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))

const { ApplicationsListPage } = await import('@/pages/applications/ApplicationsListPage')

/** One rejected application: applied Dec 1, rejected Dec 8. */
const rejected = {
  id: 'a1',
  track_id: 't1',
  track_title: 'AI Track',
  student_id: 's1',
  student_name: 'haneen',
  student_email: 'haneen@example.com',
  student_phone: null,
  university: null,
  department: null,
  statement: 'I want to join',
  status: 'rejected',
  interview_at: null,
  interview_location: null,
  decided_by: null,
  decided_by_name: 'admin',
  decided_at: '2026-12-08T19:32:26Z',
  decision_note: null,
  created_at: '2026-12-01T10:00:00Z',
  has_prior_activity: null,
  prior_activity_details: null,
  comments: null,
  academic_year: null,
  experience: null,
  status_changed_at: '2026-12-08T19:32:26Z',
}

const list = (rows: Record<string, unknown>[]) =>
  rpc.mockImplementation(async (name: string) =>
    name === 'list_legacy_applications' ? { data: [], error: null } : { data: rows, error: null },
  )

const page = () =>
  render(
    <MemoryRouter>
      <ApplicationsListPage basePath="/admin/applications" />
    </MemoryRouter>,
  )

beforeEach(() => {
  rpc.mockReset()
})

describe('Applications list date column', () => {
  it('shows the applied date when every status is listed', async () => {
    list([rejected])
    page()
    expect(await screen.findByText('haneen')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Applied' })).toBeInTheDocument()
    expect(screen.getByText('Dec 1, 2026')).toBeInTheDocument()
  })

  it('shows the rejection date instead of the applied date in the Rejected filter', async () => {
    list([rejected])
    page()
    await screen.findByText('haneen')
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'rejected')
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Decided' })).toBeInTheDocument())
    expect(screen.getByText('Dec 8, 2026')).toBeInTheDocument()
    expect(screen.queryByText('Dec 1, 2026')).not.toBeInTheDocument()
  })

  it('shows when the application was set to waiting in the Waiting filter', async () => {
    list([{ ...rejected, status: 'waiting', decided_at: null, status_changed_at: '2026-12-05T09:00:00Z' }])
    page()
    await screen.findByText('haneen')
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'waiting')
    await waitFor(() => expect(screen.getByText('Dec 5, 2026')).toBeInTheDocument())
  })

  it('shows the acceptance date in the Accepted filter', async () => {
    list([{ ...rejected, status: 'accepted', decided_at: '2026-12-09T08:15:00Z', status_changed_at: '2026-12-09T08:15:00Z' }])
    page()
    await screen.findByText('haneen')
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'accepted')
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Decided' })).toBeInTheDocument())
    expect(screen.getByText('Dec 9, 2026')).toBeInTheDocument()
  })
  it('orders the Rejected filter by decision date, newest first', async () => {
    list([
      { ...rejected, id: 'a1', student_name: 'older', status_changed_at: '2026-12-03T10:00:00Z', created_at: '2026-12-02T10:00:00Z' },
      { ...rejected, id: 'a2', student_name: 'newest', status_changed_at: '2026-12-09T10:00:00Z', created_at: '2026-11-20T10:00:00Z' },
      { ...rejected, id: 'a3', student_name: 'middle', status_changed_at: '2026-12-06T10:00:00Z', created_at: '2026-12-05T10:00:00Z' },
    ])
    page()
    await screen.findByText('older')
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'rejected')
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Decided' })).toBeInTheDocument())
    const names = screen.getAllByRole('link').map((a) => a.textContent).filter((t) => ['older', 'newest', 'middle'].includes(t ?? ''))
    expect(names).toEqual(['newest', 'middle', 'older'])
  })
})
