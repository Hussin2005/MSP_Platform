// Live security tests against the hosted Supabase project (real Auth + PostgREST + RLS), using only the PUBLIC key.
// Requires fixtures from seed.sql. Usage: node scripts/e2e/api-tests.mjs
import { readFileSync } from 'node:fs'
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1)]))
const URL = env.VITE_SUPABASE_URL, KEY = env.VITE_SUPABASE_ANON_KEY
const PW = 'E2e-Test-pass-1'
const results = []
const ok = (name, cond, detail = '') => { results.push({ name, ok: Boolean(cond), detail }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  -> ' + detail}`) }

async function auth(path, body, token) {
  const r = await fetch(`${URL}/auth/v1/${path}`, { method: body?.__method ?? 'POST', headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => k !== '__method'))) })
  return { status: r.status, json: await r.json().catch(() => ({})) }
}
async function login(email, password = PW) { return auth('token?grant_type=password', { email, password }) }
async function rest(method, path, token, body, extra = {}) {
  const r = await fetch(`${URL}/rest/v1/${path}`, { method, headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined })
  const text = await r.text(); let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: r.status, json }
}
const rpc = (fn, token, args = {}) => rest('POST', `rpc/${fn}`, token, args)
const denied = (r) => r.status >= 400

// ---- invalid login ----
let r = await login('e2e-student@msp-e2e.test', 'wrong-password-1')
ok('invalid password is rejected (400 invalid_credentials)', r.status === 400 && r.json.error_code === 'invalid_credentials', JSON.stringify(r))
const r2 = await login('nobody-here@msp-e2e.test', 'whatever-123')
ok('unknown email gives the SAME error as a wrong password (no account probing)', r2.status === r.status && r2.json.error_code === r.json.error_code && r2.json.msg === r.json.msg)

const S = (await login('e2e-student@msp-e2e.test')).json, A = (await login('e2e-admin@msp-e2e.test')).json, I = (await login('e2e-instructor@msp-e2e.test')).json
const N = (await login('e2e-newstudent@msp-e2e.test')).json, O = (await login('e2e-other@msp-e2e.test')).json
ok('valid logins return sessions for all roles', [S, A, I, N, O].every((x) => x.access_token && x.refresh_token))

// ---- anonymous / tampered tokens ----
r = await rest('GET', 'profiles?select=*', null)
ok('anon key alone cannot read profiles', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r).slice(0, 200))
r = await rest('GET', 'profiles?select=*', S.access_token.slice(0, -4) + 'AAAA')
ok('tampered JWT is rejected', r.status === 401, JSON.stringify(r).slice(0, 200))
r = await rpc('my_context', null)
ok('anon cannot call my_context', denied(r))

// ---- my_context returns DB roles ----
for (const [name, t, role] of [['student', S, 'student'], ['admin', A, 'admin'], ['instructor', I, 'instructor']]) {
  r = await rpc('my_context', t.access_token)
  ok(`my_context for ${name} reports role=${role} from the database`, r.json?.role === role, JSON.stringify(r.json))
}

// ---- role escalation attempts (as student) ----
r = await rest('POST', 'user_roles', S.access_token, { user_id: S.user.id, role: 'admin' }, { prefer: 'return=minimal' })
ok('student cannot insert an admin role row', denied(r), JSON.stringify(r))
r = await rest('PATCH', `user_roles?user_id=eq.${S.user.id}`, S.access_token, { role: 'admin' }, { prefer: 'return=representation' })
ok('student cannot update own role row', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r))
r = await rpc('grant_role', S.access_token, { _user: S.user.id, _role: 'admin' }); ok('student cannot call grant_role', denied(r))
r = await rpc('set_user_role', S.access_token, { _user: S.user.id, _role: 'admin' }); ok('student cannot call set_user_role', denied(r))
r = await rpc('invite_instructor', S.access_token, { _email: 'x@msp-e2e.test' }); ok('student cannot invite instructors', denied(r))
r = await rpc('admin_list_users', S.access_token); ok('student cannot list users', denied(r))
r = await rpc('bootstrap_first_admin', S.access_token, { _email: 'e2e-student@msp-e2e.test' }); ok('student cannot call bootstrap_first_admin', denied(r))
r = await rest('PATCH', `profiles?id=eq.${S.user.id}`, S.access_token, { is_active: false }, { prefer: 'return=representation' }); ok('student cannot change own is_active', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r))
r = await rest('PATCH', `profiles?id=eq.${S.user.id}`, S.access_token, { profile_completed_at: null }, { prefer: 'return=representation' }); ok('student cannot edit profile_completed_at', denied(r))
r = await rest('POST', 'auth/v1/admin/users', S.access_token, {}); ok('student cannot reach the auth admin API', denied(r))
r = await auth('user', { __method: 'PUT', data: { role: 'admin' } }, S.access_token)
r = await rpc('my_context', S.access_token); ok('writing role into user metadata does not change DB role', r.json?.role === 'student', JSON.stringify(r.json))
r = await rpc('admin_list_users', I.access_token); ok('instructor cannot list users', denied(r))
r = await rpc('set_user_role', I.access_token, { _user: S.user.id, _role: 'admin' }); ok('instructor cannot set roles', denied(r))

