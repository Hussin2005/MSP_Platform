import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Skeleton } from '@/components/ui'
import { TrackContentManager } from '@/features/content/TrackContentManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackBasics } from '@/services/content'

export function AdminTrackContentPage() {
  const { trackId = '' } = useParams()
  const { data, loading, error } = useAsyncData(() => getTrackBasics(trackId), [trackId])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error || !data) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Track not found'}</p>
  return (
    <>
      <PageHeader title={`${data.title}: content`} description="Sessions and learning materials. Admins can manage any track." actions={<Link to="/admin/tracks"><Button variant="secondary">Back to tracks</Button></Link>} />
      <TrackContentManager trackId={data.id} trackTitle={data.title} />
    </>
  )
}
