/** A file name built from a track title: letters and numbers kept, everything else collapsed to a dash. */
export function safeFileName(s: string): string {
  return s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'report'
}