// ---- cross-user data ----
r = await rest('GET', `profiles?id=eq.${O.user.id}&select=id,phone`, S.access_token); ok("student cannot read another student's profile", Array.isArray(r.json) && r.json.length === 0, JSON.stringify(r))
r = await rest('GET', 'profiles?select=id', S.access_token); ok('student sees only their own profile row', Array.isArray(r.json) && r.json.length === 1 && r.json[0].id === S.user.id, JSON.stringify(r))
r = await rest('GET', 'user_roles?select=user_id', S.access_token); ok('student sees only their own role row', r.json.length === 1)
r = await rest('GET', 'instructor_invites?select=*', S.access_token); ok('student cannot read invitations', Array.isArray(r.json) && r.json.length === 0 || denied(r))
r = await rest('GET', 'audit_logs?select=*', S.access_token); ok('student cannot read audit logs', Array.isArray(r.json) && r.json.length === 0 || denied(r))
r = await rest('GET', 'profiles?select=id', A.access_token); ok('admin can read all profiles', Array.isArray(r.json) && r.json.length >= 5, JSON.stringify(r).slice(0, 100))
r = await rpc('admin_list_users', A.access_token, { _limit: 50 }); ok('admin can list users with emails', Array.isArray(r.json) && r.json.some((u) => u.email === 'e2e-student@msp-e2e.test'), JSON.stringify(r).slice(0, 150))

// ---- owner-only account deletion ----
r = await rpc('delete_user_account', S.access_token, { _user: O.user.id }); ok('student cannot delete accounts', denied(r))
r = await rpc('delete_user_account', I.access_token, { _user: O.user.id }); ok('instructor cannot delete accounts', denied(r))
r = await rpc('delete_user_account', A.access_token, { _user: O.user.id }); ok('an admin who is not the platform owner cannot delete accounts', denied(r))
r = await rest('GET', 'platform_owner?select=*', A.access_token); ok('platform_owner table is invisible even to admins', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r).slice(0, 200))
r = await rpc('my_context', A.access_token); ok('a non-owner admin context carries is_owner=false', r.json?.is_owner === false, JSON.stringify(r.json))
r = await rpc('my_context', S.access_token); ok('a student context carries is_owner=false', r.json?.is_owner === false, JSON.stringify(r.json))
r = await rpc('delete_user_account', null, { _user: O.user.id }); ok('anon cannot delete accounts', denied(r))
r = await rest('GET', `profiles?id=eq.${O.user.id}&select=id`, A.access_token); ok('the refused deletions left the target account intact', Array.isArray(r.json) && r.json.length === 1, JSON.stringify(r))

// ---- the platform owner account is protected from every other admin ----
r = await rpc('admin_list_users', A.access_token, { _limit: 100 })
const ownerRow = Array.isArray(r.json) ? r.json.find((u) => u.is_owner) : null
ok('the user list marks exactly one platform owner row', Array.isArray(r.json) && r.json.filter((u) => u.is_owner).length === 1, JSON.stringify(r.json).slice(0, 200))
if (ownerRow) {
  r = await rpc('set_user_active', A.access_token, { _user: ownerRow.id, _active: false }); ok('a non-owner admin cannot deactivate the platform owner', denied(r))
  r = await rpc('set_user_role', A.access_token, { _user: ownerRow.id, _role: 'student' }); ok('a non-owner admin cannot change the platform owner role', denied(r))
  r = await rpc('revoke_role', A.access_token, { _user: ownerRow.id, _role: 'admin' }); ok('revoke_role cannot take the admin role off the owner', denied(r))
  r = await rpc('grant_role', A.access_token, { _user: ownerRow.id, _role: 'instructor' }); ok('grant_role cannot add a role to the owner', denied(r))
  r = await rest('PATCH', `profiles?id=eq.${ownerRow.id}`, A.access_token, { is_active: false }, { prefer: 'return=representation' }); ok('a direct profiles update cannot deactivate the owner', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r).slice(0, 150))
  r = await rest('GET', `profiles?id=eq.${ownerRow.id}&select=is_active`, A.access_token); ok('the owner account is still active after every attempt', Array.isArray(r.json) && r.json[0]?.is_active === true, JSON.stringify(r))
}

