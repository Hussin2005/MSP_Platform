// Live API + storage checks for Phase 7 against the hosted Supabase project (needs seed.sql + seed7.sql).
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/e2e/phase7-api.mjs
import { createClient } from '@supabase/supabase-js'
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY, PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001', T2 = 'e2e10000-0000-0000-0000-000000000002'
const S1 = 'e2e00000-0000-0000-0000-000000000003', S2 = 'e2e00000-0000-0000-0000-000000000005'
let pass = 0, fail = 0
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + d}`) }
const login = async (email) => { const c = createClient(url, key, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const admin = await login('e2e-admin@msp-e2e.test'), ins = await login('e2e-instructor@msp-e2e.test'), ins2 = await login('e2e-instructor2@msp-e2e.test')
const s1 = await login('e2e-student@msp-e2e.test'), s2 = await login('e2e-other@msp-e2e.test'), s4 = await login('e2e-newstudent@msp-e2e.test')
const anon = createClient(url, key, { auth: { persistSession: false } })
const pdf = () => new Blob([new TextEncoder().encode('%PDF-1.4 phase7 test')], { type: 'application/pdf' })
const B = 'assignment-files'
const uploaded = []
const up = async (c, p, blob = pdf(), type = 'application/pdf') => { const r = await c.storage.from(B).upload(p, blob, { contentType: type }); if (!r.error) uploaded.push(p); return r }
const pts = async (sid) => (await admin.from('point_transactions').select('points, source_type').eq('student_id', sid)).data ?? []
const total = async (sid) => (await pts(sid)).reduce((a, r) => a + r.points, 0)

// ---- instructor creates and publishes
const fields = { track_id: T1, title: 'E2E Assignment 1', description: 'desc', instructions: 'Do it', max_score: 100, max_points: 20, allow_late: false, due_at: new Date(Date.now() + 7 * 864e5).toISOString() }
let r = await ins.from('assignments').insert(fields).select().single()
check('instructor creates a draft in own track', !r.error && r.data.status === 'draft', r.error?.message)
const A = r.data.id
r = await ins2.from('assignments').insert({ ...fields, title: 'x' })
check('other-track instructor cannot create in this track', !!r.error, 'created')
r = await s1.from('assignments').insert(fields)
check('student cannot create an assignment', !!r.error)
check('student cannot see a draft', ((await s1.from('assignments').select('id').eq('id', A)).data ?? []).length === 0)
r = await ins.from('assignments').insert({ ...fields, title: 'too many points', max_points: 5000 })
check('instructor points ceiling enforced', !!r.error, 'accepted 5000')
r = await ins.from('assignments').insert({ ...fields, title: 'bad dates', starts_at: new Date(Date.now() + 9 * 864e5).toISOString() })
check('deadline before start date rejected', !!r.error, 'accepted')
const apath = `${T1}/${A}/instructions/brief.pdf`
r = await up(ins, apath); check('instructor uploads an attachment', !r.error, r.error?.message)
r = await ins.from('assignment_attachments').insert({ assignment_id: A, file_name: 'brief.pdf', storage_path: apath, mime_type: 'application/pdf', size_bytes: 20 })
check('attachment row recorded', !r.error, r.error?.message)
r = await up(ins, `${T1}/${A}/instructions/evil.html`, new Blob(['<b>x</b>'], { type: 'text/html' }), 'text/html'); check('HTML upload rejected', !!r.error)
r = await up(ins2, `${T1}/${A}/instructions/x.pdf`); check('other instructor cannot upload into this assignment', !!r.error)
r = await up(s1, `${T1}/${A}/instructions/s.pdf`); check('student cannot upload instructions', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _body: 'early' })
check('student cannot submit to a draft', !!r.error)

r = await ins.from('assignments').update({ status: 'published' }).eq('id', A).select().single()
check('instructor publishes', !r.error && r.data.status === 'published', r.error?.message)
await new Promise((x) => setTimeout(x, 800))
let n = await s1.from('notifications').select('title, link').like('link', `%${A}`)
check('enrolled student notified of the new assignment', (n.data ?? []).length === 1, JSON.stringify(n.data))
n = await s4.from('notifications').select('id').like('link', `%${A}`)
check('non-enrolled student not notified', (n.data ?? []).length === 0)
check('enrolled student sees the published assignment', ((await s1.from('assignments').select('id').eq('id', A)).data ?? []).length === 1)
check('non-enrolled student does not see it', ((await s4.from('assignments').select('id').eq('id', A)).data ?? []).length === 0)
check('anonymous cannot see it', ((await anon.from('assignments').select('id').eq('id', A)).data ?? []).length === 0)
const su = await s1.storage.from(B).createSignedUrl(apath, 60)
check('enrolled student gets a signed URL for the attachment', !!su.data?.signedUrl, su.error?.message)
if (su.data?.signedUrl) { const f = await fetch(su.data.signedUrl); check('signed URL downloads the file', f.ok && (await f.text()).startsWith('%PDF')) }
check('non-enrolled student cannot sign the attachment', !!(await s4.storage.from(B).createSignedUrl(apath, 60)).error)
check('other-track instructor cannot sign the attachment', !!(await ins2.storage.from(B).createSignedUrl(apath, 60)).error)

// ---- student submissions
const mine = `${T1}/${A}/submissions/${S1}/one.pdf`
r = await up(s1, mine); check('student uploads into own folder', !r.error, r.error?.message)
r = await up(s1, `${T1}/${A}/submissions/${S2}/bad.pdf`); check("student cannot upload into another student's folder", !!r.error)
r = await up(s4, `${T1}/${A}/submissions/e2e00000-0000-0000-0000-000000000004/x.pdf`); check('non-enrolled student cannot upload', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _body: 'my answer', _link: 'https://example.com/work', _files: [{ file_name: 'one.pdf', storage_path: mine, mime_type: 'application/pdf', size_bytes: 20 }] })
check('student submits (text + link + file)', !r.error && r.data.version === 1, r.error?.message)
r = await s1.rpc('submit_assignment', { _assignment: A, _link: 'http://insecure.example' }); check('http link rejected', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _files: [{ file_name: 'a.exe', storage_path: `${T1}/${A}/submissions/${S1}/a.exe`, mime_type: 'application/pdf', size_bytes: 5 }] }); check('disallowed extension rejected by the backend', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _files: [{ file_name: 'ghost.pdf', storage_path: `${T1}/${A}/submissions/${S1}/ghost.pdf`, mime_type: 'application/pdf', size_bytes: 5 }] }); check('file that was never uploaded rejected', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _files: [{ file_name: 'x.pdf', storage_path: `${T1}/${A}/submissions/${S2}/x.pdf`, mime_type: 'application/pdf', size_bytes: 5 }] }); check("file path of another student rejected", !!r.error)
r = await s4.rpc('submit_assignment', { _assignment: A, _body: 'hi' }); check('non-enrolled student cannot submit', !!r.error)
r = await s1.from('submissions').insert({ assignment_id: A, student_id: S1, body: 'direct' }); check('direct insert into submissions blocked', !!r.error)
n = await ins.from('notifications').select('id').like('link', `%${A}`); check('instructor notified of the submission', (n.data ?? []).length >= 1)
r = await s2.rpc('submit_assignment', { _assignment: A, _body: 'second student' }); check('second student submits', !r.error, r.error?.message)
check('student cannot read another student submission', ((await s2.from('submissions').select('id').eq('student_id', S1)).data ?? []).length === 0)
check('student cannot sign another student file', !!(await s2.storage.from(B).createSignedUrl(mine, 60)).error)
check('instructor reads both submissions', ((await ins.from('submissions').select('id').eq('assignment_id', A)).data ?? []).length === 2)
check('other-track instructor sees none', ((await ins2.from('submissions').select('id').eq('assignment_id', A)).data ?? []).length === 0)
const isu = await ins.storage.from(B).createSignedUrl(mine, 60); check('instructor signs the submitted file', !!isu.data?.signedUrl, isu.error?.message)

// replace before the deadline
const mine2 = `${T1}/${A}/submissions/${S1}/two.pdf`; await up(s1, mine2)
r = await s1.rpc('submit_assignment', { _assignment: A, _body: 'my better answer', _files: [{ file_name: 'two.pdf', storage_path: mine2, mime_type: 'application/pdf', size_bytes: 20 }] })
check('student replaces the submission (version 2)', !r.error && r.data.version === 2, r.error?.message)
const hist = await s1.from('submission_versions').select('version').order('version'); check('version history kept', (hist.data ?? []).length === 2, JSON.stringify(hist.data))

// ---- evaluation
const sub1 = (await ins.from('submissions').select('id').eq('assignment_id', A).eq('student_id', S1).single()).data.id
r = await s1.rpc('evaluate_submission', { _submission: sub1, _score: 100, _feedback: 'self' }); check('student cannot evaluate', !!r.error)
r = await ins2.rpc('evaluate_submission', { _submission: sub1, _score: 100, _feedback: 'x' }); check('other-track instructor cannot evaluate', !!r.error)
r = await ins.rpc('evaluate_submission', { _submission: sub1, _score: 150, _feedback: 'x' }); check('grade above max rejected', !!r.error)
r = await ins.rpc('evaluate_submission', { _submission: sub1, _score: 80, _feedback: 'Good work' }); check('instructor evaluates (80/100)', !r.error && r.data.points_delta === 16, JSON.stringify(r.data) + r.error?.message)
check('points awarded: 16', (await total(S1)) === 16, String(await total(S1)))
r = await ins.rpc('evaluate_submission', { _submission: sub1, _score: 80, _feedback: 'Good work' }); check('repeat evaluation is a no-op', !r.error && r.data.changed === false && (await total(S1)) === 16, JSON.stringify(r.data))
const rows = await Promise.all(Array.from({ length: 4 }, () => ins.rpc('evaluate_submission', { _submission: sub1, _score: 80, _feedback: 'Good work' })))
check('4 parallel identical evaluations add no points', (await total(S1)) === 16, String(await total(S1)))
r = await admin.rpc('evaluate_submission', { _submission: sub1, _score: 100, _feedback: 'Excellent' }); check('admin regrades (100/100)', !r.error && r.data.points_delta === 4, JSON.stringify(r.data) + r.error?.message)
check('points total after regrade: 20 (not 36)', (await total(S1)) === 20, String(await total(S1)))
const gh = await s1.from('grade_history').select('revision, score, points_delta').order('revision'); check('grade history is staff-only (student sees none)', (gh.data ?? []).length === 0, JSON.stringify(gh.data))
const gha = await ins.from('grade_history').select('revision, score, points_delta').eq('submission_id', sub1).order('revision'); check('instructor reads the grading history (2 revisions: 80 then 100)', (gha.data ?? []).length === 2 && Number(gha.data[0].score) === 80 && gha.data[1].points_delta === 4, JSON.stringify(gha.data))
const g = await s1.from('grades').select('score').eq('submission_id', sub1).single(); check('student sees own grade 100', Number(g.data?.score) === 100)
const fb = await s1.from('submission_feedback').select('body').eq('submission_id', sub1); check('student sees feedback', (fb.data ?? []).length >= 1)
check('student cannot read the other student grade', ((await s2.from('grades').select('score').eq('submission_id', sub1)).data ?? []).length === 0)
r = await s1.from('grades').update({ score: 100 }).eq('submission_id', sub1).select(); check('student cannot edit a grade', !!r.error || (r.data ?? []).length === 0)
r = await s1.from('grades').insert({ submission_id: sub1, score: 100 }); check('student cannot insert a grade', !!r.error)
r = await s1.from('point_transactions').insert({ student_id: S1, points: 999, source_type: 'assignment', reason: 'cheat' }); check('student cannot insert points', !!r.error)
r = await ins.from('point_transactions').insert({ student_id: S1, points: 5, source_type: 'assignment', reason: 'x' }); check('instructor cannot forge assignment points', !!r.error)
r = await s1.rpc('submit_assignment', { _assignment: A, _body: 'after grading' }); check('evaluated submission is locked', !!r.error)
const tx = await admin.from('point_transactions').select('points, source_type, reason, submission_id').eq('student_id', S1); check('transactions carry reasons and submission link', tx.data.length === 2 && tx.data.every((t) => t.reason && t.submission_id === sub1), JSON.stringify(tx.data))
const nn = await s1.from('notifications').select('title').ilike('title', '%evaluat%'); check('student notified of evaluation', (nn.data ?? []).length >= 1, JSON.stringify(nn.data))
r = await ins.from('assignments').update({ max_score: 50 }).eq('id', A); check('max grade locked once grades exist', !!r.error)
r = await ins.from('assignments').update({ status: 'draft' }).eq('id', A); check('cannot revert to draft once submissions exist', !!r.error)
r = await ins.from('assignments').delete().eq('id', A).select(); check('published assignment cannot be deleted', !!r.error || (r.data ?? []).length === 0)

// ---- deadline + closed
const past = (await admin.from('assignments').insert({ ...fields, title: 'Past due', status: 'published', due_at: new Date(Date.now() - 36e5).toISOString() }).select().single())
check('past-due assignment created (admin)', !past.error, past.error?.message)
r = await s1.rpc('submit_assignment', { _assignment: past.data.id, _body: 'late' }); check('submission after the deadline rejected', !!r.error)
const late = await admin.from('assignments').insert({ ...fields, title: 'Late ok', status: 'published', allow_late: true, due_at: new Date(Date.now() - 36e5).toISOString() }).select().single()
r = await s1.rpc('submit_assignment', { _assignment: late.data.id, _body: 'late but allowed' }); check('late submission accepted and flagged when allowed', !r.error && r.data.is_late === true, r.error?.message)
await admin.from('assignments').update({ status: 'closed' }).eq('id', late.data.id)
r = await s2.rpc('submit_assignment', { _assignment: late.data.id, _body: 'closed' }); check('closed assignment rejects submissions', !!r.error)
check('student still sees a closed assignment', ((await s2.from('assignments').select('id').eq('id', late.data.id)).data ?? []).length === 1)
await admin.from('assignments').update({ status: 'archived' }).eq('id', late.data.id)
check('archived assignment hidden from students', ((await s2.from('assignments').select('id').eq('id', late.data.id)).data ?? []).length === 0)
const dr = await ins.from('assignments').insert({ ...fields, title: 'Draft to delete' }).select().single()
r = await ins.from('assignments').delete().eq('id', dr.data.id).select(); check('draft can be deleted', !r.error && (r.data ?? []).length === 1, r.error?.message)

// ---- reminders
const soon = await admin.from('assignments').insert({ ...fields, title: 'Due tomorrow', status: 'published', due_at: new Date(Date.now() + 5 * 36e5).toISOString() }).select().single()
await admin.rpc('send_assignment_reminders').then((x) => x, () => null)
check('reminder function is not callable by clients', !!(await s1.rpc('send_assignment_reminders')).error)

console.log(`\nTOTAL ${pass + fail}  PASS ${pass}  FAIL ${fail}`)
if (uploaded.length) { const rm = await admin.storage.from(B).remove(uploaded); console.log('cleanup removed', (rm.data ?? []).length, 'objects') }
process.exit(fail ? 1 : 0)
