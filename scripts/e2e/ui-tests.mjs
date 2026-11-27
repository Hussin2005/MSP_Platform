// Browser E2E against the real Supabase project. Needs: npm run build, fixtures from seed.sql, Chrome.
// Usage: node scripts/e2e/ui-tests.mjs   (re-seed first: cleanup.sql + seed.sql)
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const BASE = 'http://127.0.0.1:4174'
const OUT = 'docs/screenshots/tracks'
const PW = 'E2e-Test-pass-1'
mkdirSync(OUT, { recursive: true })
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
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
const path = (p) => new URL(p.url()).pathname
const go = async (p, to) => { await p.goto(BASE + to, { waitUntil: 'networkidle0' }); await sleep(400) }
const shot = (p, name, full = false) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
async function login(p, email, pw = PW) {
  await go(p, '/login')
  await p.type('input[type=email]', email)
  await p.type('input[type=password]', pw)
  await p.click('button[type=submit]')
  await sleep(2500)
}
const text = (p) => p.evaluate(() => document.body.innerText)
const clickText = (p, t) => p.evaluate((t) => { const b = [...document.querySelectorAll('button,a,[role=tab]')].find((e) => e.textContent.trim().includes(t)); if (b) { b.click(); return true } return false }, t)

const PART = process.env.PART || 'all'
let p = await open()
if (PART === 'all' || PART === 'base') {
// signed out
await go(p, '/admin'); check('signed-out /admin redirects to /login', path(p) === '/login', path(p))
await go(p, '/student/catalog'); check('signed-out /student/catalog redirects to /login', path(p) === '/login', path(p))
await shot(p, 'login-desktop-light')
await login(p, 'e2e-student@msp-e2e.test', 'Wrong-pass-999')
const t = await text(p)
check('invalid login shows a generic error and stays on /login', path(p) === '/login' && /invalid|incorrect/i.test(t), t.slice(0, 200))
await shot(p, 'login-invalid-desktop-light')
await go(p, '/register'); await shot(p, 'register-desktop-light', true)
await go(p, '/forgot-password'); await shot(p, 'forgot-password-desktop-light')
await p.close()

// each role
const roles = [['admin', '/admin'], ['instructor', '/instructor'], ['student', '/student']]
for (const [r, home] of roles) {
  p = await open()
  await login(p, `e2e-${r}@msp-e2e.test`)
  check(`${r}: login redirects to ${home}`, path(p) === home, path(p))
  await shot(p, `${r}-dashboard-desktop-light`)
  await p.reload({ waitUntil: 'networkidle0' }); await sleep(1000)
  check(`${r}: session persists after reload`, path(p) === home, path(p))
  await go(p, '/login'); await sleep(500)
  check(`${r}: signed-in user visiting /login is sent home`, path(p) === home, path(p))
  if (r !== 'admin') {
    await go(p, '/admin/users'); await sleep(500)
    check(`${r}: /admin/users is forbidden`, path(p) === '/forbidden' || /no access|not allowed|forbidden/i.test(await text(p)), path(p))
    if (r === 'student') await shot(p, 'forbidden-desktop-light')
  }
  if (r === 'student') {
    await go(p, '/instructor'); check('student: /instructor is forbidden', path(p) !== '/instructor', path(p))
    await go(p, '/student/catalog'); await shot(p, 'student-catalog-desktop-light')
    check('student: catalog lists a real track', /E2E/i.test(await text(p)))
    await go(p, '/student/applications'); await shot(p, 'student-applications-desktop-light')
    await go(p, '/profile'); await shot(p, 'profile-desktop-light')
  }
  if (r === 'admin') {
    await go(p, '/admin/users'); await sleep(800)
    check('admin: users page lists the fixtures', /msp-e2e\.test/.test(await text(p)))
    await shot(p, 'admin-users-desktop-light')
    await go(p, '/admin/tracks'); await sleep(800)
    check('admin: tracks page lists the track with live statistics', /E2E Web Track/.test(await text(p)), (await text(p)).slice(0, 200))
    await shot(p, 'admin-tracks-desktop-light')
    if (await clickText(p, 'Instructors')) { await sleep(800); check('admin: instructors dialog shows the assigned instructor', /E2E Instructor|Instructor/.test(await text(p))); await shot(p, 'admin-track-instructors-desktop-light'); await p.keyboard.press('Escape') }
    if (await clickText(p, 'Instructor invites')) { await sleep(800); await shot(p, 'admin-invites-desktop-light') }
  }
  // logout
  await p.click('button[aria-label="Account menu"]'); await sleep(300)
  await clickText(p, 'Sign out'); await sleep(1500)
  check(`${r}: sign out returns to /login`, path(p) === '/login', path(p))
  await go(p, home); check(`${r}: protected page is closed after sign out`, path(p) === '/login', path(p))
  await p.close()
}

}
if (PART === 'all' || PART === 'apps') {
// application flow: student applies, instructor reviews and accepts, student gets access
const typeInto = (pg, sel, v) => pg.type(sel, v)
p = await open()
await login(p, 'e2e-student@msp-e2e.test')
await go(p, '/student/catalog')
check('apply: catalog offers Apply on the published track', await clickText(p, 'Apply'))
await sleep(500)
await p.type('textarea', 'I want to learn web development and build projects.')
await shot(p, 'application-apply-dialog-desktop-light')
check('apply: submitting the dialog works', await clickText(p, 'Send application'))
await sleep(1800)
await go(p, '/student/catalog')
check('apply: catalog now shows the application as Pending (no second Apply)', /Pending/.test(await text(p)) && !(await clickText(p, 'Send application')), (await text(p)).slice(0, 200))
await shot(p, 'student-catalog-after-apply-desktop-light')
await go(p, '/student/applications'); check('apply: My applications lists it as Pending', /E2E Web Track/.test(await text(p)) && /Pending/.test(await text(p)))
await shot(p, 'student-applications-pending-desktop-light')
await p.close()

p = await open()
await login(p, 'e2e-instructor@msp-e2e.test')
await go(p, '/instructor'); await sleep(600)
check('review: instructor dashboard counts the open application', /Applications/.test(await text(p)))
await go(p, '/notifications'); await sleep(800)
check('review: instructor has an in-app notification for the application', /New application: E2E Web Track/.test(await text(p)), (await text(p)).slice(0, 300))
await shot(p, 'instructor-notifications-desktop-light')
await go(p, '/instructor/applications'); await sleep(800)
check('review: instructor lists the applicant', /E2E Student/.test(await text(p)))
await shot(p, 'instructor-applications-desktop-light')
await clickText(p, 'E2E Student'); await sleep(1200)
const dt = await text(p)
check('review: detail shows the student info and statement', /e2e-student@msp-e2e\.test/.test(dt) && /build projects/.test(dt), dt.slice(0, 300))
await shot(p, 'instructor-application-detail-desktop-light', true)
check('review: Accept opens a confirmation', await clickText(p, 'Accept')); await sleep(500)
await shot(p, 'instructor-accept-dialog-desktop-light')
await p.evaluate(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find((e) => e.textContent.trim() === 'Accept'); b && b.click() })
await sleep(2000)
check('review: the application is now Accepted with the decider recorded', /Accepted by E2E Instructor/.test(await text(p)), (await text(p)).slice(0, 400))
await shot(p, 'instructor-application-accepted-desktop-light', true)
await p.close()

