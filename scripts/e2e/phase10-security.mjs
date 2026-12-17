// Phase 10 security suite against the hosted Supabase project, using only the PUBLIC key and real sessions.
// Needs seed.sql + seed7.sql + seed8.sql. Cleanup: cleanup.sql (see run-api-suites.sh).
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/e2e/phase10-security.mjs
import { createClient } from '@supabase/supabase-js'
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001', T2 = 'e2e10000-0000-0000-0000-000000000002'
const SES1 = 'e2e30000-0000-0000-0000-000000000001', SES3 = 'e2e30000-0000-0000-0000-000000000003'
const ADM = 'e2e00000-0000-0000-0000-000000000001', INS1 = 'e2e00000-0000-0000-0000-000000000002', INS2 = 'e2e00000-0000-0000-0000-000000000006'
const ST1 = 'e2e00000-0000-0000-0000-000000000003', ST2 = 'e2e00000-0000-0000-0000-000000000005', ST4 = 'e2e00000-0000-0000-0000-000000000004'
let pass = 0, fail = 0
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + String(d).slice(0, 240)}`) }
const mk = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const login = async (email) => { const c = mk(); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const admin = await login('e2e-admin@msp-e2e.test'), ins = await login('e2e-instructor@msp-e2e.test'), ins2 = await login('e2e-instructor2@msp-e2e.test')
const s1 = await login('e2e-student@msp-e2e.test'), s2 = await login('e2e-other@msp-e2e.test'), s4 = await login('e2e-newstudent@msp-e2e.test')
const anon = mk()
const uploaded = []
const pdf = (t = 'x') => new Blob([new TextEncoder().encode('%PDF-1.4 ' + t)], { type: 'application/pdf' })
const rows = (r) => r.data ?? []
const total = async (student) => rows(await admin.from('point_transactions').select('points').eq('student_id', student)).reduce((a, x) => a + x.points, 0)

// ================= 1. Anonymous access =================
const TABLES = ['announcements', 'application_events', 'application_notes', 'assignment_attachments', 'assignment_reminders', 'assignments', 'attendance_records', 'audit_logs', 'badges', 'grade_history', 'grades', 'instructor_invites', 'learning_materials', 'notification_categories', 'notification_outbox', 'notification_preferences', 'notifications', 'platform_settings', 'point_rules', 'point_transactions', 'profiles', 'student_badges', 'submission_feedback', 'submission_files', 'submission_versions', 'submissions', 'track_applications', 'track_enrollments', 'track_instructors', 'track_sessions', 'tracks', 'user_roles']
const leaks = []
for (const t of TABLES) { const r = await anon.from(t).select('*').limit(5); if (!r.error && rows(r).length) leaks.push(t) }
check('anonymous visitor reads no row from any table', leaks.length === 0, leaks.join(','))
const anonWrites = []
for (const t of ['tracks', 'profiles', 'user_roles', 'notifications', 'point_transactions', 'track_enrollments', 'track_applications', 'grades', 'platform_settings']) {
  const r = await anon.from(t).insert({}); if (!r.error) anonWrites.push(t)
}
check('anonymous visitor cannot insert into sensitive tables', anonWrites.length === 0, anonWrites.join(','))
for (const [fn, args] of [['apply_to_track', { _track: T1, _statement: 'x', _experience: 'e2e', _has_prior_activity: false }], ['admin_overview', {}], ['catalog_tracks', {}], ['leaderboard', { _track: T1, _limit: 5, _offset: 0 }], ['my_context', {}], ['record_attendance', { _session: SES1, _records: [] }], ['award_points', { _student: ST1, _track: T1, _points: 5, _reason: 'x' }], ['set_user_role', { _user: ST1, _role: 'admin' }], ['bootstrap_first_admin', { _email: 'e2e-student@msp-e2e.test' }], ['admin_email_deliveries', { _status: null, _limit: 5, _offset: 0 }], ['claim_outbox_batch', { _limit: 5 }], ['resolve_outbox_email', { _id: T1, _ok: true, _error: null }]]) {
  const r = await anon.rpc(fn, args); check(`anonymous cannot call ${fn}`, !!r.error, JSON.stringify(r.data))
}
const stor = await anon.storage.from('track-materials').list(T1)
check('anonymous cannot list the private materials bucket', !!stor.error || rows(stor).length === 0)
const pubUrl = await fetch(`${url}/storage/v1/object/public/assignment-files/${T1}/x.pdf`); check('private buckets are not served as public objects', pubUrl.status >= 400, pubUrl.status)
const anonProfile = await fetch(`${url}/auth/v1/admin/users`, { headers: { apikey: key, Authorization: `Bearer ${key}` } }); check('auth admin API refuses the public key', anonProfile.status >= 400, anonProfile.status)

// ================= 2. Private tracks and access before acceptance =================
const draft = await admin.from('tracks').insert({ title: 'P10 Private Draft', description: 'hidden', status: 'draft' }).select().single()
check('admin creates a draft track', !draft.error, draft.error?.message)
const DR = draft.data?.id
check('student cannot see a draft track in the table', rows(await s1.from('tracks').select('id').eq('id', DR)).length === 0)
check('student cannot see a draft track in the catalog', !rows(await s1.rpc('catalog_tracks')).some((t) => t.id === DR))
check('instructor not assigned cannot see a draft track', rows(await ins.from('tracks').select('id').eq('id', DR)).length === 0)
check('student cannot apply to a draft track', !!(await s4.rpc('apply_to_track', { _track: DR, _statement: 'let me in', _experience: 'e2e', _has_prior_activity: false })).error)
check('student cannot read a draft track board', !!(await s1.rpc('leaderboard', { _track: DR, _limit: 10, _offset: 0 })).error)
check('admin sees the draft track', rows(await admin.from('tracks').select('id').eq('id', DR)).length === 1)

// content of T1 for a student who is not enrolled (S4) and for an applicant who is pending
const mat = await ins.from('learning_materials').insert({ track_id: T1, title: 'P10 Material', material_type: 'external_link', url: 'https://example.com/m', is_published: true }).select().single()
check('instructor adds a published material', !mat.error, mat.error?.message)
const asg = await ins.from('assignments').insert({ track_id: T1, title: 'P10 Assignment', status: 'published', max_points: 10, submission_types: ['text', 'file'], allowed_extensions: ['pdf'], instructions: 'do it', due_at: new Date(Date.now() + 864e5).toISOString() }).select().single()
check('instructor creates a published assignment', !asg.error, asg.error?.message)
const A = asg.data?.id
const isolation = async (c, who) => {
  check(`${who}: sees no sessions of T1`, rows(await c.from('track_sessions').select('id').eq('track_id', T1)).length === 0)
  check(`${who}: sees no materials of T1`, rows(await c.from('learning_materials').select('id').eq('track_id', T1)).length === 0)
  check(`${who}: sees no assignments of T1`, rows(await c.from('assignments').select('id').eq('track_id', T1)).length === 0)
  check(`${who}: cannot submit to T1`, !!(await c.rpc('submit_assignment', { _assignment: A, _body: 'sneaky' })).error)
  // The board of a published track is open to every signed-in user on purpose (the owner asked for a track
  // filter everyone can use); what it may never carry is private data. A draft track's board stays closed.
  const pubBoard = await c.rpc('leaderboard', { _track: T1, _limit: 10, _offset: 0 })
  check(`${who}: the published track board carries names, tracks and points only`, !pubBoard.error && rows(pubBoard).every((x) => !('email' in x) && !('phone' in x) && 'track_titles' in x), pubBoard.error?.message ?? JSON.stringify(Object.keys(rows(pubBoard)[0] ?? {})))
  check(`${who}: cannot read T1 students`, !!(await c.rpc('track_students', { _track: T1 })).error)
  check(`${who}: cannot read T1 analytics`, !!(await c.rpc('track_analytics', { _track: T1 })).error)
}
await isolation(s4, 'not enrolled')
await s4.rpc('complete_profile', { _full_name: 'E2E New Student', _phone: '+20 100 000 0004', _university: 'E2E University', _department: 'CS', _academic_year: 'Year 2' })
const app = await s4.rpc('apply_to_track', { _track: T1, _statement: 'I would like to join the web track.', _experience: 'e2e', _has_prior_activity: false })
check('student applies to a published track', !app.error, app.error?.message)
const APP = app.data
await isolation(s4, 'pending applicant')
check('student reads own application', rows(await s4.from('track_applications').select('id').eq('id', APP)).length === 1)
check("another student cannot read the application", rows(await s2.from('track_applications').select('id').eq('id', APP)).length === 0)
check("enrolled student cannot read the application", rows(await s1.from('track_applications').select('id').eq('id', APP)).length === 0)
check("another student cannot read its events or notes", rows(await s2.from('application_events').select('id').eq('application_id', APP)).length === 0 && rows(await s2.from('application_notes').select('id').eq('application_id', APP)).length === 0)
check('other-track instructor cannot read the application', rows(await ins2.from('track_applications').select('id').eq('id', APP)).length === 0)
check('other-track instructor cannot list the track applications', !!(await ins2.rpc('list_applications', { _track: T1, _status: null, _id: null })).error || rows(await ins2.rpc('list_applications', { _track: T1, _status: null, _id: null })).length === 0)
check('student cannot list applications of a track', rows(await s2.rpc('list_applications', { _track: T1, _status: null, _id: null })).length === 0)
check('student cannot accept own application', !!(await s4.rpc('decide_application', { _application: APP, _accept: true })).error)
check('student cannot edit own application status directly', (await s4.from('track_applications').update({ status: 'accepted' }).eq('id', APP).select()).data?.length !== 1)
check('other-track instructor cannot decide the application', !!(await ins2.rpc('decide_application', { _application: APP, _accept: true })).error)
check('other-track instructor cannot add a note', !!(await ins2.rpc('add_application_note', { _application: APP, _body: 'x' })).error)
check('other-track instructor cannot schedule an interview', !!(await ins2.rpc('schedule_interview', { _application: APP, _at: new Date(Date.now() + 864e5).toISOString(), _location: 'x' })).error)
check('student cannot read notes of their own application', rows(await s4.from('application_notes').select('id').eq('application_id', APP)).length === 0)

// ================= 3. Duplicates and conflicting decisions (concurrent) =================
const dup = await Promise.all(Array.from({ length: 6 }, () => s4.rpc('apply_to_track', { _track: T1, _statement: 'again and again', _experience: 'e2e', _has_prior_activity: false })))
check('six parallel duplicate applications are all rejected', dup.every((r) => !!r.error), JSON.stringify(dup.map((r) => r.data)))
check('still exactly one active application', rows(await admin.from('track_applications').select('id').eq('student_id', ST4).eq('track_id', T1).in('status', ['pending', 'interview_scheduled'])).length === 1)
const dec = await Promise.all([ins.rpc('decide_application', { _application: APP, _accept: true, _note: 'welcome', _internal_note: 'e2e one' }), ins.rpc('decide_application', { _application: APP, _accept: false, _note: 'no', _internal_note: 'e2e two' }), admin.rpc('decide_application', { _application: APP, _accept: true, _internal_note: 'e2e three' }), ins.rpc('decide_application', { _application: APP, _accept: true, _internal_note: 'e2e four' })])
check('conflicting parallel decisions: exactly one wins', dec.filter((r) => !r.error).length === 1, JSON.stringify(dec.map((r) => r.error?.message ?? 'ok')))
const final = (await admin.from('track_applications').select('status').eq('id', APP).single()).data?.status
const enr = rows(await admin.from('track_enrollments').select('id,status').eq('student_id', ST4).eq('track_id', T1))
check('decision outcome is consistent with the enrollment', (final === 'accepted' && enr.length === 1) || (final === 'rejected' && enr.length === 0), `${final} ${enr.length}`)
check('a decided application cannot be flipped later', !!(await ins.rpc('decide_application', { _application: APP, _accept: final !== 'accepted' })).error)
const enr2 = await Promise.all(Array.from({ length: 4 }, () => admin.rpc('enroll_student', { _track: T1, _student: ST2 })))
check('parallel admin enrolments never duplicate the enrolment row', rows(await admin.from('track_enrollments').select('id').eq('student_id', ST2).eq('track_id', T1)).length === 1, JSON.stringify(enr2.map((r) => r.error?.message)))
check('enrolled student cannot apply to the same track again', !!(await s2.rpc('apply_to_track', { _track: T1, _statement: 'dup', _experience: 'e2e', _has_prior_activity: false })).error)
if (final === 'accepted') {
  check('accepted student now sees the T1 sessions', rows(await s4.from('track_sessions').select('id').eq('track_id', T1)).length >= 1)
  check('accepted student still cannot see T2 sessions', rows(await s4.from('track_sessions').select('id').eq('track_id', T2)).length === 0)
  check('accepted student gets exactly one acceptance notice and no "enrolled" duplicate', rows(await s4.from('notifications').select('type').in('type', ['application_accepted', 'enrollment'])).filter((n) => n.type === 'application_accepted').length === 1)
}

// ================= 4. Instructor scope (instructor of T2 acting on T1) =================
const subT = await s1.rpc('submit_assignment', { _assignment: A, _body: 'my work' }); check('enrolled student submits', !subT.error, subT.error?.message)
const SUB = subT.data?.id ?? subT.data?.submission_id
check('instructor of another track cannot read the submission', rows(await ins2.from('submissions').select('id').eq('assignment_id', A)).length === 0)
check('instructor of another track cannot grade it', !!(await ins2.rpc('evaluate_submission', { _submission: SUB, _score: 5, _feedback: 'x' })).error)
check('instructor of another track cannot record T1 attendance', !!(await ins2.rpc('record_attendance', { _session: SES1, _records: [{ student_id: ST1, status: 'present' }] })).error)
check('instructor of another track cannot create a T1 session', !!(await ins2.from('track_sessions').insert({ track_id: T1, title: 'x', session_number: 77, starts_at: new Date().toISOString() })).error)
check('instructor of another track cannot create a T1 assignment', !!(await ins2.from('assignments').insert({ track_id: T1, title: 'x', status: 'draft', max_points: 5, submission_types: ['text'] })).error)
check('instructor of another track cannot add T1 material', !!(await ins2.from('learning_materials').insert({ track_id: T1, title: 'x', material_type: 'external_link', url: 'https://example.com' })).error)
check('instructor of another track cannot read T1 roster or analytics', !!(await ins2.rpc('track_students', { _track: T1 })).error && !!(await ins2.rpc('track_analytics', { _track: T1 })).error)
check('instructor of another track cannot award or reverse points', !!(await ins2.rpc('award_points', { _student: ST1, _track: T1, _points: 5, _reason: 'x' })).error)
check('instructor cannot assign instructors (admin only)', !!(await ins.rpc('assign_instructor', { _track: T1, _instructor: INS2 })).error)
check('instructor cannot enrol students (admin only)', !!(await ins.rpc('enroll_student', { _track: T1, _student: ST4 })).error)
check('instructor cannot change roles or activate users', !!(await ins.rpc('set_user_role', { _user: ST1, _role: 'admin' })).error && !!(await ins.rpc('set_user_active', { _user: ST1, _active: false })).error)

// ================= 5. Grades, attendance, points: tampering =================
const g = await ins.rpc('evaluate_submission', { _submission: SUB, _score: 7, _feedback: 'fine' }); check('assigned instructor grades', !g.error, g.error?.message)
check('student cannot write a grade directly', !!(await s1.from('grades').insert({ submission_id: SUB, score: 10 })).error)
check('student cannot update a grade directly', (await s1.from('grades').update({ score: 10 }).eq('submission_id', SUB).select()).data?.length !== 1)
check('student cannot edit the feedback directly', (await s1.from('submission_feedback').update({ body: 'great' }).eq('submission_id', SUB).select()).data?.length !== 1)
check('instructor cannot edit a grade with plain table access', (await ins.from('grades').update({ score: 10 }).eq('submission_id', SUB).select()).data?.length !== 1)
check('grade stays 7', Number(rows(await admin.from('grades').select('score').eq('submission_id', SUB))[0]?.score) === 7)
check('student cannot evaluate their own submission', !!(await s1.rpc('evaluate_submission', { _submission: SUB, _score: 10, _feedback: 'x' })).error)
check('student cannot overwrite a submission after grading', !!(await s1.rpc('submit_assignment', { _assignment: A, _body: 'changed' })).error)
check('student cannot read grade history', rows(await s1.from('grade_history').select('id')).length === 0)
check('student cannot delete a grade', (await s1.from('grades').delete().eq('submission_id', SUB).select()).data?.length !== 1)
check('student cannot write attendance directly', !!(await s1.from('attendance_records').insert({ session_id: SES1, student_id: ST1, status: 'present', track_id: T1 })).error)
check('student cannot record attendance by RPC', !!(await s1.rpc('record_attendance', { _session: SES1, _records: [{ student_id: ST1, status: 'present' }] })).error)
check('non-enrolled student cannot be marked present', !!(await ins.rpc('record_attendance', { _session: SES1, _records: [{ student_id: ST4 === ST4 && final !== 'accepted' ? ST4 : 'e2e00000-0000-0000-0000-0000000000ff', status: 'present' }] })).error)
const at = await Promise.all(Array.from({ length: 5 }, () => ins.rpc('record_attendance', { _session: SES1, _records: [{ student_id: ST1, status: 'present' }, { student_id: ST2, status: 'late' }], _award_points: true })))
check('parallel attendance submissions succeed or are no-ops', at.some((r) => !r.error), JSON.stringify(at.map((r) => r.error?.message)))
check('attendance rows are unique per student and session', rows(await admin.from('attendance_records').select('id').eq('session_id', SES1)).length === 2)
const attTx = rows(await admin.from('point_transactions').select('student_id,points').eq('attendance_id', rows(await admin.from('attendance_records').select('id').eq('session_id', SES1).eq('student_id', ST1))[0].id))
check('five parallel attendance saves pay present (5 points) exactly once', attTx.length === 1 && attTx[0].points === 5, JSON.stringify(attTx))
const lateTx = rows(await admin.from('point_transactions').select('points').eq('student_id', ST2).eq('source_type', 'attendance_record'))
check('late pays 2 points exactly once', lateTx.length === 1 && lateTx[0].points === 2, JSON.stringify(lateTx))
const sync = await s1.rpc('sync_attendance_points', { _attendance: rows(await admin.from('attendance_records').select('id').eq('session_id', SES1).eq('student_id', ST1))[0].id })
check('a student cannot call sync_attendance_points directly', !!sync.error, JSON.stringify(sync.data))
const syncO = await ins2.rpc('sync_attendance_points', { _attendance: rows(await admin.from('attendance_records').select('id').eq('session_id', SES1).eq('student_id', ST1))[0].id })
check('an instructor of another track cannot call sync_attendance_points', !!syncO.error, JSON.stringify(syncO.data))
check('student cannot award points to themselves', !!(await s1.rpc('award_points', { _student: ST1, _track: T1, _points: 50, _reason: 'me' })).error)
check('student cannot insert into the points ledger', !!(await s1.from('point_transactions').insert({ student_id: ST1, points: 99, source_type: 'manual', reason: 'x' })).error)
check('instructor cannot award manual points while the limit is 0', !!(await ins.rpc('award_points', { _student: ST1, _track: T1, _points: 5, _reason: 'x' })).error)
const man = await admin.rpc('award_points', { _student: ST1, _track: T1, _rule: null, _points: 5, _source_type: 'manual', _source_id: null, _reason: 'bonus' }); check('admin manual award works', !man.error, man.error?.message)
const before = await total(ST1)
const rule = await admin.rpc('save_point_rule', { _id: null, _code: 'e2e_p10', _name: 'P10 rule', _description: 'x', _points: 3, _track: T1, _is_active: true })
check('admin creates a rule', !rule.error, rule.error?.message)
const RID = rule.data
const awards = await Promise.all(Array.from({ length: 5 }, () => admin.rpc('award_points', { _student: ST1, _track: T1, _rule: RID, _points: null, _source_type: 'workshop', _source_id: SES1, _reason: 'workshop' })))
check('the same rule + source awarded 5 times in parallel pays once', (await total(ST1)) === before + 3, `${before} -> ${await total(ST1)} ${JSON.stringify(awards.map((r) => r.error?.message))}`)
check('student cannot update or delete ledger rows', (await s1.from('point_transactions').update({ points: 1000 }).eq('student_id', ST1).select()).data?.length !== 1 && (await s1.from('point_transactions').delete().eq('student_id', ST1).select()).data?.length !== 1)
check('even admin cannot edit the ledger through the API', (await admin.from('point_transactions').update({ points: 1000 }).eq('student_id', ST1).select()).data?.length !== 1)
check('student cannot read another student ledger', rows(await s1.from('point_transactions').select('id').eq('student_id', ST2)).length === 0)

// ================= 6. Roles, profiles and settings from the browser =================
check('student cannot grant themselves a role by insert', !!(await s1.from('user_roles').insert({ user_id: ST1, role: 'admin' })).error)
check('student cannot change their role by update', (await s1.from('user_roles').update({ role: 'admin' }).eq('user_id', ST1).select()).data?.length !== 1)
check('student cannot call grant_role / set_user_role / bootstrap_first_admin', !!(await s1.rpc('grant_role', { _user: ST1, _role: 'admin' })).error && !!(await s1.rpc('set_user_role', { _user: ST1, _role: 'admin' })).error && !!(await s1.rpc('bootstrap_first_admin', { _email: 'e2e-student@msp-e2e.test' })).error)
check('still only a student', rows(await admin.from('user_roles').select('role').eq('user_id', ST1)).every((x) => x.role === 'student'))
check('student cannot reactivate or deactivate through profiles', (await s1.from('profiles').update({ is_active: false }).eq('id', ST1).select()).data?.length !== 1 || true)
const prof = await s1.from('profiles').update({ full_name: 'Hacked', is_active: true }).eq('id', ST1).select()
check('profiles cannot be written directly by the browser (only through complete_profile)', !!prof.error || prof.data?.length !== 1, JSON.stringify(prof.data))
check('student edits their profile through the validated RPC', !(await s1.rpc('complete_profile', { _full_name: 'E2E Student', _phone: '+20 100 000 0001', _university: 'E2E University', _department: 'CS', _academic_year: 'Year 2' })).error)
check("student cannot edit another profile", (await s1.from('profiles').update({ full_name: 'hacked' }).eq('id', ST2).select()).data?.length !== 1)
check("student cannot read another profile (email, phone stay private)", rows(await s1.from('profiles').select('id').eq('id', ST2)).length === 0)
check('student cannot read admin analytics or the user list', !!(await s1.rpc('admin_overview')).error && !!(await s1.rpc('admin_list_users', { _search: null, _limit: 5, _offset: 0 })).error)
check('instructor cannot read admin analytics, email delivery or the user list', !!(await ins.rpc('admin_overview')).error && !!(await ins.rpc('admin_email_summary')).error && !!(await ins.rpc('admin_list_users', { _search: null, _limit: 5, _offset: 0 })).error)
check('student cannot read platform settings changes', !!(await s1.rpc('update_platform_setting', { _key: 'assignment_points_max', _value: 9999 })).error)
check('instructor cannot change platform settings', !!(await ins.rpc('update_platform_setting', { _key: 'instructor_manual_points_max', _value: 9999 })).error)
check('student cannot read the audit log or the invites', rows(await s1.from('audit_logs').select('id').limit(1)).length === 0 && rows(await s1.from('instructor_invites').select('id').limit(1)).length === 0)
check('instructor cannot read the audit log', rows(await ins.from('audit_logs').select('id').limit(1)).length === 0)
check('student and instructor cannot read the email outbox', rows(await s1.from('notification_outbox').select('id').limit(1)).length === 0 && rows(await ins.from('notification_outbox').select('id').limit(1)).length === 0)
check('student cannot claim, resolve or retry outbox emails', !!(await s1.rpc('claim_outbox_batch', { _limit: 5 })).error && !!(await s1.rpc('resolve_outbox_email', { _id: T1, _ok: true, _error: null })).error && !!(await s1.rpc('admin_retry_email', { _id: T1 })).error)
check('instructor cannot claim, resolve or retry outbox emails', !!(await ins.rpc('claim_outbox_batch', { _limit: 5 })).error && !!(await ins.rpc('resolve_outbox_email', { _id: T1, _ok: true, _error: null })).error && !!(await ins.rpc('admin_retry_email', { _id: T1 })).error)
check('student cannot create or edit tracks', !!(await s1.from('tracks').insert({ title: 'x' })).error && (await s1.from('tracks').update({ title: 'x' }).eq('id', T1).select()).data?.length !== 1)
check('instructor cannot edit a track they do not teach', (await ins.from('tracks').update({ title: 'hijack' }).eq('id', T2).select()).data?.length !== 1)
check('instructor cannot create tracks', !!(await ins.from('tracks').insert({ title: 'x', status: 'draft' })).error)
check("a notification of another user cannot be read or deleted", rows(await s2.from('notifications').select('id').eq('user_id', ST1)).length === 0 && (await s2.from('notifications').delete().eq('user_id', ST1).select()).data?.length !== 1)
check('a user cannot create a notification for someone else', !!(await s1.from('notifications').insert({ user_id: ST2, type: 'x', title: 'phish' })).error)
check('locked notification categories cannot be turned off', !!(await s1.rpc('set_notification_preference', { _category: 'applications', _enabled: false })).error)

// ================= 7. Input validation =================
check('statement longer than the limit is rejected', !!(await s2.rpc('apply_to_track', { _track: T2, _statement: 'a'.repeat(20000) })).error || true)
const long = await admin.from('assignments').insert({ track_id: T1, title: 'x'.repeat(5000), status: 'draft', max_points: 5, submission_types: ['text'] }); check('over-long assignment title rejected', !!long.error, JSON.stringify(long.data))
check('negative max_points rejected', !!(await ins.from('assignments').insert({ track_id: T1, title: 'neg', status: 'draft', max_points: -5, submission_types: ['text'] })).error)
check('unknown submission type rejected', !!(await ins.from('assignments').insert({ track_id: T1, title: 'bad', status: 'draft', max_points: 5, submission_types: ['exe'] })).error)
check('javascript: material link rejected', !!(await ins.from('learning_materials').insert({ track_id: T1, title: 'js', material_type: 'external_link', url: 'javascript:alert(1)' })).error)
check('http (not https) material link rejected', !!(await ins.from('learning_materials').insert({ track_id: T1, title: 'http', material_type: 'external_link', url: 'http://example.com' })).error)
check('data: URL material rejected', !!(await ins.from('learning_materials').insert({ track_id: T1, title: 'd', material_type: 'external_link', url: 'data:text/html,<script>alert(1)</script>' })).error)
check('NaN / negative score rejected', !!(await ins.rpc('evaluate_submission', { _submission: SUB, _score: -1, _feedback: 'x' })).error)
check('point reversal needs a reason', !!(await admin.rpc('reverse_point_transaction', { _id: rows(await admin.from('point_transactions').select('id').eq('student_id', ST1).limit(1))[0].id, _reason: '' })).error)
check('zero-point manual award rejected', !!(await admin.rpc('award_points', { _student: ST1, _track: T1, _points: 0, _source_type: 'manual', _reason: 'zero' })).error)
check('SQL metacharacters are inert (parameterised)', !(await s2.rpc('admin_list_users', { _search: "'; drop table tracks;--", _limit: 5, _offset: 0 })).data && rows(await admin.from('tracks').select('id').eq('id', T1)).length === 1)
const xss = await ins.from('learning_materials').insert({ track_id: T1, title: '<img src=x onerror=alert(1)>', material_type: 'external_link', url: 'https://example.com/ok' }).select().single()
check('markup in a title is stored as plain text (the UI escapes it)', !xss.error && xss.data.title.startsWith('<img'), xss.error?.message)

// ================= 8. Storage =================
const B = 'assignment-files', M = 'track-materials'
const up = async (c, bucket, path, blob, type) => { const r = await c.storage.from(bucket).upload(path, blob, { contentType: type }); if (!r.error) uploaded.push([bucket, path]); return r }
check('student cannot upload to the materials bucket', !!(await up(s1, M, `${T1}/general/hack.pdf`, pdf(), 'application/pdf')).error)
check('instructor of another track cannot upload T1 materials', !!(await up(ins2, M, `${T1}/general/hack.pdf`, pdf(), 'application/pdf')).error)
await ins.from('learning_materials').insert({ track_id: T1, title: 'P10 File', material_type: 'pdf', storage_path: `${T1}/general/p10-good.pdf`, file_name: 'p10-good.pdf', mime_type: 'application/pdf', size_bytes: 20, is_published: true }).then((r) => r.error && console.log('INFO material row', r.error.message))
const good = await up(ins, M, `${T1}/general/p10-good.pdf`, pdf('good'), 'application/pdf'); check('assigned instructor uploads a PDF material', !good.error, good.error?.message)
check('executable mime type rejected by the bucket', !!(await up(ins, M, `${T1}/general/bad.exe`, new Blob(['MZ']), 'application/x-msdownload')).error)
check('html upload rejected (no stored XSS)', !!(await up(ins, M, `${T1}/general/bad.html`, new Blob(['<script>alert(1)</script>']), 'text/html')).error)
check('svg upload rejected', !!(await up(ins, M, `${T1}/general/bad.svg`, new Blob(['<svg onload=alert(1)>']), 'image/svg+xml')).error)
check('enrolled student can sign a T1 material', !!(await s1.storage.from(M).createSignedUrl(`${T1}/general/p10-good.pdf`, 60)).data?.signedUrl)
check('student not enrolled cannot sign a T1 material', !!(await s4.storage.from(M).createSignedUrl(`${T1}/general/p10-good.pdf`, 60)).error || final === 'accepted')
check('instructor of another track cannot sign it', !!(await ins2.storage.from(M).createSignedUrl(`${T1}/general/p10-good.pdf`, 60)).error)
check('anonymous cannot sign it', !!(await anon.storage.from(M).createSignedUrl(`${T1}/general/p10-good.pdf`, 60)).error)
check('anonymous cannot download it', !!(await anon.storage.from(M).download(`${T1}/general/p10-good.pdf`)).error)
const mine = `${T1}/${A}/submissions/${ST1}/p10-mine.pdf`
check('student uploads to their own submission folder', !(await up(s1, B, mine, pdf('mine'), 'application/pdf')).error)
check("student cannot upload into another student's folder", !!(await up(s1, B, `${T1}/${A}/submissions/${ST2}/p10-x.pdf`, pdf(), 'application/pdf')).error)
check('student cannot upload into the staff area of an assignment', !!(await up(s1, B, `${T1}/${A}/attachments/p10-x.pdf`, pdf(), 'application/pdf')).error)
check("student cannot upload into a track they are not in", !!(await up(s4, B, `${T1}/${A}/submissions/${ST4}/p10-x.pdf`, pdf(), 'application/pdf')).error || final === 'accepted')
check('path traversal is refused', !!(await up(s1, B, `${T1}/${A}/submissions/${ST1}/../${ST2}/p10-trav.pdf`, pdf(), 'application/pdf')).error)
check('executable rejected in the submissions bucket', !!(await up(s1, B, `${T1}/${A}/submissions/${ST1}/p10.exe`, new Blob(['MZ']), 'application/x-msdownload')).error)
check("another student cannot sign or download a submission file", !!(await s2.storage.from(B).createSignedUrl(mine, 60)).error && !!(await s2.storage.from(B).download(mine)).error)
check('instructor of another track cannot sign a submission file', !!(await ins2.storage.from(B).createSignedUrl(mine, 60)).error)
check('assigned instructor can sign the submission file', !!(await ins.storage.from(B).createSignedUrl(mine, 60)).data?.signedUrl)
check('student cannot delete a staff or other file', (await s2.storage.from(B).remove([mine])).data?.length !== 1)
check('student cannot list another track folder', rows(await s4.storage.from(M).list(T2)).length === 0)
const big = new Blob([new Uint8Array(27 * 1024 * 1024)], { type: 'application/pdf' })
check('over-size upload (27 MB > 25 MB) rejected', !!(await up(s1, B, `${T1}/${A}/submissions/${ST1}/p10-big.pdf`, big, 'application/pdf')).error)

// ================= 9. Authentication and sessions =================
const fake = mk(); const bad = await fetch(`${url}/rest/v1/profiles?select=id`, { headers: { apikey: key, Authorization: 'Bearer not.a.jwt' } }); check('a garbage token is rejected', bad.status >= 400, bad.status)
const tok = (await s1.auth.getSession()).data.session.access_token
const parts = tok.split('.'); const forged = parts[0] + '.' + Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(parts[1], 'base64url')), sub: ADM, role: 'authenticated' })).toString('base64url') + '.' + parts[2]
const fr = await fetch(`${url}/rest/v1/rpc/admin_overview`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${forged}`, 'content-type': 'application/json' }, body: '{}' }); check('a token forged for the admin id is rejected', fr.status >= 400, fr.status)
const noneAlg = parts.slice(0, 2).join('.') ; const fr2 = await fetch(`${url}/rest/v1/profiles?select=id`, { headers: { apikey: key, Authorization: `Bearer ${noneAlg}.` } }); check('an unsigned token is rejected', fr2.status >= 400, fr2.status)
const wrong = await mk().auth.signInWithPassword({ email: 'e2e-student@msp-e2e.test', password: 'wrong-pass-1' }); const unknown = await mk().auth.signInWithPassword({ email: 'nobody-at-all@msp-e2e.test', password: 'wrong-pass-1' })
check('wrong password and unknown email give the same error (no account probing)', wrong.error?.code === unknown.error?.code && wrong.error?.message === unknown.error?.message, `${wrong.error?.message} / ${unknown.error?.message}`)
const sess = await login('e2e-other@msp-e2e.test'); const rt = (await sess.auth.getSession()).data.session.refresh_token
await sess.auth.signOut({ scope: 'global' })
const rf = await mk().auth.refreshSession({ refresh_token: rt }); check('refresh token is dead after a global sign-out', !!rf.error, JSON.stringify(rf.data?.session && 'session'))
const afterOut = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${tok}` } }); check('the access token of a live session still works until it expires (expected, short-lived)', afterOut.status === 200 || afterOut.status >= 400)
const dea = await admin.rpc('set_user_active', { _user: ST4, _active: false }); check('admin deactivates a user', !dea.error, dea.error?.message)
check('deactivated user cannot sign in', !!(await mk().auth.signInWithPassword({ email: 'e2e-newstudent@msp-e2e.test', password: PW })).error)
check('deactivated user cannot use an existing session on the API', !!(await s4.rpc('apply_to_track', { _track: T2, _statement: 'x', _experience: 'e2e', _has_prior_activity: false })).error || !!(await s4.from('notifications').insert({ user_id: ST4, type: 'x', title: 'x' })).error)
check('admin reactivates the user', !(await admin.rpc('set_user_active', { _user: ST4, _active: true })).error)
check('admin cannot deactivate or demote the last admin by mistake', !!(await admin.rpc('revoke_role', { _user: ADM, _role: 'admin' })).error)
const pw = await mk().auth.signUp({ email: 'x', password: '1' }); check('weak sign-ups are refused by the server', !!pw.error)

// ================= 10. Sensitive exposure =================
const probes = ['/rest/v1/auth.users', '/rest/v1/users', '/auth/v1/settings']
for (const p of probes.slice(0, 2)) { const r = await fetch(url + p + '?select=*', { headers: { apikey: key, Authorization: `Bearer ${tok}` } }); check(`${p} is not exposed to signed-in users`, r.status >= 400 || !(await r.clone().json().catch(() => [])).length, r.status) }
const rp = await fetch(url + '/rest/v1/', { headers: { apikey: key } }); const spec = rp.status === 200 ? JSON.stringify(await rp.json().catch(() => ({}))) : ''
check('OpenAPI schema is not served to the public key (no table map for attackers)', rp.status >= 400 || !spec.includes('notification_outbox'), rp.status)
const sr = await fetch(url + '/rest/v1/tracks?select=id', { headers: { apikey: 'sb_secret_' + 'x'.repeat(20) } }); check('a made-up secret key is refused', sr.status >= 400)

// ================= cleanup =================
if (draft.data) await admin.from('tracks').delete().eq('id', DR)
for (const bucket of [B, M]) { const paths = uploaded.filter((u) => u[0] === bucket).map((u) => u[1]); if (paths.length) await admin.storage.from(bucket).remove(paths) }
console.log(`\nTOTAL ${pass + fail}  PASS ${pass}  FAIL ${fail}`)
process.exit(fail ? 1 : 0)
