import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { MyApplication } from '@/services/applications'

/** The student's own list comes from the database; each case feeds it the rows it should show. */
const rows = vi.hoisted(() => ({ current: [] as MyApplication[] }))

vi.mock('@/services/applications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/applications')>()
  return { ...actual, getMyApplications: vi.fn(async () => rows.current) }
})

const { StudentApplicationsPage } = await import('@/pages/student/StudentApplicationsPage')

const application = (id: string, trackTitle: string, createdAt = '2026-12-01T10:00:00Z'): MyApplication => ({
  id,
  trackId: `t-${id}`,
  trackTitle,
  status: 'pending',
  statement: 'I want to join',
  hasPriorActivity: null,
  priorActivityDetails: null,
  experience: null,
  comments: null,
  interviewAt: null,
  interviewLocation: null,
  decisionNote: null,
  decidedAt: null,
  createdAt,
  statusChangedAt: createdAt,
})

const tracks = () =>
  screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)

describe('sorting the student applications list', () => {
  it('sorts by track name when the heading is clicked, keeping the newest-applied order until then', async () => {
    rows.current = [application('1', 'Video Editing'), application('2', 'AI'), application('3', 'Marketing')]
    render(<MemoryRouter><StudentApplicationsPage /></MemoryRouter>)
    expect(await screen.findByText('Video Editing')).toBeInTheDocument()
    expect(tracks()).toEqual(['Video Editing', 'AI', 'Marketing'])
    await userEvent.click(screen.getByRole('button', { name: 'Track' }))
    expect(tracks()).toEqual(['AI', 'Marketing', 'Video Editing'])
  })

  it('sorts by the applied date, newest first', async () => {
    rows.current = [
      application('1', 'Video Editing', '2026-11-28T10:00:00Z'),
      application('2', 'AI', '2026-12-05T10:00:00Z'),
      application('3', 'Marketing', '2026-12-01T10:00:00Z'),
    ]
    render(<MemoryRouter><StudentApplicationsPage /></MemoryRouter>)
    expect(await screen.findByText('Video Editing')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Applied' }))
    expect(tracks()).toEqual(['AI', 'Marketing', 'Video Editing'])
  })
})
