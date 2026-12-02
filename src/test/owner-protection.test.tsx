import { MemoryRouter } from 'react-router-dom'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountControls, type AdminUser } from '@/services/admin'

/** The signed-in admin the page renders for; swapped per test. */
let viewer: { userId: string; isOwner: boolean } = { userId: 'admin-2', isOwner: false }

vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: viewer }) }))
vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const ownerRow: AdminUser = {
  id: 'owner-1', email: 'owner@msp.test', fullName: 'Platform Owner', username: 'owner', role: 'admin', isActive: true, isOwner: true,
  emailConfirmed: true, profileCompleted: true, createdAt: '2026-11-01T00:00:00Z', lastSignInAt: '2026-11-28T00:00:00Z',
}
const studentRow: AdminUser = {
  id: 'student-1', email: 'student@msp.test', fullName: 'A Student', username: 'astudent', role: 'student', isActive: true, isOwner: false,
  emailConfirmed: true, profileCompleted: true, createdAt: '2026-11-02T00:00:00Z', lastSignInAt: null,
}

vi.mock('@/services/admin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/admin')>()
  return {
    ...actual,
    listUsers: vi.fn(async () => ({ users: [ownerRow, studentRow], total: 2 })),
    listTrackOptions: vi.fn(async () => []),
    listInvites: vi.fn(async () => []),
  }
})

const { AdminUsersPage } = await import('@/pages/admin/AdminUsersPage')

describe('accountControls', () => {
  const plain = { id: 'u1', isOwner: false }
  const owner = { id: 'u1', isOwner: true }

  it('lets another admin manage an ordinary account', () => {
    expect(accountControls(plain, { userId: 'admin-2', isOwner: false })).toEqual({
      isSelf: false, canChangeRole: true, canToggleActive: true, canDelete: false,
    })
  })

  it('never offers the owner account to another admin, not even the owner-only Delete', () => {
    expect(accountControls(owner, { userId: 'admin-2', isOwner: false })).toEqual({
      isSelf: false, canChangeRole: false, canToggleActive: false, canDelete: false,
    })
  })

  it('does not offer the owner account to the owner either', () => {
    expect(accountControls(owner, { userId: 'u1', isOwner: true })).toEqual({
      isSelf: true, canChangeRole: false, canToggleActive: false, canDelete: false,
    })
  })

  it('gives the owner the owner-only Delete on an ordinary account', () => {
    expect(accountControls(plain, { userId: 'owner-1', isOwner: true })).toMatchObject({ canDelete: true, canToggleActive: true })
  })

  it('marks the viewer own row and leaves it alone', () => {
    expect(accountControls(plain, { userId: 'u1', isOwner: false })).toMatchObject({ isSelf: true, canChangeRole: false, canToggleActive: false })
  })
})

describe('admin users table', () => {
  beforeEach(() => {
    viewer = { userId: 'admin-2', isOwner: false }
  })

  it('marks the owner row and hides its deactivate and role controls from another admin', async () => {
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    expect(await screen.findByText('Platform owner')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Role for owner@msp.test')).toBeDisabled())
    expect(screen.getByText('Protected')).toBeInTheDocument()
    expect(screen.getByLabelText('Role for student@msp.test')).toBeEnabled()
    // Only the ordinary account keeps a Deactivate button; the owner row has none.
    expect(screen.getAllByRole('button', { name: 'Deactivate' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('shows the owner their own row as "You" and keeps Delete for the other account', async () => {
    viewer = { userId: 'owner-1', isOwner: true }
    render(<MemoryRouter><AdminUsersPage /></MemoryRouter>)
    expect(await screen.findByText('You')).toBeInTheDocument()
    expect(screen.getByLabelText('Role for owner@msp.test')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Deactivate' })).toHaveLength(1)
  })
})