// ---- profile completion + track applications ----
r = await rpc('apply_to_track', N.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'hi' })
ok('student with incomplete profile cannot apply', denied(r), JSON.stringify(r))
r = await rpc('complete_profile', N.access_token, { _full_name: 'N', _phone: 'abc', _university: 'U' }); ok('complete_profile rejects invalid data', denied(r))
r = await rpc('complete_profile', N.access_token, { _full_name: 'E2E New Student', _phone: '+20 100 000 0004', _university: 'E2E University', _department: 'CS' }); ok('complete_profile succeeds', r.status < 300, JSON.stringify(r))
r = await rest('GET', 'tracks?select=id,title', S.access_token); ok('student browses tracks', r.json.some((t) => t.title === 'E2E Web Track'), JSON.stringify(r).slice(0, 100))
r = await rest('GET', 'tracks?select=id,title,status', S.access_token); ok('student sees the published track but not the draft', r.json.some((c) => c.title === 'E2E Web Track') && !r.json.some((c) => c.title === 'E2E Draft Track'), JSON.stringify(r).slice(0, 200))
r = await rpc('apply_to_track', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000002', _statement: 'hi' }); ok('student cannot apply to an unpublished (draft) track', denied(r))
r = await rpc('apply_to_track', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: '   ' }); ok('an empty statement is rejected', denied(r))
r = await rest('POST', 'track_applications', S.access_token, { track_id: 'e2e10000-0000-0000-0000-000000000001', student_id: O.user.id, statement: 'x' }, { prefer: 'return=minimal' }); ok('direct insert into track_applications is denied (someone else)', denied(r))
r = await rest('POST', 'track_applications', S.access_token, { track_id: 'e2e10000-0000-0000-0000-000000000001', student_id: S.user.id, statement: 'x', status: 'accepted' }, { prefer: 'return=minimal' }); ok('direct insert of an accepted application is denied', denied(r))
r = await rpc('apply_to_track', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'I want to build web apps' }); ok('student applies to a track', r.status === 200 && typeof r.json === 'string', JSON.stringify(r))
const reqId = r.json
r = await rpc('apply_to_track', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'again' }); ok('a second active application for the same track is rejected', denied(r))
r = await rest('GET', 'track_sessions?select=id', S.access_token); ok('a pending application gives NO access to track content', Array.isArray(r.json) && r.json.length === 0, JSON.stringify(r))
r = await rest('GET', 'learning_materials?select=id', S.access_token); ok('a pending application gives NO access to materials', Array.isArray(r.json) && r.json.length === 0)
r = await rpc('decide_application', S.access_token, { _application: reqId, _accept: true }); ok('student cannot accept own application', denied(r))
r = await rest('PATCH', `track_applications?id=eq.${reqId}`, S.access_token, { status: 'accepted' }, { prefer: 'return=representation' }); ok('student cannot PATCH own application status', denied(r) || (Array.isArray(r.json) && r.json.length === 0), JSON.stringify(r))
r = await rpc('enroll_student', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _student: S.user.id }); ok('student cannot enroll self', denied(r))
r = await rest('GET', 'track_applications?select=id', O.access_token); ok("another student cannot see the first student's application", r.json.length === 0)
r = await rest('GET', 'track_applications?select=id,status', S.access_token); ok('the student sees their own application as pending', r.json.length === 1 && r.json[0].status === 'pending', JSON.stringify(r.json))
r = await rpc('list_applications', S.access_token); ok('a student gets no reviewer view', Array.isArray(r.json) && r.json.length === 0, JSON.stringify(r).slice(0, 150))
r = await rest('GET', 'notifications?select=type,title,link', I.access_token); ok('the assigned instructor got an in-app notification', r.json.some((n) => n.type === 'application_received' && n.link === `/instructor/applications/${reqId}`), JSON.stringify(r.json))
r = await rpc('list_applications', I.access_token); ok('the instructor sees the application with the student details', r.json.length === 1 && r.json[0].student_email === 'e2e-student@msp-e2e.test' && r.json[0].statement === 'I want to build web apps', JSON.stringify(r).slice(0, 250))
r = await rpc('list_applications', A.access_token); ok('the admin sees it too', r.json.some((x) => x.id === reqId))
r = await rpc('add_application_note', I.access_token, { _application: reqId, _body: 'Good answers in the interview' }); ok('instructor adds an interview note', r.status === 200, JSON.stringify(r))
r = await rest('GET', `application_notes?application_id=eq.${reqId}&select=body`, S.access_token); ok('the student cannot read interview notes', Array.isArray(r.json) && r.json.length === 0, JSON.stringify(r))
r = await rpc('schedule_interview', I.access_token, { _application: reqId, _at: new Date(Date.now() + 2 * 86400e3).toISOString(), _location: 'Teams' }); ok('instructor schedules an interview', r.status < 300, JSON.stringify(r))
r = await rest('GET', 'notifications?select=type', S.access_token); ok('the student was notified about the interview', r.json.some((n) => n.type === 'application_interview_scheduled'), JSON.stringify(r.json))
r = await rest('GET', 'track_sessions?select=id', S.access_token); ok('an interview gives NO access to track content', r.json.length === 0)
r = await rpc('decide_application', I.access_token, { _application: reqId, _accept: true, _note: 'Welcome', _internal_note: 'Strong interview, joins the team' }); ok('instructor accepts the application', r.status < 300, JSON.stringify(r))
r = await rpc('decide_application', I.access_token, { _application: reqId, _accept: false }); ok('a second, conflicting decision is rejected', denied(r), JSON.stringify(r))
r = await rpc('decide_application', A.access_token, { _application: reqId, _accept: true }); ok('even an admin cannot decide it twice', denied(r))
r = await rest('GET', 'track_enrollments?select=status', S.access_token); ok('exactly one active enrollment was created by the acceptance', r.json.length === 1 && r.json[0].status === 'active', JSON.stringify(r.json))
r = await rest('GET', 'track_sessions?select=title', S.access_token); ok('after acceptance the student sees track content immediately', r.json.length === 1)
r = await rest('GET', 'notifications?select=type', S.access_token); ok('the student was notified of the acceptance', r.json.some((n) => n.type === 'application_accepted'))
r = await rpc('list_applications', A.access_token); ok('the decision records who decided and when', r.json.some((x) => x.id === reqId && x.status === 'accepted' && x.decided_by === I.user.id && x.decided_at))
r = await rpc('apply_to_track', S.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'again' }); ok('an enrolled student cannot apply again', denied(r))
r = await rest('GET', 'track_sessions?select=title', O.access_token); ok('a different student still sees none', r.json.length === 0)
// second student: interview then rejection, then re-apply
r = await rpc('apply_to_track', O.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'Please let me in' }); ok('another student applies', r.status === 200, JSON.stringify(r))
const oReq = r.json
r = await rpc('decide_application', O.access_token, { _application: oReq, _accept: true }); ok('applicant cannot accept themselves', denied(r))
r = await rpc('decide_application', I.access_token, { _application: oReq, _accept: false, _note: 'Not this round', _internal_note: 'Missed the interview twice' }); ok('instructor rejects', r.status < 300, JSON.stringify(r))
r = await rest('GET', 'track_sessions?select=id', O.access_token); ok('a rejected applicant gets no access', r.json.length === 0)
r = await rest('GET', 'track_enrollments?select=id', O.access_token); ok('rejection created no enrollment', r.json.length === 0)
r = await rest('GET', 'notifications?select=type,body', O.access_token); ok('the rejected student was notified', r.json.some((n) => n.type === 'application_rejected' && n.body === 'Not this round'), JSON.stringify(r.json))
r = await rpc('apply_to_track', O.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'Second try' }); ok('a rejected student can apply again (new application)', r.status === 200, JSON.stringify(r))
r = await rest('GET', 'track_applications?select=status&order=created_at', O.access_token); ok('both applications are kept as history', r.json.length === 2 && r.json[0].status === 'rejected' && r.json[1].status === 'pending', JSON.stringify(r.json))

