import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { UserAnalytics } from '@/services/analytics'

const data: UserAnalytics = {
  total: 10, active: 9, inactive: 1, emailConfirmed: 8, profileCompleted: 5,
  byRole: { student: 7, instructor: 2, admin: 1 },
  signups: [{ day: '2026-12-01', signups: 2 }, { day: '2026-12-02', signups: 3 }],
  perTrack: [{ trackId: 't1', title: 'Data Analysis', category: 'AC', students: 4, instructors: 1 }],
}
vi.mock('@/services/analytics', async (orig) => ({ ...(await orig<typeof import('@/services/analytics')>()), getUserAnalytics: vi.fn(async () => data) }))

describe('user analytics panel', () => {
  it('renders counts, percentages and per-track people', async () => {
    const { UserAnalyticsPanel } = await import('@/features/analytics/UserAnalyticsPanel')
    render(<MemoryRouter><UserAnalyticsPanel /></MemoryRouter>)
    expect(await screen.findByTestId('ua-total')).toHaveTextContent('10')
    expect(screen.getByTestId('ua-students')).toHaveTextContent('7')
    expect(screen.getByTestId('ua-confirmed')).toHaveTextContent('80%')
    expect(screen.getByTestId('ua-profile')).toHaveTextContent('50%')
    expect(screen.getByTestId('ua-new')).toHaveTextContent('5')
    expect(await screen.findByText('Data Analysis')).toBeInTheDocument()
  })
  it('collapses and expands', async () => {
    const { UserAnalyticsPanel } = await import('@/features/analytics/UserAnalyticsPanel')
    render(<MemoryRouter><UserAnalyticsPanel /></MemoryRouter>)
    await screen.findByTestId('ua-total')
    fireEvent.click(screen.getByRole('button', { name: /user analytics/i }))
    expect(screen.queryByTestId('ua-total')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /user analytics/i }))
    expect(await screen.findByTestId('ua-total')).toBeInTheDocument()
  })
})
