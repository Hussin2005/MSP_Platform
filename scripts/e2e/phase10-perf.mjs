// Phase 10 performance measurements through the real API (PostgREST + RLS), after seed-perf.sql.
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/e2e/phase10-perf.mjs
// Times include the network round trip from the test machine to the London project.
import { createClient } from '@supabase/supabase-js'
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, PW = 'E2e-Test-pass-1'
const uid = (k, n) => `ae${k}0000-0000-0000-0000-${String(n).padStart(12, '0')}`
const login = async (email) => { const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const T1 = uid('30', 1), T2 = uid('30', 2)
const admin = await login('perf-admin@msp-perf.test'), ins = await login('perf-instructor-1@msp-perf.test'), stu = await login('perf-student-1@msp-perf.test'), pend = await login('perf-student-260@msp-perf.test')
const stuTracks = (await stu.from('track_enrollments').select('track_id')).data.map((x) => x.track_id)
const TS = stuTracks[0]
const asg = (await stu.from('assignments').select('id').eq('track_id', TS).limit(1)).data[0].id
const ses = (await ins.from('track_sessions').select('id').eq('track_id', T1).limit(1)).data[0].id
const cases = [
  ['student', 'dashboard context (my_context)', () => stu.rpc('my_context')],
  ['student', 'track catalog', () => stu.rpc('catalog_tracks')],
  ['student', 'my tracks (enrolments)', () => stu.from('track_enrollments').select('*, tracks(title)')],
  ['student', 'sessions of a track', () => stu.from('track_sessions').select('*').eq('track_id', TS).order('session_number')],
  ['student', 'materials of a track', () => stu.from('learning_materials').select('*').eq('track_id', TS)],
  ['student', 'assignment list', () => stu.from('assignments').select('*').eq('track_id', TS)],
  ['student', 'my submissions', () => stu.from('submissions').select('*, grades(score)')],
  ['student', 'leaderboard top 50', () => stu.rpc('leaderboard', { _track: TS, _limit: 50, _offset: 0 })],
  ['student', 'my rank', () => stu.rpc('my_rank', { _track: TS })],
  ['student', 'points, badges (student_gamification)', () => stu.rpc('student_gamification', { _student: null })],
  ['student', 'attendance history', () => stu.rpc('attendance_history', { _student: null, _track: null, _limit: 100, _offset: 0 })],
  ['student', 'notifications page', () => stu.from('notifications').select('*').order('created_at', { ascending: false }).range(0, 19)],
  ['student', 'unread count', () => stu.rpc('unread_notification_count')],
  ['instructor', 'application list of the track', () => ins.rpc('list_applications', { _track: T1, _status: null, _id: null })],
  ['instructor', 'track students', () => ins.rpc('track_students', { _track: T1 })],
  ['instructor', 'attendance roster', () => ins.rpc('attendance_roster', { _session: ses })],
  ['instructor', 'track analytics', () => ins.rpc('track_analytics', { _track: T1 })],
  ['instructor', 'analytics list', () => ins.rpc('track_analytics_list')],
  ['instructor', 'submissions of the track', () => ins.from('submissions').select('*, assignments!inner(track_id)').eq('assignments.track_id', T1).limit(200)],
  ['admin', 'overview dashboard', () => admin.rpc('admin_overview')],
  ['admin', 'enrolment distribution', () => admin.rpc('admin_enrollment_distribution')],
  ['admin', 'activity feed page', () => admin.rpc('admin_activity', { _limit: 25, _offset: 0 })],
  ['admin', 'user list page (search)', () => admin.rpc('admin_list_users', { _search: 'perf-student-1', _limit: 25, _offset: 0 })],
  ['admin', 'all applications', () => admin.rpc('list_applications', { _track: null, _status: 'pending', _id: null })],
  ['admin', 'track analytics list', () => admin.rpc('track_analytics_list')],
  ['admin', 'email delivery summary', () => admin.rpc('admin_email_summary')],
  ['admin', 'email delivery list', () => admin.rpc('admin_email_deliveries', { _status: null, _limit: 25, _offset: 0 })],
  ['admin', 'report: students and points (500 rows)', () => admin.rpc('report_students', { _track: T1, _limit: 500, _offset: 0 })],
  ['admin', 'report: attendance (500 rows)', () => admin.rpc('report_attendance', { _track: T1, _limit: 500, _offset: 0 })],
  ['admin', 'report: submissions (500 rows)', () => admin.rpc('report_submissions', { _track: T1, _limit: 500, _offset: 0 })],
  ['admin', 'report: applications', () => admin.rpc('report_applications', { _track: T1, _limit: 500, _offset: 0 })],
]
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]
const out = []
for (const [role, name, fn] of cases) {
  const ms = []; let n = 0, err = null
  await fn() // warm-up
  for (let i = 0; i < 8; i++) { const t = performance.now(); const r = await fn(); ms.push(performance.now() - t); if (r.error) err = r.error.message; n = Array.isArray(r.data) ? r.data.length : r.data ? 1 : 0 }
  out.push({ role, name, rows: n, median: Math.round(pct(ms, .5)), p95: Math.round(pct(ms, .95)), max: Math.round(Math.max(...ms)), err })
}
const bad = out.filter((o) => o.err)
console.log('role        | query                                   | rows | median ms | p95 ms | max ms')
for (const o of out) console.log(`${o.role.padEnd(11)} | ${o.name.padEnd(39)} | ${String(o.rows).padStart(4)} | ${String(o.median).padStart(9)} | ${String(o.p95).padStart(6)} | ${String(o.max).padStart(6)}${o.err ? '  ERROR ' + o.err : ''}`)
// concurrency: 40 students loading the dashboard set at once
const students = await Promise.all(Array.from({ length: 6 }, (_, i) => login(`perf-student-${i + 10}@msp-perf.test`)))
const t0 = performance.now()
const per = await Promise.all(Array.from({ length: 42 }, (_, i) => students[i % 6]).map(async (c) => { const t = performance.now(); const rs = await Promise.all([c.rpc('my_context'), c.from('track_enrollments').select('*'), c.rpc('student_gamification', { _student: null }), c.from('notifications').select('*').range(0, 19), c.rpc('unread_notification_count')]); return { ms: performance.now() - t, err: rs.some((r) => r.error) } }))
const ms = per.map((x) => x.ms)
console.log(`\n42 parallel dashboard loads (6 sessions, auth rate limit prevents more logins) (5 calls each): wall ${Math.round(performance.now() - t0)} ms, per-student median ${Math.round(pct(ms, .5))} ms, p95 ${Math.round(pct(ms, .95))} ms, errors ${per.filter((x) => x.err).length}`)
process.exit(bad.length || per.some((x) => x.err) ? 1 : 0)
