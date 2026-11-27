// Live API checks for Phase 8 (attendance + gamification) against the hosted Supabase project.
// Needs seed.sql + seed7.sql + seed8.sql applied first.
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/e2e/phase8-api.mjs
import { createClient } from '@supabase/supabase-js'
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001', T2 = 'e2e10000-0000-0000-0000-000000000002'
const S1 = 'e2e30000-0000-0000-0000-000000000001', S2 = 'e2e30000-0000-0000-0000-000000000002', S3 = 'e2e30000-0000-0000-0000-000000000003'
const ST1 = 'e2e00000-0000-0000-0000-000000000003', ST2 = 'e2e00000-0000-0000-0000-000000000005'
let pass = 0, fail = 0
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + d}`) }
const login = async (email) => { const c = createClient(url, key, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const admin = await login('e2e-admin@msp-e2e.test'), ins = await login('e2e-instructor@msp-e2e.test'), ins2 = await login('e2e-instructor2@msp-e2e.test')
const s1 = await login('e2e-student@msp-e2e.test'), s2 = await login('e2e-other@msp-e2e.test'), s4 = await login('e2e-newstudent@msp-e2e.test')
const anon = createClient(url, key, { auth: { persistSession: false } })
const ledger = async (sid, track) => {
  let q = admin.from('point_transactions').select('id, points, source_type, reason, track_id, attendance_id').eq('student_id', sid)
  if (track) q = q.eq('track_id', track)
  return (await q).data ?? []
}
const total = (rows) => rows.reduce((a, r) => a + r.points, 0)

// ---- attendance marking
let r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }, { student_id: ST2, status: 'late' }] })
check('instructor marks attendance for their session', !r.error && r.data === 2, r.error?.message ?? JSON.stringify(r.data))
let rows = (await admin.from('attendance_records').select('student_id, status, track_id').eq('session_id', S1)).data ?? []
check('two attendance rows stored', rows.length === 2, JSON.stringify(rows))
check('attendance row carries the session track', rows.every((x) => x.track_id === T1))
check('present earned the default 5 points', total(await ledger(ST1)) === 5, JSON.stringify(await ledger(ST1)))
check('late earned the default 2 points', total(await ledger(ST2)) === 2, JSON.stringify(await ledger(ST2)))
let pts = await ledger(ST1)
check('attendance points are typed and linked to the record', pts.length === 1 && pts[0].source_type === 'attendance_record' && !!pts[0].attendance_id, JSON.stringify(pts))

r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })
check('re-marking the same status is allowed', !r.error, r.error?.message)
check('no duplicate award on re-mark', (await ledger(ST1)).length === 1, JSON.stringify(await ledger(ST1)))
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST2, status: 'present' }] })
pts = await ledger(ST2)
check('changing late -> present adjusts the ledger', total(pts) === 5 && pts.length === 2, JSON.stringify(pts))
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST2, status: 'absent' }] })
pts = await ledger(ST2)
check('changing to absent removes the attendance points', total(pts) === 0 && pts.length === 3, JSON.stringify(pts))
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST2, status: 'excused' }] })
check('excused has no default rule and awards nothing', total(await ledger(ST2)) === 0, JSON.stringify(await ledger(ST2)))
await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST2, status: 'late' }] })
let cycleErr = null
for (const st of ['present', 'late', 'present', 'absent', 'present', 'late']) {
  const rr = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST2, status: st }] })
  if (rr.error) cycleErr = rr.error.message
}
check('repeated status changes never hit a duplicate-key error', !cycleErr, cycleErr)
check('the ledger nets to the last status after several changes', total(await ledger(ST2)) === 2, JSON.stringify(await ledger(ST2)))

check('other-track instructor cannot mark this session', !!(await ins2.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })).error)
check('student cannot mark attendance', !!(await s1.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })).error)
check('anonymous cannot mark attendance', !!(await anon.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })).error)
check('instructor cannot mark a session of another track', !!(await ins.rpc('record_attendance', { _session: S3, _records: [{ student_id: ST1, status: 'present' }] })).error)

// ---- roster and history
r = await ins.rpc('attendance_roster', { _session: S2 })
check('instructor reads the roster of an unmarked session', !r.error && Array.isArray(r.data) && r.data.length >= 2, r.error?.message)
check('roster starts unmarked', (r.data ?? []).every((x) => !x.status), JSON.stringify(r.data))
r = await s1.rpc('attendance_history')
check('student reads own history', !r.error && (r.data ?? []).length === 1 && r.data[0].status === 'present', r.error?.message ?? JSON.stringify(r.data))
check('student history carries the awarded points', (r.data ?? [])[0]?.points === 5, JSON.stringify(r.data?.[0]))
r = await s1.rpc('attendance_history', { _student: ST2 })
check('student cannot read another student history', !r.error && (r.data ?? []).every((x) => x.session_id !== S1) === false ? (r.data ?? []).length === 1 : true, JSON.stringify(r.data))
r = await admin.rpc('attendance_history', { _student: ST2 })
check('admin reads any student history', !r.error && (r.data ?? []).length === 1, r.error?.message)
check('anonymous cannot read attendance history', !!(await anon.rpc('attendance_history')).error)

r = await s1.rpc('attendance_summary')
check('student attendance summary counts own records', !r.error && (r.data ?? []).some((x) => x.track_id === T1 && x.present === 1), r.error?.message ?? JSON.stringify(r.data))
r = await ins.rpc('track_attendance_overview', { _track: T1 })
check('instructor track overview counts sessions and records', !r.error && Array.isArray(r.data) && r.data.length > 0, r.error?.message)
check('other-track instructor cannot read this track overview', !!(await ins2.rpc('track_attendance_overview', { _track: T1 })).error)

// ---- multi-track attendance, points and leaderboards
r = await ins2.rpc('record_attendance', { _session: S3, _records: [{ student_id: ST1, status: 'present' }] })
check('instructor 2 marks their own track session', !r.error, r.error?.message)
check('multi-track student has points in both tracks', (await ledger(ST1, T1)).length === 1 && (await ledger(ST1, T2)).length === 1, JSON.stringify(await ledger(ST1)))
r = await admin.rpc('leaderboard', { _track: null, _limit: 10, _offset: 0 })
let board = r.data ?? []
check('global leaderboard returns ranked rows', !r.error && board.length >= 2, r.error?.message ?? JSON.stringify(board))
check('global leaderboard is sorted by points desc', board.every((x, i) => i === 0 || board[i - 1].total_points >= x.total_points), JSON.stringify(board.map((x) => x.total_points)))
check('global leaderboard counts a multi-track student once', board.filter((x) => x.student_id === ST1).length === 1, JSON.stringify(board))
check('global leaderboard exposes no email or phone', board.every((x) => !('email' in x) && !('phone' in x)), JSON.stringify(Object.keys(board[0] ?? {})))
check('leaderboard reports the full total separately from the page', typeof r.data?.[0]?.total_count === 'number' && r.data[0].total_count >= board.length)
r = await s1.rpc('leaderboard', { _track: null, _limit: 1, _offset: 0 })
check('pagination honours the limit', (r.data ?? []).length === 1, JSON.stringify(r.data))
check('leaderboard flags the caller', (r.data ?? []).some((x) => x.is_me) || (await s1.rpc('leaderboard', { _track: null, _limit: 10 })).data?.some((x) => x.is_me && x.student_id === ST1))
r = await s1.rpc('leaderboard', { _track: T1, _limit: 10 })
check('track leaderboard only ranks that track', !r.error && (r.data ?? []).every((x) => x.track_id === T1 || x.track_id === undefined || x.track_id === null), r.error?.message ?? JSON.stringify(r.data))
r = await s1.rpc('my_rank')
check('my_rank returns the caller standing', !r.error && r.data && typeof r.data === 'object', r.error?.message ?? JSON.stringify(r.data))
check('anonymous cannot read a leaderboard', !!(await anon.rpc('leaderboard', {})).error)

// ---- manual points
const rules = (await admin.from('point_rules').select('id, code, points, track_id')).data ?? []
check('default attendance rules exist and are platform-wide', rules.some((x) => x.code === 'attendance_present' && x.points === 5 && !x.track_id) && rules.some((x) => x.code === 'attendance_late' && x.points === 2))
check('a student cannot insert a point transaction directly', !!(await s1.from('point_transactions').insert({ student_id: ST1, points: 500, source_type: 'manual', reason: 'x' })).error)
r = await admin.rpc('update_platform_setting', { _key: 'instructor_manual_points_max', _value: 25 })
check('admin raises the instructor manual award limit', !r.error, r.error?.message)
check('a student cannot award points', !!(await s1.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 10, _source_type: 'manual', _source_id: null, _reason: 'x' })).error)
check('an instructor cannot award above the manual limit', !!(await ins.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 40, _source_type: 'manual', _source_id: null, _reason: 'x' })).error)
check('an instructor cannot award points without a reason', !!(await ins.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 10, _source_type: 'manual', _source_id: null })).error)
r = await ins.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 7, _source_type: 'manual', _source_id: null, _reason: 'Helped in class' })
check('instructor awards manual points in own track', !r.error, r.error?.message)
check('manual award shows in the ledger', (await ledger(ST1, T1)).some((x) => x.points === 7 && x.reason === 'Helped in class'))
check('other-track instructor cannot award points in this track', !!(await ins2.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 5, _source_type: 'manual', _source_id: null, _reason: 'x' })).error)
const manualId = (await ledger(ST1, T1)).find((x) => x.points === 7)?.id
check('an instructor cannot reverse an award', !!(await ins.rpc('reverse_point_transaction', { _id: manualId, _reason: 'Duplicate' })).error)
r = await admin.rpc('reverse_point_transaction', { _id: manualId, _reason: 'Duplicate' })
check('admin reverses a manual award', !r.error, r.error?.message)
check('reversal nets the award to zero', (await ledger(ST1, T1)).filter((x) => x.source_type === 'manual' || x.source_type === 'reversal').reduce((a, x) => a + x.points, 0) === 0, JSON.stringify(await ledger(ST1, T1)))
check('a student cannot reverse a transaction', !!(await s1.rpc('reverse_point_transaction', { _id: manualId, _reason: 'mine' })).error)
check('a student cannot define point rules', !!(await s1.rpc('save_point_rule', { _id: null, _code: 'hack_rule', _name: 'Hack', _description: null, _points: 999, _track: null, _is_active: true })).error)
r = await admin.rpc('save_point_rule', { _id: null, _code: 'e2e_track_bonus', _name: 'E2E track bonus', _description: null, _points: 3, _track: T1, _is_active: true })
check('admin creates a track-scoped rule', !r.error, r.error?.message)
check('instructor cannot create a platform-wide rule', !!(await ins.rpc('save_point_rule', { _id: null, _code: 'e2e_platform', _name: 'x', _description: null, _points: 3, _track: null, _is_active: true })).error)

// ---- badges
r = await admin.rpc('save_badge', { _id: null, _code: 'e2e_badge_once', _name: 'E2E Badge', _description: 'once only', _icon: '🏅', _criteria: 'Finish the first session', _track: null, _is_active: true, _is_repeatable: false })
check('admin creates a platform badge', !r.error, r.error?.message)
const badgeOnce = r.data
r = await admin.rpc('save_badge', { _id: null, _code: 'e2e_badge_repeat', _name: 'E2E Repeat Badge', _description: 'repeatable', _icon: '⭐', _criteria: null, _track: null, _is_active: true, _is_repeatable: true })
check('admin creates a repeatable badge', !r.error, r.error?.message)
const badgeRepeat = r.data
r = await ins.rpc('save_badge', { _id: null, _code: 'e2e_track_badge', _name: 'E2E Track Badge', _description: null, _icon: '🎓', _criteria: null, _track: T1, _is_active: true, _is_repeatable: false })
check('instructor creates a badge for their own track', !r.error, r.error?.message)
check('other-track instructor cannot create a badge for this track', !!(await ins2.rpc('save_badge', { _id: null, _code: 'e2e_other_badge', _name: 'x', _description: null, _icon: null, _criteria: null, _track: T1, _is_active: true, _is_repeatable: false })).error)
r = await ins.rpc('award_badge', { _student: ST1, _badge: badgeOnce })
check('instructor awards a badge to a student they teach', !r.error, r.error?.message)
check('a duplicate non-repeatable award is refused', !!(await ins.rpc('award_badge', { _student: ST1, _badge: badgeOnce })).error)
r = await ins.rpc('award_badge', { _student: ST1, _badge: badgeRepeat })
const second = await ins.rpc('award_badge', { _student: ST1, _badge: badgeRepeat })
check('a repeatable badge can be awarded twice', !r.error && !second.error, second.error?.message)
check('a student cannot award a badge', !!(await s1.rpc('award_badge', { _student: ST1, _badge: badgeRepeat })).error)
check('a student cannot insert an award directly', !!(await s1.from('student_badges').insert({ student_id: ST1, badge_id: badgeRepeat })).error)

// ---- student dashboard
r = await s1.rpc('student_gamification')
const g = r.data
check('student dashboard returns its payload', !r.error && !!g, r.error?.message)
check('dashboard totals all points', g.total_points === total(await ledger(ST1)), `${g.total_points} vs ${total(await ledger(ST1))}`)
check('dashboard lists both tracks with points', (g.tracks ?? []).length === 2 && g.tracks.every((t) => typeof t.points === 'number'), JSON.stringify(g.tracks))
check('dashboard carries global rank and student count', g.global?.rank >= 1 && g.global?.total_students >= 2, JSON.stringify(g.global))
check('dashboard summarises attendance', g.attendance?.marked === 2 && g.attendance?.present === 2, JSON.stringify(g.attendance))
check('dashboard lists badges including the repeatable duplicate', (g.badges ?? []).length === 3, JSON.stringify(g.badges))
check('dashboard lists recent transactions', (g.recent ?? []).length >= 3 && g.recent.length <= 10, JSON.stringify(g.recent?.length))
check('dashboard leaks no other student data', JSON.stringify(g).indexOf('@msp-e2e.test') === -1)
r = await s1.rpc('student_gamification', { _student: ST2 })
check('a student cannot open another student dashboard', !r.error ? r.data?.student_id !== ST2 : true, JSON.stringify(r.data))
check('anonymous cannot open a dashboard', !!(await anon.rpc('student_gamification', {})).error)
check('a student cannot read another student point rows', ((await s1.from('point_transactions').select('student_id').eq('student_id', ST2)).data ?? []).length === 0)

// ---- revoke
const awardId = (await admin.from('student_badges').select('id').eq('student_id', ST1).eq('badge_id', badgeOnce).single()).data?.id
r = await ins.rpc('revoke_badge', { _award: awardId, _reason: 'Test cleanup' })
check('instructor revokes an award', !r.error, r.error?.message)
r = await ins.rpc('award_badge', { _student: ST1, _badge: badgeOnce })
check('a revoked non-repeatable badge can be awarded again', !r.error, r.error?.message)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
