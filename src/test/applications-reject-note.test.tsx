import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The review page reads one application, its notes and its history; every call goes through `rpc` or a table read. */
const rpc = vi.hoisted(() => vi.fn())
const mockApplicationNotes = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))

/** Chainable, awaitable stand-in for Supabase table reads. */
const makeRead = (rows: () => unknown[]) => {
  const read: Record<string, unknown> = {}
  read.select = () => read
  read.eq = () => read
  read.order = () => read
  read.then = (resolve: (v: { data: unknown[]; error: null }) => unknown) => resolve({ data: rows() as unknown[], error: null })
  return read
}
const emptyRead = makeRead(() => [])
const notesRead = makeRead(() => mockApplicationNotes.rows)

vi.mock('@/services/db', () => ({
  db: () => ({
    rpc,
    from: (table: string) => table === 'application_notes' ? notesRead : emptyRead,
  }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))

/** The reviewer signed in: an instructor of the track unless a test says otherwise. */
const auth = vi.hoisted(() => ({ role: 'instructor' as 'admin' | 'instructor' }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { userId: 'i1', isOwner: false, role: auth.role } }) }))

const { ApplicationDetailPage } = await import('@/pages/applications/ApplicationDetailPage')
const { ToastProvider } = await import('@/features/toast/ToastProvider')

/** One pending application on a track the reviewer manages. */
const pending = {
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
  status: 'pending',
  interview_at: null,
  interview_location: null,
  decided_by: null,
  decided_by_name: null,
  decided_at: null,
  decision_note: null,
  created_at: '2026-12-01T10:00:00Z',
  has_prior_activity: false,
  prior_activity_details: null,
  comments: 'N/A',
  academic_year: 'Second year',
  experience: 'A student activity',
  status_changed_at: '2026-12-01T10:00:00Z',
}

