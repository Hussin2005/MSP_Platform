import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  checkInWithCode: vi.fn(), currentCheckinCode: vi.fn(), openCheckinCode: vi.fn(), closeCheckinCode: vi.fn(),
  getAttendanceRoster: vi.fn(), getTrackAttendanceOverview: vi.fn(), getTrackStudents: vi.fn(), saveAttendance: vi.fn(),
  listSessions: vi.fn(),
}))

vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/checkin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/checkin')>()
  return { ...actual, ...mocks }
})
vi.mock('@/services/attendance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/attendance')>()
  return { ...actual, ...mocks }
})
vi.mock('@/services/content', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/content')>()
  return { ...actual, listSessions: mocks.listSessions }
})

const { StudentCheckinCard } = await import('@/features/attendance/StudentCheckinCard')
const { CheckinCodeCard } = await import('@/features/attendance/CheckinCodeCard')
const { AttendanceManager } = await import('@/features/gamification/AttendanceManager')
const { codeFromScan, checkinUrl, normaliseCheckinCode } = await import('@/services/checkin')

const present = {
  status: 'present' as const, sessionId: 'sess-1', sessionTitle: 'Intro', sessionNumber: 2,
  startsAt: '2026-12-12T18:00:00Z', trackTitle: 'AI', already: false,
}

describe('check-in code helpers', () => {
  it('cleans up what a student types', () => {
    expect(normaliseCheckinCode('ab c-1o2')).toBe('ABC1O2'.slice(0, 6))
    expect(normaliseCheckinCode('abc-123-extra')).toBe('ABC123')
  })

  it('reads the code out of a scanned link or a bare code', () => {
    expect(codeFromScan('https://msp-platform-20z.pages.dev/student/attendance?code=k7m2qp')).toBe('K7M2QP')
    expect(codeFromScan('K7M2QP')).toBe('K7M2QP')
    expect(codeFromScan('https://example.com/')).toBeNull()
    expect(codeFromScan('hello there')).toBeNull()
    expect(codeFromScan('')).toBeNull()
  })

  it('builds the link the QR carries', () => {
    expect(checkinUrl('K7M2QP', 'https://msp-platform-20z.pages.dev/')).toBe('https://msp-platform-20z.pages.dev/student/attendance?code=K7M2QP')
  })
})

describe('student check-in card', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('checks in with the typed code and shows the status', async () => {
    mocks.checkInWithCode.mockResolvedValue(present)
    render(<StudentCheckinCard />)
    fireEvent.change(screen.getByLabelText('Check-in code'), { target: { value: 'k7m-2qp' } })
    fireEvent.click(screen.getByTestId('check-in'))
    await waitFor(() => expect(mocks.checkInWithCode).toHaveBeenCalledWith('K7M2QP'))
    expect(await screen.findByText(/You are marked/)).toBeInTheDocument()
    expect(screen.getByText(/Session 2: Intro/)).toBeInTheDocument()
  })

  it('says so when the attendance was already recorded', async () => {
    mocks.checkInWithCode.mockResolvedValue({ ...present, status: 'absent', already: true })
    render(<StudentCheckinCard />)
    fireEvent.change(screen.getByLabelText('Check-in code'), { target: { value: 'K7M2QP' } })
    fireEvent.click(screen.getByTestId('check-in'))
    expect(await screen.findByText(/Already recorded as/)).toBeInTheDocument()
  })

  it('does not call the database with a code that is too short', async () => {
    render(<StudentCheckinCard />)
    fireEvent.change(screen.getByLabelText('Check-in code'), { target: { value: 'AB' } })
    fireEvent.click(screen.getByTestId('check-in'))
    await waitFor(() => expect(mocks.checkInWithCode).not.toHaveBeenCalled())
  })

  it('starts from a scanned code', async () => {
    render(<StudentCheckinCard initialCode="k7m2qp" />)
    expect(screen.getByLabelText('Check-in code')).toHaveValue('K7M2QP')
  })
})

describe('instructor check-in card', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the open code with its QR and closes it', async () => {
    mocks.currentCheckinCode.mockResolvedValue({ codeId: 'c1', code: 'K7M2QP', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600000).toISOString() })
    mocks.closeCheckinCode.mockResolvedValue(1)
    render(<CheckinCodeCard sessionId="sess-1" sessionStartsAt={new Date().toISOString()} />)
    expect(await screen.findByTestId('checkin-code')).toHaveTextContent('K7M2QP')
    expect(await screen.findByRole('img', { name: /QR code/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close code' }))
    await waitFor(() => expect(mocks.closeCheckinCode).toHaveBeenCalledWith('sess-1'))
  })

  it('opens a code when the session has none', async () => {
    mocks.currentCheckinCode.mockResolvedValue(null)
    mocks.openCheckinCode.mockResolvedValue({ codeId: 'c2', code: 'AB23CD', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 600000).toISOString() })
    render(<CheckinCodeCard sessionId="sess-1" sessionStartsAt={new Date().toISOString()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open check-in code' }))
    await waitFor(() => expect(mocks.openCheckinCode).toHaveBeenCalledWith('sess-1', 30))
  })
})

describe('the session roster', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.listSessions.mockResolvedValue([{ id: 'sess-1', trackId: 't1', title: 'Intro', description: '', sessionNumber: 1, startsAt: new Date().toISOString(), endsAt: null, status: 'active', createdAt: '', updatedAt: '' }])
    mocks.getTrackAttendanceOverview.mockResolvedValue(null)
    mocks.getTrackStudents.mockResolvedValue([])
    mocks.currentCheckinCode.mockResolvedValue(null)
    mocks.getAttendanceRoster.mockResolvedValue([
      { studentId: 's1', fullName: 'Amina', status: 'present', note: null, markedAt: new Date().toISOString(), markedByName: 'amina', points: 5, checkedInAt: new Date().toISOString() },
      { studentId: 's2', fullName: 'Bassem', status: null, note: null, markedAt: null, markedByName: null, points: 0, checkedInAt: null },
      { studentId: 's3', fullName: 'Camil', status: null, note: null, markedAt: null, markedByName: null, points: 0, checkedInAt: null },
    ])
  })

  it('splits who checked in from who did not', async () => {
    render(<MemoryRouter><AttendanceManager trackId="t1" requireSessionPick /></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('Session'), { target: { value: 'sess-1' } })
    expect(await screen.findByRole('heading', { name: 'Checked in (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Not checked in (2)' })).toBeInTheDocument()
    expect(screen.getByText('Amina')).toBeInTheDocument()
    expect(screen.getByText('Bassem')).toBeInTheDocument()
    expect(screen.getByText('Camil')).toBeInTheDocument()
  })

  it('moves a student up as soon as the instructor marks them present by hand', async () => {
    render(<MemoryRouter><AttendanceManager trackId="t1" requireSessionPick /></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('Session'), { target: { value: 'sess-1' } })
    fireEvent.change(await screen.findByLabelText('Attendance for Bassem'), { target: { value: 'present' } })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Checked in (2)' })).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Not checked in (1)' })).toBeInTheDocument()
  })
})
