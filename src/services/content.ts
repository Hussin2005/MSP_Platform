import { db, dbError } from './db'
import { storagePathFor, validateFile, validateLink, type MaterialType } from '@/utils/materials'

const BUCKET = 'track-materials'

export interface Session {
  id: string
  trackId: string
  title: string
  description: string
  sessionNumber: number
  startsAt: string
  endsAt: string | null
  status: 'active' | 'archived'
  createdAt: string
  updatedAt: string
}

export interface Material {
  id: string
  trackId: string
  sessionId: string | null
  title: string
  description: string
  type: MaterialType
  url: string | null
  storagePath: string | null
  fileName: string | null
  sizeBytes: number | null
  isPublished: boolean
  createdAt: string
  uploaderName: string | null
}

type Row = Record<string, unknown>

const mapSession = (r: Row): Session => ({
  id: r.id as string, trackId: r.track_id as string, title: r.title as string, description: (r.description as string) ?? '',
  sessionNumber: r.session_number as number, startsAt: r.starts_at as string, endsAt: (r.ends_at as string | null) ?? null,
  status: r.status as 'active' | 'archived', createdAt: r.created_at as string, updatedAt: r.updated_at as string,
})

const mapMaterial = (r: Row): Material => {
  const p = r.uploader as { username: string | null; full_name: string | null } | { username: string | null; full_name: string | null }[] | null
  const uploader = Array.isArray(p) ? p[0] : p
  return {
    id: r.id as string, trackId: r.track_id as string, sessionId: (r.session_id as string | null) ?? null,
    title: r.title as string, description: (r.description as string) ?? '', type: r.material_type as MaterialType,
    url: (r.url as string | null) ?? null, storagePath: (r.storage_path as string | null) ?? null,
    fileName: (r.file_name as string | null) ?? null, sizeBytes: (r.size_bytes as number | null) ?? null,
    isPublished: r.is_published as boolean, createdAt: r.created_at as string, uploaderName: uploader?.username || uploader?.full_name || null,
  }
}

// ---- sessions ----------------------------------------------------------------------------------------------
export async function listSessions(trackId: string): Promise<Session[]> {
  const { data, error } = await db().from('track_sessions').select('*').eq('track_id', trackId).order('session_number')
  if (error) throw dbError(error)
  return (data ?? []).map(mapSession)
}

export interface SessionInput { title: string; description: string; startsAt: string; endsAt: string | null }

export async function createSession(trackId: string, input: SessionInput): Promise<void> {
  const { error } = await db().from('track_sessions').insert({
    track_id: trackId, title: input.title.trim(), description: input.description.trim() || null,
    starts_at: input.startsAt, ends_at: input.endsAt,
  })
  if (error) throw dbError(error)
}

export async function updateSession(id: string, input: SessionInput): Promise<void> {
  const { error } = await db().from('track_sessions').update({
    title: input.title.trim(), description: input.description.trim() || null, starts_at: input.startsAt, ends_at: input.endsAt,
  }).eq('id', id)
  if (error) throw dbError(error)
}

export async function setSessionStatus(id: string, status: 'active' | 'archived'): Promise<void> {
  const { error } = await db().from('track_sessions').update({ status }).eq('id', id)
  if (error) throw dbError(error)
}

export async function reorderSessions(trackId: string, orderedIds: string[]): Promise<void> {
  const { error } = await db().rpc('reorder_sessions', { _track: trackId, _ordered: orderedIds })
  if (error) throw dbError(error)
}

/** Deletes a session. `materials`: refuse (default), delete them, or keep them on the track. Removes deleted files from Storage. */
export async function deleteSession(id: string, materials: 'refuse' | 'delete' | 'keep' = 'refuse'): Promise<{ filesNotRemoved: number }> {
  const { data, error } = await db().rpc('delete_session', { _session: id, _materials: materials })
  if (error) throw dbError(error)
  const paths = (data as string[] | null) ?? []
  if (paths.length === 0) return { filesNotRemoved: 0 }
  const res = await db().storage.from(BUCKET).remove(paths)
  return { filesNotRemoved: res.error ? paths.length : 0 }
}

// ---- materials ---------------------------------------------------------------------------------------------
const MATERIAL_SELECT = '*, uploader:profiles!learning_materials_created_by_fkey(username, full_name)'

export async function listMaterials(trackId: string): Promise<Material[]> {
  const { data, error } = await db().from('learning_materials').select(MATERIAL_SELECT).eq('track_id', trackId).order('position').order('created_at')
  if (error) throw dbError(error)
  return (data ?? []).map(mapMaterial)
}

export interface MaterialMeta { title: string; description: string; sessionId: string | null; isPublished: boolean }

export async function addLinkMaterial(trackId: string, meta: MaterialMeta, type: 'youtube' | 'onedrive' | 'external_link', url: string): Promise<void> {
  const bad = validateLink(type, url)
  if (bad) throw new Error(bad)
  const { error } = await db().from('learning_materials').insert({
    track_id: trackId, session_id: meta.sessionId, title: meta.title.trim(), description: meta.description.trim() || null,
    material_type: type, url: url.trim(), is_published: meta.isPublished,
  })
  if (error) throw dbError(error)
}

