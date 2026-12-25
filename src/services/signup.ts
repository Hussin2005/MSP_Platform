import { db, dbError } from './db'
import { phoneDigits } from '@/utils/phone'

/** A published or closed track as the public sign-up page sees it (id, title, category, description, status). */
export interface SignupTrack {
  id: string
  title: string
  category: string | null
  description: string | null
  /** A closed track is listed but cannot be picked: it takes no new applications. */
  status: 'published' | 'closed'
}

/**
 * Published and closed tracks for the sign-up page. This runs before anyone is signed in, so it goes
 * through the public RPC rather than the tracks table, which needs a session.
 */
export async function getSignupTracks(): Promise<SignupTrack[]> {
  const { data, error } = await db().rpc('signup_tracks')
  if (error) throw dbError(error)
  return (data ?? []).map((r: { id: string; title: string; category: string | null; description: string | null; status: 'published' | 'closed' }) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    description: r.description,
    status: r.status ?? 'published',
  }))
}

/** An imported Google Form application as the sign-up page sees it: which track, and when. */
export interface LegacySignupApplication {
  trackId: string
  trackTitle: string
  submittedAt: string
  /** What the person wrote on the Google Form, so the sign-up page can show it filled in. */
  statement: string
  experience: string
  hasPriorActivity: boolean | null
  priorActivityDetails: string
  comments: string
}

/**
 * Looks a phone number up in the imported Google Form applications. Public: the answer is the
 * track and the form date only, never a name, an email or the answers. A number too short to be a
 * phone returns nothing without calling the backend, so typing does not fire a request per digit.
 */
export async function lookupLegacyApplication(phone: string): Promise<LegacySignupApplication[]> {
  if (phoneDigits(phone).length < 10) return []
  const { data, error } = await db().rpc('legacy_signup_lookup', { _phone: phone })
  if (error) throw dbError(error)
  return (data ?? []).map(
    (r: {
      track_id: string
      track_title: string
      submitted_at: string
      statement: string | null
      experience: string | null
      has_prior_activity: boolean | null
      prior_activity_details: string | null
      comments: string | null
    }) => ({
      trackId: r.track_id,
      trackTitle: r.track_title,
      submittedAt: r.submitted_at,
      statement: r.statement ?? '',
      experience: r.experience ?? '',
      hasPriorActivity: r.has_prior_activity ?? null,
      priorActivityDetails: r.prior_activity_details ?? '',
      comments: r.comments ?? '',
    }),
  )
}
