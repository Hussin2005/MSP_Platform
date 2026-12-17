import { db, dbError } from './db'

export interface LeaderboardRow {
  rank: number
  studentId: string
  fullName: string
  totalPoints: number
  isMe: boolean
  totalCount: number
  /** Titles of the tracks the student is enrolled in, sorted; only the filtered track when one is picked. */
  trackTitles: string[]
}

export interface MyRank {
  rank: number
  totalPoints: number
  totalStudents: number
}

export interface PointRule {
  id: string
  code: string
  name: string
  description: string | null
  points: number
  trackId: string | null
  trackTitle: string | null
  isActive: boolean
}

export interface PointTransaction {
  id: string
  studentId: string
  studentName: string | null
  points: number
  sourceType: string
  reason: string | null
  trackId: string | null
  trackTitle: string | null
  ruleName: string | null
  awardedByName: string | null
  createdAt: string
}

export interface Badge {
  id: string
  code: string
  name: string
  description: string | null
  icon: string | null
  criteria: string | null
  trackId: string | null
  trackTitle: string | null
  isActive: boolean
  isRepeatable: boolean
  awards: number
}

export interface BadgeAward {
  id: string
  studentId: string
  studentName: string | null
  badgeId: string
  badgeName: string
  icon: string | null
  awardedAt: string
  awardedByName: string | null
  note: string | null
}

export interface GamificationBadge {
  awardId: string
  badgeId: string
  name: string
  description: string | null
  icon: string | null
  criteria: string | null
  trackId: string | null
  trackTitle: string | null
  awardedAt: string
  note: string | null
  repeatable: boolean
}

export interface GamificationTrack {
  trackId: string
  title: string
  points: number
  rank: number
  totalStudents: number
  attendance: AttendanceCounts
}

export interface AttendanceCounts {
  present: number
  late: number
  absent: number
  excused: number
  marked: number
  rate: number | null
}

export interface GamificationSummary {
  studentId: string
  fullName: string | null
  totalPoints: number
  global: { rank: number; totalStudents: number; points: number }
  attendance: AttendanceCounts
  tracks: GamificationTrack[]
  badges: GamificationBadge[]
  recent: { id: string; points: number; sourceType: string; reason: string | null; trackTitle: string | null; createdAt: string }[]
}

type Row = Record<string, unknown>
const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))
const s = (v: unknown) => (v === null || v === undefined ? null : String(v))
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))

const counts = (v: unknown): AttendanceCounts => {
  const r = (v ?? {}) as Row
  return {
    present: n(r.present), late: n(r.late), absent: n(r.absent), excused: n(r.excused), marked: n(r.marked),
    rate: r.rate === null || r.rate === undefined ? null : Number(r.rate),
  }
}

// ---- leaderboards ------------------------------------------------------------------------------------------
export async function getLeaderboard(trackId: string | null, limit = 20, offset = 0): Promise<LeaderboardRow[]> {
  const { data, error } = await db().rpc('leaderboard', { _track: trackId, _limit: limit, _offset: offset })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[]).map((r) => ({
    rank: n(r.rank), studentId: r.student_id as string, fullName: (r.full_name as string) ?? 'Student',
    totalPoints: n(r.total_points), isMe: Boolean(r.is_me), totalCount: n(r.total_count),
    trackTitles: Array.isArray(r.track_titles) ? (r.track_titles as string[]) : [],
  }))
}

export async function getMyRank(trackId: string | null): Promise<MyRank | null> {
  const { data, error } = await db().rpc('my_rank', { _track: trackId })
  if (error) throw dbError(error)
  const r = ((data ?? []) as Row[])[0]
  return r ? { rank: n(r.rank), totalPoints: n(r.total_points), totalStudents: n(r.total_students) } : null
}

// ---- points ------------------------------------------------------------------------------------------------
const RULE_SELECT = 'id, code, name, description, points, track_id, is_active, track:tracks(title)'