// ---- track architecture over the real API ----
const T1 = 'e2e10000-0000-0000-0000-000000000001', T2 = 'e2e10000-0000-0000-0000-000000000002'
r = await rest('POST', 'track_sessions', S.access_token, { track_id: T1, title: 'student session', starts_at: new Date().toISOString() }, { prefer: 'return=minimal' }); ok('student cannot create a session', denied(r))
r = await rest('POST', 'track_sessions', I.access_token, { track_id: T1, title: 'HTML Basics', description: 'intro', starts_at: new Date().toISOString() }, { prefer: 'return=representation' }); ok('instructor creates a session without a number (auto-numbered)', r.status === 201 && r.json[0].session_number === 2, JSON.stringify(r).slice(0, 200))
const sessId = r.json?.[0]?.id
r = await rest('POST', 'track_sessions', I.access_token, { track_id: T1, title: 'CSS Fundamentals', starts_at: new Date().toISOString() }, { prefer: 'return=representation' }); ok('a third session gets number 3 (dynamic)', r.status === 201 && r.json[0].session_number === 3, JSON.stringify(r).slice(0, 200))
r = await rest('POST', 'track_sessions', I.access_token, { track_id: T1, title: 'dup', session_number: 1, starts_at: new Date().toISOString() }, { prefer: 'return=minimal' }); ok('duplicate session number rejected', denied(r))
r = await rest('POST', 'track_sessions', I.access_token, { track_id: T2, title: 'x', starts_at: new Date().toISOString() }, { prefer: 'return=minimal' }); ok('instructor cannot create a session in a track they do not teach', denied(r))
r = await rpc('assign_instructor', A.access_token, { _track: T2, _instructor: I.user.id }); ok('an instructor cannot be assigned to a second track', denied(r), JSON.stringify(r))
r = await rpc('assign_instructor', I.access_token, { _track: T2, _instructor: I.user.id }); ok('an instructor cannot assign instructors', denied(r))
r = await rest('POST', 'learning_materials', I.access_token, { track_id: T1, session_id: sessId, title: 'Intro video', material_type: 'youtube', url: 'https://youtube.com/watch?v=abc', is_published: true }, { prefer: 'return=minimal' }); ok('instructor adds a YouTube material to a session', r.status === 201, JSON.stringify(r))
r = await rest('POST', 'learning_materials', I.access_token, { track_id: T1, session_id: sessId, title: 'Slides', material_type: 'pdf', url: 'https://example.org/a.pdf', is_published: false }, { prefer: 'return=minimal' }); ok('a session holds several materials', r.status === 201, JSON.stringify(r))
r = await rest('GET', 'learning_materials?select=title', S.access_token); ok('enrolled student sees only the published material', r.json.length === 1 && r.json[0].title === 'Intro video', JSON.stringify(r.json))
r = await rest('GET', 'learning_materials?select=title', O.access_token); ok('a student of no track sees no materials', r.json.length === 0, JSON.stringify(r.json))
r = await rest('GET', 'track_sessions?select=title,session_number&order=session_number', S.access_token); ok('enrolled student sees all 3 sessions of the track', r.json.length === 3, JSON.stringify(r.json))
r = await rest('GET', 'track_sessions?select=title', O.access_token); ok('a student of no track sees no sessions', r.json.length === 0)
r = await rpc('reorder_sessions', I.access_token, { _track: T1, _ordered: [sessId] }); ok('reorder with an incomplete list is rejected', denied(r))
r = await rest('POST', 'assignments', I.access_token, { track_id: T1, session_id: sessId, title: 'Session HW' }, { prefer: 'return=minimal' }); ok('instructor creates an assignment linked to a session', r.status === 201, JSON.stringify(r))
r = await rest('POST', 'assignments', I.access_token, { track_id: T1, title: 'Track HW' }, { prefer: 'return=minimal' }); ok('instructor creates a track-level assignment (no session)', r.status === 201, JSON.stringify(r))
r = await rpc('get_track_stats', S.access_token); ok('student cannot read track statistics', denied(r))
r = await rpc('get_track_stats', A.access_token); ok('admin reads track statistics', r.status === 200 && r.json.some((t) => t.track_id === T1 && Number(t.sessions) === 3), JSON.stringify(r.json).slice(0, 200))
r = await rpc('leaderboard', S.access_token, { _track: T1 }); ok('enrolled student reads the track leaderboard', r.status === 200 && Array.isArray(r.json), JSON.stringify(r).slice(0, 150))
r = await rpc('leaderboard', O.access_token, { _track: T1 }); ok('non-enrolled student cannot read it', denied(r))
r = await rpc('leaderboard', null, {}); ok('anon cannot read the leaderboard', denied(r))

