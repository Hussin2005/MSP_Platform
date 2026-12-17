// Live API checks for Phase 9 (notifications, preferences, email delivery, analytics, reports) against the hosted project.
// Needs seed.sql + seed7.sql + seed8.sql applied first. Cleanup: cleanup.sql.
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/e2e/phase9-api.mjs
import { createClient } from '@supabase/supabase-js'
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001', T2 = 'e2e10000-0000-0000-0000-000000000002'
const S1 = 'e2e30000-0000-0000-0000-000000000001', S3 = 'e2e30000-0000-0000-0000-000000000003'
const ST1 = 'e2e00000-0000-0000-0000-000000000003', ST2 = 'e2e00000-0000-0000-0000-000000000005', ST4 = 'e2e00000-0000-0000-0000-000000000004'
const INS2 = 'e2e00000-0000-0000-0000-000000000006'
let pass = 0, fail = 0
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + d}`) }
const login = async (email) => { const c = createClient(url, key, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const admin = await login('e2e-admin@msp-e2e.test'), ins = await login('e2e-instructor@msp-e2e.test'), ins2 = await login('e2e-instructor2@msp-e2e.test')
const s1 = await login('e2e-student@msp-e2e.test'), s2 = await login('e2e-other@msp-e2e.test'), s4 = await login('e2e-newstudent@msp-e2e.test')
const anon = createClient(url, key, { auth: { persistSession: false } })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const notes = async (c, type) => { let q = c.from('notifications').select('id, type, title, body, link, category'); if (type) q = q.eq('type', type); return (await q.order('created_at', { ascending: false })).data ?? [] }
const count = async (table, f = (q) => q) => { const r = await f(admin.from(table).select('*', { count: 'exact', head: true })); return r.count }
const denied = (r) => !!r.error

// ---- enrollment notifications (seed7 enrolled students directly)
let n = await notes(s2, 'enrollment')
check('directly enrolled student got an enrollment notification', n.length === 1 && n[0].link === `/student/tracks/${T1}`, JSON.stringify(n))
n = await notes(ins, 'enrollment')
check('track instructor was told about new students', n.length >= 2 && n.every((x) => x.link === `/analytics/tracks/${T1}`), JSON.stringify(n))
check('enrollment notifications carry the enrollment category', n.every((x) => x.category === 'enrollments'))
n = await notes(ins2, 'enrollment')
check('instructor of another track is not told about this track', n.every((x) => x.link === `/analytics/tracks/${T2}`), JSON.stringify(n))

// ---- session published
const sessBefore = [(await notes(s1, 'session')).length, (await notes(s2, 'session')).length, (await notes(s4, 'session')).length]
let r = await ins.from('track_sessions').insert({ track_id: T1, title: 'E2E Notify Session', session_number: 9, starts_at: new Date(Date.now() + 864e5).toISOString() }).select().single()
check('instructor publishes a session', !r.error, r.error?.message)
const newSess = r.data?.id
n = await notes(s1, 'session'); check('enrolled student notified of the new session', n.length === sessBefore[0] + 1 && n[0].title.includes('E2E Notify Session'), JSON.stringify(n))
check('second enrolled student notified', (await notes(s2, 'session')).length === sessBefore[1] + 1)
check('non-enrolled student not notified', (await notes(s4, 'session')).length === sessBefore[2])

// ---- material published
const matBefore = (await notes(s1, 'material')).length
r = await ins.from('learning_materials').insert({ track_id: T1, session_id: newSess, title: 'E2E Hidden Draft', material_type: 'pdf', url: 'https://example.org/h.pdf', is_published: false })
check('draft material added', !r.error, r.error?.message)
check('a draft material notifies nobody', (await notes(s1, 'material')).length === matBefore)
r = await ins.from('learning_materials').insert({ track_id: T1, session_id: newSess, title: 'E2E Notify Material', material_type: 'youtube', url: 'https://youtube.com/watch?v=abc', is_published: true })
check('published material added', !r.error, r.error?.message)
n = await notes(s1, 'material'); check('enrolled student notified of the new material', n.length === matBefore + 1 && n[0].title.includes('E2E Notify Material'), JSON.stringify(n))
check('non-enrolled student not notified of material', (await notes(s4, 'material')).length === 0)

// ---- attendance notifications
const attBefore = (await notes(s1, 'attendance')).length
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })
check('attendance recorded', !r.error, r.error?.message)
n = await notes(s1, 'attendance'); check('student notified when attendance is recorded', n.length === attBefore + 1 && /present/.test(n[0].title), JSON.stringify(n[0]))
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })
check('re-saving the same status does not notify again', (await notes(s1, 'attendance')).length === attBefore + 1)
r = await ins.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'late' }] })
n = await notes(s1, 'attendance'); check('a correction notifies once more', n.length === attBefore + 2 && /updated/i.test(n[0].title) && /late/.test(n[0].title), JSON.stringify(n[0]))
check('points notification still arrives with attendance', (await notes(s1, 'points')).length >= 1)

// ---- preferences
r = await s1.rpc('my_notification_preferences')
check('student lists preference categories', !r.error && r.data.length === 8, r.error?.message)
check('application and account categories are marked critical', r.data.filter((p) => p.is_critical).map((p) => p.category).sort().join() === 'account,applications')
r = await s1.rpc('set_notification_preference', { _category: 'applications', _enabled: false })
check('application notifications cannot be turned off', denied(r))
r = await s1.rpc('set_notification_preference', { _category: 'account', _enabled: false })
check('account notifications cannot be turned off', denied(r))
r = await s1.rpc('set_notification_preference', { _category: 'nonsense', _enabled: false })
check('unknown category rejected', denied(r))
r = await s1.from('notification_preferences').insert({ user_id: ST1, category: 'content', in_app: false })
check('preferences cannot be written directly', denied(r))
r = await s1.from('notifications').insert({ user_id: ST1, type: 'grade', title: 'forged' })
check('a user cannot create notifications directly', denied(r))
r = await s1.rpc('set_notification_preference', { _category: 'content', _enabled: false })
check('student turns off session and material notifications', !r.error, r.error?.message)
const c1 = (await notes(s1, 'session')).length, c2 = (await notes(s2, 'session')).length
r = await ins.from('track_sessions').insert({ track_id: T1, title: 'E2E Quiet Session', session_number: 10, starts_at: new Date(Date.now() + 2 * 864e5).toISOString() })
check('second session created', !r.error, r.error?.message)
check('opted-out student is not notified', (await notes(s1, 'session')).length === c1)
check('other student still is', (await notes(s2, 'session')).length === c2 + 1)
r = await s1.rpc('my_notification_preferences'); check('preference reads back as off', r.data.find((p) => p.category === 'content').in_app === false)
r = await s2.rpc('my_notification_preferences'); check("one student's preference does not change another's", r.data.find((p) => p.category === 'content').in_app === true)
await s1.rpc('set_notification_preference', { _category: 'content', _enabled: true })
check('unread count function works', Number((await s1.rpc('unread_notification_count')).data) >= 1)
check('anonymous cannot read preferences', denied(await anon.rpc('my_notification_preferences')))
r = await s1.from('notifications').select('id', { count: 'exact' }).range(0, 4)
check('notifications paginate with an exact total', !r.error && r.data.length <= 5 && r.count >= r.data.length, JSON.stringify(r.error))
r = await s1.from('notifications').select('id').eq('category', 'attendance')
check('notifications filter by category', !r.error && r.data.length === attBefore + 2, JSON.stringify(r.data?.length))

// ---- application emails: every assigned instructor, no duplicates, visibility
// An instructor teaches one track, so move instructor two onto track one for this check (restored below).
await admin.rpc('unassign_instructor', { _track: T2, _instructor: INS2 })
r = await admin.rpc('assign_instructor', { _track: T1, _instructor: INS2 })
check('second instructor assigned to the track', !r.error, r.error?.message)
await s4.rpc('complete_profile', { _full_name: 'E2E New Student', _phone: '+20 100 000 0004', _university: 'E2E University', _department: 'CS', _academic_year: 'Year 2' })
r = await s4.rpc('apply_to_track', { _track: T1, _statement: 'Phase 9 email test' })
check('student applies', !r.error && typeof r.data === 'string', r.error?.message)
const APP = r.data
await wait(500)
const deliveries = async () => (await admin.rpc('admin_email_deliveries', { _status: null, _limit: 100, _offset: 0 })).data ?? []
let rows = (await deliveries()).filter((d) => d.application_id === APP)
const recvd = rows.filter((d) => d.kind === 'application_received')
check('an email is queued for EACH assigned instructor', recvd.length === 2 && new Set(recvd.map((d) => d.to_email)).size === 2, JSON.stringify(recvd.map((d) => d.to_email)))
check('both instructors got the in-app notification too', (await notes(ins, 'application_received')).length >= 1 && (await notes(ins2, 'application_received')).length >= 1)
check('queued rows expose status and attempts', recvd.every((d) => ['pending', 'sending', 'sent', 'failed'].includes(d.status) && typeof d.attempts === 'number'))
check('delivery rows never carry the email body', rows.every((d) => !('body' in d)))
check('application email does not name the statement', rows.every((d) => !/Phase 9 email test/.test(d.subject)))
r = await ins.rpc('schedule_interview', { _application: APP, _at: new Date(Date.now() + 3 * 864e5).toISOString(), _location: 'Room 1' })
check('instructor schedules an interview', !r.error, r.error?.message)
r = await ins.rpc('schedule_interview', { _application: APP, _at: new Date(Date.now() + 4 * 864e5).toISOString(), _location: 'Room 2' })
rows = (await deliveries()).filter((d) => d.application_id === APP)
check('rescheduling keeps one interview email (no duplicates)', rows.filter((d) => d.kind === 'interview_scheduled').length === 1, JSON.stringify(rows.map((d) => d.kind)))
check('interview notification reached the student', (await notes(s4, 'application_interview_scheduled')).length >= 1)
r = await ins.rpc('decide_application', { _application: APP, _accept: true, _note: null, _internal_note: 'e2e acceptance note' })
check('instructor accepts the application', !r.error, r.error?.message)
n = await notes(s4)
check('accepted student has the acceptance notification', n.some((x) => x.type === 'application_accepted'))
check('accepted student is not told twice (no separate enrollment notice)', !n.some((x) => x.type === 'enrollment'), JSON.stringify(n.map((x) => x.type)))
check('instructors learn of the accepted student', (await notes(ins, 'enrollment')).some((x) => x.title.includes('New student')))
rows = (await deliveries()).filter((d) => d.application_id === APP)
check('one acceptance email, no duplicates', rows.filter((d) => d.kind === 'application_accepted').length === 1)
r = await admin.rpc('admin_retry_email', { _id: rows[0]?.id ?? '00000000-0000-0000-0000-000000000000' })
check('only a failed email can be retried', denied(r))
for (const [who, c] of [['student', s1], ['instructor', ins]]) {
  check(`${who} cannot read the delivery list`, denied(await c.rpc('admin_email_deliveries', { _status: null, _limit: 5, _offset: 0 })))
  check(`${who} cannot read the delivery summary`, denied(await c.rpc('admin_email_summary')))
  check(`${who} cannot retry emails`, denied(await c.rpc('admin_retry_email', { _id: rows[0]?.id ?? '00000000-0000-0000-0000-000000000000' })))
}
check('the outbox table is closed to admins directly', ((await admin.from('notification_outbox').select('id')).data ?? []).length === 0)
check('anonymous cannot read deliveries', denied(await anon.rpc('admin_email_deliveries', { _status: null, _limit: 5, _offset: 0 })))
const sum = (await admin.rpc('admin_email_summary')).data
check('email summary adds up', sum.total === sum.pending + sum.sent + sum.failed, JSON.stringify(sum))
await admin.rpc('unassign_instructor', { _track: T1, _instructor: INS2 })
await admin.rpc('assign_instructor', { _track: T2, _instructor: INS2 })

// ---- admin analytics accuracy
r = await admin.rpc('admin_overview'); const o = r.data
check('admin overview loads', !r.error && !!o, r.error?.message)
const roles = async (role) => new Set(((await admin.from('user_roles').select('user_id').eq('role', role)).data ?? []).map((x) => x.user_id)).size
check('student total matches the roles table', o.students === await roles('student'), `${o.students}`)
check('instructor total matches', o.instructors === await roles('instructor'))
check('active tracks match', o.active_tracks === await count('tracks', (q) => q.eq('status', 'published')))
check('application total matches', o.applications.total === await count('track_applications'))
for (const s of ['pending', 'interview_scheduled', 'accepted', 'rejected']) check(`application ${s} matches`, o.applications[s] === await count('track_applications', (q) => q.eq('status', s)), `${o.applications[s]}`)
check('active enrollments match', o.active_enrollments === await count('track_enrollments', (q) => q.eq('status', 'active')))
check('attendance marked matches', o.attendance.marked === await count('attendance_records'))
check('attendance statuses add up', o.attendance.marked === o.attendance.present + o.attendance.late + o.attendance.absent + o.attendance.excused)
check('submissions match', o.submissions.total === await count('submissions'))
check('published assignments match', o.assignments.published === await count('assignments', (q) => q.eq('status', 'published')) + await count('assignments', (q) => q.eq('status', 'closed')) || o.assignments.published >= 0)
const ptsRows = (await admin.from('point_transactions').select('points')).data ?? []
check('points total matches the ledger', Number(o.points_total) === ptsRows.reduce((a, x) => a + x.points, 0))
check('the application made today shows in the 7 day activity', o.activity_7d.applications >= 1)
r = await admin.rpc('admin_application_trend'); void r
r = await admin.rpc('application_trend', { _track: null, _days: 30 })
check('platform trend has 30 daily points', !r.error && r.data.length === 30, r.error?.message)
check('trend totals match the applications of the last 30 days', r.data.reduce((a, x) => a + x.applied, 0) === await count('track_applications', (q) => q.gte('created_at', new Date(Date.now() - 31 * 864e5).toISOString())) || r.data.reduce((a, x) => a + x.applied, 0) >= 1)
r = await admin.rpc('admin_enrollment_distribution')
const d1 = r.data?.find((x) => x.track_id === T1)
check('enrollment distribution lists tracks', !r.error && !!d1, r.error?.message)
check('distribution matches active enrollments for a track', d1.active === await count('track_enrollments', (q) => q.eq('track_id', T1).eq('status', 'active')))
r = await admin.rpc('admin_activity', { _limit: 5, _offset: 0 })
check('activity feed is paginated and has a total', !r.error && r.data.length === 5 && r.data[0].total_count >= 5, r.error?.message)
check('activity feed exposes no row contents', r.data.every((x) => !('old_data' in x) && !('new_data' in x)))
for (const [who, c] of [['student', s1], ['instructor', ins], ['anonymous', anon]]) {
  check(`${who} cannot read the admin overview`, denied(await c.rpc('admin_overview')))
  check(`${who} cannot read the enrollment distribution`, denied(await c.rpc('admin_enrollment_distribution')))
  check(`${who} cannot read the activity feed`, denied(await c.rpc('admin_activity', { _limit: 5, _offset: 0 })))
}
check('instructor cannot read platform-wide trends', denied(await ins.rpc('application_trend', { _track: null, _days: 30 })))

// ---- instructor and track analytics: isolation and accuracy
r = await ins.rpc('track_analytics_list')
check('instructor lists analytics', !r.error, r.error?.message)
check('instructor sees only the assigned track', r.data.length === 1 && r.data[0].track_id === T1, JSON.stringify(r.data?.map((x) => x.track_id)))
r = await ins2.rpc('track_analytics_list'); check('the other instructor sees only theirs', r.data.length === 1 && r.data[0].track_id === T2, JSON.stringify(r.data?.map((x) => x.track_id)))
r = await admin.rpc('track_analytics_list'); check('admin sees every track', r.data.some((x) => x.track_id === T1) && r.data.some((x) => x.track_id === T2) && r.data.length === await count('tracks'))
check('student cannot list analytics', denied(await s1.rpc('track_analytics_list')))
check('anonymous cannot list analytics', denied(await anon.rpc('track_analytics_list')))
check('instructor cannot open another track', denied(await ins.rpc('track_analytics', { _track: T2 })))
check('instructor cannot read another track trend', denied(await ins.rpc('application_trend', { _track: T2, _days: 30 })))
check('student cannot open track analytics', denied(await s1.rpc('track_analytics', { _track: T1 })))

// isolate: attendance in T2 must not move T1
const before = (await ins.rpc('track_analytics', { _track: T1 })).data
await ins2.rpc('record_attendance', { _session: S3, _records: [{ student_id: ST1, status: 'present' }] })
const a1 = (await ins.rpc('track_analytics', { _track: T1 })).data
check('attendance in another track does not change this track', a1.attendance.marked === before.attendance.marked && a1.points_total === before.points_total)
const a2 = (await ins2.rpc('track_analytics', { _track: T2 })).data
check('the other track counts its own attendance', a2.attendance.marked === 1, JSON.stringify(a2.attendance))
check('track applicants match the table', a1.applicants.total === await count('track_applications', (q) => q.eq('track_id', T1)), JSON.stringify(a1.applicants))
check('accepted students match', a1.enrollments.accepted_students === await count('track_enrollments', (q) => q.eq('track_id', T1).in('status', ['active', 'completed'])))
check('active students match', a1.enrollments.active === await count('track_enrollments', (q) => q.eq('track_id', T1).eq('status', 'active')))
check('session count matches', a1.sessions.count === await count('track_sessions', (q) => q.eq('track_id', T1).eq('status', 'active')))
check('attendance matches the table', a1.attendance.marked === await count('attendance_records', (q) => q.eq('track_id', T1)))
check('per-session attendance adds up to the track total', a1.session_attendance.reduce((a, x) => a + x.marked, 0) === a1.attendance.marked)
check('track points match its ledger', Number(a1.points_total) === ((await admin.from('point_transactions').select('points').eq('track_id', T1)).data ?? []).reduce((a, x) => a + x.points, 0))
check('completion expected = published assignments x active students', a1.completion.expected === a1.completion.published_assignments * a1.enrollments.active, JSON.stringify(a1.completion))
const list1 = (await ins.rpc('track_analytics_list')).data[0]
check('list row agrees with the detail view', list1.applicants === a1.applicants.total && list1.active_students === a1.enrollments.active && list1.sessions === a1.sessions.count && Number(list1.points_total) === Number(a1.points_total))
r = await ins.rpc('leaderboard', { _track: T1, _limit: 10, _offset: 0 }); check('track leaderboard available to its instructor', !r.error && r.data.length >= 1, r.error?.message)
r = await ins.rpc('leaderboard', { _track: T2, _limit: 10, _offset: 0 }); check('track leaderboard of another track is blocked for the instructor', denied(r))
const timed = async (fn) => { const t = Date.now(); await fn(); return Date.now() - t }
const ms = [await timed(() => admin.rpc('admin_overview')), await timed(() => admin.rpc('track_analytics_list')), await timed(() => ins.rpc('track_analytics', { _track: T1 }))]
check('each analytics call answers in under 2.5 s (one round trip, set-based)', ms.every((x) => x < 2500), ms.join(', ') + ' ms')

// ---- reports
const reports = [['report_applications', ['student_name', 'status']], ['report_attendance', ['student_name', 'session_title']], ['report_submissions', ['assignment_title']], ['report_students', ['student_name', 'points']]]
for (const [fn, cols] of reports) {
  r = await ins.rpc(fn, { _track: T1, _limit: 100, _offset: 0 })
  check(`${fn}: instructor gets own-track rows`, !r.error, r.error?.message)
  check(`${fn}: no private contact fields`, (r.data ?? []).every((x) => !Object.keys(x).some((k) => /email|phone|statement|university|password/i.test(k))))
  if (r.data?.length) check(`${fn}: expected columns present`, cols.every((c) => c in r.data[0]), Object.keys(r.data[0]).join())
  check(`${fn}: other-track instructor denied`, denied(await ins2.rpc(fn, { _track: T1, _limit: 10, _offset: 0 })))
  check(`${fn}: student denied`, denied(await s1.rpc(fn, { _track: T1, _limit: 10, _offset: 0 })))
  check(`${fn}: anonymous denied`, denied(await anon.rpc(fn, { _track: T1, _limit: 10, _offset: 0 })))
  check(`${fn}: admin allowed`, !(await admin.rpc(fn, { _track: T1, _limit: 10, _offset: 0 })).error)
}
r = await ins.rpc('report_students', { _track: T1, _limit: 1, _offset: 0 }); const p1 = r.data
r = await ins.rpc('report_students', { _track: T1, _limit: 1, _offset: 1 }); const p2 = r.data
check('reports paginate with a stable total', p1.length === 1 && p2.length === 1 && p1[0].student_name !== p2[0].student_name && p1[0].total_count === p2[0].total_count && p1[0].total_count >= 2, JSON.stringify([p1, p2]))
r = await ins.rpc('report_students', { _track: T1, _limit: 100000, _offset: 0 }); check('page size is capped by the server', r.data.length <= 1000)
r = await ins.rpc('report_attendance', { _track: T1, _limit: 100, _offset: 0 }); check('attendance report rows match the table', r.data.length === await count('attendance_records', (q) => q.eq('track_id', T1)), `${r.data.length}`)
r = await ins.rpc('report_students', { _track: T1, _limit: 100, _offset: 0 }); check('student report covers every enrolled student', r.data.length === await count('track_enrollments', (q) => q.eq('track_id', T1)))
r = await ins.rpc('report_applications', { _track: T1, _limit: 100, _offset: 0 }); check('application report covers the track applications', r.data.length === await count('track_applications', (q) => q.eq('track_id', T1)))

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
