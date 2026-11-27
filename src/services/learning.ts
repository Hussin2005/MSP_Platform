import { db, dbError } from './db'

export interface CatalogTrack {
  id: string
  title: string
  description: string
}

/** Published tracks the student can apply to, plus any track they belong to. RLS returns nothing else. */
export async function getCatalog(): Promise<CatalogTrack[]> {
  const { data, error } = await db().from('tracks').select('id, title, description').order('title')
  if (error) throw dbError(error)
  return (data ?? []).map((t) => ({ id: t.id, title: t.title, description: t.description ?? '' }))
}

export async function getMyEnrolledTrackIds(): Promise<string[]> {
  const { data, error } = await db().from('track_enrollments').select('track_id, status').in('status', ['active', 'completed'])
  if (error) throw dbError(error)
  return (data ?? []).map((r) => r.track_id)
}

/** The track an instructor teaches (an instructor has exactly one). Null while no track is assigned. */
export async function getMyTeachingTrack(): Promise<{ id: string; title: string } | null> {
  const { data, error } = await db().from('track_instructors').select('track_id, tracks(title)').limit(1)
  if (error) throw dbError(error)
  const row = (data ?? [])[0]
  if (!row) return null
  const track = row.tracks as unknown as { title: string } | { title: string }[] | null
  const title = Array.isArray(track) ? track[0]?.title : track?.title
  return { id: row.track_id, title: title ?? 'Track' }
}
