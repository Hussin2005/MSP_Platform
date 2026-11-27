import { describe, expect, it } from 'vitest'
import { MAX_FILE_BYTES, safeFileName, storagePathFor, validateFile, validateLink, youtubeEmbedUrl } from '@/utils/materials'

describe('validateFile', () => {
  it('accepts documents and maps them to a material type', () => {
    expect(validateFile({ name: 'Slides.PPTX', size: 1000 })).toMatchObject({ ok: true, materialType: 'powerpoint' })
    expect(validateFile({ name: 'a.pdf', size: 1 })).toMatchObject({ ok: true, materialType: 'pdf', mime: 'application/pdf' })
    expect(validateFile({ name: 'a.docx', size: 1 })).toMatchObject({ ok: true, materialType: 'word' })
    expect(validateFile({ name: 'rec.mp4', size: 1 })).toMatchObject({ ok: true, materialType: 'video' })
  })
  it('rejects executables, scripts and html', () => {
    for (const n of ['a.exe', 'a.js', 'a.html', 'a.svg', 'a.sh', 'noextension', 'a.pdf.exe']) expect(validateFile({ name: n, size: 10 }).ok).toBe(false)
  })
  it('rejects empty and oversized files', () => {
    expect(validateFile({ name: 'a.pdf', size: 0 }).ok).toBe(false)
    expect(validateFile({ name: 'a.pdf', size: MAX_FILE_BYTES + 1 }).ok).toBe(false)
    expect(validateFile({ name: 'a.pdf', size: MAX_FILE_BYTES }).ok).toBe(true)
  })
})

describe('storage paths', () => {
  it('never contains slashes or traversal from the file name', () => {
    expect(safeFileName('../../etc/passwd.pdf')).not.toContain('/')
    expect(safeFileName('../../etc/passwd.pdf').startsWith('.')).toBe(false)
    const p = storagePathFor('t1', null, 'My file (1).pdf', 'u1')
    expect(p.split('/')).toHaveLength(3)
    expect(p.startsWith('t1/general/u1-')).toBe(true)
    expect(storagePathFor('t1', 's1', 'a.pdf', 'u').startsWith('t1/s1/')).toBe(true)
  })
  it('handles Arabic and empty names', () => {
    expect(storagePathFor('t', 's', 'ملف.pdf', 'u').split('/')).toHaveLength(3)
    expect(safeFileName('###')).toBeTruthy()
  })
})

describe('validateLink', () => {
  it('requires https', () => {
    expect(validateLink('external_link', 'http://x.org')).not.toBeNull()
    expect(validateLink('external_link', 'javascript:alert(1)')).not.toBeNull()
    expect(validateLink('external_link', 'https://x.org/a')).toBeNull()
  })
  it('checks YouTube and OneDrive hosts', () => {
    expect(validateLink('youtube', 'https://youtu.be/abc')).toBeNull()
    expect(validateLink('youtube', 'https://youtube.com.evil.example/x')).not.toBeNull()
    expect(validateLink('onedrive', 'https://contoso-my.sharepoint.com/x')).toBeNull()
    expect(validateLink('onedrive', 'https://1drv.ms/x')).toBeNull()
    expect(validateLink('onedrive', 'https://example.org/x')).not.toBeNull()
  })
})

describe('youtubeEmbedUrl', () => {
  it('builds privacy-friendly embeds', () => {
    expect(youtubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(youtubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(youtubeEmbedUrl('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(youtubeEmbedUrl('https://www.youtube.com/watch?v=<script>')).toBeNull()
  })
})
