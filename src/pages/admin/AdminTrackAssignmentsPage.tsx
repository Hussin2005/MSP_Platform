import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Button, Skeleton } from '@/components/ui'
import { AssignmentsManager } from '@/features/assignments/AssignmentsManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getTrackBasics } from '@/services/content'

export function AdminTrackAssignmentsPage() {
  const { trackId = '' } = useParams()
  const { data, loading, error } = useAsyncData(() => getTrackBasics(trackId), [trackId])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error || !data) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Track not found'}</p>
  return (
    <>
      <PageHeader title={`${data.title}: assignments`} description="Admins can manage and evaluate assignments of any track." actions={<Link to="/admin/tracks"><Button variant="secondary">Back to tracks</Button></Link>} />
      <AssignmentsManager trackId={data.id} basePath="/admin/assignments" />
    </>
  )
}
