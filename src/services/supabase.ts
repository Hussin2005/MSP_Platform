import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, isSupabaseConfigured } from '@/lib/env'

let client: SupabaseClient | null = null

/**
 * Lazily creates the Supabase client with the public anon key only.
 * Returns null when env vars are missing so the UI can show a clear setup message
 * instead of failing at import time. Authorization is enforced by Postgres RLS.
 * Used from Phase 4 (auth and data features).
 */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
  }
  return client
}
