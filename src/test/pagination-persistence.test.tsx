import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPersistedState } from '@/hooks/usePersistedState'

/** listUsers / listApplications as the pages call them; the mocks record the page they were asked for. */
const mocks = vi.hoisted(() => ({ listUsers: vi.fn(), listApplications: vi.fn(), listLegacyApplications: vi.fn() }))

vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { userId: 'admin-1', isOwner: false, role: 'admin' } }) }))
vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

vi.mock('@/services/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin')>()
  return {
    ...actual,
    listUsers: mocks.listUsers,
    listTrackOptions: vi.fn(async () => [{ id: 't1', title: 'Alpha Track', status: 'published' }]),
    listInvites: vi.fn(async () => []),
  }
})

vi.mock('@/services/applications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/applications')>()
  return { ...actual, listApplications: mocks.listApplications, listLegacyApplications: mocks.listLegacyApplications }
})

const { AdminUsersPage } = await import('@/pages/admin/AdminUsersPage')
const { ApplicationsListPage } = await import('@/pages/applications/ApplicationsListPage')

const usersPage = () => (
  <MemoryRouter>
    <AdminUsersPage />
  </MemoryRouter>
)

const applicationsPage = () => (
  <MemoryRouter initialEntries={['/admin/applications']}>
    <ApplicationsListPage basePath="/admin/applications" />
  </MemoryRouter>
)

/** A review application row; only the fields the list reads are filled. */
const application = (n: number) => ({
  id: `a${n}`,
  trackId: 't1',
  trackTitle: 'Alpha Track',
  studentId: `s${n}`,
  studentName: `student${n}`,
  studentEmail: `student${n}@example.com`,
  studentPhone: `0100000${String(n).padStart(4, '0')}`,
  status: 'pending' as const,
  interviewAt: null,
  createdAt: '2026-12-01T10:00:00Z',
  statusChangedAt: '2026-12-01T10:00:00Z',
})

/** A user row; only the fields the table reads are filled. */
const user = (n: number) => ({
  id: `u${n}`,
  email: `user${n}@example.com`,
  fullName: `User ${n}`,
  username: `user${n}`,
  role: 'student' as const,
  isActive: true,
  isOwner: false,
  emailConfirmed: true,
  profileCompleted: true,
  createdAt: '2026-12-01T10:00:00Z',
  lastSignInAt: null,
})

/** The page numbers the pages asked the database for, oldest first. */
const askedPages = () => mocks.listUsers.mock.calls.map((c) => c[2])

beforeEach(() => {
  clearPersistedState()
  mocks.listUsers.mockReset()
  mocks.listUsers.mockImplementation(async (_search: string, _filters: unknown, page: number) => ({ users: [user(page * 10 + 1)], total: 25 }))
  mocks.listApplications.mockReset()
  mocks.listApplications.mockResolvedValue(Array.from({ length: 25 }, (_, i) => application(i + 1)))
  mocks.listLegacyApplications.mockReset()
  mocks.listLegacyApplications.mockResolvedValue([])
})

describe('remembered list pages', () => {
  it('keeps the users page after the page is left and opened again', async () => {
    const first = render(usersPage())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 2' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(askedPages().at(-1)).toBe(2))
    first.unmount()

    render(usersPage())
    await waitFor(() => expect(askedPages().at(-1)).toBe(2))
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the applications page, so the same rows are on screen after a refresh', async () => {
    const first = render(applicationsPage())
    await waitFor(() => expect(screen.getByText('student1')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(screen.getByText('student11')).toBeInTheDocument())
    expect(screen.queryByText('student1')).not.toBeInTheDocument()
    first.unmount()

    render(applicationsPage())
    await waitFor(() => expect(screen.getByText('student11')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
  })

  it('goes back to the first page when a filter changes the list', async () => {
    render(applicationsPage())
    await waitFor(() => expect(screen.getByText('student1')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(screen.getByText('student11')).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'pending' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page'))
    expect(screen.getByText('student1')).toBeInTheDocument()
  })

  it('opens the last real page when the remembered page no longer exists', async () => {
    // Two pages of applications, but the remembered page is the third.
    mocks.listApplications.mockResolvedValue(Array.from({ length: 12 }, (_, i) => application(i + 1)))
    window.sessionStorage.setItem('msp.ui.admin.applications.page', '3')

    render(applicationsPage())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page'))
    expect(screen.getByText('student11')).toBeInTheDocument()
    expect(window.sessionStorage.getItem('msp.ui.admin.applications.page')).toBe('2')
  })

  it('opens the last real users page when the remembered page no longer exists', async () => {
    mocks.listUsers.mockImplementation(async (_search: string, _filters: unknown, page: number) => ({
      users: page > 2 ? [] : [user(page * 10 + 1)],
      total: 25,
    }))
    window.sessionStorage.setItem('msp.ui.admin.users.page', '7')

    render(usersPage())
    await waitFor(() => expect(askedPages().at(-1)).toBe(3))
    expect(screen.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page')
  })

  it('forgets the remembered page when someone signs out', async () => {
    const first = render(usersPage())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Page 2' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await waitFor(() => expect(askedPages().at(-1)).toBe(2))
    first.unmount()

    clearPersistedState()

    render(usersPage())
    await waitFor(() => expect(askedPages().at(-1)).toBe(1))
  })
})