// ---- instructor invitation claimed only by a confirmed email ----
r = await rpc('invite_instructor', A.access_token, { _email: 'E2E-Teacher@msp-e2e.test ' }); ok('admin invites an instructor', r.status < 300, JSON.stringify(r))
r = await rpc('invite_instructor', A.access_token, { _email: 'bad' }); ok('invalid invite email rejected', denied(r))
r = await rest('GET', 'instructor_invites?select=email,status', A.access_token); ok('admin sees the pending invite (normalised email)', r.json.some((i) => i.email === 'e2e-teacher@msp-e2e.test' && i.status === 'pending'), JSON.stringify(r))

// ---- self-service password change + session revocation ----
r = await auth('user', { __method: 'PUT', password: 'E2e-New-pass-2' }, O.access_token)
ok('signed-in user can change password', r.status === 200, JSON.stringify(r).slice(0, 200))
r = await login('e2e-other@msp-e2e.test'); ok('old password no longer works', r.status === 400)
const O2 = await login('e2e-other@msp-e2e.test', 'E2e-New-pass-2'); ok('new password works', O2.status === 200)
r = await auth('user', { __method: 'PUT', password: 'short' }, O2.json.access_token); ok('weak password rejected by the server', r.status >= 400, JSON.stringify(r).slice(0, 150))
r = await auth('logout', {}, O2.json.access_token); ok('logout succeeds', r.status === 204 || r.status === 200)
r = await auth('token?grant_type=refresh_token', { refresh_token: O2.json.refresh_token }); ok('after logout the refresh token cannot renew the session (session expired)', r.status >= 400, JSON.stringify(r).slice(0, 150))

