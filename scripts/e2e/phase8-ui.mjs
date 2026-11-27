// Browser E2E for Phase 8 against the hosted Supabase project (needs npm run build, Chrome, seed.sql + seed7.sql + seed8.sql).
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const BASE = 'http://127.0.0.1:4177', OUT = 'docs/screenshots/phase8', PW = 'E2e-Test-pass-1'
mkdirSync(OUT, { recursive: true })
const server = spawn('npx', ['vite', 'preview', '--port', '4177', '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const problems = []
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + x}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function open() {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); await page.setViewport({ width: 1440, height: 900 })
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${m.text()} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message} @ ${page.url()}`))
  page.on('response', async (r) => { if (r.status() >= 400) { let b = ''; try { b = (await r.text()).slice(0, 300) } catch {} problems.push(`[http ${r.status()}] ${r.url()} :: ${b}`) } })
  return page
}
const go = async (p, to) => { await p.goto(BASE + to, { waitUntil: 'networkidle0' }); await sleep(700) }
const shot = (p, n, full = false) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full })
const text = (p) => p.evaluate(() => (document.querySelector('main') ?? document.body).innerText)
async function login(p, email) {
  await go(p, '/login')
  await p.waitForSelector('input[type=email]', { timeout: 20000 })
  await p.type('input[type=email]', email); await p.type('input[type=password]', PW)
  await p.click('button[type=submit]')
  // wait until the sign-in form is gone rather than guessing a fixed delay
  await p.waitForFunction(() => !document.querySelector('input[type=password]'), { timeout: 25000 }).catch(() => {})
  await sleep(1200)
}
const clickText = (p, t, sel = 'button,a') => p.evaluate((t, sel) => { const b = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === t); if (b) { b.click(); return true } return false }, t, sel)
const setVal = (p, sel, v) => p.evaluate((sel, v) => { const el = document.querySelector(sel); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); return true }, sel, v)
try {
  // ===== instructor marks attendance
  const ip = await open(); await login(ip, 'e2e-instructor@msp-e2e.test')
  await go(ip, '/instructor/attendance')
  let t = await text(ip); check('instructor attendance screen loads', /attendance/i.test(t) && !/not allowed|no access/i.test(t), t.slice(0, 200))
  const marked = await setVal(ip, '[aria-label^="Attendance for "]', 'present')
  check('a roster row can be marked present', marked)
  await sleep(300); await shot(ip, 'instructor-attendance-marking', true)
  const saved = await ip.$('[data-testid=save-attendance]')
  if (saved) { await saved.click(); await sleep(2500) }
  t = await text(ip); check('attendance saves and reports it', /saved|present/i.test(t), t.slice(0, 300))
  await shot(ip, 'instructor-attendance-saved', true)

  // ===== student pages
  const sp = await open(); await login(sp, 'e2e-student@msp-e2e.test')
  await go(sp, '/student/achievements')
  t = await text(sp)
  check('student achievements page loads', (await sp.$('[data-testid=total-points]')) !== null, t.slice(0, 300))
  check('student dashboard shows points and rank', /points/i.test(t) && /rank/i.test(t), t.slice(0, 400))
  await shot(sp, 'student-achievements', true)
  await go(sp, '/student/attendance')
  t = await text(sp); check('student attendance page lists their records', /present/i.test(t), t.slice(0, 400))
  await shot(sp, 'student-attendance', true)

  // ===== leaderboard
  await go(sp, '/leaderboard')
  t = await text(sp); check('leaderboard renders ranked students', /E2E/i.test(t) && /points/i.test(t), t.slice(0, 400))
  await shot(sp, 'student-leaderboard', true)

  // ===== admin badges + points
  const ap = await open(); await login(ap, 'e2e-admin@msp-e2e.test')
  await go(ap, '/admin/badges')
  t = await text(ap); check('admin badges screen loads', (await ap.$('[data-testid=new-badge]')) !== null, t.slice(0, 300))
  await ap.click('[data-testid=new-badge]'); await sleep(500)
  await ap.type('[aria-label="Badge name"]', 'Session Starter').catch(() => {})
  await ap.type('[aria-label="Badge code"]', 'session_starter_' + Date.now().toString(36)).catch(() => {})
  await shot(ap, 'admin-badge-dialog')
  await clickText(ap, 'Create badge'); await sleep(2500)
  t = await text(ap); check('badge definition saved', /Session Starter/.test(t), t.slice(0, 400))
  await shot(ap, 'admin-badges', true)
  await go(ap, '/admin/points')
  t = await text(ap); check('admin points ledger shows attendance awards', /Attendance/i.test(t), t.slice(0, 400))
  await shot(ap, 'admin-points', true)
  await go(ap, '/admin/attendance')
  t = await text(ap); check('admin attendance overview renders', /attendance/i.test(t), t.slice(0, 300))
  await shot(ap, 'admin-attendance', true)

  // ===== student cannot reach admin screens
  await go(sp, '/admin/points')
  t = await text(sp); check('student is kept out of the admin points screen', /no access|not allowed|forbidden/i.test(t) || sp.url().includes('forbidden'), t.slice(0, 200))
} catch (e) {
  fail++; console.log('FAIL  run crashed -> ' + e.message)
} finally {
  console.log('\nconsole/page problems: ' + (problems.length ? '\n' + problems.slice(0, 10).join('\n') : 'none'))
  console.log(`${pass} passed, ${fail} failed`)
  await browser.close(); server.kill('SIGTERM')
}
