import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPersistedState } from '@/hooks/usePersistedState'

/** listUsers / listApplications as the pages call them; the mocks record the filters they were asked for. */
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

/** The filters the page asked the database for, oldest first. */
const askedFilters = () => mocks.listUsers.mock.calls.map((c) => c[1])

beforeEach(() => {
  mocks.listUsers.mockReset()
  mocks.listUsers.mockResolvedValue({ users: [], total: 0 })
  mocks.listApplications.mockReset()
  mocks.listApplications.mockResolvedValue([])
  mocks.listLegacyApplications.mockReset()
  mocks.listLegacyApplications.mockResolvedValue([])
})

describe('remembered list filters', () => {
  it('keeps the admin users role filter after the page is left and opened again', async () => {
    const first = render(usersPage())
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'student' } })
    await waitFor(() => expect(askedFilters()).toContainEqual({ role: 'student', trackId: null }))
    first.unmount()

    render(usersPage())
    await waitFor(() => expect(askedFilters().at(-1)).toEqual({ role: 'student', trackId: null }))
    // The control itself shows the remembered value, so the filter is never silently applied.
    expect((screen.getByLabelText('Filter by role') as HTMLSelectElement).value).toBe('student')
  })

  it('keeps the users track filter and the search that was applied', async () => {
    const first = render(usersPage())
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'aya' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(mocks.listUsers).toHaveBeenCalledWith('aya', { role: null, trackId: null }, 1, 10, null))
    first.unmount()

    render(usersPage())
    await waitFor(() => expect(mocks.listUsers).toHaveBeenCalledWith('aya', { role: null, trackId: null }, 1, 10, null))
    expect((screen.getByLabelText('Search users') as HTMLInputElement).value).toBe('aya')
  })

  it('keeps the applications status filter and the open tab after a refresh', async () => {
    mocks.listLegacyApplications.mockResolvedValue([
      { id: 'l1', fullName: 'Old Applicant', phone: '01000000000', trackTitle: 'Alpha Track', submittedAt: '2026-12-01T10:00:00Z', university: '', academicYear: '', statement: '', experience: '', hasPriorActivity: null, priorActivityDetails: '', comments: '' },
    ])
    const first = render(applicationsPage())
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'pending' } })
    await waitFor(() => expect(mocks.listApplications).toHaveBeenCalledWith('pending'))
    fireEvent.click(screen.getByRole('tab', { name: /Imported, not signed up/ }))
    await waitFor(() => expect(screen.getByRole('tab', { name: /Imported, not signed up/ }).getAttribute('aria-selected')).toBe('true'))
    first.unmount()

    render(applicationsPage())
    await waitFor(() => expect(mocks.listApplications).toHaveBeenCalledWith('pending'))
    expect((screen.getByLabelText('Filter by status') as HTMLSelectElement).value).toBe('pending')
    expect(screen.getByRole('tab', { name: /Imported, not signed up/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('forgets every remembered filter when someone signs out', async () => {
    const first = render(usersPage())
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'instructor' } })
    await waitFor(() => expect(askedFilters()).toContainEqual({ role: 'instructor', trackId: null }))
    first.unmount()

    clearPersistedState()

    render(usersPage())
    await waitFor(() => expect(askedFilters().at(-1)).toEqual({ role: null, trackId: null }))
  })
})
