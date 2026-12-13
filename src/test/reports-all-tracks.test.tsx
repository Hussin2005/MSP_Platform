import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The signed-in role the page sees, and the RPC the report builder asks for. */
const state = vi.hoisted(() => ({ role: 'admin' as string }))
const rpc = vi.hoisted(() => vi.fn())
const downloadCsv = vi.hoisted(() => vi.fn())
const downloadWorkbook = vi.hoisted(() => vi.fn())

vi.mock('@/services/db', () => ({
  db: () => ({ rpc }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { role: state.role } }) }))
vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/csv', async (orig) => ({ ...(await orig<typeof import('@/utils/csv')>()), downloadCsv }))
vi.mock('@/utils/xlsx', async (orig) => ({ ...(await orig<typeof import('@/utils/xlsx')>()), downloadWorkbook }))
vi.mock('@/services/analytics', async (orig) => ({
  ...(await orig<typeof import('@/services/analytics')>()),
  listTrackSummaries: vi.fn(async () => [
    { trackId: 't1', title: 'PR Track', status: 'published' },
    { trackId: 't2', title: 'AI Track', status: 'published' },
  ]),
}))

const { buildReportCsv } = await import('@/services/analytics')
const { ReportsPage } = await import('@/pages/ReportsPage')

const row = (o: Record<string, unknown>) => ({ total_count: 1, ...o })

beforeEach(() => {
  state.role = 'admin'
  rpc.mockReset()
  downloadCsv.mockReset()
  downloadWorkbook.mockReset()
})

describe('buildReportCsv', () => {
  it('asks for the admin-only function and adds a Track column when every track is chosen', async () => {
    rpc.mockResolvedValue({ data: [row({ track_title: 'AI Track', student_name: 'Haneen', phone: '01203268749', enrollment: 'active', points: 3, present: 2, late: 0, absent: 1, excused: 0, attendance_rate: 66.7 })], error: null })
    const { csv } = await buildReportCsv('students', null)
    expect(rpc).toHaveBeenCalledWith('report_all_students', { _limit: 500, _offset: 0 })
    expect(csv.split('\r\n')[0]).toBe('Track,Student,Phone,Enrollment,Points,Present,Late,Absent,Excused,Attendance rate %')
    expect(csv.split('\r\n')[1]).toBe('AI Track,Haneen,01203268749,active,3,2,0,1,0,66.7')
  })

  it('keeps the single-track call and sheet unchanged apart from the phone column', async () => {
    rpc.mockResolvedValue({ data: [row({ student_name: 'Eman', phone: '01279841844', submitted_at: '2026-12-01T10:00:00Z', is_late: false, evaluation_status: 'evaluated', score: 9, max_score: 10 })], error: null })
    const { csv } = await buildReportCsv('submissions', 't1')
    expect(rpc).toHaveBeenCalledWith('report_submissions', { _track: 't1', _limit: 500, _offset: 0 })
    expect(csv.split('\r\n')[0]).toBe('Assignment,Student,Phone,Submitted at,Late,Evaluation,Score,Max score')
  })
})

describe('Reports page', () => {
  it('offers All tracks to an admin and exports every track from it', async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === 'report_legacy_applications'
        ? { data: [row({ full_name: 'Habiba', phone: '01023405176', whatsapp: null, university: 'Cairo', academic_year: 'Year 2', track_title: 'AI Track', submitted_at: '2026-11-21T10:00:00Z', signed_up: false, signed_up_at: null, application_status: null, application_created_at: null })], error: null }
        : { data: [row({ track_title: 'AI Track', student_name: 'Haneen', phone: '01203268749', status: 'pending', applied_at: '2026-11-21T15:51:57Z', interview_at: null })], error: null })
    render(<MemoryRouter><ReportsPage /></MemoryRouter>)
    const select = await screen.findByLabelText('Track')
    await waitFor(() => expect(select).toHaveValue('__all__'))
    expect(screen.getByRole('option', { name: 'All tracks' })).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('report-applications'))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('report_all_applications', { _limit: 500, _offset: 0 }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('report_legacy_applications', { _track: null, _limit: 500, _offset: 0 }))
    // The applications report is an Excel workbook (two sheets), not a CSV.
    await waitFor(() => expect(downloadWorkbook).toHaveBeenCalledWith('all-tracks-applications.xlsx', expect.anything()))
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('gives an instructor no All tracks option and keeps their track report', async () => {
    state.role = 'instructor'
    rpc.mockResolvedValue({ data: [row({ student_name: 'Eman', phone: '01279841844', status: 'present', session_number: 1, session_title: 'Intro', session_date: '2026-12-01T10:00:00Z', note: null, marked_at: '2026-12-01T10:05:00Z' })], error: null })
    render(<MemoryRouter><ReportsPage /></MemoryRouter>)
    const select = await screen.findByLabelText('Track')
    await waitFor(() => expect(select).toHaveValue('t1'))
    expect(screen.queryByRole('option', { name: 'All tracks' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('report-attendance'))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('report_attendance', { _track: 't1', _limit: 500, _offset: 0 }))
    expect(downloadCsv).toHaveBeenCalledWith('pr-track-attendance.csv', expect.stringContaining('Session number,Session,Session date,Student,Phone'))
  })
})
