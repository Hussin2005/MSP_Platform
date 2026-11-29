import { db, dbError } from './db'

export interface CatalogInstructor {
  id: string
  name: string | null
}

export interface CatalogTrack {
  id: string
  title: string
  description: string
  requirements: string
  imagePath: string | null
  category: string | null
  instructors: CatalogInstructor[]
}

/** Published tracks the student can apply to, with requirements and instructor names (catalog_tracks RPC). */
export async function getCatalog(): Promise<CatalogTrack[]> {
  const { data, error } = await db().rpc('catalog_tracks')
  if (error) throw dbError(error)
  return ((data ?? []) as Record<string, unknown>[]).map((t) => ({
    id: t.id as string,
    title: t.title as string,
    description: (t.description as string) ?? '',
    requirements: (t.requirements as string) ?? '',
    imagePath: (t.image_path as string | null) ?? null,
    category: (t.category as string | null) ?? null,
    instructors: ((t.instructors as CatalogInstructor[]) ?? []).map((i) => ({ id: i.id, name: i.name })),
  }))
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
