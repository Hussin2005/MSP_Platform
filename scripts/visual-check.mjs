// Visual + console check. Usage: node scripts/visual-check.mjs  (needs `npm run build`, Chrome, and `npm i --no-save puppeteer-core`)
import puppeteer from 'puppeteer-core'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const PORT = 4173
const BASE = `http://127.0.0.1:${PORT}`
const OUT = 'docs/screenshots'
mkdirSync(OUT, { recursive: true })

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore', env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' } })
await new Promise((r) => setTimeout(r, 2500))

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const problems = []

async function open(width, height, theme) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.evaluateOnNewDocument((t) => { if (!localStorage.getItem('msp-theme')) localStorage.setItem('msp-theme', t) }, theme)
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[console.${m.type()}] ${m.text()} @ ${page.url()}`) })
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message} @ ${page.url()}`))
  page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`))
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`[http ${r.status()}] ${r.url()}`) })
  return page
}
const go = async (page, path) => { await page.goto(BASE + path, { waitUntil: 'networkidle0' }); await new Promise((r) => setTimeout(r, 250)) }
const shot = (page, name, full = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })

const results = {}
for (const theme of ['light', 'dark']) {
  // desktop
  let p = await open(1440, 900, theme)
  await go(p, '/'); await shot(p, `overview-desktop-${theme}`)
  await p.click('button[aria-label="Collapse sidebar"]'); await new Promise((r) => setTimeout(r, 350)); await shot(p, `overview-desktop-${theme}-sidebar-collapsed`)
  await go(p, '/design-system'); await shot(p, `design-system-desktop-${theme}`, true)
  await go(p, '/settings'); await shot(p, `settings-desktop-${theme}`)
  await go(p, '/design-system')
  // dropdown + dialog
  await p.click('button[aria-label="Account menu"]'); await new Promise((r) => setTimeout(r, 250)); await shot(p, `account-menu-desktop-${theme}`)
  await p.keyboard.press('Escape')
  const [openBtn] = await p.$$('xpath/.//button[normalize-space()="Open dialog"]'); await openBtn.click(); await new Promise((r) => setTimeout(r, 300)); await shot(p, `dialog-desktop-${theme}`)
  await p.close()
  // mobile
  p = await open(390, 844, theme)
  await go(p, '/'); await shot(p, `overview-mobile-${theme}`)
  await p.click('button[aria-label="Open navigation menu"]'); await new Promise((r) => setTimeout(r, 350)); await shot(p, `mobile-nav-${theme}`)
  await p.keyboard.press('Escape')
  await go(p, '/design-system'); await shot(p, `design-system-mobile-${theme}`, true)
  // horizontal overflow check on every route
  for (const path of ['/', '/tracks', '/courses', '/assignments', '/attendance', '/leaderboard', '/notifications', '/settings', '/design-system', '/missing']) {
    await go(p, path)
    const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))
    results[`${theme} mobile ${path}`] = m.sw <= m.cw ? 'no horizontal overflow' : `OVERFLOW ${m.sw}>${m.cw}`
  }
  // tablet
  await p.setViewport({ width: 820, height: 1100 }); await go(p, '/'); await shot(p, `overview-tablet-${theme}`)
  await p.close()
}
// route sweep on desktop for console errors
const p = await open(1280, 800, 'light')
for (const path of ['/', '/tracks', '/courses', '/assignments', '/attendance', '/leaderboard', '/notifications', '/settings', '/design-system', '/missing']) { await go(p, path); results[`desktop ${path}`] = 'loaded' }
await browser.close(); server.kill()
const report = { problems, results }
writeFileSync('/tmp/visual-report.json', JSON.stringify(report, null, 2))
console.log(JSON.stringify({ consoleProblemCount: problems.length, problems: problems.slice(0, 20), overflow: Object.entries(results).filter(([, v]) => v.startsWith('OVERFLOW')) }, null, 2))
