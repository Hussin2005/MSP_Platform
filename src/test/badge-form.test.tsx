import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The badge service as the manager calls it; the mocks record what is saved. */
const mocks = vi.hoisted(() => ({
  listBadges: vi.fn(),
  listBadgeAwards: vi.fn(),
  saveBadge: vi.fn(),
}))

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

vi.mock('@/services/gamification', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/gamification')>()
  return {
    ...actual,
    listBadges: mocks.listBadges,
    listBadgeAwards: mocks.listBadgeAwards,
    saveBadge: mocks.saveBadge,
  }
})

const { BadgesManager } = await import('@/features/gamification/BadgesManager')

const existing = {
  id: 'b1', code: 'star', name: 'Star', description: null, icon: '🏅', criteria: null,
  trackId: null, trackTitle: null, isActive: true, isRepeatable: false, awards: 0,
}

describe('badge form', () => {
  beforeEach(() => {
    mocks.listBadges.mockReset().mockResolvedValue([existing])
    mocks.listBadgeAwards.mockReset().mockResolvedValue([])
    mocks.saveBadge.mockReset().mockResolvedValue('b2')
  })

  it('asks for a name only when creating a badge', async () => {
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByTestId('new-badge'))

    expect(screen.getByLabelText('Badge name')).toBeInTheDocument()
    expect(screen.queryByLabelText('Badge code')).toBeNull()
    expect(screen.queryByText('Code')).toBeNull()

    await user.type(screen.getByLabelText('Badge name'), 'Top Performer')
    await user.click(screen.getByRole('button', { name: 'Create badge' }))

    await waitFor(() => expect(mocks.saveBadge).toHaveBeenCalledWith(expect.objectContaining({
      id: null, code: null, name: 'Top Performer',
    })))
  })

  it('keeps the existing code when a badge is edited', async () => {
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByRole('button', { name: 'Edit' }))

    expect(screen.getByLabelText('Badge name')).toHaveValue('Star')
    expect(screen.queryByLabelText('Badge code')).toBeNull()

    await user.clear(screen.getByLabelText('Badge name'))
    await user.type(screen.getByLabelText('Badge name'), 'Star Performer')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(mocks.saveBadge).toHaveBeenCalledWith(expect.objectContaining({
      id: 'b1', code: 'star', name: 'Star Performer',
    })))
  })

  it('still refuses a badge with no name', async () => {
    const user = userEvent.setup()
    render(<BadgesManager isAdmin tracks={[]} />)
    await user.click(await screen.findByTestId('new-badge'))
    await user.click(screen.getByRole('button', { name: 'Create badge' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Give the badge a name.')
    expect(mocks.saveBadge).not.toHaveBeenCalled()
  })

  it('shows the generated code in the badge list', async () => {
    render(<BadgesManager isAdmin tracks={[]} />)
    expect(await screen.findByText('star')).toBeInTheDocument()
  })
})
