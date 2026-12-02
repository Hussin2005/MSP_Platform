import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { ContactPhone } from '@/components/ContactPhone'
import { Badge, Card, DataTable, Select } from '@/components/ui'
import { ApplicationAnalyticsPanel } from '@/features/analytics/ApplicationAnalyticsPanel'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listApplications, listLegacyApplications, STATUS_LABEL, type ApplicationStatus } from '@/services/applications'
import { formatDate } from '@/utils/format'
import { statusTone } from '../student/StudentApplicationsPage'

/** Shared by instructors (their track only) and admins (all tracks). The database decides what each role can see. */
export function ApplicationsListPage({ basePath }: { basePath: '/instructor/applications' | '/admin/applications' }) {
  const [status, setStatus] = useState<ApplicationStatus | ''>('')
  const { data, loading, error } = useAsyncData(() => listApplications(status || undefined), [status])
  const legacy = useAsyncData(() => listLegacyApplications(), [])
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const digits = needle.replace(/\D/g, '')
  const legacyRows = (legacy.data ?? []).filter(
    (l) => !needle || l.fullName.toLowerCase().includes(needle) || (digits.length > 0 && (l.phone ?? '').replace(/\D/g, '').includes(digits)),
  )
  return (
    <>
      <PageHeader
        title="Applications"
        description="Review applications, call the applicant to agree an interview time, then decide."
        actions={
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value as ApplicationStatus | '')}
            options={[{ value: '', label: 'All statuses' }, ...(Object.keys(STATUS_LABEL) as ApplicationStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))]}
          />
        }
      />
      {basePath === '/admin/applications' && <ApplicationAnalyticsPanel />}
      {error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">{error}</p>}
      <Card>
        <DataTable
          caption="Applications"
          loading={loading}
          rows={data ?? []}
          rowKey={(r) => r.id}
          emptyTitle="No applications"
          emptyDescription="Applications to your tracks appear here."
          columns={[
            { key: 'stu', header: 'Student', cell: (r) => <Link className="font-medium text-brand hover:underline" to={`${basePath}/${r.id}`}>{r.studentName}</Link> },
            { key: 'phone', header: 'Phone', cell: (r) => <ContactPhone phone={r.studentPhone} /> },
            { key: 'trk', header: 'Track', cell: (r) => r.trackTitle },
            { key: 'status', header: 'Status', cell: (r) => <Badge tone={statusTone[r.status]}>{STATUS_LABEL[r.status]}</Badge> },
            { key: 'date', header: 'Applied', cell: (r) => formatDate(r.createdAt) },
          ]}
        />
      </Card>
      {(legacy.data ?? []).length > 0 && (
        <Card className="mt-6">
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-fg">Imported applicants, not signed up yet ({legacy.data?.length})</h2>
            <p className="mt-1 text-xs text-fg-muted">They applied through the old Google Form. Their application moves into the list above as soon as they sign up with the same phone number.</p>
            <input
              type="search"
              aria-label="Search imported applicants"
              placeholder="Search by name or phone"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="mt-3 w-full max-w-sm rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
            />
          </div>
          {legacyRows.length === 0 && <p className="px-4 py-6 text-sm text-fg-muted">No imported applicants match your search.</p>}
          <ul className="divide-y divide-border">
            {legacyRows.map((l) => (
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
        </Card>
      )}
    </>
  )
}
