import { Link } from 'react-router-dom'
import { TrophyIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, DataTable, EmptyState, Skeleton, type Column } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { getGamification, type GamificationBadge, type GamificationSummary } from '@/services/gamification'
import { formatDate, formatDateTime } from '@/utils/format'

const rateTone = (rate: number | null) => (rate === null ? 'neutral' : rate >= 75 ? 'success' : rate >= 50 ? 'warning' : 'danger')

/** The student gamification dashboard: points, ranks, badges, attendance and recent transactions. */
export function AchievementsPage() {
  const { data, loading, error } = useAsyncData(() => getGamification(), [])

  if (loading && !data) return <div className="space-y-4"><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>
  if (error) return <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>
  if (!data) return null
  const g: GamificationSummary = data

  const badgeColumns: Column<GamificationBadge>[] = [
    { key: 'badge', header: 'Badge', sortValue: (b) => b.name,
      cell: (b) => <span>{b.icon ? `${b.icon} ` : ''}{b.name}</span> },
    { key: 'scope', header: 'Scope', sortValue: (b) => b.trackTitle ?? 'Platform-wide', cell: (b) => <span className="text-fg-muted">{b.trackTitle ?? 'Platform-wide'}</span> },
    { key: 'when', header: 'Earned', sortValue: (b) => b.awardedAt, sortFirst: 'desc', cell: (b) => <span className="text-fg-muted">{formatDate(b.awardedAt)}</span> },
    { key: 'note', header: 'Note', sortValue: (b) => b.note ?? b.criteria, cell: (b) => <span className="text-fg-muted">{b.note ?? b.criteria ?? '—'}</span> },
  ]

  return (
    <>
      <PageHeader title="Achievements" description="Your points, ranks, badges and attendance."
        actions={<Link to="/student/attendance"><Button variant="secondary">Attendance history</Button></Link>} />

      <div className="mb-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardHeader title="Total points" /><CardBody><p className="text-3xl font-semibold text-fg" data-testid="total-points">{g.totalPoints}</p></CardBody></Card>
        <Card><CardHeader title="Global rank" description={`of ${g.global.totalStudents} students`} /><CardBody><p className="text-3xl font-semibold text-fg" data-testid="global-rank">#{g.global.rank}</p></CardBody></Card>
        <Card><CardHeader title="Attendance" description={`${g.attendance.marked} session(s) recorded`} /><CardBody>
          <p className="text-3xl font-semibold text-fg">{g.attendance.rate === null ? '—' : `${g.attendance.rate}%`}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            <Badge tone="success">{g.attendance.present} present</Badge>
            <Badge tone="warning">{g.attendance.late} late</Badge>
            <Badge tone="danger">{g.attendance.absent} absent</Badge>
            <Badge>{g.attendance.excused} excused</Badge>
          </div>
        </CardBody></Card>
        <Card><CardHeader title="Badges" /><CardBody><p className="text-3xl font-semibold text-fg" data-testid="badge-count">{g.badges.length}</p></CardBody></Card>
      </div>

      <Card className="mb-4">
        <CardHeader title="Your tracks" description="Points and standing inside each track." />
        <CardBody>
          {g.tracks.length === 0 ? <EmptyState icon={<TrophyIcon width={24} height={24} />} title="No track yet" description="Points and ranks appear once you are enrolled in a track." /> : (
            <ul className="divide-y divide-border">
              {g.tracks.map((t) => (
                <li key={t.trackId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link to={`/student/tracks/${t.trackId}`} className="font-medium text-fg hover:underline">{t.title}</Link>
                    <p className="text-xs text-fg-muted">Rank #{t.rank} of {t.totalStudents} · {t.attendance.rate === null ? 'no attendance yet' : `${t.attendance.rate}% attendance`}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={rateTone(t.attendance.rate)}>{t.attendance.rate === null ? '—' : `${t.attendance.rate}%`}</Badge>
                    <Badge tone="brand">{t.points} points</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Badges" description={`${g.badges.length} earned`} />
          <CardBody>
            {g.badges.length === 0 ? <p className="text-sm text-fg-muted">No badges yet. Your instructor can award them for outstanding work.</p> : (
              <div className="grid gap-3 sm:grid-cols-2">
                {g.badges.map((b) => (
                  <div key={b.awardId} className="rounded-md border border-border p-3">
                    <p className="text-2xl" aria-hidden>{b.icon || '🏅'}</p>
                    <p className="mt-1 font-medium text-fg">{b.name}</p>
                    <p className="text-xs text-fg-muted">{b.criteria || b.description || ''}</p>
                    <p className="mt-1 text-xs text-fg-subtle">{b.trackTitle ?? 'Platform-wide'} · {formatDate(b.awardedAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recent point transactions" description="The ledger is append-only: nothing is edited, corrections are added." />
          <CardBody>
            {g.recent.length === 0 ? <p className="text-sm text-fg-muted">No points yet.</p> : (
              <ul className="divide-y divide-border text-sm">
                {g.recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-fg">{r.reason ?? r.sourceType}</p>
                      <p className="text-xs text-fg-muted">{r.trackTitle ?? 'Platform-wide'} · {formatDateTime(r.createdAt)}</p>
                    </div>
                    <Badge tone={r.points > 0 ? 'success' : 'danger'}>{r.points > 0 ? `+${r.points}` : r.points}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      {g.badges.length > 0 && (
        <Card className="mt-4">
          <CardHeader title="All badge awards" />
          <CardBody><DataTable columns={badgeColumns} rows={g.badges} rowKey={(b) => b.awardId} caption="Badge awards" /></CardBody>
        </Card>
      )}
    </>
  )
}