export async function listPointRules(): Promise<PointRule[]> {
  const { data, error } = await db().from('point_rules').select(RULE_SELECT).order('track_id', { nullsFirst: true }).order('name')
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const t = one(r.track as Row | Row[] | null)
    return {
      id: r.id as string, code: r.code as string, name: r.name as string, description: s(r.description),
      points: n(r.points), trackId: s(r.track_id), trackTitle: t ? ((t.title as string) ?? null) : null, isActive: Boolean(r.is_active),
    }
  })
}

export interface PointRuleInput {
  id?: string | null
  code: string
  name: string
  description: string
  points: number
  trackId: string | null
  isActive: boolean
}

export async function savePointRule(input: PointRuleInput): Promise<string> {
  const { data, error } = await db().rpc('save_point_rule', {
    _id: input.id ?? null, _code: input.code.trim().toLowerCase(), _name: input.name.trim(),
    _description: input.description.trim() || null, _points: input.points, _track: input.trackId, _is_active: input.isActive,
  })
  if (error) throw dbError(error)
  return data as string
}

export async function setPointRuleActive(id: string, active: boolean): Promise<void> {
  const { error } = await db().rpc('set_point_rule_active', { _id: id, _active: active })
  if (error) throw dbError(error)
}

const TX_SELECT = 'id, student_id, points, source_type, reason, track_id, created_at, student:profiles!point_transactions_student_id_fkey(username, full_name), track:tracks(title), rule:point_rules(name), awarded:profiles!point_transactions_awarded_by_fkey(username, full_name)'

export async function listPointTransactions(options: { trackId?: string | null; studentId?: string | null; limit?: number } = {}): Promise<PointTransaction[]> {
  let q = db().from('point_transactions').select(TX_SELECT).order('created_at', { ascending: false }).limit(options.limit ?? 50)
  if (options.trackId) q = q.eq('track_id', options.trackId)
  if (options.studentId) q = q.eq('student_id', options.studentId)
  const { data, error } = await q
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const student = one(r.student as Row | Row[] | null)
    const track = one(r.track as Row | Row[] | null)
    const rule = one(r.rule as Row | Row[] | null)
    const awarded = one(r.awarded as Row | Row[] | null)
    return {
      id: r.id as string, studentId: r.student_id as string, studentName: student ? (((student.username as string) || (student.full_name as string)) ?? null) : null,
      points: n(r.points), sourceType: r.source_type as string, reason: s(r.reason), trackId: s(r.track_id),
      trackTitle: track ? ((track.title as string) ?? null) : null, ruleName: rule ? ((rule.name as string) ?? null) : null,
      awardedByName: awarded ? (((awarded.username as string) || (awarded.full_name as string)) ?? null) : null, createdAt: r.created_at as string,
    }
  })
}

export interface AwardInput {
  studentId: string
  trackId: string | null
  ruleId: string | null
  points: number | null
  sourceType: string
  sourceId: string | null
  reason: string
}

export async function awardPoints(input: AwardInput): Promise<string> {
  const { data, error } = await db().rpc('award_points', {
    _student: input.studentId, _track: input.trackId, _rule: input.ruleId, _points: input.points,
    _source_type: input.sourceType, _source_id: input.sourceId, _reason: input.reason.trim(),
  })
  if (error) throw dbError(error)
  return data as string
}

export async function reversePointTransaction(id: string, reason: string): Promise<void> {
  const { error } = await db().rpc('reverse_point_transaction', { _id: id, _reason: reason.trim() })
  if (error) throw dbError(error)
}

export async function getPlatformSetting(key: string): Promise<number> {
  const { data, error } = await db().from('platform_settings').select('value').eq('key', key).maybeSingle()
  if (error) throw dbError(error)
  const v = data?.value as unknown
  return typeof v === 'number' ? v : Number(v ?? 0)
}

export async function setInstructorManualLimit(value: number): Promise<void> {
  const { error } = await db().rpc('update_platform_setting', { _key: 'instructor_manual_points_max', _value: value })
  if (error) throw dbError(error)
}

