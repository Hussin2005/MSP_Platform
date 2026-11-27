// Browser E2E for Phase 9 against the hosted Supabase project (needs npm run build, Chrome, seed.sql + seed7.sql + seed8.sql).
import puppeteer from 'puppeteer-core'
import { createClient } from '@supabase/supabase-js'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const BASE = 'http://127.0.0.1:4178', OUT = 'docs/screenshots/phase9', PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001', S1 = 'e2e30000-0000-0000-0000-000000000001', ST1 = 'e2e00000-0000-0000-0000-000000000003'
mkdirSync(OUT, { recursive: true })
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + x}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// setup through the real API: an attendance record so the analytics have something to show
const api = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } })
await api.auth.signInWithPassword({ email: 'e2e-instructor@msp-e2e.test', password: PW })
await api.rpc('record_attendance', { _session: S1, _records: [{ student_id: ST1, status: 'present' }] })
const server = spawn('npx', ['vite', 'preview', '--port', '4178', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
await sleep(2500)
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const problems = []
async function open(downloads) {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport({ width: 1440, height: 900 })
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${m.text()} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message} @ ${page.url()}`))
  page.on('response', async (r) => { if (r.status() >= 400) { let b = ''; try { b = (await r.text()).slice(0, 300) } catch {} problems.push(`[http ${r.status()}] ${r.url()} :: ${b}`) } })
  if (downloads) { await page.evaluateOnNewDocument(() => { const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { b.text().then((t) => { window.__csv = t }); return o(b) } }) }
  if (false) { const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true }) }
  return page
}
const go = async (p, to) => { await p.goto(BASE + to, { waitUntil: 'networkidle0' }); await sleep(900) }
const shot = (p, n, full = true) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full })
const text = (p) => p.evaluate(() => (document.querySelector('main') ?? document.body).innerText)
const tid = (p, id) => p.$eval(`[data-testid=${id}]`, (e) => e.textContent.trim()).catch(() => null)
async function login(p, email) {
  await go(p, '/login'); await p.waitForSelector('input[type=email]', { timeout: 20000 })
  await p.type('input[type=email]', email); await p.type('input[type=password]', PW); await p.click('button[type=submit]')
  await p.waitForFunction(() => !document.querySelector('input[type=password]'), { timeout: 25000 }).catch(() => {})
  await sleep(1200)
}
try {
  // ===== admin dashboard
  const ap = await open(); await login(ap, 'e2e-admin@msp-e2e.test')
  await go(ap, '/admin'); await sleep(1500)
  let t = await text(ap)
  check('admin dashboard shows platform statistics', /Registered students/.test(t) && /Active tracks/.test(t) && /Pending applications/.test(t), t.slice(0, 300))
  const students = Number(await tid(ap, 'ov-students'))
  const dbStudents = (await (async () => { const a = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } }); await a.auth.signInWithPassword({ email: 'e2e-admin@msp-e2e.test', password: PW }); return (await a.rpc('admin_overview')).data })()).students
  check('the student total on screen matches the database', students === dbStudents && students >= 3, `${students} vs ${dbStudents}`)
  check('trend and distribution sections render', /Application trend/.test(t) && /Enrollment distribution/.test(t) && /E2E Web Track/.test(t), t.slice(0, 500))
  check('track table and activity feed render', /Recent activity/.test(t) && /Created|Updated/.test(t))
  await shot(ap, 'admin-dashboard')
  await go(ap, '/admin/emails'); t = await text(ap)
  check('admin email delivery page renders', /Email delivery/.test(t) && /Sent/.test(t) && /Failed/.test(t), t.slice(0, 300))
  await shot(ap, 'admin-emails')
  await go(ap, `/analytics/tracks/${T1}`); t = await text(ap)
  check('admin opens a track overview', /E2E Web Track/.test(t) && /Attendance rate/.test(t) && /Track leaderboard/.test(t), t.slice(0, 300))
  await shot(ap, 'track-analytics-admin')

  // ===== instructor analytics + reports
  const dl = '/tmp/p9dl'; mkdirSync(dl, { recursive: true })
  const ip = await open(dl); await login(ip, 'e2e-instructor@msp-e2e.test')
  await go(ip, '/instructor/analytics'); await sleep(1200); t = await text(ip)
  check('instructor analytics lists their track only', /E2E Web Track/.test(t) && !/E2E Draft Track/.test(t), t.slice(0, 400))
  await shot(ip, 'instructor-analytics')
  await go(ip, `/analytics/tracks/${T1}`); t = await text(ip)
  check('instructor track overview has attendance and leaderboard', /Session attendance/.test(t) && /Track leaderboard/.test(t))
  await shot(ip, 'track-analytics-instructor')
  await go(ip, '/analytics/tracks/e2e10000-0000-0000-0000-000000000002'); t = await text(ip)
  check('instructor cannot open another track overview', /not allowed|permission/i.test(t) && !/E2E Draft Track/.test(t.replace(/Track analytics/, '')), t.slice(0, 300))
  await go(ip, '/admin/emails'); check('instructor is kept out of email delivery', ip.url().includes('forbidden'), ip.url())
  await go(ip, '/reports'); await sleep(800)
  await shot(ip, 'reports')
  await ip.click('[data-testid=report-students]'); await sleep(3000)
  const csv = await ip.evaluate(() => window.__csv)
  check('a CSV file was produced', typeof csv === 'string' && csv.length > 0, String(csv).slice(0, 100))
  if (csv) check('the CSV has a header and student rows without contact data', /Student,Enrollment,Points/.test(csv) && /E2E Student/.test(csv) && !/@|\+20/.test(csv), csv.slice(0, 300))

  // ===== student notifications + preferences
  const sp = await open(); await login(sp, 'e2e-student@msp-e2e.test')
  await go(sp, '/student'); await sleep(1500)
  const badge = await tid(sp, 'unread-badge'); check('the bell shows an unread count', !!badge && Number(badge) >= 1, String(badge))
  await go(sp, '/notifications'); t = await text(sp)
  check('notifications page lists events with a category filter', /Notifications/.test(t) && /Attendance|enrolled/i.test(t) && (await sp.$('select[aria-label=Category]')) !== null, t.slice(0, 400))
  await shot(sp, 'student-notifications')
  await go(sp, '/settings'); await sleep(800); t = await text(sp)
  check('settings lists notification preferences', /Sessions and materials/.test(t) && /Always on/.test(t), t.slice(0, 400))
  const crit = await sp.$eval('[data-testid=pref-applications]', (e) => e.disabled)
  check('application notifications cannot be switched off in the UI', crit === true)
  await sp.click('[data-testid=pref-content]'); await sleep(1500)
  const off = await sp.$eval('[data-testid=pref-content]', (e) => e.checked)
  check('a preference can be switched off and stays off', off === false)
  await shot(sp, 'student-settings-notifications')
  await sp.click('[data-testid=pref-content]'); await sleep(1200)
  await go(sp, '/reports'); check('student is kept out of reports', sp.url().includes('forbidden'), sp.url())
  await go(sp, `/analytics/tracks/${T1}`); check('student is kept out of track analytics', sp.url().includes('forbidden'), sp.url())
} catch (e) {
  fail++; console.log('FAIL  run crashed -> ' + e.message)
} finally {
  console.log('\nconsole/page problems: ' + (problems.length ? '\n' + problems.slice(0, 12).join('\n') : 'none'))
  console.log(`${pass} passed, ${fail} failed`)
  await browser.close(); server.kill('SIGTERM')
}
process.exit(fail === 0 ? 0 : 1)
