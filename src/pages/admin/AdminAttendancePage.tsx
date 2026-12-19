import { BookIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Card, EmptyState, Skeleton } from '@/components/ui'
import { AttendanceManager } from '@/features/gamification/AttendanceManager'
import { useAsyncData } from '@/hooks/useAsyncData'
import { usePersistedState } from '@/hooks/usePersistedState'
import { getTrackStats } from '@/services/tracks'
import { TrackPicker } from '@/pages/gamification/TrackPicker'

/** Attendance across the platform: an admin picks a track and sees the same screen its instructor uses. */
export function AdminAttendancePage() {
  const tracks = useAsyncData(() => getTrackStats(), [])
  const [trackId, setTrackId] = usePersistedState('admin.attendance.track', '')
  if (tracks.loading && !tracks.data) return <Skeleton className="h-40 w-full" />
  if (tracks.error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{tracks.error}</p>
  const list = (tracks.data ?? []).map((t) => ({ id: t.trackId, title: t.title }))
  // A remembered track that no longer exists falls back to the first one.
  const active = list.some((t) => t.id === trackId) ? trackId : (list[0]?.id ?? '')
  return (
    <>
      <PageHeader title="Attendance" description="Every track, every session, and who recorded what." />
      {list.length === 0 ? (
        <Card><EmptyState icon={<BookIcon width={24} height={24} />} title="No tracks yet" description="Create a track first." /></Card>
      ) : (
        <>
          <TrackPicker tracks={list} value={active} onChange={setTrackId} />
          <AttendanceManager trackId={active} studentLink={(id) => `/admin/users/${id}`} />
        </>
      )}
    </>
  )
}
