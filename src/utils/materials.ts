/** Rules for learning-material files and links. The database and the private Storage bucket enforce the same limits;
 *  this only gives the user a clear message before anything is uploaded. */
export type MaterialType = 'pdf' | 'powerpoint' | 'word' | 'video' | 'youtube' | 'onedrive' | 'external_link' | 'attachment'

export const MAX_FILE_BYTES = 50 * 1024 * 1024

const FILE_TYPES: Record<string, { mime: string; type: MaterialType }> = {
  pdf: { mime: 'application/pdf', type: 'pdf' },
  ppt: { mime: 'application/vnd.ms-powerpoint', type: 'powerpoint' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', type: 'powerpoint' },
  doc: { mime: 'application/msword', type: 'word' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', type: 'word' },
  xls: { mime: 'application/vnd.ms-excel', type: 'attachment' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', type: 'attachment' },
  csv: { mime: 'text/csv', type: 'attachment' },
  txt: { mime: 'text/plain', type: 'attachment' },
  zip: { mime: 'application/zip', type: 'attachment' },
  png: { mime: 'image/png', type: 'attachment' },
  jpg: { mime: 'image/jpeg', type: 'attachment' },
  jpeg: { mime: 'image/jpeg', type: 'attachment' },
  mp4: { mime: 'video/mp4', type: 'video' },
  webm: { mime: 'video/webm', type: 'video' },
}

export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES).map((e) => `.${e}`).join(',')

export const MATERIAL_TYPE_LABEL: Record<MaterialType, string> = {
  pdf: 'PDF', powerpoint: 'PowerPoint', word: 'Word document', video: 'Video file', youtube: 'YouTube video',
  onedrive: 'OneDrive link', external_link: 'External link', attachment: 'File',
}

export type FileCheck = { ok: true; mime: string; materialType: MaterialType } | { ok: false; error: string }

export function validateFile(file: { name: string; size: number }): FileCheck {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  const rule = FILE_TYPES[ext]
  if (!rule) return { ok: false, error: 'This file type is not allowed. Use PDF, PowerPoint, Word, Excel, CSV, text, ZIP, image, MP4 or WebM, or share a link instead.' }
  if (file.size <= 0) return { ok: false, error: 'The file is empty.' }
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: 'The file is larger than 50 MB. For large recordings, share a YouTube or OneDrive link instead.' }
  return { ok: true, mime: rule.mime, materialType: rule.type }
}

/** A file name that is safe inside a storage path (no slashes, no spaces, bounded length). */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').replace(/_+/g, '_')
  const trimmed = cleaned.length > 100 ? cleaned.slice(-100) : cleaned
  return trimmed || 'file'
}

export function storagePathFor(trackId: string, sessionId: string | null, fileName: string, uid: string): string {
  return `${trackId}/${sessionId ?? 'general'}/${uid}-${safeFileName(fileName)}`
}

const YT_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com']

function hostOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' ? u.hostname.toLowerCase() : null
  } catch {
    return null
  }
}

/** An error message, or null when the link is acceptable for this material type. */
export function validateLink(type: MaterialType, url: string): string | null {
  const host = hostOf(url.trim())
  if (!host) return 'Enter a full link that starts with https://'
  if (type === 'youtube' && !YT_HOSTS.includes(host)) return 'A YouTube material needs a youtube.com or youtu.be link.'
  if (type === 'onedrive' && !(host === 'onedrive.live.com' || host === '1drv.ms' || host === 'sharepoint.com' || host.endsWith('.sharepoint.com') || host.endsWith('.onedrive.com')))
    return 'A OneDrive material needs a OneDrive or SharePoint link.'
  return null
}

/** The privacy-friendly embed URL for a YouTube link, or null when the id cannot be found. */
export function youtubeEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url)
    if (!YT_HOSTS.includes(u.hostname.toLowerCase())) return null
    let id: string | null = null
    if (u.hostname === 'youtu.be') id = u.pathname.slice(1).split('/')[0]
    else if (u.pathname === '/watch') id = u.searchParams.get('v')
    else if (u.pathname.startsWith('/embed/') || u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/live/')) id = u.pathname.split('/')[2]
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null
  } catch {
    return null
  }
}

export function formatBytes(n: number | null): string {
  if (n === null) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
