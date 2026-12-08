import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Leaderboard: the student's track next to their name and a track filter for every role.
 * The database is mocked; the SQL that backs these fields lives in
 * supabase/migrations/20261211090000_leaderboard_tracks.sql.
 */
const state = vi.hoisted(() => ({ role: 'student' as string | null }))
const rpc = vi.hoisted(() => vi.fn())
const from = vi.hoisted(() => vi.fn())

vi.mock('@/services/db', () => ({ db: () => ({ rpc, from }), dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed') }))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { role: state.role } }) }))

const { LeaderboardPage } = await import('@/pages/LeaderboardPage')

const tracks = [
  { id: 'ai', title: 'AI', status: 'published' },
  { id: 'em', title: 'Events Management (EM)', status: 'published' },
  { id: 'ux', title: 'UI & UX Design', status: 'published' },
]

const board = (extra: Record<string, unknown>[] = []) => [
  { rank: 1, student_id: 's1', full_name: 'Asmaa', total_points: 40, is_me: false, total_count: 3, track_titles: ['Events Management (EM)'] },
  { rank: 2, student_id: 's2', full_name: 'Sarah', total_points: 30, is_me: false, total_count: 3, track_titles: ['UI & UX Design'] },
  { rank: 3, student_id: 's3', full_name: 'Nour', total_points: 10, is_me: true, total_count: 3, track_titles: [] },
  ...extra,
]

beforeEach(() => {
  state.role = 'student'
  rpc.mockReset()
  from.mockReset()
  from.mockImplementation(() => ({ select: () => ({ order: async () => ({ data: tracks, error: null }) }) }))
  rpc.mockImplementation(async (fn: string, args: { _track: string | null }) => {
    if (fn === 'my_rank') return { data: [{ rank: 3, total_points: 10, total_students: 3 }], error: null }
    const rows = args._track ? board().filter((r) => (r.track_titles as string[]).length) : board()
    return { data: rows, error: null }
  })
})

describe('leaderboard track column and filter', () => {
  it('shows each student track next to their name', async () => {
    render(<LeaderboardPage />)
    const table = await screen.findByRole('table', { name: 'Leaderboard' })
    await waitFor(() => expect(within(table).getByText('Asmaa')).toBeInTheDocument())
    expect(within(table).getByText('Events Management (EM)')).toBeInTheDocument()
    expect(within(table).getByText('UI & UX Design')).toBeInTheDocument()
    expect(within(table).getByText('No track')).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Track' })).toBeInTheDocument()
  })

  it('offers every published track to a student, not only the tracks they are in', async () => {
    render(<LeaderboardPage />)
    const filter = await screen.findByLabelText('Filter by track')
    await waitFor(() => expect(within(filter).getAllByRole('option')).toHaveLength(4))
    expect(within(filter).getByRole('option', { name: 'All tracks' })).toBeInTheDocument()
    expect(within(filter).getByRole('option', { name: 'AI' })).toBeInTheDocument()
    expect(within(filter).getByRole('option', { name: 'UI & UX Design' })).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('leaderboard', { _track: null, _limit: 10, _offset: 0 })
  })

  it('asks for one track when the filter is set and keeps the track column', async () => {
    render(<LeaderboardPage />)
    const filter = await screen.findByLabelText('Filter by track')
    await waitFor(() => expect(within(filter).getAllByRole('option')).toHaveLength(4))
    fireEvent.change(filter, { target: { value: 'ai' } })
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('leaderboard', { _track: 'ai', _limit: 10, _offset: 0 }))
    expect(rpc).toHaveBeenCalledWith('my_rank', { _track: 'ai' })
    const table = await screen.findByRole('table', { name: 'Leaderboard' })
    expect(within(table).getByRole('columnheader', { name: 'Track' })).toBeInTheDocument()
  })

  it('gives an instructor and an admin the same filter', async () => {
    for (const role of ['instructor', 'admin']) {
      state.role = role
      rpc.mockClear()
      from.mockClear()
      const view = render(<LeaderboardPage />)
      const filter = await screen.findByLabelText('Filter by track')
      await waitFor(() => expect(within(filter).getByRole('option', { name: 'AI' })).toBeInTheDocument())
      expect(from).toHaveBeenCalledWith('tracks')
      view.unmount()
    }
  })
})
