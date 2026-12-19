import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { ContactPhone } from '@/components/ContactPhone'
import { Badge, Card, DataTable, Pagination, Select, SortSelect, Tabs } from '@/components/ui'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage, usePersistedState } from '@/hooks/usePersistedState'
import { sortRows, type SortState } from '@/lib/sort'
import { listApplications, listLegacyApplications, STATUS_LABEL, type ApplicationStatus } from '@/services/applications'
import { formatDate, formatDateTime } from '@/utils/format'
import { statusTone } from '../student/StudentApplicationsPage'

const PAGE_SIZE = 10

/** The statuses where the date column shows when the decision was made instead of when the student applied. */
const DECIDED_STATUSES: ApplicationStatus[] = ['accepted', 'rejected', 'waiting']

const legacySortOptions = [
  { value: '', label: 'Newest applied first' },
  { value: 'oldest', label: 'Oldest applied first' },
  { value: 'name', label: 'Name A to Z' },
  { value: 'track', label: 'Track A to Z' },
]

/** Shared by instructors (their track only) and admins (all tracks). The database decides what each role can see. */
export function ApplicationsListPage({ basePath }: { basePath: '/instructor/applications' | '/admin/applications' }) {
  // The filter, both searches, both sorts, the open tab and the page of each tab are remembered for this
  // browser tab, so they survive a refresh and coming back from an application. Changing a filter or a
  // search starts paging again at the first page.
  const scope = basePath.startsWith('/admin') ? 'admin' : 'instructor'
  const [status, setStatus] = usePersistedState<ApplicationStatus | ''>(`${scope}.applications.status`, '')
  const { data, loading, error } = useAsyncData(() => listApplications(status || undefined), [status])
  const legacy = useAsyncData(() => listLegacyApplications(), [])
  const [q, setQ] = usePersistedState(`${scope}.applications.legacySearch`, '')
  const [appQ, setAppQ] = usePersistedState(`${scope}.applications.search`, '')
  const [appPage, setAppPage] = usePersistedPage(`${scope}.applications.page`)
  const [legacyPage, setLegacyPage] = usePersistedPage(`${scope}.applications.legacyPage`)
  const [appSort, setAppSort] = usePersistedState<SortState | null>(`${scope}.applications.sort`, null)
  const [legacySort, setLegacySort] = usePersistedState(`${scope}.applications.legacySort`, '')
  const [tab, setTab] = usePersistedState(`${scope}.applications.tab`, 'applications')
  const appNeedle = appQ.trim().toLowerCase().replace(/^@/, '')
  const appDigits = appNeedle.replace(/\D/g, '')
  // studentName is the @username (falls back to full name for accounts without one).
  const appRows = (data ?? []).filter(
    (r) =>
      !appNeedle ||
      r.studentName.toLowerCase().includes(appNeedle) ||
      r.studentEmail.toLowerCase().includes(appNeedle) ||
      (appDigits.length > 0 && (r.studentPhone ?? '').replace(/\D/g, '').includes(appDigits)),
  )
  const needle = q.trim().toLowerCase()
  const digits = needle.replace(/\D/g, '')
  const legacyMatches = (legacy.data ?? []).filter(
    (l) => !needle || l.fullName.toLowerCase().includes(needle) || (digits.length > 0 && (l.phone ?? '').replace(/\D/g, '').includes(digits)),
  )
  const legacyRows = sortRows(
    legacyMatches,
    {
      oldest: (l) => l.submittedAt,
      name: (l) => l.fullName,
      track: (l) => l.trackTitle,
    },
    legacySort ? { key: legacySort, direction: 'asc' } : null,
  )
  const showDecisionDate = status !== '' && DECIDED_STATUSES.includes(status)
  // In the Accepted / Rejected / Waiting filters the list is ordered by decision date, newest first,
  // until someone picks a column to sort by.
  const defaultOrder = showDecisionDate ? [...appRows].sort((a, b) => new Date(b.statusChangedAt).getTime() - new Date(a.statusChangedAt).getTime()) : appRows
  const sortedAppRows = sortRows(
    defaultOrder,
    {
      stu: (r) => r.studentName,
      phone: (r) => r.studentPhone,
      trk: (r) => r.trackTitle,
      status: (r) => STATUS_LABEL[r.status],
      interview: (r) => r.interviewAt,
      date: (r) => (showDecisionDate ? r.statusChangedAt : r.createdAt),
    },
    appSort,
  )
  // A remembered page is pulled back into range once the list has loaded, so a shorter list never opens
  // on an empty page.
  const appPageSafe = useClampPage(appPage, setAppPage, sortedAppRows.length, PAGE_SIZE, !loading)
  const legacyPageSafe = useClampPage(legacyPage, setLegacyPage, legacyRows.length, PAGE_SIZE, !legacy.loading)
  const appPageRows = sortedAppRows.slice((appPageSafe - 1) * PAGE_SIZE, appPageSafe * PAGE_SIZE)
  const legacyPageRows = legacyRows.slice((legacyPageSafe - 1) * PAGE_SIZE, legacyPageSafe * PAGE_SIZE)
  const legacyTotal = (legacy.data ?? []).length
  return (
    <>
      <PageHeader
        title="Applications"
        description="Review applications, call the applicant to agree an interview time, then decide. Click a column heading to sort the list."
        actions={
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setAppPage(1)
              setStatus(e.target.value as ApplicationStatus | '')
            }}
            options={[{ value: '', label: 'All statuses' }, ...(Object.keys(STATUS_LABEL) as ApplicationStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
          />
        }
      />
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Tabs
        activeId={tab}
        onChange={setTab}
        items={[
          { id: 'applications', label: `Applications (${(data ?? []).length})`, content: (
      <Card>
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-fg">
            Applications ({appNeedle ? `${appRows.length} of ${(data ?? []).length}` : (data ?? []).length})
          </h2>
          <input
            type="search"
            aria-label="Search applications"
            placeholder="Search by username or phone number"
            value={appQ}
            onChange={(e) => {
              setAppPage(1)
              setAppQ(e.target.value)
            }}
            className="mt-3 w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
          />
        </div>
        <DataTable
          caption="Applications"
          loading={loading}
          rows={appPageRows}
          rowKey={(r) => r.id}
          sort={appSort}
          onSortChange={setAppSort}
          emptyTitle={appNeedle ? 'No matching applications' : 'No applications'}
          emptyDescription={appNeedle ? 'Try a different username or phone number.' : 'Applications to your tracks appear here.'}
          columns={[
            { key: 'stu', header: 'Student', sortValue: (r) => r.studentName, cell: (r) => <Link className="font-medium text-brand hover:underline" to={`${basePath}/${r.id}`}>{r.studentName}</Link> },
            { key: 'phone', header: 'Phone', sortValue: (r) => r.studentPhone, cell: (r) => <ContactPhone phone={r.studentPhone} /> },
            { key: 'trk', header: 'Track', sortValue: (r) => r.trackTitle, cell: (r) => r.trackTitle },
            { key: 'status', header: 'Status', sortValue: (r) => STATUS_LABEL[r.status], cell: (r) => <Badge tone={statusTone[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
            {
              key: 'interview',
              header: 'Interview',
              sortValue: (r) => (r.status === 'interview_scheduled' ? r.interviewAt : null),
              sortFirst: 'desc',
              cell: (r) => (r.status === 'interview_scheduled' && r.interviewAt ? formatDateTime(r.interviewAt) : <span className="text-fg-muted">-</span>),
            },
            {
              key: 'date',
              header: showDecisionDate ? 'Decided' : 'Applied',
              sortValue: (r) => (showDecisionDate ? r.statusChangedAt : r.createdAt),
              sortFirst: 'desc',
              cell: (r) => formatDate(showDecisionDate ? r.statusChangedAt : r.createdAt),
            },
          ]}
        />
        <Pagination page={appPageSafe} pageSize={PAGE_SIZE} total={appRows.length} onPageChange={setAppPage} className="border-t border-border px-4 py-3" />
      </Card>
          ) },
          ...(legacyTotal > 0 ? [{ id: 'imported', label: `Imported, not signed up (${legacyTotal})`, content: (
      <Card>
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-fg">Imported applicants, not signed up yet ({needle ? `${legacyRows.length} of ${legacy.data?.length}` : legacy.data?.length})</h2>
            <p className="mt-1 text-xs text-fg-muted">They applied through the old Google Form. Their application moves into the list above as soon as they sign up with the same phone number.</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <input
                type="search"
                aria-label="Search imported applicants"
                placeholder="Search by name or phone"
                value={q}
                onChange={(e) => {
                  setLegacyPage(1)
                  setQ(e.target.value)
                }}
                className="w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
              />
              <SortSelect
                value={legacySort}
                options={legacySortOptions}
                onChange={(v) => {
                  setLegacyPage(1)
                  setLegacySort(v)
                }}
              />
            </div>
          </div>
          {legacyRows.length === 0 && <p className="px-4 py-6 text-sm text-fg-muted">No imported applicants match your search.</p>}
          <ul className="divide-y divide-border">
            {legacyPageRows.map((l) => (
              <li key={l.id} className="px-4 py-3">
                <details>
                  <summary className="cursor-pointer text-sm text-fg">
                    <span className="font-medium">{l.fullName}</span> · {l.trackTitle} · <ContactPhone phone={l.phone} />
                  </summary>
                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs text-fg-muted">University</dt><dd className="text-fg">{l.university || '-'}</dd></div>
                    <div><dt className="text-xs text-fg-muted">Academic year</dt><dd className="text-fg">{l.academicYear || '-'}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-xs text-fg-muted">Why join</dt><dd className="whitespace-pre-wrap text-fg">{l.statement}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-xs text-fg-muted">Experience</dt><dd className="whitespace-pre-wrap text-fg">{l.experience || 'Not collected'}</dd></div>
                    <div><dt className="text-xs text-fg-muted">Joined a student activity before?</dt><dd className="text-fg">{l.hasPriorActivity === null ? 'Not collected' : l.hasPriorActivity ? 'Yes' : 'No'}</dd></div>
                    <div><dt className="text-xs text-fg-muted">About it</dt><dd className="whitespace-pre-wrap text-fg">{l.priorActivityDetails || '-'}</dd></div>
                    <div className="sm:col-span-2"><dt className="text-xs text-fg-muted">Comments / questions</dt><dd className="whitespace-pre-wrap text-fg">{l.comments || 'None'}</dd></div>
                    <div><dt className="text-xs text-fg-muted">Submitted</dt><dd className="text-fg">{formatDate(l.submittedAt)}</dd></div>
                  </dl>
                </details>
              </li>
            ))}
          </ul>
          <Pagination page={legacyPageSafe} pageSize={PAGE_SIZE} total={legacyRows.length} onPageChange={setLegacyPage} className="border-t border-border px-4 py-3" />
        </Card>
          ) }] : []),
        ]}
      />
    </>
  )
}
