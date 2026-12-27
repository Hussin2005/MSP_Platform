/**
 * Excel workbooks for the report downloads.
 *
 * The writer (ExcelJS) is imported only when someone actually downloads an Excel report, so the rest of the
 * app never carries it. Every sheet is a plain table: a bold header row with a filter, frozen header, and
 * column widths sized from the content, so a two-sheet workbook looks like one file.
 */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export interface ReportSheet {
  /** Excel sheet name: at most 31 characters, and never one of Excel's reserved names. */
  name: string
  headers: string[]
  rows: unknown[][]
  /** Columns (1-based) that must stay text even when the value looks like a number, such as a phone number. */
  textColumns?: number[]
  /** Columns (1-based) that hold dates and should be shown as yyyy-mm-dd hh:mm (UTC, as the database stores them). */
  dateColumns?: number[]
}

const MIN_WIDTH = 9
const MAX_WIDTH = 48
/** A date shown as yyyy-mm-dd hh:mm is 16 characters; leave room so a narrow column never clips it. */
const DATE_WIDTH = 25

function displayWidth(value: unknown): number {
  if (value === null || value === undefined) return 0
  if (value instanceof Date) return 16
  return String(value).length
}

function columnWidths(sheet: ReportSheet): number[] {
  const dates = new Set(sheet.dateColumns ?? [])
  return sheet.headers.map((h, i) => {
    const longest = sheet.rows.reduce((max, r) => Math.max(max, displayWidth(r[i])), displayWidth(h))
    const wanted = dates.has(i + 1) ? Math.max(longest, DATE_WIDTH) : longest
    return Math.min(Math.max(wanted + 3, MIN_WIDTH), MAX_WIDTH)
  })
}

/** A Date for a timestamp the database returned, or null when it is empty or unreadable. */
export function sheetDate(value: unknown): Date | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(String(value))
  return Number.isNaN(d.getTime()) ? null : d
}

export async function buildWorkbookBytes(sheets: ReportSheet[]): Promise<ArrayBuffer> {
  const mod = (await import('exceljs')) as unknown as { default?: typeof import('exceljs') } & typeof import('exceljs')
  const ExcelJS = mod.default ?? mod
  const wb = new ExcelJS.Workbook()
  wb.creator = 'MSP Platform'
  wb.created = new Date()

  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name, { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.addRow(sheet.headers)
    for (const r of sheet.rows) ws.addRow(r)

    const header = ws.getRow(1)
    header.font = { bold: true }
    header.alignment = { vertical: 'middle' }
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } }
    if (sheet.headers.length > 0) {
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.headers.length } }
    }
    const widths = columnWidths(sheet)
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })
    for (const c of sheet.textColumns ?? []) ws.getColumn(c).numFmt = '@'
    for (const c of sheet.dateColumns ?? []) {
      ws.getColumn(c).numFmt = 'yyyy-mm-dd hh:mm'
      // Left-aligned like the text columns: a right-aligned date sits against the next column and reads as one run-on.
      for (let r = 2; r <= ws.rowCount; r++) ws.getRow(r).getCell(c).alignment = { horizontal: 'left' }
    }
  }

  const buffer = await wb.xlsx.writeBuffer()
  return buffer as ArrayBuffer
}

export async function buildWorkbook(sheets: ReportSheet[]): Promise<Blob> {
  return new Blob([await buildWorkbookBytes(sheets)], { type: XLSX_MIME })
}

/** Builds a one-sheet workbook and downloads it: every export in the app has the same shape. */
export async function downloadSheet(fileName: string, sheet: ReportSheet): Promise<void> {
  downloadWorkbook(fileName, await buildWorkbook([sheet]))
}

export function downloadWorkbook(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
