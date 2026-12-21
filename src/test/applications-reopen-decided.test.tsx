import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The review page reads one application, its notes and its history; every call goes through `rpc` or a table read. */
const rpc = vi.hoisted(() => vi.fn())

/** Chainable, awaitable stand-in for Supabase table reads. */
const makeRead = () => {
  const read: Record<string, unknown> = {}
  read.select = () => read
  read.eq = () => read
  read.order = () => read
  read.then = (resolve: (v: { data: unknown[]; error: null }) => unknown) => resolve({ data: [], error: null })
  return read
}
const emptyRead = makeRead()

vi.mock('@/services/db', () => ({
  db: () => ({ rpc, from: () => emptyRead }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))

/** The reviewer signed in: an instructor of the track unless a test says otherwise. */
const auth = vi.hoisted(() => ({ role: 'instructor' as 'admin' | 'instructor' }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { userId: 'u1', isOwner: false, role: auth.role } }) }))

const { ApplicationDetailPage } = await import('@/pages/applications/ApplicationDetailPage')
const { ToastProvider } = await import('@/features/toast/ToastProvider')

/** The application as list_applications returns it; only the fields the page reads are filled. */
const application = (status: string) => ({
  id: 'a1',
  track_id: 't1',
  track_title: 'AI Track',
  student_id: 's1',
  student_name: 'haneen',
  student_email: 'haneen@example.com',
  student_phone: '01203268749',
  university: 'Cairo University',
  department: 'CS',
  statement: 'I want to join',
  status,
  interview_at: null,
  interview_location: null,
  decided_by: status === 'accepted' || status === 'rejected' ? 'i1' : null,
  decided_by_name: status === 'accepted' || status === 'rejected' ? 'an instructor' : null,
  decided_at: status === 'accepted' || status === 'rejected' ? '2026-12-18T20:17:10Z' : null,
  decision_note: null,
  created_at: '2026-12-16T13:01:01Z',
  has_prior_activity: false,
  prior_activity_details: null,
  comments: 'N/A',
  academic_year: 'Second year',
  experience: 'A student activity',
  status_changed_at: '2026-12-18T20:17:10Z',
})

let current = application('rejected')

beforeEach(() => {
  rpc.mockReset()
  auth.role = 'instructor'
  current = application('rejected')
  rpc.mockImplementation(async (name: string) =>
    name === 'list_applications' ? { data: [current], error: null } : { data: null, error: null },
  )
})

const page = () =>
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/admin/applications/a1']}>
        <Routes>
          <Route path="/admin/applications/:id" element={<ApplicationDetailPage backTo="/admin/applications" />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )

const reopenCalls = () => rpc.mock.calls.filter((c) => c[0] === 'set_application_pending')

describe('Reopening a decided application', () => {
  it('is not offered to an instructor on a rejected application', async () => {
    page()
    expect(await screen.findByText('haneen')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reopen as pending' })).not.toBeInTheDocument()
    // The old, always-failing "Back to pending" button is gone from decided applications.
    expect(screen.queryByRole('button', { name: 'Back to pending' })).not.toBeInTheDocument()
  })

  it('is offered to an administrator on a rejected application and reopens it', async () => {
    auth.role = 'admin'
    const user = userEvent.setup()
    page()

    const button = await screen.findByRole('button', { name: 'Reopen as pending' })
    await user.click(button)

    expect(await screen.findByText(/the rejection is undone and the track is open to them again/i)).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'Reopen as pending' })
    await user.click(buttons[buttons.length - 1])

    await waitFor(() => expect(reopenCalls()).toHaveLength(1))
    expect(reopenCalls()[0][1]).toEqual({ _application: 'a1' })
  })

  it('warns an administrator that reopening an accepted application ends the enrollment', async () => {
    auth.role = 'admin'
    current = application('accepted')
    const user = userEvent.setup()
    page()

    await user.click(await screen.findByRole('button', { name: 'Reopen as pending' }))
    expect(await screen.findByText(/their enrollment in AI Track ends, so they lose access to the track/i)).toBeInTheDocument()
  })

  it('keeps Back to pending for an instructor while an interview is only scheduled', async () => {
    current = application('interview_scheduled')
    page()
    expect(await screen.findByRole('button', { name: 'Back to pending' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reopen as pending' })).not.toBeInTheDocument()
  })
})
