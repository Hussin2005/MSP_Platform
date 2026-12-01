import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabase } from './supabase'

/** The shared client, or a clear error when the backend is not configured. */
export function db(): SupabaseClient {
  const c = getSupabase()
  if (!c) throw new Error('The app is not connected to the backend yet.')
  return c
}

/** Postgres/PostgREST errors become short, user-safe messages. */
export function dbError(error: { message?: string; code?: string } | null): Error {
  const code = error?.code
  if (code === '42501') return new Error('You do not have permission to do that.')
  if (code === '23505' && /username/i.test(error?.message ?? '')) return new Error('That username is already taken. Choose another one.')
  if (code === '23505') return new Error('That already exists.')
  if (code === '23514') return new Error(error?.message?.replace(/^.*?:\s*/, '') || 'That value is not allowed.')
  if (code === 'PGRST301' || code === 'PGRST303') return new Error('Your session has expired. Please sign in again.')
  return new Error(error?.message || 'Something went wrong. Please try again.')
}
