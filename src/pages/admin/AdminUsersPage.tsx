import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SearchIcon } from '@/components/icons'
import { PageHeader } from '@/components/PageHeader'
import {
  Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, DataTable, DeleteAccountDialog, FormField, Input, Pagination, Select, Tabs, TableToolbar, type BadgeTone,
} from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import type { Role } from '@/features/auth/types'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useClampPage, usePersistedPage, usePersistedState } from '@/hooks/usePersistedState'
import { useFormState } from '@/hooks/useFormState'
import type { SortState } from '@/lib/sort'
import {
  accountControls, deleteUserAccount, inviteInstructor, listInvites, listTrackOptions, listUsers, resendInvite, revokeInvite,
  setUserActive, setUserRole, userFilterSummary, type AdminUser, type Invite, type UserFilters,
} from '@/services/admin'
import { formatDate } from '@/utils/format'
import { email as emailRule, required } from '@/utils/validators'

const PAGE_SIZE = 10
const roleOptions: { value: Role; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'instructor', label: 'Instructor' },
  { value: 'admin', label: 'Admin' },
]
const inviteTone: Record<Invite['status'], BadgeTone> = { pending: 'warning', accepted: 'success', revoked: 'neutral' }

function UsersTab() {
  const { context } = useAuth()
  const { toast } = useToast()
  // The filters, the applied search, the sort and the page are remembered for this browser tab, so they
  // survive a refresh and coming back from a user's page. The search box starts with the search that is applied.
  const [query, setQuery] = usePersistedState('admin.users.query', '')
  const [search, setSearch] = useState(query)
  const [roleFilter, setRoleFilter] = usePersistedState<Role | ''>('admin.users.role', '')
  const [trackFilter, setTrackFilter] = usePersistedState('admin.users.track', '')
  const [page, setPage] = usePersistedPage('admin.users.page')
  const [toggle, setToggle] = useState<AdminUser | null>(null)
  const [roleChange, setRoleChange] = useState<{ user: AdminUser; role: Role } | null>(null)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const [busy, setBusy] = useState(false)
  const [sort, setSort] = usePersistedState<SortState | null>('admin.users.sort', null)
  const filters: UserFilters = { role: roleFilter || null, trackId: trackFilter || null }
  const tracks = useAsyncData(listTrackOptions, [])
  const { data, loading, error, reload } = useAsyncData(() => listUsers(query, filters, page, PAGE_SIZE, sort), [query, page, roleFilter, trackFilter, sort?.key, sort?.direction])
  const pageSafe = useClampPage(page, setPage, data?.total ?? 0, PAGE_SIZE, !loading)
  const trackTitle = tracks.data?.find((t) => t.id === trackFilter)?.title ?? null
  const summary = userFilterSummary(filters, trackTitle)
  const controls = (u: AdminUser) => accountControls(u, { userId: context?.userId, isOwner: context?.isOwner })

  function clearFilters() {
    setPage(1)
    setRoleFilter('')
    setTrackFilter('')
  }

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    try {
      await action()
      toast({ title: success, tone: 'success' })
      await reload()
    } catch (e) {
      toast({ title: 'Action failed', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setBusy(false)
      setToggle(null)
      setRoleChange(null)
      setDeleting(null)
    }
  }

  return (
    <>
      <Card>
        <TableToolbar>
          <form
            role="search"
            className="flex w-full max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setPage(1)
              setQuery(search.trim())
            }}
          >
            <Input aria-label="Search users" placeholder="Search name, username or email" leadingIcon={<SearchIcon width={16} height={16} />} value={search} onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" variant="secondary">Search</Button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by role"
              className="h-9 w-40"
              value={roleFilter}
              options={[{ value: '', label: 'All roles' }, ...roleOptions]}
              onChange={(e) => {
                setPage(1)
                setRoleFilter(e.target.value as Role | '')
              }}
            />
            <Select
              aria-label="Filter by track"
              className="h-9 w-60"
              value={trackFilter}
              disabled={tracks.loading}
              options={[
                { value: '', label: tracks.loading ? 'Loading tracks...' : 'All tracks' },
                ...(tracks.data ?? []).map((t) => ({ value: t.id, label: t.title })),
              ]}
              onChange={(e) => {
                setPage(1)
                setTrackFilter(e.target.value)
              }}
            />
            {summary && <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>}
          </div>
        </TableToolbar>
        {summary && (
          <p className="border-b border-border px-4 pb-3 text-xs text-fg-muted">
            {summary}
            {data ? ` (${data.total} ${data.total === 1 ? 'account' : 'accounts'})` : ''}
          </p>
        )}
        {error && <p role="alert" className="px-4 pb-3 text-sm text-danger">{error}</p>}
        <DataTable
          caption="Users"
          loading={loading}
          rows={data?.users ?? []}
          rowKey={(u) => u.id}
          manualSort
          sort={sort}
          onSortChange={(next) => {
            setPage(1)
            setSort(next)
          }}
          emptyTitle={summary ? 'No matching accounts' : 'No users found'}
          emptyDescription={summary ? 'No account matches these filters. Clear a filter to see more.' : undefined}
          columns={[
            {
              key: 'user',
              header: 'User',
              sortValue: (u) => u.username ?? u.fullName,
              sortLabel: 'User',
              cell: (u) => (
                <div className="min-w-0">
                  <Link to={`/admin/users/${u.id}`} className="block truncate font-medium text-fg hover:text-brand hover:underline">{u.username ? `@${u.username}` : <span className="text-warning">No username yet</span>}</Link>
                  <p className="truncate text-xs text-fg-muted">{u.fullName || 'No name'} · {u.email}</p>
                </div>
              ),
            },
            {
              key: 'role',
              header: 'Role',
              sortValue: (u) => u.role,
              cell: (u) => (
                <Select
                  aria-label={`Role for ${u.email}`}
                  className="h-9 w-36"
                  value={u.role ?? ''}
                  disabled={!controls(u).canChangeRole}
                  title={u.isOwner ? 'The platform owner role cannot be changed' : undefined}
                  options={roleOptions}
                  onChange={(e) => e.target.value !== u.role && setRoleChange({ user: u, role: e.target.value as Role })}
                />
              ),
            },
            {
              key: 'status',
              header: 'Status',
              sortValue: (u) => u.isActive,
              cell: (u) => (
                <div className="flex flex-wrap gap-1">
                  {u.isOwner && <Badge tone="brand">Platform owner</Badge>}
                  <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Deactivated'}</Badge>
                  {!u.emailConfirmed && <Badge tone="warning">Email unconfirmed</Badge>}
                </div>
              ),
            },
            { key: 'seen', header: 'Last sign-in', sortValue: (u) => u.lastSignInAt, sortFirst: 'desc', cell: (u) => (u.lastSignInAt ? formatDate(u.lastSignInAt) : 'Never') },
            {
              key: 'act',
              header: '',
              align: 'end',
              cell: (u) => {
                const c = controls(u)
                if (c.isSelf) return <span className="text-xs text-fg-subtle">You</span>
                if (u.isOwner) {
                  return (
                    <span className="text-xs text-fg-subtle" title="Only the platform owner can change this account">
                      Protected
                    </span>
                  )
                }
                return (
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant={u.isActive ? 'ghost' : 'secondary'} onClick={() => setToggle(u)}>
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                    {c.canDelete && (
                      <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(u)}>
                        Delete
                      </Button>
                    )}
                  </div>
                )
              },
            },
          ]}
        />
        <Pagination page={pageSafe} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPageChange={setPage} className="border-t border-border px-4 py-3" />
      </Card>

      <ConfirmDialog
        open={toggle !== null}
        title={toggle?.isActive ? 'Deactivate this account?' : 'Activate this account?'}
        description={toggle ? (toggle.isActive ? `${toggle.email} will be signed out and unable to sign in until you activate it again.` : `${toggle.email} will be able to sign in again.`) : ''}
        confirmLabel={toggle?.isActive ? 'Deactivate' : 'Activate'}
        destructive={toggle?.isActive}
        loading={busy}
        onCancel={() => setToggle(null)}
        onConfirm={() => toggle && run(() => setUserActive(toggle.id, !toggle.isActive), toggle.isActive ? 'Account deactivated' : 'Account activated')}
      />
      <DeleteAccountDialog
        email={deleting?.email ?? null}
        loading={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && run(() => deleteUserAccount(deleting.id), 'Account deleted')}
      />
      <ConfirmDialog
        open={roleChange !== null}
        title="Change role?"
        description={roleChange ? `${roleChange.user.email} will become ${roleChange.role}. Their previous role is removed.` : ''}
        confirmLabel="Change role"
        loading={busy}
        onCancel={() => setRoleChange(null)}
        onConfirm={() => roleChange && run(() => setUserRole(roleChange.user.id, roleChange.role), 'Role updated')}
      />
    </>
  )
}

