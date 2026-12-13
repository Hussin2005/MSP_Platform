import { describe, expect, it, vi, beforeEach } from 'vitest'

/** The RPC the report builder asks for, keyed by function name. */
const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/services/db', () => ({
  db: () => ({ rpc }),
  dbError: (e: { message?: string }) => new Error(e?.message ?? 'failed'),
}))

const { buildApplicationsWorkbook, legacySheetRows, LEGACY_SHEET_HEADERS, listLegacyReportRows } = await import('@/services/analytics')
const { buildWorkbookBytes } = await import('@/utils/xlsx')

const legacyRow = (o: Record<string, unknown> = {}) => ({
  total_count: 1,
  full_name: 'Habiba Nader Hussein',
  phone: '01023405176',
  whatsapp: '01023405176',
  university: 'Cairo University',
  academic_year: 'Year 2',
  track_title: 'Front-End',
  submitted_at: '2026-11-21T18:32:00Z',
  signed_up: true,
  signed_up_at: '2026-12-01T10:05:00Z',
  application_status: 'interview_scheduled',
  application_created_at: '2026-11-21T18:32:00Z',
  ...o,
})

beforeEach(() => {
  rpc.mockReset()
})

describe('the Google Form sheet rows', () => {
  it('puts name, phone and track first, then what the platform knows about the person', () => {
    expect(LEGACY_SHEET_HEADERS.slice(0, 3)).toEqual(['Name', 'Phone', 'Track'])
    const [row] = legacySheetRows([
      {
        fullName: 'Habiba Nader Hussein', phone: '01023405176', whatsapp: '01023405176', university: 'Cairo University',
        academicYear: 'Year 2', trackTitle: 'Front-End', submittedAt: '2026-11-21T18:32:00Z', signedUp: true,
        signedUpAt: '2026-12-01T10:05:00Z', applicationStatus: 'interview_scheduled', applicationCreatedAt: '2026-11-21T18:32:00Z',
      },
    ])
    expect(row[0]).toBe('Habiba Nader Hussein')
    expect(row[1]).toBe('01023405176')
    expect(row[2]).toBe('Front-End')
    // The WhatsApp column stays empty when it is the same number.
    expect(row[3]).toBeNull()
    expect(row[6]).toBeInstanceOf(Date)
    expect(row[7]).toBe('Yes')
    expect(row[8]).toBeInstanceOf(Date)
    expect(row[9]).toBe('Interview scheduled')
    expect(row[10]).toBeInstanceOf(Date)
  })

  it('shows a different WhatsApp number, and the not-signed-up state with empty application columns', () => {
    const [row] = legacySheetRows([
      {
        fullName: 'Mohamed Samy', phone: '01062687810', whatsapp: '+20 106 268 7810', university: null,
        academicYear: null, trackTitle: 'Data Analysis', submittedAt: '2026-11-21T18:32:00Z', signedUp: false,
        signedUpAt: null, applicationStatus: null, applicationCreatedAt: null,
      },
    ])
    // Same number in a different shape is not "different".
    expect(row[3]).toBeNull()
    const [other] = legacySheetRows([
      {
        fullName: 'Aya', phone: '01062687810', whatsapp: '01111111111', university: 'Ain Shams', academicYear: 'Year 3',
        trackTitle: 'Marketing', submittedAt: '2026-11-22T09:00:00Z', signedUp: false, signedUpAt: null,
        applicationStatus: null, applicationCreatedAt: null,
      },
    ])
    expect(other[3]).toBe('01111111111')
    expect(other[7]).toBe('No')
    expect(other[8]).toBeNull()
    expect(other[9]).toBeNull()
    expect(other[10]).toBeNull()
  })
})

