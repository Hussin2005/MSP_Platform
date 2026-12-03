import { getSupabase } from '@/services/supabase'

export interface PasskeyInfo {
  id: string
  name: string
  createdAt: string
}

function client() {
  const c = getSupabase()
  if (!c) throw new Error('The app is not connected to the backend yet.')
  return c
}

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && 'PublicKeyCredential' in window
}

export async function listPasskeys(): Promise<PasskeyInfo[]> {
  const { data, error } = await client().auth.passkey.list()
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as { id: string; friendly_name?: string | null; created_at: string }[]
  return rows.map((p) => ({ id: p.id, name: p.friendly_name || 'Passkey', createdAt: p.created_at }))
}

/** Runs the browser prompt (fingerprint, face or PIN) and stores the new passkey for the signed-in user. */
export async function addPasskey(): Promise<void> {
  const { error } = await client().auth.registerPasskey()
  if (error) throw Object.assign(new Error(error.message), { name: error.name, code: (error as { code?: string }).code })
}

export async function removePasskey(id: string): Promise<void> {
  const { error } = await client().auth.passkey.delete({ passkeyId: id })
  if (error) throw new Error(error.message)
}
