import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { AssignmentsManager } from '@/features/assignments/AssignmentsManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyTeachingTrack } from '@/services/learning'

/** Assignments of the instructor's own track. */
export function InstructorAssignmentsPage() {
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!data) return (<><PageHeader title="Assignments" /><Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." /></Card></>)
  return (
    <>
      <PageHeader title="Assignments" description={`Assignments, submissions and evaluation for ${data.title}.`} />
      <AssignmentsManager trackId={data.id} basePath="/instructor/assignments" />
    </>
  )
}
