import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The badge service as the manager calls it; the mocks record the delete. */
const mocks = vi.hoisted(() => ({
  listBadges: vi.fn(),
  listBadgeAwards: vi.fn(),
  deleteBadge: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: mocks.toast }) }))

vi.mock('@/services/gamification', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/gamification')>()
  return {
    ...actual,
    listBadges: mocks.listBadges,
    listBadgeAwards: mocks.listBadgeAwards,
    deleteBadge: mocks.deleteBadge,
  }
})

const { BadgesManager } = await import('@/features/gamification/BadgesManager')

const badge = (over: Record<string, unknown> = {}) => ({
  id: 'b1', code: 'star', name: 'Star', description: null, icon: '🏅', criteria: null,
  trackId: null, trackTitle: null, isActive: true, isRepeatable: false, awards: 0, ...over,
})

describe('deleting a badge', () => {
  beforeEach(() => {
    mocks.listBadges.mockReset().mockResolvedValue([badge()])
    mocks.listBadgeAwards.mockReset().mockResolvedValue([])
    mocks.deleteBadge.mockReset().mockResolvedValue(0)
    mocks.toast.mockReset()
  })

  it('asks first, then deletes the badge and reloads the list', async () => {
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    expect(screen.getByText(/removed for good/i)).toBeInTheDocument()
    expect(mocks.deleteBadge).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('confirm-delete-badge'))

    await waitFor(() => expect(mocks.deleteBadge).toHaveBeenCalledWith('b1'))
    await waitFor(() => expect(mocks.listBadges).toHaveBeenCalledTimes(2))
  })

  it('says how many awards go with the badge', async () => {
    mocks.listBadges.mockResolvedValue([badge({ awards: 3 })])
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    expect(screen.getByText(/its 3 awards are removed/i)).toBeInTheDocument()
  })

  it('keeps the dialog open with the error when the delete fails', async () => {
    mocks.deleteBadge.mockRejectedValue(new Error('You do not have permission to do that.'))
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByTestId('confirm-delete-badge'))

    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to do that.')
  })

  it('no longer mentions the badge code in the form', async () => {
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByTestId('new-badge'))

    expect(screen.queryByText('The badge code is made from the name.')).toBeNull()
    expect(screen.getByLabelText('Badge name')).toBeInTheDocument()
  })
})
