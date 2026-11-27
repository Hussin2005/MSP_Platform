import { useState } from 'react'
import { TrophyIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, CardHeader, DataTable, EmptyState, Pagination, Select, Skeleton, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getLeaderboard, getMyRank, type LeaderboardRow } from '@/services/gamification'
import { listMyActiveTracks } from '@/services/content'
import { getMyTeachingTrack } from '@/services/learning'
import { getTrackStats } from '@/services/tracks'

const PAGE_SIZE = 10

/** Global and per-track leaderboards. Only the display name and the total are ever shown. */
export function LeaderboardPage() {
  const { context } = useAuth()
  const role = context?.role ?? null
  const tracks = useAsyncData(async () => {
    if (role === 'admin') return (await getTrackStats()).map((t) => ({ id: t.trackId, title: t.title }))
    if (role === 'instructor') {
      const own = await getMyTeachingTrack()
      return own ? [{ id: own.id, title: own.title }] : []
    }
    return (await listMyActiveTracks()).map((t) => ({ id: t.id, title: t.title }))
  }, [role])
  const [scope, setScope] = useState('global')
  const [page, setPage] = useState(1)
  const trackId = scope === 'global' ? null : scope
  const rows = useAsyncData(() => getLeaderboard(trackId, PAGE_SIZE, (page - 1) * PAGE_SIZE), [scope, page])
  const mine = useAsyncData(() => getMyRank(trackId), [scope])

  const list = rows.data ?? []
  const total = list[0]?.totalCount ?? 0

  const columns: Column<LeaderboardRow>[] = [
    { key: 'rank', header: 'Rank', cell: (r) => <Badge tone={r.rank <= 3 ? 'brand' : 'neutral'}>#{r.rank}</Badge> },
    { key: 'name', header: 'Student', cell: (r) => <span className={r.isMe ? 'font-semibold text-brand' : 'font-medium text-fg'}>{r.fullName}{r.isMe ? ' (you)' : ''}</span> },
    { key: 'points', header: 'Points', align: 'end', cell: (r) => <span className="font-semibold text-fg">{r.totalPoints}</span> },
  ]

  return (
    <>
      <PageHeader title="Leaderboard" description={scope === 'global' ? 'Every active student, ranked by all points earned.' : 'Students enrolled in this track, ranked by the points earned in it.'} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader title="Your rank" />
          <CardBody>
            {mine.loading && !mine.data ? <Skeleton className="h-8 w-16" /> : mine.data ? (
              <p className="text-3xl font-semibold text-fg" data-testid="my-rank">#{mine.data.rank}</p>
            ) : <p className="text-sm text-fg-muted">Not ranked here.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Your points" />
          <CardBody><p className="text-3xl font-semibold text-fg">{mine.data?.totalPoints ?? 0}</p></CardBody>
        </Card>
        <Card>
          <CardHeader title="Students ranked" />
          <CardBody><p className="text-3xl font-semibold text-fg">{mine.data?.totalStudents ?? total}</p></CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Ranking" description={trackId ? 'Track points only, so a student in several tracks is ranked once per track.' : 'All points, counted once per transaction.'}
          action={
            <Select aria-label="Leaderboard scope" className="w-64" value={scope} onChange={(e) => { setScope(e.target.value); setPage(1) }}
              options={[{ value: 'global', label: 'Global' }, ...(tracks.data ?? []).map((t) => ({ value: t.id, label: t.title }))]} />
          } />
        <CardBody>
          {rows.error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{rows.error}</p>}
          <DataTable columns={columns} rows={list} rowKey={(r) => r.studentId} caption="Leaderboard" loading={rows.loading && !rows.data}
            emptyTitle="Nobody is ranked yet" emptyDescription="Points from assignments, attendance and awards show up here." />
          {total > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />}
        </CardBody>
      </Card>
      {role === 'student' && (tracks.data ?? []).length === 0 && (
        <Card className="mt-4"><EmptyState icon={<TrophyIcon width={24} height={24} />} title="No track yet" description="Join a track to appear in its leaderboard." /></Card>
      )}
    </>
  )
}
