import { db, dbError } from './db'

/** A published track as the public sign-up page sees it (id, title, category, description only). */
export interface SignupTrack {
  id: string
  title: string
  category: string | null
  description: string | null
}

/**
 * Published tracks for the sign-up page. This runs before anyone is signed in, so it goes
 * through the public RPC rather than the tracks table, which needs a session.
 */
export async function getSignupTracks(): Promise<SignupTrack[]> {
  const { data, error } = await db().rpc('signup_tracks')
  if (error) throw dbError(error)
  return (data ?? []).map((r: { id: string; title: string; category: string | null; description: string | null }) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    description: r.description,
  }))
}
