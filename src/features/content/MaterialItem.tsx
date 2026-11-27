import { useState } from 'react'
import { Badge, Button, Dialog } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { getMaterialAccessUrl, type Material } from '@/services/content'
import { formatBytes, MATERIAL_TYPE_LABEL, youtubeEmbedUrl } from '@/utils/materials'
import type { ReactNode } from 'react'

/** One material with Open / Download / Watch actions. Stored files open through a short-lived signed link. */
export function MaterialItem({ material: m, actions, showDraft }: { material: Material; actions?: ReactNode; showDraft?: boolean }) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)
  const [watching, setWatching] = useState<string | null>(null)
  const embed = m.type === 'youtube' && m.url ? youtubeEmbedUrl(m.url) : null
  const isFile = !!m.storagePath

  async function open(download: boolean) {
    setBusy(true)
    try {
      const url = await getMaterialAccessUrl(m, download)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast({ title: 'Could not open the material', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid="material-item">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-fg">{m.title}</p>
          <Badge tone="brand">{MATERIAL_TYPE_LABEL[m.type]}</Badge>
          {showDraft && !m.isPublished && <Badge tone="warning">Hidden from students</Badge>}
        </div>
        {m.description && <p className="mt-0.5 text-sm text-fg-muted">{m.description}</p>}
        <p className="mt-0.5 text-xs text-fg-muted">
          {isFile ? `${m.fileName ?? 'File'}${m.sizeBytes ? ` · ${formatBytes(m.sizeBytes)}` : ''}` : 'External link, access is controlled by the link owner'}
          {m.uploaderName ? ` · added by ${m.uploaderName}` : ''}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {embed && <Button size="sm" variant="secondary" onClick={() => setWatching(embed)}>Watch</Button>}
        {isFile ? (
          <>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => void open(false)}>Open</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void open(true)}>Download</Button>
          </>
        ) : (
          <a href={m.url ?? '#'} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center rounded-md border border-border px-3 text-sm font-medium text-fg hover:bg-surface-2">
            Open link
          </a>
        )}
        {actions}
      </div>
      <Dialog open={watching !== null} onClose={() => setWatching(null)} title={m.title} size="lg" footer={<Button onClick={() => setWatching(null)}>Close</Button>}>
        {watching && (
          <div className="space-y-2">
            <div className="aspect-video w-full overflow-hidden rounded-md bg-black">
              <iframe src={watching} title={m.title} className="h-full w-full" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
            </div>
            <p className="text-xs text-fg-muted">This video is hosted on YouTube. Anyone with the link can watch it.</p>
          </div>
        )}
      </Dialog>
    </li>
  )
}
