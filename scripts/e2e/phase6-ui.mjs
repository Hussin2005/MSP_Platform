// Browser E2E for Phase 6 against the real Supabase project. Needs: npm run build, Chrome, the p6 test fixtures.
// Usage: node scripts/e2e/phase6-ui.mjs   (files: /tmp/handout.pdf, /tmp/bad.exe)
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const BASE = 'http://127.0.0.1:4175'
const OUT = 'docs/screenshots/phase6'
const PW = 'P6-test-pass-123!'
const X = 'a6000000-0000-0000-0000-000000000001'
mkdirSync(OUT, { recursive: true })
const server = spawn('npx', ['vite', 'preview', '--port', '4175', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const problems = []
let pass = 0, fail = 0
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ' -> ' + extra}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function open(w = 1440, h = 900, theme = 'light') {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width: w, height: h })
  await page.evaluateOnNewDocument((t) => { if (!localStorage.getItem('msp-theme')) localStorage.setItem('msp-theme', t) }, theme)
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[console.${m.type()}] ${m.text()} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message} @ ${page.url()}`))
  return page
}
const go = async (p, to) => { await p.goto(BASE + to, { waitUntil: 'networkidle0' }); await sleep(500) }
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
const text = (p) => p.evaluate(() => document.body.innerText)
async function login(p, email) {
  await go(p, '/login')
  await p.type('input[type=email]', email)
  await p.type('input[type=password]', PW)
  await p.click('button[type=submit]')
  await sleep(2500)
}
const clickText = (p, t, sel = 'button,a,[role=tab]') => p.evaluate((t, sel) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === t || e.textContent.trim().includes(t)); if (b) { b.click(); return true } return false }, t, sel)
const setDT = (p, i, v) => p.evaluate((i, v) => {
  const el = document.querySelectorAll('[role=dialog] input[type=datetime-local]')[i]
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}, i, v)
const dialog = (p) => p.evaluate(() => document.querySelector('[role=dialog]')?.innerText ?? '')

// ============ instructor ============
let p = await open()
await login(p, 'p6-inst1@msp-test.example')
await go(p, '/instructor/track')
let t = await text(p)
check('instructor sees own track title and tabs', t.includes('P6 Test Track X') && t.includes('Sessions (3)') && t.includes('Materials (2)'), t.slice(0, 200))
await shot(p, 'instructor-sessions-light', true)

// create a session
await p.click('[data-testid=new-session]'); await sleep(300)
await p.type('[role=dialog] input:not([type])', 'Git and GitHub')
await p.type('[role=dialog] textarea', 'Branches, commits and pull requests.')
await setDT(p, 0, '2026-12-10T10:00'); await setDT(p, 1, '2026-12-10T12:00')
await shot(p, 'instructor-session-dialog-light')
await clickText(p, 'Create session', '[role=dialog] button'); await sleep(1500)
t = await text(p)
check('new session created without any fixed limit (Session 4)', t.includes('Session 4') && t.includes('Git and GitHub'), t.slice(0, 300))

// invalid session: end before start
await p.click('[data-testid=new-session]'); await sleep(300)
await p.type('[role=dialog] input:not([type])', 'Bad times')
await setDT(p, 0, '2026-12-11T10:00'); await setDT(p, 1, '2026-12-11T09:00')
await clickText(p, 'Create session', '[role=dialog] button'); await sleep(500)
check('end before start is rejected with a message', (await dialog(p)).includes('end time must be after'), await dialog(p))
await clickText(p, 'Cancel', '[role=dialog] button'); await sleep(300)

// reorder: move Session 4 up
const before = await p.$$eval('ol > li h3', (els) => els.map((e) => e.textContent))
await p.click('button[aria-label="Move Git and GitHub up"]'); await sleep(1500)
const after = await p.$$eval('ol > li h3', (els) => els.map((e) => e.textContent))
check('reorder moves the session up', before.at(-1) === 'Git and GitHub' && after.at(-2) === 'Git and GitHub', JSON.stringify({ before, after }))
await p.click('button[aria-label="Move Git and GitHub down"]'); await sleep(1200)

// materials tab: upload a PDF into the session
await clickText(p, 'Materials'); await sleep(500)
await p.click('[data-testid=new-material]'); await sleep(300)
const fileInput = await p.$('[role=dialog] input[type=file]')
const badFile = '/tmp/bad.exe'
await fileInput.uploadFile(badFile); await sleep(400)
check('disallowed file type shows a clear error before upload', (await dialog(p)).includes('not allowed'), await dialog(p))
await fileInput.uploadFile('/tmp/handout.pdf'); await sleep(400)
const titleVal = await p.$eval('[role=dialog] input:not([type])', (e) => e.value)
check('valid PDF fills the title and clears the error', titleVal === 'handout' && !(await dialog(p)).includes('not allowed'), titleVal)
await p.evaluate(() => {
  const sel = [...document.querySelectorAll('[role=dialog] select')].find((x) => [...x.options].some((o) => o.textContent.includes('The whole track')))
  const opt = [...sel.options].find((o) => o.textContent.includes('Git and GitHub'))
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, opt.value)
  sel.dispatchEvent(new Event('change', { bubbles: true }))
})
await shot(p, 'instructor-material-dialog-light')
await clickText(p, 'Upload', '[role=dialog] button'); await sleep(3000)
t = await text(p)
check('PDF uploaded and listed under its session', t.includes('Session 4: Git and GitHub') && t.includes('handout') && t.includes('PDF'), t.slice(0, 400))

// bad youtube link
await p.click('[data-testid=new-material]'); await sleep(300)
await p.select('[role=dialog] select', 'youtube'); await sleep(200)
await p.type('[role=dialog] input[type=url]', 'https://evil.example/watch?v=abc')
await p.type('[role=dialog] input:not([type]):not([type=url])', 'Fake video')
await clickText(p, 'Add', '[role=dialog] button'); await sleep(500)
check('non-YouTube link rejected for a YouTube material', (await dialog(p)).includes('youtube.com or youtu.be'), await dialog(p))
await p.$eval('[role=dialog] input[type=url]', (e) => { e.value = '' })
await p.click('[role=dialog] input[type=url]', { clickCount: 3 }); await p.type('[role=dialog] input[type=url]', 'https://youtu.be/dQw4w9WgXcQ')
await clickText(p, 'Add', '[role=dialog] button'); await sleep(2000)
t = await text(p)
check('YouTube link added at track level', t.includes('Track materials') && t.includes('Fake video'), t.slice(0, 300))
await shot(p, 'instructor-materials-light', true)

// delete session with materials -> must choose
await clickText(p, 'Sessions ('); await sleep(500)
await p.evaluate(() => { const li = [...document.querySelectorAll('ol > li')].find((l) => l.textContent.includes('Git and GitHub')); [...li.querySelectorAll('button')].find((b) => b.textContent === 'Delete').click() }); await sleep(400)
check('delete dialog asks what to do with the materials', (await dialog(p)).includes('1 material'), await dialog(p))
await shot(p, 'instructor-delete-session-light')
await clickText(p, 'Delete session', '[role=dialog] button'); await sleep(2000)
t = await text(p)
check('session deleted, its material kept on the track, numbers compact', !t.includes('Git and GitHub') && t.includes('Sessions (3)'), t.slice(0, 200))
await clickText(p, 'Materials'); await sleep(600)
t = await text(p)
check('kept material is now a track material', t.includes('Track materials') && t.includes('handout'), t.slice(0, 300))
await go(p, '/instructor/track')
// a draft material is visible to staff but marked
await p.close()

// ============ student ============
p = await open()
await login(p, 'p6-stu1@msp-test.example')
await go(p, '/student/tracks')
t = await text(p)
check('student sees My tracks with the enrolled track', t.includes('P6 Test Track X') && t.includes('Open track'), t.slice(0, 200))
await clickText(p, 'Open track'); await sleep(2500)
t = await text(p)
check('track dashboard shows progress, attendance, assignments, instructors, announcements', ['Progress', '2 of 3 sessions completed', '67%', 'Attendance', '1 present', 'Build a landing page', 'Inst1 P6Test', 'Welcome to the track'].every((x) => t.includes(x)), t.slice(0, 900))
check('sessions are in order with completed/upcoming labels', t.indexOf('Welcome and setup') < t.indexOf('HTML fundamentals') && t.indexOf('HTML fundamentals') < t.indexOf('CSS layout') && t.includes('Completed') && t.includes('Upcoming'))
check('student sees session materials and track materials', t.includes('Recording: HTML fundamentals') && t.includes('Track handbook (OneDrive)') && t.includes('handout'))
check('no draft or staff controls for students', !t.includes('Hidden from students') && !t.includes('New session'))
await shot(p, 'student-track-light', true)
// open the stored file: expect a new tab to a signed URL
const newTab = new Promise((res) => browser.once('targetcreated', (tg) => res(tg.url())))
await p.evaluate(() => { const li = [...document.querySelectorAll('[data-testid=material-item]')].find((l) => l.textContent.includes('handout')); [...li.querySelectorAll('button')].find((b) => b.textContent === 'Open').click() })
const opened = await Promise.race([newTab, sleep(8000).then(() => 'timeout')])
let openedUrl = opened
if (!openedUrl || openedUrl === 'about:blank') { await sleep(1500); openedUrl = (await browser.pages()).map((x) => x.url()).find((u) => u.includes('/storage/')) ?? opened }
check('Open uses a short-lived signed URL, not a public URL', String(openedUrl).includes('/object/sign/track-materials/') && String(openedUrl).includes('token='), String(openedUrl))
// watch video
await p.evaluate(() => { const li = [...document.querySelectorAll('[data-testid=material-item]')].find((l) => l.textContent.includes('Recording: HTML')); [...li.querySelectorAll('button')].find((b) => b.textContent === 'Watch').click() }); await sleep(800)
check('Watch opens a YouTube embed with a privacy note', (await p.$('[role=dialog] iframe[src^="https://www.youtube-nocookie.com/embed/"]')) !== null && (await dialog(p)).includes('hosted on YouTube'))
await shot(p, 'student-watch-video-light')
await p.keyboard.press('Escape'); await sleep(300)
// dark and mobile
await p.close()
p = await open(390, 844, 'dark')
await login(p, 'p6-stu1@msp-test.example')
await go(p, `/student/tracks/${X}`)
const ov = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
check('mobile student track page has no horizontal overflow', ov.sw <= ov.cw, JSON.stringify(ov))
await shot(p, 'student-track-mobile-dark', true)
await p.close()

// ============ students without access ============
for (const [email, label] of [['p6-stu3@msp-test.example', 'never-enrolled student'], ['p6-stu2@msp-test.example', 'student of another track']]) {
  p = await open()
  await login(p, email)
  await go(p, `/student/tracks/${X}`)
  t = await text(p)
  check(`${label} gets the no-access screen and no content`, t.includes('do not have access') && !t.includes('Welcome and setup') && !t.includes('handout'), t.slice(0, 200))
  if (label.startsWith('never')) await shot(p, 'student-no-access-light')
  await p.close()
}

// ============ other instructor and admin ============
p = await open()
await login(p, 'p6-inst2@msp-test.example')
await go(p, '/instructor/track')
t = await text(p)
check('other instructor sees only their own track', t.includes('P6 Test Track Y') && !t.includes('Welcome and setup'), t.slice(0, 200))
await p.close()
p = await open()
await login(p, 'p6-admin@msp-test.example')
await go(p, '/admin/tracks')
check('admin tracks page has a Content link', await clickText(p, 'Content', 'a'))
await sleep(2000)
t = await text(p)
check('admin manages any track content', t.includes('content') && t.includes('Welcome and setup'), t.slice(0, 200))
await shot(p, 'admin-track-content-dark')
await p.close()

console.log('\nconsole/page problems:', problems.length ? '\n' + problems.slice(0, 15).join('\n') : 'none')
console.log(`${pass} passed, ${fail} failed`)
await browser.close()
server.kill()
process.exit(fail ? 1 : 0)