describe('listLegacyReportRows', () => {
  it('pages until the reported total and maps the database columns', async () => {
    rpc.mockResolvedValue({ data: [legacyRow({ total_count: 3 })], error: null })
    const rows = await listLegacyReportRows('t1')
    expect(rpc).toHaveBeenCalledWith('report_legacy_applications', { _track: 't1', _limit: 500, _offset: 0 })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ fullName: 'Habiba Nader Hussein', trackTitle: 'Front-End', signedUp: true, applicationStatus: 'interview_scheduled' })
  })
})

describe('the applications workbook', () => {
  it('writes two sheets: the report as it is today, and the Google Form respondents', async () => {
    rpc.mockImplementation(async (fn: string) => {
      if (fn === 'report_legacy_applications') return { data: [legacyRow({ total_count: 2 }), legacyRow({ full_name: 'Mohamed Samy', phone: '01062687810', track_title: 'Data Analysis', application_status: 'pending', total_count: 2 })], error: null }
      return { data: [{ total_count: 2, track_title: 'Front-End', student_name: 'Haneen', phone: '01203268749', status: 'pending', applied_at: '2026-11-21T15:51:57Z', interview_at: null }], error: null }
    })
    const { blob, rows, legacyRows } = await buildApplicationsWorkbook(null)
    expect(rows).toBe(1)
    expect(legacyRows).toBe(2)
    expect(rpc).toHaveBeenCalledWith('report_all_applications', { _limit: 500, _offset: 0 })
    expect(rpc).toHaveBeenCalledWith('report_legacy_applications', { _track: null, _limit: 500, _offset: 0 })

    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await blob.arrayBuffer())
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Applications', 'Google Form respondents'])

    const first = wb.getWorksheet('Applications')!
    expect(first.getRow(1).values).toEqual([undefined, 'Track', 'Student', 'Phone', 'Status', 'Applied at', 'Interview at'])
    expect(first.getRow(2).getCell(2).value).toBe('Haneen')
    expect(first.getRow(2).getCell(3).value).toBe('01203268749')
    expect(first.getRow(2).getCell(3).type).toBe(ExcelJS.ValueType.String)
    expect(first.autoFilter).toBe('A1:F1')

    const second = wb.getWorksheet('Google Form respondents')!
    expect(second.getRow(1).values).toEqual([undefined, ...LEGACY_SHEET_HEADERS])
    expect(second.rowCount).toBe(3)
    expect(second.getRow(2).getCell(1).value).toBe('Habiba Nader Hussein')
    expect(second.getRow(2).getCell(2).value).toBe('01023405176')
    expect(second.getRow(2).getCell(3).value).toBe('Front-End')
    expect(second.getRow(3).getCell(10).value).toBe('Pending')
    expect(second.getRow(2).getCell(7).value).toBeInstanceOf(Date)
    expect(second.autoFilter).toBe('A1:K1')
    // Phone and WhatsApp stay text so a leading zero is kept, and the header row is frozen.
    expect(second.getColumn(2).numFmt).toBe('@')
    expect(second.getColumn(4).numFmt).toBe('@')
    expect(second.views?.[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
  })

  it('keeps a single-track instructor report on their track', async () => {
    rpc.mockResolvedValue({ data: [], error: null })
    await buildApplicationsWorkbook('t1')
    expect(rpc).toHaveBeenCalledWith('report_applications', { _track: 't1', _limit: 500, _offset: 0 })
    expect(rpc).toHaveBeenCalledWith('report_legacy_applications', { _track: 't1', _limit: 500, _offset: 0 })
  })
})

describe('buildWorkbookBytes', () => {
  it('never writes a user value as a formula', async () => {
    const bytes = await buildWorkbookBytes([{ name: 'Sheet', headers: ['Name'], rows: [['=1+1'], ['+20 100']] }])
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(bytes)
    const ws = wb.getWorksheet('Sheet')!
    expect(ws.getCell('A2').value).toBe('=1+1')
    expect(ws.getCell('A2').type).toBe(ExcelJS.ValueType.String)
    expect(ws.getCell('A3').value).toBe('+20 100')
  })
})
