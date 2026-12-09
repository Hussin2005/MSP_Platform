import { useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/PageHeader'
import { PlusIcon, TrashIcon, UserIcon, SearchIcon } from '@/components/icons'
import {
  Avatar, Badge, Button, Card, CardBody, CardFooter, CardHeader, Checkbox, ConfirmDialog, DataTable, Dialog, Dropdown, EmptyState,
  FormField, Input, Pagination, Select, Skeleton, SkeletonCard, SkeletonText, Tabs, Textarea, type Column,
} from '@/components/ui'
import { useToast } from '@/features/toast/ToastProvider'
import { useFormState } from '@/hooks/useFormState'
import { email, minLength, required } from '@/utils/validators'
import { cn } from '@/lib/cn'
import { sortRows, type SortState } from '@/lib/sort'

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className="scroll-mt-20">
      <h2 id={`${id}-h`} className="text-lg font-semibold text-fg">{title}</h2>
      {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

const swatches = [
  ['bg', 'bg-bg'], ['surface', 'bg-surface'], ['surface-2', 'bg-surface-2'], ['border', 'bg-border'], ['fg', 'bg-fg'], ['fg-muted', 'bg-fg-muted'],
  ['brand', 'bg-brand'], ['brand-hover', 'bg-brand-hover'], ['brand-soft', 'bg-brand-soft'], ['success', 'bg-success'], ['warning', 'bg-warning'], ['danger', 'bg-danger'],
]

interface DemoRow { id: string; name: string; track: string; status: 'Active' | 'Draft' | 'Archived'; learners: number }
const demoRows: DemoRow[] = Array.from({ length: 23 }, (_, i) => ({
  id: String(i + 1),
  name: `Sample track ${i + 1}`,
  track: ['Web', 'Cloud', 'AI', 'Data'][i % 4],
  status: (['Active', 'Draft', 'Archived'] as const)[i % 3],
  learners: (i * 7) % 40,
}))
const statusTone = { Active: 'success', Draft: 'warning', Archived: 'neutral' } as const

export function DesignSystemPage() {
  const { toast } = useToast()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [page, setPage] = useState(1)
  const [tableLoading, setTableLoading] = useState(false)
  const [sort, setSort] = useState<SortState | null>(null)
  const pageSize = 5

  const form = useFormState(
    { name: '', email: '', track: '', notes: '' },
    { name: [required(), minLength(2)], email: [required(), email()], track: [required('Choose a track')] },
  )

  const columns: Column<DemoRow>[] = [
    { key: 'name', header: 'Track', sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'track', header: 'Track', sortValue: (r) => r.track, cell: (r) => r.track },
    { key: 'status', header: 'Status', sortValue: (r) => r.status, cell: (r) => <Badge tone={statusTone[r.status]}>{r.status}</Badge> },
    { key: 'learners', header: 'Learners', align: 'end', sortValue: (r) => r.learners, sortFirst: 'desc', cell: (r) => r.learners },
  ]
  // Sorting is applied to the whole set before paging, so it holds across pages.
  const sorted = sortRows(demoRows, { name: (r) => r.name, track: (r) => r.track, status: (r) => r.status, learners: (r) => r.learners }, sort)
  const rows = sorted.slice((page - 1) * pageSize, page * pageSize)

  return (
    <div className="space-y-10">
      <PageHeader title="Design system" description="Tokens and components used across MSP Platform. Sample data on this page is for demonstration only." />

      <Section id="colors" title="Color tokens" description="Semantic tokens switch automatically between light and dark.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {swatches.map(([name, cls]) => (
            <div key={name} className="overflow-hidden rounded-lg border border-border">
              <div className={cn('h-14', cls)} />
              <p className="px-2.5 py-1.5 font-mono text-xs text-fg-muted">{name}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="type" title="Typography">
        <Card>
          <CardBody className="space-y-2">
            <p className="text-3xl font-semibold tracking-tight">Heading 1, 30px semibold</p>
            <p className="text-2xl font-semibold tracking-tight">Heading 2, 24px semibold</p>
            <p className="text-lg font-semibold">Heading 3, 18px semibold</p>
            <p className="text-sm text-fg">Body, 14px regular. The quick brown fox jumps over the lazy dog.</p>
            <p className="text-xs text-fg-muted">Caption, 12px muted.</p>
          </CardBody>
        </Card>
      </Section>

      <Section id="buttons" title="Buttons">
        <Card>
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Danger</Button>
              <Button disabled>Disabled</Button>
              <Button loading>Saving</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg">Large</Button>
              <Button leadingIcon={<PlusIcon width={16} height={16} />}>With icon</Button>
            </div>
          </CardBody>
        </Card>
      </Section>

      <Section id="forms" title="Forms" description="FormField wires label, hint, error and ARIA attributes. useFormState handles values, validation and submit.">
        <Card>
          <form
            noValidate
            onSubmit={form.handleSubmit(async (v) => {
              await new Promise((r) => setTimeout(r, 600))
              toast({ tone: 'success', title: 'Form is valid', description: `Submitted for ${v.name}. Nothing was saved: this is a demo form.` })
              form.reset()
            })}
          >
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <FormField label="Full name" required error={form.errors.name}>
                <Input autoComplete="name" placeholder="Your name" {...form.field('name')} />
              </FormField>
              <FormField label="Email" required error={form.errors.email} hint="We never share it.">
                <Input type="email" autoComplete="email" placeholder="you@example.com" leadingIcon={<UserIcon width={16} height={16} />} {...form.field('email')} />
              </FormField>
              <FormField label="Track" required error={form.errors.track}>
                <Select
                  placeholder="Select a track"
                  options={[{ value: 'web', label: 'Web' }, { value: 'cloud', label: 'Cloud' }, { value: 'ai', label: 'AI' }]}
                  {...form.field('track')}
                />
              </FormField>
              <FormField label="Search" hint="Input with a leading icon">
                <Input type="search" placeholder="Search tracks" leadingIcon={<SearchIcon width={16} height={16} />} />
              </FormField>
              <FormField label="Notes" className="sm:col-span-2">
                <Textarea placeholder="Optional" {...form.field('notes')} />
              </FormField>
              <Checkbox label="I understand this is a demo form" className="sm:col-span-2" />
            </CardBody>
            <CardFooter>
              <Button variant="secondary" onClick={form.reset}>Reset</Button>
              <Button type="submit" loading={form.submitting}>Submit</Button>
            </CardFooter>
          </form>
        </Card>
      </Section>

      <Section id="badges" title="Badges, avatars and cards">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader title="Badges" />
            <CardBody className="flex flex-wrap gap-2">
              <Badge>Neutral</Badge><Badge tone="brand">Brand</Badge><Badge tone="success">Success</Badge><Badge tone="warning">Warning</Badge><Badge tone="danger">Danger</Badge>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Avatars" description="Initials fallback" />
            <CardBody className="flex items-center gap-3">
              <Avatar name="Ada Lovelace" size="sm" /><Avatar name="Grace Hopper" /><Avatar name="Alan Turing" size="lg" />
            </CardBody>
          </Card>
        </div>
      </Section>

      <Section id="tabs" title="Tabs" description="Use Arrow keys, Home and End to move between tabs.">
        <Card>
          <CardBody>
            <Tabs
              items={[
                { id: 'a', label: 'Overview', content: <p className="text-sm text-fg-muted">Overview panel content.</p> },
                { id: 'b', label: 'Materials', content: <p className="text-sm text-fg-muted">Materials panel content.</p> },
                { id: 'c', label: 'Disabled', content: null, disabled: true },
              ]}
            />
          </CardBody>
        </Card>
      </Section>

      <Section id="table" title="Table and pagination" description="Any column with a sort value sorts when its heading is clicked; the arrow shows the direction and empty values stay at the end.">
        <Card>
          <div className="flex items-center justify-end gap-2 border-b border-border px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => { setTableLoading(true); setTimeout(() => setTableLoading(false), 1200) }}>Simulate loading</Button>
          </div>
          <DataTable caption="Sample tracks" columns={columns} rows={rows} rowKey={(r) => r.id} loading={tableLoading} sort={sort} onSortChange={setSort} />
          <Pagination page={page} pageSize={pageSize} total={demoRows.length} onPageChange={setPage} className="border-t border-border" />
        </Card>
        <Card className="mt-4">
          <DataTable caption="Empty example" columns={columns} rows={[]} rowKey={(r) => r.id} emptyTitle="No tracks yet" emptyDescription="Tracks you create will be listed here." />
        </Card>
      </Section>

      <Section id="overlays" title="Dialogs, menus and toasts">
        <Card>
          <CardBody className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setDialogOpen(true)}>Open dialog</Button>
            <Button variant="danger" leadingIcon={<TrashIcon width={16} height={16} />} onClick={() => setConfirmOpen(true)}>Confirm dialog</Button>
            <Dropdown
              align="start"
              trigger={({ ref, ...p }) => <Button ref={ref} variant="secondary" {...p}>Menu</Button>}
              items={[
                { id: 'edit', label: 'Edit', onSelect: () => toast({ title: 'Edit selected' }) },
                { id: 'dup', label: 'Duplicate', onSelect: () => toast({ title: 'Duplicate selected' }) },
                { id: 'del', label: 'Delete', destructive: true, separatorBefore: true, onSelect: () => toast({ tone: 'error', title: 'Delete selected' }) },
              ]}
            />
            <Button variant="ghost" onClick={() => toast({ tone: 'success', title: 'Saved', description: 'Your changes were saved.' })}>Success toast</Button>
            <Button variant="ghost" onClick={() => toast({ tone: 'error', title: 'Something went wrong', description: 'Please try again.' })}>Error toast</Button>
            <Button variant="ghost" onClick={() => toast({ tone: 'info', title: 'FYI', description: 'A new session was added.' })}>Info toast</Button>
          </CardBody>
        </Card>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Dialog title"
          description="Focus is trapped here. Press Escape or use the buttons to close."
          footer={<><Button variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button><Button onClick={() => setDialogOpen(false)}>Save</Button></>}
        >
          <FormField label="Name"><Input data-autofocus placeholder="Type here" /></FormField>
        </Dialog>
        <ConfirmDialog
          open={confirmOpen}
          destructive
          loading={confirming}
          title="Delete this item?"
          description="This is a demo. Nothing will be deleted."
          confirmLabel="Delete"
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => { setConfirming(true); setTimeout(() => { setConfirming(false); setConfirmOpen(false); toast({ tone: 'success', title: 'Confirmed (demo)' }) }, 700) }}
        />
      </Section>

      <Section id="states" title="Loading and empty states">
        <div className="grid gap-4 lg:grid-cols-2">
          <SkeletonCard />
          <Card>
            <CardBody className="space-y-4">
              <Skeleton className="h-10 w-10 rounded-full" />
              <SkeletonText lines={4} />
            </CardBody>
          </Card>
          <Card className="lg:col-span-2">
            <EmptyState title="No assignments yet" description="When an instructor publishes an assignment, it shows up here." action={<Button variant="secondary">Learn more</Button>} />
          </Card>
        </div>
      </Section>
    </div>
  )
}
