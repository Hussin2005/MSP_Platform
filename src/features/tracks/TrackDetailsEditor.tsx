import { useState } from 'react'
import { Button, Card, CardBody, CardHeader, FormField, Skeleton, Textarea } from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackDetails, trackImageUrl, updateTrackDetails, uploadTrackImage, type TrackDetails } from '@/services/tracks'

const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** Description, requirements and image of the instructor's own track. Title, category and status stay with admins. */
export function TrackDetailsEditor({ trackId }: { trackId: string }) {
  const details = useAsyncData(() => getTrackDetails(trackId), [trackId])
  if (details.loading && !details.data) return <Skeleton className="h-56 w-full" />
  if (details.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{details.error}</p>
  if (!details.data) return null
  return <TrackDetailsForm trackId={trackId} initial={details.data} />
}

function TrackDetailsForm({ trackId, initial }: { trackId: string; initial: TrackDetails }) {
  const { toast } = useToast()
  const [description, setDescription] = useState(initial.description)
  const [requirements, setRequirements] = useState(initial.requirements)
  const [imagePath, setImagePath] = useState<string | null>(initial.imagePath)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const preview = imageFile ? URL.createObjectURL(imageFile) : trackImageUrl(imagePath)

  async function save() {
    if (description.length > 4000) return setError('Keep the description under 4000 characters.')
    if (requirements.length > 2000) return setError('Keep the requirements under 2000 characters.')
    setError(null)
    setBusy(true)
    try {
      const path = imageFile ? await uploadTrackImage(trackId, imageFile) : imagePath
      await updateTrackDetails(trackId, { description, requirements, imagePath: path })
      setImagePath(path)
      setImageFile(null)
      toast({ title: 'Track details saved', tone: 'success' })
    } catch (e) {
      toast({ title: 'Could not save the track details', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Track details"
        description="What students read in the catalog: the description, what they need to join, and the image. Title, category and status are set by an administrator."
      />
      <CardBody>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <FormField label="Description" hint={`${description.length}/4000`}>
              <Textarea rows={4} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
            </FormField>
            <FormField label="Requirements" hint={`${requirements.length}/2000. What a student needs to join the track.`}>
              <Textarea rows={4} maxLength={2000} value={requirements} onChange={(e) => setRequirements(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Image" hint="PNG, JPEG or WebP, up to 5 MB. Shown in the student catalog.">
            <div className="space-y-3">
              {preview ? (
                <img src={preview} alt="Track image" className="h-32 w-full max-w-xs rounded-md border border-border object-cover" />
              ) : (
                <p className="text-sm text-fg-muted">No image yet.</p>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Track image file"
                className="text-sm text-fg-muted file:mr-3 file:rounded-md file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-fg"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null
                  if (file && file.size > MAX_IMAGE_BYTES) {
                    setError('The image must be 5 MB or smaller.')
                    e.target.value = ''
                    return
                  }
                  setError(null)
                  setImageFile(file)
                }}
              />
              {imagePath && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setImagePath(null); setImageFile(null) }}>
                  Remove image
                </Button>
              )}
            </div>
          </FormField>
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
        <Button className="mt-5" loading={busy} onClick={() => void save()}>Save details</Button>
      </CardBody>
    </Card>
  )
}