function InvitesTab() {
  const { toast } = useToast()
  const [formError, setFormError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<Invite | null>(null)
  const [resending, setResending] = useState<string | null>(null)
  const { data, loading, error, reload } = useAsyncData(listInvites, [])
  const form = useFormState({ email: '' }, { email: [required('Enter the instructor email'), emailRule()] })

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    try {
      await inviteInstructor(v.email)
      toast({ title: 'Invitation created', description: `An email with the registration link was sent to ${v.email}.`, tone: 'success' })
      form.reset()
      await reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not create the invitation')
    }
  })

  async function resend(inv: Invite) {
    setResending(inv.id)
    try {
      await resendInvite(inv.id)
      toast({ title: 'Invitation emailed again', description: `${inv.email} will get a new copy shortly.`, tone: 'success' })
      await reload()
    } catch (e) {
      toast({ title: 'Could not send the email', description: e instanceof Error ? e.message : undefined, tone: 'error' })
    } finally {
      setResending(null)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Invite an instructor" description="The person registers on the sign-up page with this email and confirms it. We email them the registration link as soon as you create the invitation. Nobody can gain the instructor role any other way." />
        <CardBody>
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <FormField label="Instructor email" error={form.errors.email} className="flex-1" required>
              <Input type="email" inputMode="email" {...form.field('email')} />
            </FormField>
            <Button type="submit" loading={form.submitting} className="sm:mt-6">Create invitation</Button>
          </form>
          {formError && <p role="alert" className="mt-3 text-sm text-danger">{formError}</p>}
        </CardBody>
      </Card>
      <Card>
        {error && <p role="alert" className="px-4 py-3 text-sm text-danger">{error}</p>}
        <DataTable
          caption="Instructor invitations"
          loading={loading}
          rows={data ?? []}
          rowKey={(i) => i.id}
          emptyTitle="No invitations yet"
          columns={[
            { key: 'email', header: 'Email', sortValue: (i) => i.email, cell: (i) => <span className="font-medium text-fg">{i.email}</span> },
            { key: 'status', header: 'Status', sortValue: (i) => i.status, cell: (i) => <Badge tone={inviteTone[i.status]} className="capitalize">{i.status}</Badge> },
            { key: 'exp', header: 'Expires', sortValue: (i) => (i.status === 'pending' ? i.expiresAt : null), cell: (i) => (i.status === 'pending' ? formatDate(i.expiresAt) : '') },
            { key: 'act', header: '', align: 'end', cell: (i) => (i.status === 'pending' ? (
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" loading={resending === i.id} onClick={() => void resend(i)}>Resend email</Button>
                <Button size="sm" variant="ghost" onClick={() => setRevoking(i)}>Revoke</Button>
              </div>
            ) : null) },
          ]}
        />
      </Card>
      <ConfirmDialog
        open={revoking !== null}
        title="Revoke invitation?"
        description={revoking ? `${revoking.email} will no longer become an instructor by registering.` : ''}
        confirmLabel="Revoke"
        destructive
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          if (!revoking) return
          try {
            await revokeInvite(revoking.id)
            toast({ title: 'Invitation revoked', tone: 'success' })
            await reload()
          } catch (e) {
            toast({ title: 'Could not revoke', description: e instanceof Error ? e.message : undefined, tone: 'error' })
          } finally {
            setRevoking(null)
          }
        }}
      />
    </div>
  )
}

export function AdminUsersPage() {
  const [tab, setTab] = usePersistedState('admin.users.tab', 'users')
  return (
    <>
      <PageHeader title="Users" description="View accounts, manage roles and activate or deactivate access. Filter by role, or pick a track to see only its instructors and students. The platform owner account is protected: no other admin can deactivate it or change its role." />
      <Tabs
        activeId={tab}
        onChange={setTab}
        items={[
          { id: 'users', label: 'Users', content: <UsersTab /> },
          { id: 'invites', label: 'Instructor invitations', content: <InvitesTab /> },
        ]}
      />
    </>
  )
}
