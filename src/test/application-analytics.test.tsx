import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { groupByCommittee, sumBreakdown, type ApplicationBreakdownRow } from '@/services/analytics'

const row = (o: Partial<ApplicationBreakdownRow>): ApplicationBreakdownRow => ({
  trackId: 'x', title: 'T', category: null, trackStatus: 'published', pending: 0, interviewScheduled: 0, waiting: 0, accepted: 0, rejected: 0, total: 0, importedUnclaimed: 0, ...o,
})
const data = [
  row({ trackId: 'a', title: 'PR', category: 'OC', pending: 2, accepted: 1, total: 3, importedUnclaimed: 4 }),
  row({ trackId: 'b', title: 'HR', category: 'OC', rejected: 1, interviewScheduled: 1, total: 2 }),
  row({ trackId: 'c', title: 'AI', category: 'AC', waiting: 1, total: 1 }),
  row({ trackId: 'd', title: 'Misc', category: null, total: 0 }),
]

vi.mock('@/services/analytics', async (orig) => ({ ...(await orig<typeof import('@/services/analytics')>()), getApplicationBreakdown: vi.fn(async () => data) }))

describe('application analytics', () => {
  it('sums statuses and keeps imported applicants separate', () => {
    expect(sumBreakdown(data)).toEqual({ total: 6, pending: 2, interviewScheduled: 1, waiting: 1, accepted: 1, rejected: 1, importedUnclaimed: 4 })
  })
  it('groups by committee, uncategorised last', () => {
    const g = groupByCommittee(data)
    expect(g.map((x) => x.committee)).toEqual(['AC', 'OC', 'No committee'])
    expect(g[1].totals.total).toBe(5)
  })
  it('renders totals', async () => {
    const { AdminApplicationAnalyticsPage } = await import('@/pages/admin/AdminApplicationAnalyticsPage')
    render(<MemoryRouter><AdminApplicationAnalyticsPage /></MemoryRouter>)
    expect(await screen.findByTestId('aa-total')).toHaveTextContent('6')
    expect(await screen.findByText('PR')).toBeInTheDocument()
  })
})