// ---- deactivation ----
r = await rpc('set_user_active', A.access_token, { _user: N.user.id, _active: false }); ok('admin deactivates a user', r.status < 300, JSON.stringify(r))
r = await login('e2e-newstudent@msp-e2e.test'); ok('deactivated user cannot sign in', r.status >= 400 && /ban|deactiv/i.test(JSON.stringify(r.json)), JSON.stringify(r))
r = await auth('token?grant_type=refresh_token', { refresh_token: N.refresh_token }); ok('deactivated user cannot refresh an existing session', r.status >= 400, JSON.stringify(r).slice(0, 150))
r = await rpc('my_context', N.access_token); ok('existing token of a deactivated user reports is_active=false', r.json?.is_active === false, JSON.stringify(r.json))
r = await rpc('apply_to_track', N.access_token, { _track: 'e2e10000-0000-0000-0000-000000000001', _statement: 'hi' }); ok('deactivated user cannot apply', denied(r))
r = await rpc('set_user_active', A.access_token, { _user: A.user.id, _active: false }); ok('admin cannot deactivate self', denied(r))
r = await rpc('set_user_role', A.access_token, { _user: A.user.id, _role: 'student' }); ok('admin cannot change own role', denied(r))
r = await rpc('set_user_active', A.access_token, { _user: N.user.id, _active: true }); ok('admin reactivates', r.status < 300)
r = await login('e2e-newstudent@msp-e2e.test'); ok('reactivated user can sign in again', r.status === 200)

// ---- password reset email request + signup behaviour of the built-in sender ----
r = await auth('recover', { email: 'someone-not-a-member@msp-e2e.test' })
console.log('INFO  /recover for a non-team address ->', r.status, JSON.stringify(r.json).slice(0, 160))
r = await auth('signup', { email: 'e2e-signup-probe@msp-e2e.test', password: 'E2e-Test-pass-1', data: { full_name: 'Probe', role: 'admin' } })
console.log('INFO  /signup for a non-team address ->', r.status, JSON.stringify(r.json).slice(0, 200))

const failed = results.filter((x) => !x.ok)
console.log(`\nTOTAL ${results.length} checks, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)
