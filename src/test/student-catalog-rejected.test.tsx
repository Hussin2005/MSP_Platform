import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CatalogTrack } from '@/services/learning'
import type { MyApplication } from '@/services/applications'

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const catalog: CatalogTrack[] = [
  { id: 'oc1', title: 'PR', description: '', requirements: '', imagePath: null, status: 'published', category: 'OC', instructors: [] },
  { id: 'oc2', title: 'HR', description: '', requirements: '', imagePath: null, status: 'published', category: 'OC', instructors: [] },
]

const application = (trackId: string, trackTitle: string, status: MyApplication['status']): MyApplication => ({
  id: `a-${trackId}`,
  trackId,
  trackTitle,
  status,
  statement: 'Because I want to.',
  hasPriorActivity: false,
  priorActivityDetails: 'N/A',
  experience: 'Some experience.',
  comments: null,
  interviewAt: null,
  interviewLocation: null,
  decisionNote: status === 'rejected' ? 'We had more applicants than places.' : null,
  decidedAt: null,
  createdAt: '2026-12-16T13:01:01Z',
  statusChangedAt: '2026-12-16T13:01:01Z',
})

const applications = vi.hoisted(() => ({ rows: [] as MyApplication[] }))

vi.mock('@/services/learning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/learning')>()
  return {
    ...actual,
    getCatalog: vi.fn(async () => catalog),
    getMyEnrolledTrackIds: vi.fn(async () => [] as string[]),
  }
})

vi.mock('@/services/applications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/applications')>()
  return {
    ...actual,
    getMyApplications: vi.fn(async () => applications.rows),
  }
})

const { StudentCatalogPage } = await import('@/pages/student/StudentCatalogPage')
const { StudentApplicationsPage } = await import('@/pages/student/StudentApplicationsPage')

describe('a track that rejected the student', () => {
  it('is marked Not accepted in the catalog and offers no Apply button', async () => {
    applications.rows = [application('oc1', 'PR', 'rejected')]
    render(<StudentCatalogPage />)

    expect(await screen.findByText('Not accepted')).toBeInTheDocument()
    // Only the other track in the same committee can still be applied to.
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
    expect(screen.getByText('HR')).toBeInTheDocument()
  })

  it('shows the decision note and says the track cannot be applied to again', async () => {
    applications.rows = [application('oc1', 'PR', 'rejected')]
    render(<StudentApplicationsPage />)

    expect(await screen.findByText('We had more applicants than places.')).toBeInTheDocument()
    expect(screen.getByText('You cannot apply to this track again.')).toBeInTheDocument()
  })

  it('keeps showing an open application as a badge, with no Apply button', async () => {
    applications.rows = [application('oc1', 'PR', 'pending')]
    render(<StudentCatalogPage />)

    await waitFor(() => expect(screen.getByText('Pending')).toBeInTheDocument())
    expect(screen.queryByText('Not accepted')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
  })
})