// ---- badges ------------------------------------------------------------------------------------------------
const BADGE_SELECT = 'id, code, name, description, icon, criteria, track_id, is_active, is_repeatable, track:tracks(title), awards:student_badges(count)'

export async function listBadges(): Promise<Badge[]> {
  const { data, error } = await db().from('badges').select(BADGE_SELECT).order('name')
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const t = one(r.track as Row | Row[] | null)
    const a = one(r.awards as { count: number }[] | { count: number } | null)
    return {
      id: r.id as string, code: r.code as string, name: r.name as string, description: s(r.description), icon: s(r.icon),
      criteria: s(r.criteria), trackId: s(r.track_id), trackTitle: t ? ((t.title as string) ?? null) : null,
      isActive: Boolean(r.is_active), isRepeatable: Boolean(r.is_repeatable), awards: a ? Number(a.count) : 0,
    }
  })
}

/** Delete a badge definition. Returns how many awards were removed with it. */
export async function deleteBadge(id: string): Promise<number> {
  const { data, error } = await db().rpc('delete_badge', { _id: id })
  if (error) throw dbError(error)
  return Number(data ?? 0)
}

export interface BadgeInput {
  id?: string | null
  /** The code of a badge being edited, kept as it is. A new badge leaves it out and gets one from its name. */
  code?: string | null
  name: string
  description: string
  icon: string
  criteria: string
  trackId: string | null
  isActive: boolean
  isRepeatable: boolean
}

const BADGE_CODE_RE = /^[a-z0-9_]{2,60}$/

/** A short, stable hash, used to build a code for a name with no Latin letters or digits. */
function shortHash(text: string): string {
  let h = 0x811c9dc5
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36).padStart(6, '0').slice(0, 6)
}

/** The code a badge gets from its name: lowercase, accents removed, runs of other characters become one underscore. */
export function badgeCodeFromName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (slug.length >= 2) return slug.slice(0, 60)
  // An Arabic name, an emoji or a single letter still needs a code, so fall back to a hash of the name.
  return `badge_${shortHash(name.trim() || 'badge')}`
}

/** The first code at or after `base` that nothing else uses: base, base_2, base_3, ... */
export function uniqueBadgeCode(base: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (code) => code.toLowerCase()))
  const root = base.slice(0, 60)
  if (!used.has(root)) return root
  for (let n = 2; n <= 999; n++) {
    const suffix = `_${n}`
    const candidate = `${root.slice(0, 60 - suffix.length)}${suffix}`
    if (!used.has(candidate)) return candidate
  }
  throw new Error('Could not create a unique badge code. Please try again.')
}

async function badgeCodesInUse(): Promise<string[]> {
  const { data, error } = await db().from('badges').select('code')
  if (error) throw dbError(error)
  return ((data ?? []) as { code: string }[]).map((row) => String(row.code))
}

export async function saveBadge(input: BadgeInput): Promise<string> {
  const params = (code: string) => ({
    _id: input.id ?? null, _code: code, _name: input.name.trim(),
    _description: input.description.trim() || null, _icon: input.icon.trim() || null,
    _criteria: input.criteria.trim() || null, _track: input.trackId, _is_active: input.isActive, _is_repeatable: input.isRepeatable,
  })
  // An edited badge keeps the code it already has; only a new one has a code generated for it.
  const kept = input.code?.trim().toLowerCase()
  if (kept && BADGE_CODE_RE.test(kept)) {
    const { data, error } = await db().rpc('save_badge', params(kept))
    if (error) throw dbError(error)
    return data as string
  }
  let taken = await badgeCodesInUse()
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = uniqueBadgeCode(badgeCodeFromName(input.name.trim()), taken)
    const { data, error } = await db().rpc('save_badge', params(code))
    if (!error) return data as string
    // Another badge took the code between the read and the insert: re-read and take the next free one.
    if (error.code !== '23505') throw dbError(error)
    taken = Array.from(new Set([...(await badgeCodesInUse()), code]))
  }
  throw new Error('Could not create a unique badge code. Please try again.')
}

