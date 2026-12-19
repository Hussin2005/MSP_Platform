import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, CardHeader, DataTable, Pagination, Select, Skeleton, type Column } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage, usePersistedState } from '@/hooks/usePersistedState'
import { getLeaderboard, getMyRank, type LeaderboardRow } from '@/services/gamification'
import { listTrackOptions } from '@/services/tracks'

const PAGE_SIZE = 10

/**
 * Global and per-track leaderboards. Only the display name, the student's track and the total are ever
 * shown. Every role gets the same track column and the same filter: anyone can look at the board of a
 * published track, not only admins.
 */
export function LeaderboardPage() {
  const { context } = useAuth()
  const role = context?.role ?? null
  const tracks = useAsyncData(() => listTrackOptions(), [role])
  const [scope, setScope] = usePersistedState('leaderboard.scope', 'global')
  const [page, setPage] = usePersistedPage('leaderboard.page')
  // A remembered track that is gone (or not visible to this account any more) falls back to All tracks.
  const knownScope = scope === 'global' || (tracks.data ?? []).some((t) => t.id === scope) ? scope : 'global'
  const trackId = knownScope === 'global' ? null : knownScope
  const rows = useAsyncData(() => getLeaderboard(trackId, PAGE_SIZE, (page - 1) * PAGE_SIZE), [scope, page])
  const mine = useAsyncData(() => getMyRank(trackId), [scope])

  const list = rows.data ?? []
  const total = list[0]?.totalCount ?? 0
  const pageSafe = useClampPage(page, setPage, total, PAGE_SIZE, !rows.loading)

  const columns: Column<LeaderboardRow>[] = [
    { key: 'rank', header: 'Rank', cell: (r) => <Badge tone={r.rank <= 3 ? 'brand' : 'neutral'}>#{r.rank}</Badge> },
    { key: 'name', header: 'Student', cell: (r) => <span className={r.isMe ? 'font-semibold text-brand' : 'font-medium text-fg'}>{r.fullName}{r.isMe ? ' (you)' : ''}</span> },
    {
      key: 'track',
      header: 'Track',
      cell: (r) => r.trackTitles.length ? (
        <span className="flex flex-wrap gap-1">{r.trackTitles.map((t) => <Badge key={t} tone="neutral">{t}</Badge>)}</span>
      ) : <span className="text-fg-muted">No track</span>,
    },
    { key: 'points', header: 'Points', align: 'end', cell: (r) => <span className="font-semibold text-fg">{r.totalPoints}</span> },
  ]

  return (
    <>
      <PageHeader title="Leaderboard" description={knownScope === 'global' ? 'Every active student, ranked by all points earned. Each student shows the track they are in.' : 'Students enrolled in this track, ranked by the points earned in it.'} />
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
            <Select aria-label="Filter by track" className="w-64" value={knownScope} onChange={(e) => { setScope(e.target.value); setPage(1) }}
              options={[{ value: 'global', label: 'All tracks' }, ...(tracks.data ?? []).map((t) => ({ value: t.id, label: t.title }))]} />
          } />
        <CardBody>
          {rows.error && <p role="alert" className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{rows.error}</p>}
          <DataTable columns={columns} rows={list} rowKey={(r) => r.studentId} caption="Leaderboard" loading={rows.loading && !rows.data}
            emptyTitle="Nobody is ranked yet" emptyDescription="Points from assignments, attendance and awards show up here." />
          {total > PAGE_SIZE && <Pagination page={pageSafe} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />}
        </CardBody>
      </Card>
    </>
  )
}