/** Uploads to the private bucket, then records the material. If recording fails the uploaded file is removed again. */
export async function addFileMaterial(trackId: string, meta: MaterialMeta, file: File): Promise<void> {
  const check = validateFile(file)
  if (!check.ok) throw new Error(check.error)
  const path = storagePathFor(trackId, meta.sessionId, file.name, crypto.randomUUID())
  const up = await db().storage.from(BUCKET).upload(path, file, { contentType: check.mime, upsert: false })
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`)
  const { error } = await db().from('learning_materials').insert({
    track_id: trackId, session_id: meta.sessionId, title: meta.title.trim(), description: meta.description.trim() || null,
    material_type: check.materialType, storage_path: path, file_name: file.name.slice(0, 255), mime_type: check.mime,
    size_bytes: file.size, is_published: meta.isPublished,
  })
  if (error) {
    await db().storage.from(BUCKET).remove([path])
    throw dbError(error)
  }
}

export async function updateMaterial(id: string, meta: MaterialMeta, link?: { type: 'youtube' | 'onedrive' | 'external_link'; url: string }): Promise<void> {
  const patch: Row = { title: meta.title.trim(), description: meta.description.trim() || null, session_id: meta.sessionId, is_published: meta.isPublished }
  if (link) {
    const bad = validateLink(link.type, link.url)
    if (bad) throw new Error(bad)
    patch.material_type = link.type
    patch.url = link.url.trim()
  }
  const { error } = await db().from('learning_materials').update(patch).eq('id', id)
  if (error) throw dbError(error)
}

/** Deletes the record first, then the file. A file that cannot be removed stays private and is reported, never lost silently. */
export async function deleteMaterial(m: Material): Promise<{ fileRemoved: boolean }> {
  const { error } = await db().from('learning_materials').delete().eq('id', m.id)
  if (error) throw dbError(error)
  if (!m.storagePath) return { fileRemoved: true }
  const res = await db().storage.from(BUCKET).remove([m.storagePath])
  return { fileRemoved: !res.error }
}

/** The link to open: an external URL, or a 60-second signed URL for a stored file (never a public URL). */
export async function getMaterialAccessUrl(m: Material, download = false): Promise<string> {
  if (m.url) return m.url
  if (!m.storagePath) throw new Error('This material has no file.')
  const { data, error } = await db().storage.from(BUCKET).createSignedUrl(m.storagePath, 60, download ? { download: m.fileName ?? true } : undefined)
  if (error || !data) throw new Error('The file is not available. It may have been removed.')
  return data.signedUrl
}

// ---- student learning dashboard -------------------------------------------------------------------------------
export interface LearningSummary {
  sessionsTotal: number
  sessionsCompleted: number
  progressPct: number
  attendance: { present: number; late: number; absent: number; excused: number; marked: number } | null
  assignments: { total: number; submitted: number } | null
  instructors: { id: string; name: string | null }[]
}

export async function getLearningSummary(trackId: string): Promise<LearningSummary> {
  const { data, error } = await db().rpc('track_learning_summary', { _track: trackId })
  if (error) throw dbError(error)
  const d = data as Row
  return {
    sessionsTotal: d.sessions_total as number, sessionsCompleted: d.sessions_completed as number, progressPct: d.progress_pct as number,
    attendance: (d.attendance as LearningSummary['attendance']) ?? null, assignments: (d.assignments as LearningSummary['assignments']) ?? null,
    instructors: (d.instructors as LearningSummary['instructors']) ?? [],
  }
}

export interface MyTrack { id: string; title: string; description: string; imagePath: string | null }

export async function listMyActiveTracks(): Promise<MyTrack[]> {
  const { data, error } = await db().from('track_enrollments').select('track_id, tracks(id, title, description, image_path)').eq('status', 'active')
  if (error) throw dbError(error)
  return (data ?? []).flatMap((r) => {
    const t = r.tracks as unknown as Row | Row[] | null
    const row = Array.isArray(t) ? t[0] : t
    return row ? [{ id: row.id as string, title: row.title as string, description: (row.description as string) ?? '', imagePath: (row.image_path as string | null) ?? null }] : []
  })
}

export async function getTrackBasics(trackId: string): Promise<MyTrack | null> {
  const { data, error } = await db().from('tracks').select('id, title, description, image_path').eq('id', trackId).maybeSingle()
  if (error) throw dbError(error)
  return data ? { id: data.id, title: data.title, description: data.description ?? '', imagePath: data.image_path ?? null } : null
}

export interface AssignmentRow { id: string; title: string; dueAt: string | null; submitted: boolean }
export interface AnnouncementRow { id: string; title: string; body: string; publishedAt: string }

export async function listTrackAssignments(trackId: string): Promise<AssignmentRow[]> {
  const [a, s] = await Promise.all([
    db().from('assignments').select('id, title, due_at').eq('track_id', trackId).eq('is_published', true).order('due_at', { nullsFirst: false }),
    db().from('submissions').select('assignment_id'),
  ])
  if (a.error) throw dbError(a.error)
  const done = new Set((s.data ?? []).map((x) => x.assignment_id as string))
  return (a.data ?? []).map((x) => ({ id: x.id, title: x.title, dueAt: x.due_at ?? null, submitted: done.has(x.id) }))
}

export async function listTrackAnnouncements(trackId: string): Promise<AnnouncementRow[]> {
  const { data, error } = await db().from('announcements').select('id, title, body, published_at').eq('track_id', trackId).order('published_at', { ascending: false }).limit(10)
  if (error) throw dbError(error)
  return (data ?? []).map((x) => ({ id: x.id, title: x.title, body: x.body ?? '', publishedAt: x.published_at }))
}

/** The signed-in student's own attendance status per session id. */
export async function getMyAttendance(trackId: string): Promise<Record<string, string>> {
  const { data, error } = await db().from('attendance_records').select('session_id, status').eq('track_id', trackId)
  if (error) throw dbError(error)
  return Object.fromEntries((data ?? []).map((r) => [r.session_id as string, r.status as string]))
}