export async function awardBadge(studentId: string, badgeId: string, note: string): Promise<string> {
  const { data, error } = await db().rpc('award_badge', { _student: studentId, _badge: badgeId, _note: note.trim() || null })
  if (error) throw dbError(error)
  return data as string
}

export async function revokeBadge(awardId: string, reason: string): Promise<void> {
  const { error } = await db().rpc('revoke_badge', { _award: awardId, _reason: reason.trim() || null })
  if (error) throw dbError(error)
}

const AWARD_SELECT = 'id, student_id, badge_id, awarded_at, note, student:profiles!student_badges_student_id_fkey(username, full_name), badge:badges(name, icon), awarded:profiles!student_badges_awarded_by_fkey(username, full_name)'

export async function listBadgeAwards(options: { studentId?: string; badgeId?: string; limit?: number } = {}): Promise<BadgeAward[]> {
  let q = db().from('student_badges').select(AWARD_SELECT).order('awarded_at', { ascending: false }).limit(options.limit ?? 50)
  if (options.studentId) q = q.eq('student_id', options.studentId)
  if (options.badgeId) q = q.eq('badge_id', options.badgeId)
  const { data, error } = await q
  if (error) throw dbError(error)
  return (data ?? []).map((r) => {
    const student = one(r.student as Row | Row[] | null)
    const badge = one(r.badge as Row | Row[] | null)
    const awarded = one(r.awarded as Row | Row[] | null)
    return {
      id: r.id as string, studentId: r.student_id as string, studentName: student ? (((student.username as string) || (student.full_name as string)) ?? null) : null,
      badgeId: r.badge_id as string, badgeName: badge ? ((badge.name as string) ?? '') : '', icon: badge ? s(badge.icon) : null,
      awardedAt: r.awarded_at as string, awardedByName: awarded ? (((awarded.username as string) || (awarded.full_name as string)) ?? null) : null, note: s(r.note),
    }
  })
}

// ---- dashboard ---------------------------------------------------------------------------------------------
export async function getGamification(studentId?: string): Promise<GamificationSummary> {
  const { data, error } = await db().rpc('student_gamification', { _student: studentId ?? null })
  if (error) throw dbError(error)
  const d = (data ?? {}) as Row
  const g = (d.global ?? {}) as Row
  return {
    studentId: d.student_id as string,
    fullName: s(d.full_name),
    totalPoints: n(d.total_points),
    global: { rank: n(g.rank), totalStudents: n(g.total_students), points: n(g.points) },
    attendance: counts(d.attendance),
    tracks: ((d.tracks ?? []) as Row[]).map((t) => ({
      trackId: t.track_id as string, title: (t.title as string) ?? '', points: n(t.points), rank: n(t.rank),
      totalStudents: n(t.total_students), attendance: counts(t.attendance),
    })),
    badges: ((d.badges ?? []) as Row[]).map((b) => ({
      awardId: b.award_id as string, badgeId: b.badge_id as string, name: (b.name as string) ?? '',
      description: s(b.description), icon: s(b.icon), criteria: s(b.criteria), trackId: s(b.track_id),
      trackTitle: s(b.track_title), awardedAt: b.awarded_at as string, note: s(b.note), repeatable: Boolean(b.repeatable),
    })),
    recent: ((d.recent ?? []) as Row[]).map((r) => ({
      id: r.id as string, points: n(r.points), sourceType: (r.source_type as string) ?? '', reason: s(r.reason),
      trackTitle: s(r.track_title), createdAt: r.created_at as string,
    })),
  }
}

/** Admin-only: search students by name or email, for platform-wide badges and awards. */
export async function searchStudents(search: string, limit = 20): Promise<{ id: string; name: string; email: string }[]> {
  const { data, error } = await db().rpc('admin_list_users', { _search: search, _limit: limit, _offset: 0 })
  if (error) throw dbError(error)
  return ((data ?? []) as Row[])
    .filter((r) => r.role === 'student')
    .map((r) => ({ id: r.id as string, name: (r.username as string) || (r.full_name as string) || (r.email as string) || 'Student', email: (r.email as string) ?? '' }))
}
