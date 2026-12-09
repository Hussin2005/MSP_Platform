import { render, screen } from '@testing-library/react'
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

/** Applied Dec 1; statusChangedAt is the latest status change. */
const application = (over: Partial<MyApplication>): MyApplication => ({
  id: 'a1',
  trackId: 't1',
  trackTitle: 'AI Track',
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
  createdAt: '2026-12-01T10:00:00Z',
  statusChangedAt: '2026-12-01T10:00:00Z',
  ...over,
})

const page = () =>
  render(
    <MemoryRouter>
      <StudentApplicationsPage />
    </MemoryRouter>,
  )

describe('My applications date columns', () => {
  it('shows the applied date and the rejection date for a rejected application', async () => {
    rows.current = [application({ status: 'rejected', decidedAt: '2026-12-08T19:32:26Z', statusChangedAt: '2026-12-08T19:32:26Z' })]
    page()
    expect(await screen.findByText('AI Track')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Applied' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Decided' })).toBeInTheDocument()
    expect(screen.getByText('Dec 1, 2026')).toBeInTheDocument()
    expect(screen.getByText('Dec 8, 2026')).toBeInTheDocument()
  })

  it('shows the acceptance date for an accepted application', async () => {
    rows.current = [application({ status: 'accepted', decidedAt: '2026-12-05T09:00:00Z', statusChangedAt: '2026-12-05T09:00:00Z' })]
    page()
    expect(await screen.findByText('AI Track')).toBeInTheDocument()
    expect(screen.getByText('Dec 5, 2026')).toBeInTheDocument()
  })

  it('shows when the application was set to waiting', async () => {
    rows.current = [application({ status: 'waiting', decidedAt: null, statusChangedAt: '2026-12-06T20:58:00Z' })]
    page()
    expect(await screen.findByText('AI Track')).toBeInTheDocument()
    expect(screen.getByText('Dec 6, 2026')).toBeInTheDocument()
  })

  it('leaves the decision date empty while an application is still pending', async () => {
    rows.current = [application({ status: 'pending' })]
    page()
    expect(await screen.findByText('AI Track')).toBeInTheDocument()
    expect(screen.getByText('Dec 1, 2026')).toBeInTheDocument()
    expect(screen.getAllByText('-')).toHaveLength(1)
  })
})
