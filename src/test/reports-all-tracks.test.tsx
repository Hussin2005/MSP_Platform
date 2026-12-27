import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The signed-in role the page sees, and the RPC the report builder asks for. */
const state = vi.hoisted(() => ({ role: 'admin' as string }))
const rpc = vi.hoisted(() => vi.fn())
const downloadWorkbook = vi.hoisted(() => vi.fn())

vi.mock('@/services/db', () => ({
  db: () => ({ rpc }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))
vi.mock('@/features/auth/AuthProvider', () => ({ useAuth: () => ({ context: { role: state.role } }) }))
vi.mock('@/features/toast/ToastProvider', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/xlsx', async (orig) => ({ ...(await orig<typeof import('@/utils/xlsx')>()), downloadWorkbook }))
vi.mock('@/services/analytics', async (orig) => ({
  ...(await orig<typeof import('@/services/analytics')>()),
  listTrackSummaries: vi.fn(async () => [
    { trackId: 't1', title: 'PR Track', status: 'published' },
    { trackId: 't2', title: 'AI Track', status: 'published' },
  ]),
}))

const { buildReportWorkbook } = await import('@/services/analytics')
const { ReportsPage } = await import('@/pages/ReportsPage')

const row = (o: Record<string, unknown>) => ({ total_count: 1, ...o })

beforeEach(() => {
  state.role = 'admin'
  rpc.mockReset()
  downloadWorkbook.mockReset()
})

describe('buildReportWorkbook', () => {
  const read = async (blob: Blob) => {
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    return wb
  }

  it('asks for the admin-only function and adds a Track column when every track is chosen', async () => {
    rpc.mockResolvedValue({ data: [row({ track_title: 'AI Track', student_name: 'Haneen', phone: '01203268749', enrollment: 'active', points: 3, present: 2, late: 0, absent: 1, excused: 0, attendance_rate: 66.7 })], error: null })
    const { blob, rows } = await buildReportWorkbook('students', null)
    expect(rpc).toHaveBeenCalledWith('report_all_students', { _limit: 500, _offset: 0 })
    expect(rows).toBe(1)
    const ws = (await read(blob)).getWorksheet('Students')!
    expect(ws.getRow(1).values).toEqual([undefined, 'Track', 'Student', 'Phone', 'Enrollment', 'Points', 'Present', 'Late', 'Absent', 'Excused', 'Attendance rate %'])
    expect(ws.getRow(2).getCell(2).value).toBe('Haneen')
    expect(ws.getRow(2).getCell(3).value).toBe('01203268749')
    // The phone column stays text so a leading zero is kept.
    expect(ws.getColumn(3).numFmt).toBe('@')
  })

  it('keeps the single-track call and writes the date columns as dates', async () => {
    rpc.mockResolvedValue({ data: [row({ student_name: 'Eman', phone: '01279841844', submitted_at: '2026-12-01T10:00:00Z', is_late: false, evaluation_status: 'evaluated', score: 9, max_score: 10 })], error: null })
    const { blob } = await buildReportWorkbook('submissions', 't1')
    expect(rpc).toHaveBeenCalledWith('report_submissions', { _track: 't1', _limit: 500, _offset: 0 })
    const ws = (await read(blob)).getWorksheet('Submissions')!
    expect(ws.getRow(1).values).toEqual([undefined, 'Assignment', 'Student', 'Phone', 'Submitted at', 'Late', 'Evaluation', 'Score', 'Max score'])
    expect(ws.getRow(2).getCell(4).value).toBeInstanceOf(Date)
    expect(ws.getColumn(4).numFmt).toBe('yyyy-mm-dd hh:mm')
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
    // Every report on the page downloads as an Excel workbook now.
    await waitFor(() => expect(downloadWorkbook).toHaveBeenCalledWith('pr-track-attendance.xlsx', expect.anything()))
  })
})

describe('the shared one-sheet export', () => {
  it('writes the dashboard tracks table as a workbook sheet with the same columns', async () => {
    const { TRACK_SUMMARY_HEADERS, trackSummaryRows } = await import('@/services/analytics')
    const { buildWorkbook } = await import('@/utils/xlsx')
    const rows = trackSummaryRows([{
      trackId: 't1', title: 'PR Track', status: 'published', applicants: 12, pending: 3, accepted: 8, rejected: 1, activeStudents: 8,
      sessions: 4, attendanceRate: 87.5, publishedAssignments: 2, expectedSubmissions: 16, submissions: 15, evaluated: 12, completionRate: 75, pointsTotal: 240,
    }])
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await (await buildWorkbook([{ name: 'Tracks', headers: TRACK_SUMMARY_HEADERS, rows }])).arrayBuffer())
    const ws = wb.getWorksheet('Tracks')!
    expect(ws.getRow(1).values).toEqual([undefined, ...TRACK_SUMMARY_HEADERS])
    expect(ws.getRow(2).getCell(1).value).toBe('PR Track')
    expect(ws.getRow(2).getCell(3).value).toBe(12)
    expect(ws.getRow(2).getCell(15).value).toBe(240)
  })
})
