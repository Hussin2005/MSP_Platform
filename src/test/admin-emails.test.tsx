import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getEmailSummary: vi.fn(), listEmailDeliveries: vi.fn(), listAuthEmails: vi.fn(), retryEmail: vi.fn(),
}))

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

vi.mock('@/services/analytics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/analytics')>()
  return { ...actual, ...mocks }
})

const { AdminEmailsPage } = await import('@/pages/admin/AdminEmailsPage')

const page = () => render(<MemoryRouter><AdminEmailsPage /></MemoryRouter>)

describe('Email delivery page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getEmailSummary.mockResolvedValue({
      pending: 1, sent: 175, failed: 2, total: 178,
      authConfirmationSent: 162, authWaiting: 3, authConfirmed: 167, authResetSent: 1,
    })
    mocks.listEmailDeliveries.mockResolvedValue([
      { id: 'o1', kind: 'application_accepted', recipientName: 'Sara', toEmail: 'sara@t.test', subject: 'Accepted', status: 'failed', attempts: 3, lastError: 'daily limit', createdAt: '2026-12-05T10:00:00Z', sentAt: null, totalCount: 1 },
    ])
    mocks.listAuthEmails.mockResolvedValue([
      { id: 'email_confirmation:u1', kind: 'email_confirmation', recipientName: 'Menna', email: 'menna@t.test', status: 'waiting', sentAt: '2026-12-05T10:30:00Z', totalCount: 2 },
      { id: 'password_reset:u2', kind: 'password_reset', recipientName: null, email: 'other@t.test', status: 'sent', sentAt: '2026-12-05T10:20:00Z', totalCount: 2 },
    ])
  })

  it('shows the platform queue and the account emails the auth server sent', async () => {
    page()
    expect(await screen.findByRole('heading', { name: 'Application and invitation emails' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Account emails' })).toBeInTheDocument()
    // the queued application email is still there
    expect((await screen.findAllByText('sara@t.test')).length).toBeGreaterThan(0)
    // the account emails come from the auth server, with the confirmation state
    expect((await screen.findAllByText('menna@t.test')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('other@t.test').length).toBeGreaterThan(0)
    expect(screen.getByText('Not confirmed yet')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('em-auth-confirmations')).toHaveTextContent('162'))
    expect(screen.getByTestId('em-auth-waiting')).toHaveTextContent('3')
    expect(screen.getByTestId('em-auth-resets')).toHaveTextContent('1')
  })

  it('asks for one account email type when the filter changes', async () => {
    page()
    const filter = await screen.findByLabelText('Account email filter')
    fireEvent.change(filter, { target: { value: 'password_reset' } })
    await waitFor(() => expect(mocks.listAuthEmails).toHaveBeenLastCalledWith('password_reset', 15, 0, null))
  })

  it('keeps the outbox filter separate from the account filter', async () => {
    page()
    const filter = await screen.findByLabelText('Status filter')
    fireEvent.change(filter, { target: { value: 'failed' } })
    await waitFor(() => expect(mocks.listEmailDeliveries).toHaveBeenLastCalledWith('failed', 15, 0, null))
    expect(mocks.listAuthEmails).toHaveBeenLastCalledWith(null, 15, 0, null)
  })
})
