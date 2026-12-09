import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { userFilterSummary } from '@/services/admin'

/** listUsers as the page calls it; the mock records the filters it was asked for. */
const mocks = vi.hoisted(() => ({ listUsers: vi.fn() }))

vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { userId: 'admin-1', isOwner: false } }) }))
vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

vi.mock('@/services/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin')>()
  return {
    ...actual,
    listUsers: mocks.listUsers,
    listTrackOptions: vi.fn(async () => [
      { id: 't1', title: 'Alpha Track', status: 'published' },
      { id: 't2', title: 'Beta Track', status: 'draft' },
    ]),
    listInvites: vi.fn(async () => []),
  }
})

const { AdminUsersPage } = await import('@/pages/admin/AdminUsersPage')

describe('userFilterSummary', () => {
  it('says nothing when no filter is set', () => {
    expect(userFilterSummary({ role: null, trackId: null }, null)).toBeNull()
  })

  it('names a single role', () => {
    expect(userFilterSummary({ role: 'student', trackId: null }, null)).toBe('Students')
    expect(userFilterSummary({ role: 'instructor', trackId: null }, null)).toBe('Instructors')
    expect(userFilterSummary({ role: 'admin', trackId: null }, null)).toBe('Admins')
  })

  it('names the track and who is shown', () => {
    expect(userFilterSummary({ role: null, trackId: 't1' }, 'Alpha Track')).toBe('Instructors and students in Alpha Track')
    expect(userFilterSummary({ role: 'student', trackId: 't1' }, 'Alpha Track')).toBe('Students in Alpha Track')
  })

  it('describes the track filter before the track list has loaded', () => {
    expect(userFilterSummary({ role: null, trackId: 't1' }, null)).toBe('Instructors and students')
  })
})

describe('admin users filters', () => {
  beforeEach(() => {
    mocks.listUsers.mockReset()
    mocks.listUsers.mockResolvedValue({ users: [], total: 0 })
  })

  it('starts with no filter', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    await waitFor(() => expect(mocks.listUsers).toHaveBeenCalledWith('', { role: null, trackId: null }, 1, 10, null))
  })

  it('asks for one role only', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    await waitFor(() => expect(mocks.listUsers).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'instructor' } })
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('', { role: 'instructor', trackId: null }, 1, 10, null))
    expect(await screen.findByText(/Instructors \(0 accounts\)/)).toBeInTheDocument()
  })

  it('asks for the instructors and students of one track', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    await waitFor(() => expect(screen.getByLabelText('Filter by track')).not.toBeDisabled())
    fireEvent.change(screen.getByLabelText('Filter by track'), { target: { value: 't2' } })
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('', { role: null, trackId: 't2' }, 1, 10, null))
    expect(await screen.findByText(/Instructors and students in Beta Track/)).toBeInTheDocument()
  })

  it('combines both filters and clears them again', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    await waitFor(() => expect(screen.getByLabelText('Filter by track')).not.toBeDisabled())
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'student' } })
    fireEvent.change(screen.getByLabelText('Filter by track'), { target: { value: 't1' } })
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('', { role: 'student', trackId: 't1' }, 1, 10, null))
    expect(await screen.findByText(/Students in Alpha Track/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('', { role: null, trackId: null }, 1, 10, null))
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it('keeps the search text when a filter changes', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    await waitFor(() => expect(mocks.listUsers).toHaveBeenCalled())
    fireEvent.change(screen.getByLabelText('Search users'), { target: { value: 'sara' } })
    fireEvent.submit(screen.getByRole('search'))
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('sara', { role: null, trackId: null }, 1, 10, null))
    fireEvent.change(screen.getByLabelText('Filter by role'), { target: { value: 'student' } })
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith('sara', { role: 'student', trackId: null }, 1, 10, null))
  })
})