beforeEach(() => {
  rpc.mockReset()
  auth.role = 'instructor'
  mockApplicationNotes.rows.length = 0
  rpc.mockImplementation(async (name: string) =>
    name === 'list_applications' ? { data: [pending], error: null } : { data: null, error: null },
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

/** Opens the reject dialog from the decision card and returns the dialog's own Reject button. */
async function openRejectDialog() {
  const user = userEvent.setup()
  page()
  const cardReject = (await screen.findAllByRole('button', { name: 'Reject' }))[0]
  await user.click(cardReject)
  const buttons = screen.getAllByRole('button', { name: 'Reject' })
  return { user, confirm: buttons[buttons.length - 1] }
}

const decideCalls = () => rpc.mock.calls.filter((c) => c[0] === 'decide_application')

describe('Rejecting an application', () => {
  it('asks for an interview note and sends nothing when it is empty', async () => {
    const { user, confirm } = await openRejectDialog()

    await user.click(confirm)

    expect(await screen.findByRole('alert')).toHaveTextContent('Write an interview note before rejecting this application.')
    expect(decideCalls()).toHaveLength(0)
  })

  it('treats an interview note of only spaces as empty', async () => {
    const { user, confirm } = await openRejectDialog()

    await user.type(screen.getByLabelText(/Interview note/), '   ')
    await user.click(confirm)

    expect(await screen.findByRole('alert')).toHaveTextContent('Write an interview note before rejecting this application.')
    expect(decideCalls()).toHaveLength(0)
  })

  it('rejects with the interview note and no message to the student', async () => {
    const { user, confirm } = await openRejectDialog()

    await user.type(screen.getByLabelText(/Interview note/), 'Did not answer the technical questions')
    await user.click(confirm)

    await waitFor(() => expect(decideCalls()).toHaveLength(1))
    expect(decideCalls()[0][1]).toEqual({
      _application: 'a1',
      _accept: false,
      _note: null,
      _internal_note: 'Did not answer the technical questions',
    })
  })

  it('rejects with both the interview note and a message to the student', async () => {
    const { user, confirm } = await openRejectDialog()

    await user.type(screen.getByLabelText(/Interview note/), 'No show for the interview')
    await user.type(screen.getByLabelText(/Note to the student/), 'We could not reach you for the interview.')
    await user.click(confirm)

    await waitFor(() => expect(decideCalls()).toHaveLength(1))
    expect(decideCalls()[0][1]).toMatchObject({
      _accept: false,
      _note: 'We could not reach you for the interview.',
      _internal_note: 'No show for the interview',
    })
  })
})

describe('Accepting an application', () => {
  it('asks for an interview note and sends nothing when it is empty', async () => {
    const user = userEvent.setup()
    page()

    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    const accepts = screen.getAllByRole('button', { name: 'Accept' })
    await user.click(accepts[accepts.length - 1])

    expect(await screen.findByRole('alert')).toHaveTextContent('Write an interview note before accepting this application.')
    expect(decideCalls()).toHaveLength(0)
  })

  it('accepts with the interview note', async () => {
    const user = userEvent.setup()
    page()

    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    await user.type(screen.getByLabelText(/Interview note/), 'Strong answers, joins the OC team')
    const accepts = screen.getAllByRole('button', { name: 'Accept' })
    await user.click(accepts[accepts.length - 1])

    await waitFor(() => expect(decideCalls()).toHaveLength(1))
    expect(decideCalls()[0][1]).toMatchObject({ _application: 'a1', _accept: true, _note: null, _internal_note: 'Strong answers, joins the OC team' })
  })
})

describe('Decision card notes', () => {
  it.each([
    ['accepted', 'Welcome to the track.'],
    ['rejected', 'We are unable to accept this application.'],
  ] as const)('shows the staff interview note separately from the student note for %s', async (status, studentNote) => {
    const decidedAt = '2026-12-17T20:00:00.000Z'
    const decidedApplication = {
      ...pending,
      status,
      decided_at: decidedAt,
      decided_by_name: 'reviewer',
      decision_note: studentNote,
    }
    rpc.mockImplementation(async (name: string) =>
      name === 'list_applications' ? { data: [decidedApplication], error: null } : { data: null, error: null },
    )
    mockApplicationNotes.rows.push({
      id: 'decision-note',
      author_id: 'reviewer-id',
      body: 'Strong interview answers and good fit.',
      created_at: decidedAt,
    })

    page()

    const interviewRegion = await screen.findByRole('region', { name: 'Interview note, staff only' })
    expect(within(interviewRegion).getByText('Instructors and admins only')).toBeInTheDocument()
    expect(within(interviewRegion).getByText('Strong interview answers and good fit.')).toBeInTheDocument()
    expect(within(interviewRegion).getByText("Only this track's instructors and admins can see it. The student never sees this note.")).toBeInTheDocument()

    const studentRegion = screen.getByRole('region', { name: 'Note to the student, shown to the student' })
    expect(within(studentRegion).getByText('Shown to the student')).toBeInTheDocument()
    expect(within(studentRegion).getByText(studentNote)).toBeInTheDocument()
  })

  it('does not mislabel an earlier interview note as the decision note', async () => {
    const decidedAt = '2026-12-17T20:00:00.000Z'
    const decidedApplication = {
      ...pending,
      status: 'rejected',
      decided_at: decidedAt,
      decision_note: null,
    }
    rpc.mockImplementation(async (name: string) =>
      name === 'list_applications' ? { data: [decidedApplication], error: null } : { data: null, error: null },
    )
    mockApplicationNotes.rows.push({
      id: 'earlier-note',
      author_id: 'reviewer-id',
      body: 'Earlier interview notes, not the rejection decision note.',
      created_at: '2026-12-16T20:00:00.000Z',
    })

    page()

    const interviewRegion = await screen.findByRole('region', { name: 'Interview note, staff only' })
    expect(within(interviewRegion).getByText('No interview note was recorded with this decision.')).toBeInTheDocument()
    expect(within(interviewRegion).queryByText('Earlier interview notes, not the rejection decision note.')).not.toBeInTheDocument()

    const studentRegion = screen.getByRole('region', { name: 'Note to the student, shown to the student' })
    expect(within(studentRegion).getByText('No note was sent to the student.')).toBeInTheDocument()
  })
})
