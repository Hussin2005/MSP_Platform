import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { AttendanceManager } from '@/features/gamification/AttendanceManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getMyTeachingTrack } from '@/services/learning'

/** Attendance of the instructor's own track. */
export function InstructorAttendancePage() {
  const { data, loading, error } = useAsyncData(getMyTeachingTrack, [])
  if (loading && !data) return <Skeleton className="h-40 w-full" />
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!data) {
    return (
      <>
        <PageHeader title="Attendance" />
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No track assigned yet" description="An administrator will assign you to a track." /></Card>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Attendance" description={`Mark the roster of ${data.title} and follow the attendance of your students.`} />
      <AttendanceManager trackId={data.id} studentLink={(id) => `/instructor/students/${id}`} requireSessionPick />
    </>
  )
}
