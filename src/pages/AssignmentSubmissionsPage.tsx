import { useParams } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Skeleton } from '@/components/ui'
import { BackLink, SubmissionsReview } from '@/features/assignments/SubmissionsReview'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getAssignment } from '@/services/assignments'

/** Submissions of one assignment, for the track's instructor or an admin (the database decides who may see them). */
export function AssignmentSubmissionsPage({ backTo, studentLink }: { backTo: (trackId: string) => string; studentLink?: (studentId: string) => string }) {
  const { assignmentId = '' } = useParams()
  const { data, loading, error } = useAsyncData(() => getAssignment(assignmentId), [assignmentId])
  if (loading) return <Skeleton className="h-40 w-full" />
  if (error || !data) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error ?? 'Assignment not found'}</p>
  return (
    <>
      <PageHeader title="Submissions" description="Review, grade and give feedback." actions={<BackLink to={backTo(data.trackId)}>Back to assignments</BackLink>} />
      <SubmissionsReview assignment={data} studentLink={studentLink} />
    </>
  )
}
