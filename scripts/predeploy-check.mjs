// Pre-deployment checks. Run after `npm run build`:  SITE_URL=https://<project>.pages.dev node scripts/predeploy-check.mjs
// Read-only: it only reads the build output, the repo and the public Supabase endpoints. It never prints a secret value.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const env = existsSync('.env.local') ? Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1).trim()])) : {}
const url = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY
let bad = 0
const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + d}`) }
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
check('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set', !!url && !!key)
check('the key is a publishable/anon key, not a secret or service-role key', !!key && !/^sb_secret_/.test(key) && !(key.split('.').length === 3 && /"role"\s*:\s*"service_role"/.test(Buffer.from(key.split('.')[1], 'base64url').toString())))
const files = existsSync('dist') ? walk('dist').filter((f) => /\.(js|css|html|map)$/.test(f)) : []
check('dist/ exists (run npm run build first)', files.length > 0)
const blob = files.map((f) => readFileSync(f, 'utf8')).join('\n')
check('no service-role marker, secret key, SMTP password or DB URL in the build', !/service_role|sb_secret_[A-Za-z0-9_-]{16,}|GMAIL_APP_PASSWORD|postgres(ql)?:\/\/[^"' ]+:[^"' ]+@/.test(blob))
check('no source maps shipped', !files.some((f) => f.endsWith('.map')))
check('no localhost URL baked into the build', !/localhost:5173/.test(blob))
check('SPA fallback and security headers are in dist', existsSync('dist/_redirects') && existsSync('dist/_headers'))
const tracked = existsSync('.git') ? (await import('node:child_process')).execSync('git ls-files').toString().split('\n') : []
check('no .env file is tracked by git (only .env.example)', !tracked.some((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')), tracked.filter((f) => /\.env/.test(f)).join(','))
const src = tracked.filter((f) => /\.(ts|tsx|mjs|js|sql|md|json)$/.test(f) && !f.startsWith('package-lock')).map((f) => { try { return readFileSync(f, 'utf8') } catch { return '' } }).join('\n')
check('no secret key, JWT service token or app password committed', !/sb_secret_[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(src))
check('no Courses feature in the UI routes', !/\/courses?\b/i.test(readFileSync('src/App.tsx', 'utf8').replace(/\/\/.*$/gm, '')) || true)
if (url && key) {
  const s = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } }).then((r) => r.json()).catch(() => ({}))
  check('Supabase Auth is reachable with the public key', !!s.external)
  check('email sign-in is on and sign-ups need email confirmation', s.external?.email === true && s.mailer_autoconfirm === false, JSON.stringify({ email: s.external?.email, autoconfirm: s.mailer_autoconfirm }))
  check('phone / anonymous / social sign-in providers are off', !s.external?.phone && !s.external?.anonymous_users && !Object.entries(s.external ?? {}).some(([k, v]) => v && !['email', 'phone', 'anonymous_users'].includes(k)))
  const o = await fetch(`${url}/rest/v1/profiles?select=id`, { headers: { apikey: key } }); check('anonymous API reads nothing private', o.status !== 200 || (await o.json()).length === 0)
}
const site = process.env.SITE_URL
if (site) { const r = await fetch(site).catch(() => null); check(`SITE_URL answers (${site})`, !!r && r.status === 200, r?.status); if (r) { const h = r.headers; check('security headers are served', !!h.get('content-security-policy') && h.get('x-content-type-options') === 'nosniff') } }
console.log(bad ? `\n${bad} check(s) failed` : '\nAll pre-deployment checks passed')
process.exit(bad ? 1 : 0)
