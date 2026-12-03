import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, isSupabaseConfigured } from '@/lib/env'

let client: SupabaseClient | null = null

/**
 * Lazily creates the Supabase client with the project's PUBLIC key only. The user's session JWT is
 * attached automatically; authorization is enforced by Postgres RLS and secure functions, never here.
 * Returns null when env vars are missing so the UI can show a clear setup message.
 */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', experimental: { passkey: true } },
    })
  }
  return client
}