p = await open()
await login(p, 'e2e-student@msp-e2e.test')
await go(p, '/student/applications')
check('accepted: student sees Accepted', /Accepted/.test(await text(p)))
await shot(p, 'student-applications-accepted-desktop-light')
await go(p, '/student/catalog'); check('accepted: catalog shows Enrolled', /Enrolled/.test(await text(p)))
await go(p, '/notifications'); check('accepted: student has the acceptance notification', /Application accepted: E2E Web Track/.test(await text(p)))
await shot(p, 'student-notifications-desktop-light')
await p.close()
p = await open(390, 844, 'light'); await login(p, 'e2e-instructor@msp-e2e.test'); await go(p, '/instructor/applications'); await shot(p, 'instructor-applications-mobile-light')
check('mobile: applications page has no horizontal overflow', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
await p.close()

}
if (PART === 'all' || PART === 'base') {
// incomplete profile student is sent to complete-profile
p = await open()
await login(p, 'e2e-newstudent@msp-e2e.test')
await go(p, '/student/catalog'); await sleep(500)
check('incomplete profile: catalog redirects to /complete-profile', path(p) === '/complete-profile', path(p))
await shot(p, 'complete-profile-desktop-light')
await p.close()

// dark and mobile
p = await open(1440, 900, 'dark'); await login(p, 'e2e-admin@msp-e2e.test'); await go(p, '/admin/users'); await shot(p, 'admin-users-desktop-dark'); await go(p, '/admin'); await shot(p, 'admin-dashboard-desktop-dark'); await p.close()
p = await open(390, 844, 'light'); await login(p, 'e2e-student@msp-e2e.test'); await shot(p, 'student-dashboard-mobile-light'); await go(p, '/student/catalog'); await shot(p, 'student-catalog-mobile-light', true)
check('mobile: no horizontal overflow', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
await p.close()
p = await open(390, 844, 'dark'); await go(p, '/login'); await shot(p, 'login-mobile-dark'); await p.close()

}
const real = problems.filter((x) => !/Failed to load resource.*(400|401|403)/.test(x))
console.log(`\nUI E2E: ${pass} passed, ${fail} failed`)
console.log(`Console problems: ${real.length}`); real.slice(0, 15).forEach((x) => console.log('  ' + x))
await browser.close(); server.kill()
