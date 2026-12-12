import { db, dbError } from './db'
import type { AttendanceStatus } from './attendance'

/**
 * Attendance check-in by code or QR. The instructor opens a short-lived code for one session; a student of that
 * track types it or scans the QR and is recorded for that session. All the rules live in the database: these
 * functions only call them.
 */

export interface CheckinCode {
  codeId: string
  code: string
  createdAt: string
  expiresAt: string
}

export interface CheckinResult {
  status: AttendanceStatus
  sessionId: string
  sessionTitle: string
  sessionNumber: number
  startsAt: string
  trackTitle: string
  /** A record already existed (this student checked in before, or the staff marked them by hand). */
  already: boolean
}

export const CHECKIN_CODE_LENGTH = 6
/** The code alphabet: no I and no O, so a code read off a screen cannot be mistyped. */
export const CHECKIN_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/

/** What the student types or scans, cleaned up: upper case, letters and digits only, six of them. */
export function normaliseCheckinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CHECKIN_CODE_LENGTH)
}

/** The link a QR code carries, so a phone camera opens the check-in page with the code already filled in. */
export function checkinUrl(code: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/student/attendance?code=${encodeURIComponent(code)}`
}

/** The code inside a scanned payload: our own check-in link, or a bare code. Null when it is neither. */
export function codeFromScan(payload: string): string | null {
  const text = payload.trim()
  if (!text) return null
  try {
    const url = new URL(text)
    const fromUrl = normaliseCheckinCode(url.searchParams.get('code') ?? '')
    return CHECKIN_CODE_PATTERN.test(fromUrl) ? fromUrl : null
  } catch {
    const bare = normaliseCheckinCode(text)
    return CHECKIN_CODE_PATTERN.test(bare) ? bare : null
  }
}

type Row = Record<string, unknown>

const mapCode = (r: Row): CheckinCode => ({
  codeId: r.code_id as string,
  code: r.code as string,
  createdAt: (r.created_at as string | null) ?? new Date().toISOString(),
  expiresAt: r.expires_at as string,
})

/** The live code of one session, or null when the instructor has not opened one (or it expired). Staff only. */
export async function currentCheckinCode(sessionId: string): Promise<CheckinCode | null> {
  const { data, error } = await db().rpc('current_checkin_code', { _session: sessionId })
  if (error) throw dbError(error)
  const row = ((data ?? []) as Row[])[0]
  return row ? mapCode(row) : null
}

/** Opens a code for one session (closing the session's previous one) and returns it. Staff only. */
export async function openCheckinCode(sessionId: string, minutes = 30): Promise<CheckinCode> {
  const { data, error } = await db().rpc('open_checkin_code', { _session: sessionId, _minutes: minutes })
  if (error) throw dbError(error)
  const row = ((data ?? []) as Row[])[0]
  if (!row) throw new Error('The code could not be created. Try again.')
  return mapCode(row)
}

/** Closes the session's live code now. Staff only. */
export async function closeCheckinCode(sessionId: string): Promise<number> {
  const { data, error } = await db().rpc('close_checkin_code', { _session: sessionId })
  if (error) throw dbError(error)
  return Number(data ?? 0)
}

/** Redeems a code for the signed-in student. Never overwrites a mark the instructor set by hand. */
export async function checkInWithCode(code: string): Promise<CheckinResult> {
  const { data, error } = await db().rpc('checkin_with_code', { _code: normaliseCheckinCode(code) })
  if (error) throw dbError(error)
  const row = ((data ?? []) as Row[])[0]
  if (!row) throw new Error('The check-in was not recorded. Ask your instructor.')
  return {
    status: row.status as AttendanceStatus,
    sessionId: row.session_id as string,
    sessionTitle: (row.session_title as string) ?? '',
    sessionNumber: Number(row.session_number ?? 0),
    startsAt: row.starts_at as string,
    trackTitle: (row.track_title as string) ?? '',
    already: Boolean(row.already),
  }
}
