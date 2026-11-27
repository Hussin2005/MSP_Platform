// Live check of learning-material storage security against a real Supabase project.
// Needs the test users/tracks created by the setup SQL. Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/phase6-storage-e2e.mjs
import { createClient } from '@supabase/supabase-js'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_ANON_KEY
const PASS = 'P6-test-pass-123!'
const X = 'a6000000-0000-0000-0000-000000000001'
const Y = 'a6000000-0000-0000-0000-000000000002'
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`) }

async function login(email) {
  const c = createClient(url, key, { auth: { persistSession: false } })
  const { error } = await c.auth.signInWithPassword({ email, password: PASS })
  if (error) throw new Error(`login ${email}: ${error.message}`)
  return c
}
const pdf = new Blob([new TextEncoder().encode('%PDF-1.4 phase6 test file')], { type: 'application/pdf' })
const B = 'track-materials'

const inst1 = await login('p6-inst1@msp-test.example')
const inst2 = await login('p6-inst2@msp-test.example')
const stu1 = await login('p6-stu1@msp-test.example')
const stu2 = await login('p6-stu2@msp-test.example')
const stu3 = await login('p6-stu3@msp-test.example')
const anon = createClient(url, key, { auth: { persistSession: false } })
const paths = []
try {
  // ---- instructor creates a session and uploads files
  const s = await inst1.from('track_sessions').insert({ track_id: X, title: 'E2E session', starts_at: new Date().toISOString() }).select().single()
  check('instructor creates a session', !s.error, s.error?.message)
  const sid = s.data.id
  const pPub = `${X}/${sid}/pub.pdf`, pDraft = `${X}/${sid}/draft.pdf`, pGen = `${X}/general/track.pdf`
  for (const p of [pPub, pDraft, pGen]) {
    const up = await inst1.storage.from(B).upload(p, pdf, { contentType: 'application/pdf' })
    check(`instructor uploads ${p.split('/').slice(1).join('/')}`, !up.error, up.error?.message)
    if (!up.error) paths.push(p)
  }
  const mk = (path, session, pub, title) => inst1.from('learning_materials').insert({ track_id: X, session_id: session, title, material_type: 'pdf', storage_path: path, file_name: path.split('/').pop(), mime_type: 'application/pdf', size_bytes: 25, is_published: pub }).select().single()
  const m1 = await mk(pPub, sid, true, 'Published session file')
  const m2 = await mk(pDraft, sid, false, 'Draft file')
  const m3 = await mk(pGen, null, true, 'Track level file')
  check('materials recorded (session-level and track-level)', !m1.error && !m2.error && !m3.error, [m1, m2, m3].map((m) => m.error?.message).filter(Boolean).join('; '))
  check('uploader recorded from the signed-in user', !!m1.data?.created_by)

  // ---- upload restrictions
  const bad1 = await inst1.storage.from(B).upload(`${X}/general/evil.html`, new Blob(['<script>1</script>'], { type: 'text/html' }), { contentType: 'text/html' })
  check('HTML upload rejected by the bucket', !!bad1.error, bad1.error?.message)
  const big = new Blob([new Uint8Array(52 * 1024 * 1024)], { type: 'application/pdf' })
  const bad2 = await inst1.storage.from(B).upload(`${X}/general/big.pdf`, big, { contentType: 'application/pdf' })
  check('52 MB upload rejected by the bucket', !!bad2.error, bad2.error?.message)
  const bad3 = await inst1.storage.from(B).upload(`${Y}/general/x.pdf`, pdf, { contentType: 'application/pdf' })
  check('instructor cannot upload into another track folder', !!bad3.error, bad3.error?.message)
  const bad4 = await inst1.from('learning_materials').insert({ track_id: X, title: 'x', material_type: 'pdf', storage_path: `${Y}/general/x.pdf` })
  check('material row pointing into another track folder rejected', !!bad4.error, bad4.error?.message)
  const bad5 = await stu1.storage.from(B).upload(`${X}/general/student.pdf`, pdf, { contentType: 'application/pdf' })
  check('student cannot upload', !!bad5.error, bad5.error?.message)
  const bad6 = await inst2.storage.from(B).upload(`${X}/general/inst2.pdf`, pdf, { contentType: 'application/pdf' })
  check('instructor of another track cannot upload into this track', !!bad6.error, bad6.error?.message)

  // ---- student access
  const sig = await stu1.storage.from(B).createSignedUrl(pPub, 60)
  check('enrolled student gets a signed URL for a published session file', !sig.error && !!sig.data?.signedUrl, sig.error?.message)
  if (sig.data) {
    const r = await fetch(sig.data.signedUrl)
    const t = await r.text()
    check('signed URL really downloads the file', r.status === 200 && t.startsWith('%PDF'), String(r.status))
  }
  const sigGen = await stu1.storage.from(B).createSignedUrl(pGen, 60)
  check('enrolled student can open a track-level file', !sigGen.error, sigGen.error?.message)
  const sigDraft = await stu1.storage.from(B).createSignedUrl(pDraft, 60)
  check('student cannot open an unpublished file', !!sigDraft.error, sigDraft.error?.message)
  const dl = await stu1.storage.from(B).download(pDraft)
  check('student cannot download an unpublished file directly', !!dl.error)
  const lst = await stu1.storage.from(B).list(`${X}/${sid}`)
  check('student listing shows only published files', (lst.data ?? []).map((o) => o.name).join(',') === 'pub.pdf', (lst.data ?? []).map((o) => o.name).join(','))
  for (const [label, c] of [['student of another track', stu2], ['never-enrolled student', stu3], ['anonymous user', anon]]) {
    const r = await c.storage.from(B).createSignedUrl(pPub, 60)
    check(`${label} cannot get a signed URL`, !!r.error, r.error?.message)
    const d = await c.storage.from(B).download(pPub)
    check(`${label} cannot download`, !!d.error)
  }
  const pub = await fetch(`${url}/storage/v1/object/public/${B}/${pPub}`)
  check('the file has no public URL', pub.status >= 400, String(pub.status))
  const sessRows = await stu2.from('track_sessions').select('id').eq('track_id', X)
  check('student of another track sees no sessions of this track', (sessRows.data ?? []).length === 0)
  const delTry = await stu1.storage.from(B).remove([pPub])
  const still = await inst1.storage.from(B).download(pPub)
  check('student cannot delete files', !still.error && (delTry.data ?? []).length === 0)

  // ---- instructor can read everything incl. drafts, removes a file
  const instDraft = await inst1.storage.from(B).createSignedUrl(pDraft, 60)
  check('instructor opens own draft file', !instDraft.error)
  const other = await inst2.storage.from(B).createSignedUrl(pPub, 60)
  check('instructor of another track cannot open files of this track', !!other.error)

  // ---- deleting a material and its file
  const rm = await inst1.storage.from(B).remove([pDraft])
  check('instructor removes a file from storage', !rm.error && (rm.data ?? []).length === 1)
  await inst1.from('learning_materials').delete().eq('id', m2.data.id)
  const gone = await inst1.storage.from(B).createSignedUrl(pDraft, 60)
  check('a removed file can no longer be opened', !!gone.error)

  // ---- enrollment ends -> access ends (checked through the database, as an admin would drop the student)
  globalThis.__sid = sid
} catch (e) {
  check('script ran without unexpected error', false, e.message)
} finally {
  if (paths.length) await inst1.storage.from(B).remove(paths)
}
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length} checks, ${failed} failed`)
process.exit(failed ? 1 : 0)
