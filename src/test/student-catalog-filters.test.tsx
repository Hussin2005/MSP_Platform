import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CatalogTrack } from '@/services/learning'

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const catalog: CatalogTrack[] = [
  { id: 'oc1', title: 'PR', description: '', requirements: '', imagePath: null, status: 'published', category: 'OC', instructors: [] },
  { id: 'oc2', title: 'HR', description: '', requirements: '', imagePath: null, status: 'published', category: 'OC', instructors: [] },
  { id: 'cr1', title: 'Graphic Design', description: '', requirements: '', imagePath: null, status: 'published', category: 'Creative', instructors: [] },
  { id: 'ac1', title: 'Front-End', description: '', requirements: '', imagePath: null, status: 'published', category: 'AC', instructors: [] },
  { id: 'x1', title: 'Mystery', description: '', requirements: '', imagePath: null, status: 'published', category: null, instructors: [] },
]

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
    getMyApplications: vi.fn(async () => []),
  }
})

const { StudentCatalogPage } = await import('@/pages/student/StudentCatalogPage')

describe('student catalog category filter', () => {
  it('shows one tab per committee and only the first committee at first', async () => {
    render(<StudentCatalogPage />)
    expect(await screen.findByRole('tab', { name: 'OC' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Creative' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'AC' })).toBeInTheDocument()
    // only OC tracks are on the page; the rest stay behind their tabs
    expect(screen.getByText('PR')).toBeInTheDocument()
    expect(screen.getByText('HR')).toBeInTheDocument()
    expect(screen.queryByText('Graphic Design')).not.toBeInTheDocument()
    expect(screen.queryByText('Front-End')).not.toBeInTheDocument()
  })

  it('switches categories when another tab is picked', async () => {
    render(<StudentCatalogPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Creative' }))
    expect(await screen.findByText('Graphic Design')).toBeInTheDocument()
    expect(screen.queryByText('PR')).not.toBeInTheDocument()
    expect(screen.queryByText('Front-End')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'AC' }))
    expect(await screen.findByText('Front-End')).toBeInTheDocument()
    expect(screen.queryByText('Graphic Design')).not.toBeInTheDocument()
  })

  it('puts tracks without a committee under Other instead of hiding them', async () => {
    render(<StudentCatalogPage />)
    fireEvent.click(await screen.findByRole('tab', { name: 'Other' }))
    expect(await screen.findByText('Mystery')).toBeInTheDocument()
  })

  it('still opens the apply dialog from a filtered track', async () => {
    render(<StudentCatalogPage />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Apply' }).length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0])
    expect(await screen.findByText('Apply to PR')).toBeInTheDocument()
  })
})
