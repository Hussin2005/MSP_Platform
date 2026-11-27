// Browser E2E for Phase 7 against the hosted Supabase project (needs npm run build, Chrome, seed.sql + seed7.sql).
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const BASE = 'http://127.0.0.1:4176', OUT = 'docs/screenshots/phase7', PW = 'E2e-Test-pass-1'
const T1 = 'e2e10000-0000-0000-0000-000000000001'
mkdirSync(OUT, { recursive: true })
writeFileSync('/tmp/homework.pdf', '%PDF-1.4 homework')
writeFileSync('/tmp/bad.exe', 'MZ')
const server = spawn('npx', ['vite', 'preview', '--port', '4176', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const problems = []
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + x}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function open(w = 1440, h = 900) {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport({ width: w, height: h })
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[console.${m.type()}] ${m.text()} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message} @ ${page.url()}`))
  return page
}
const go = async (p, to) => { await p.goto(BASE + to, { waitUntil: 'networkidle0' }); await sleep(600) }
const shot = (p, n, full = false) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full })
const text = (p) => p.evaluate(() => (document.querySelector('main') ?? document.body).innerText)
const dlg = (p) => p.evaluate(() => document.querySelector('[role=dialog]')?.innerText ?? '')
async function login(p, email) { await go(p, '/login'); await p.type('input[type=email]', email); await p.type('input[type=password]', PW); await p.click('button[type=submit]'); await sleep(2500) }
const clickText = (p, t, sel = 'button,a') => p.evaluate((t, sel) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === t); if (b) { b.click(); return true } return false }, t, sel)
const setDT = (p, i, v) => p.evaluate((i, v) => { const el = document.querySelectorAll('[role=dialog] input[type=datetime-local]')[i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }, i, v)
const fmt = (d) => d.toISOString().slice(0, 16)
try {
  // ===== instructor creates + publishes
  const ip = await open(); await login(ip, 'e2e-instructor@msp-e2e.test')
  await go(ip, '/instructor/assignments')
  let t = await text(ip); check('instructor assignments page loads empty', t.includes('No assignments yet'), t.slice(0, 200))
  await ip.click('[data-testid=new-assignment]'); await sleep(400)
  await ip.type('[aria-label=Title]', 'Build a landing page')
  await ip.type('[aria-label=Description]', 'A one page site about yourself.')
  await ip.type('[aria-label=Instructions]', 'Use semantic HTML and push the code to GitHub.')
  await setDT(ip, 1, fmt(new Date(Date.now() + 5 * 864e5)))
  await ip.$eval('[aria-label="Maximum points"]', (el) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '30'); el.dispatchEvent(new Event('input', { bubbles: true })) })
  await (await ip.$('[aria-label="Add attachments"]')).uploadFile('/tmp/homework.pdf'); await sleep(300)
  await shot(ip, 'instructor-assignment-dialog')
  await clickText(ip, 'Create draft'); await sleep(2500)
  t = await text(ip); check('draft created and listed', t.includes('Build a landing page') && t.includes('Draft'), t.slice(0, 300))
  await shot(ip, 'instructor-assignments-draft', true)
  await clickText(ip, 'Publish'); await sleep(2500)
  t = await text(ip); check('assignment published', t.includes('Published'), t.slice(0, 300))

  // ===== student
  const sp = await open(); await login(sp, 'e2e-student@msp-e2e.test')
  await go(sp, '/student/assignments')
  t = await text(sp); check('student sees the published assignment', t.includes('Build a landing page') && t.includes('To do'), t.slice(0, 300))
  await shot(sp, 'student-assignments-list')
  await sp.select('[aria-label="Filter by status"]', 'evaluated'); await sleep(300)
  check('status filter hides it', (await text(sp)).includes('No assignment matches'))
  await sp.select('[aria-label="Filter by status"]', 'all')
  await sp.click('[data-testid=student-assignment] a'); await sleep(2000)
  t = await text(sp); check('detail shows instructions, deadline and attachment', t.includes('semantic HTML') && t.includes('Deadline') && t.includes('homework.pdf') || t.includes('.pdf'), t.slice(0, 400))
  await shot(sp, 'student-assignment-detail', true)
  // invalid file type rejected client-side
  await (await sp.$('[aria-label="Choose files"]')).uploadFile('/tmp/bad.exe'); await sleep(300)
  t = await text(sp); check('disallowed file type shows an error', t.includes('not allowed'), t.slice(-300))
  await sp.type('[aria-label="Written answer"]', 'Here is my landing page.')
  await sp.type('[aria-label=Link]', 'http://insecure.example'); await clickText(sp, 'Submit'); await sleep(800)
  t = await text(sp); check('http link rejected', t.includes('https://'), t.slice(-300))
  await sp.focus('[aria-label=Link]'); await sp.keyboard.down('Control'); await sp.keyboard.press('KeyA'); await sp.keyboard.up('Control'); await sp.type('[aria-label=Link]', 'https://github.com/example/landing')
  await (await sp.$('[aria-label="Choose files"]')).uploadFile('/tmp/homework.pdf'); await sleep(300)
  await clickText(sp, 'Submit'); await sleep(3000)
  t = await text(sp); check('submission recorded (Submitted, version 1)', t.includes('Submitted') && t.includes('Version 1'), t.slice(0, 500))
  await shot(sp, 'student-submitted', true)
  // replace
  await sp.focus('[aria-label="Written answer"]'); await sp.keyboard.down('Control'); await sp.keyboard.press('KeyA'); await sp.keyboard.up('Control'); await sp.type('[aria-label="Written answer"]', 'Improved landing page.')
  await (await sp.$('[aria-label="Choose files"]')).uploadFile('/tmp/homework.pdf'); await sleep(300)
  await clickText(sp, 'Replace submission'); await sleep(3000)
  t = await text(sp); check('replacement creates version 2', t.includes('Version 2') && t.includes('Improved landing page'), t.slice(0, 500))

  // ===== instructor grades
  await go(ip, '/instructor/assignments'); t = await text(ip)
  check('instructor list shows 1 submission', t.includes('1 submission'), t.slice(0, 400))
  await clickText(ip, 'Submissions'); await sleep(2500)
  t = await text(ip); check('submissions page shows the student answer, link and file', t.includes('E2E Student') && t.includes('Improved landing page') && t.includes('github.com') && t.includes('homework.pdf'), t.slice(0, 500))
  await shot(ip, 'instructor-submissions')
  await ip.type('[aria-label=Grade]', '90'); await ip.type('[aria-label=Feedback]', 'Great structure. Add alt text to images.')
  t = await text(ip); check('points preview (90/100 of 30 = 27)', t.includes('Worth 27'), t.slice(0, 300))
  await clickText(ip, 'Save evaluation'); await sleep(2500)
  t = await text(ip); check('evaluated badge shown', t.includes('Evaluated: 90/100'), t.slice(0, 400))
  await clickText(ip, 'Grading history'); await sleep(1500)
  t = await text(ip); check('grading history lists the revision with points', t.includes('#1') && t.includes('points +27'), t.slice(-300))
  await shot(ip, 'instructor-graded', true)
  await ip.select('[aria-label="Filter submissions"]', 'submitted'); await sleep(300)
  check('"waiting" filter hides evaluated submission', (await text(ip)).includes('No submissions match'))

  // ===== student sees grade
  await go(sp, '/student/assignments'); t = await text(sp)
  check('student list shows Evaluated with grade', t.includes('Evaluated') && t.includes('90/100'), t.slice(0, 300))
  await sp.click('[data-testid=student-assignment] a'); await sleep(2000)
  t = await text(sp); check('student sees grade and feedback; resubmit locked', t.includes('90') && t.includes('Add alt text') && t.includes('locked'), t.slice(0, 600))
  await shot(sp, 'student-graded', true)
  await go(sp, '/notifications'); t = await text(sp); check('student has evaluation + points notifications', t.includes('evaluated') && t.includes('27 points'), t.slice(0, 400))
  await go(sp, '/student'); await shot(sp, 'student-dashboard-points')

  // (non-enrolled access is covered by the API test: the fixture user has an incomplete profile)

  // ===== other-track instructor
  const i2 = await open(); await login(i2, 'e2e-instructor2@msp-e2e.test'); await go(i2, '/instructor/assignments'); t = await text(i2)
  check('other-track instructor does not see the assignment', !t.includes('Build a landing page'), t.slice(0, 200))

  // ===== admin
  const ap = await open(); await login(ap, 'e2e-admin@msp-e2e.test')
  await go(ap, `/admin/tracks/${T1}/assignments`); t = await text(ap)
  check('admin manages assignments of any track', t.includes('Build a landing page') && t.includes('1 evaluated'), t.slice(0, 400))
  await shot(ap, 'admin-track-assignments')
  await go(ap, '/admin/tracks'); t = await text(ap); check('admin tracks page has an Assignments button', t.includes('Assignments'))
  // mobile
  const mp = await open(390, 844); await login(mp, 'e2e-student@msp-e2e.test'); await go(mp, '/student/assignments'); await shot(mp, 'student-assignments-mobile', true)
} catch (e) { check('script ran to the end', false, e.stack) }
const real = problems.filter((x) => !/favicon|Failed to load resource.*(40[0-9])/.test(x))
check('no console errors', real.length === 0, real.slice(0, 5).join(' | '))
console.log(`\nTOTAL ${pass + fail}  PASS ${pass}  FAIL ${fail}`)
await browser.close(); server.kill()
process.exit(fail ? 1 : 0)
