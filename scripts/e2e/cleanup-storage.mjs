import { createClient } from '@supabase/supabase-js'
const c = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } })
const { error } = await c.auth.signInWithPassword({ email: 'e2e-admin@msp-e2e.test', password: 'E2e-Test-pass-1' })
if (error) throw error
const names = []
async function walk(prefix) {
  const { data } = await c.storage.from('assignment-files').list(prefix, { limit: 1000 })
  for (const e of data ?? []) { const p = prefix ? `${prefix}/${e.name}` : e.name; if (e.id) names.push(p); else await walk(p) }
}
await walk('e2e10000-0000-0000-0000-000000000001')
if (names.length) { const r = await c.storage.from('assignment-files').remove(names); console.log('removed', (r.data ?? []).length, 'of', names.length, r.error?.message ?? '') } else console.log('nothing to remove')
