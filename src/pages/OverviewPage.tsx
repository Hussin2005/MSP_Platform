import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Card, CardBody, CardHeader } from '@/components/ui'
import { isSupabaseConfigured } from '@/lib/env'
import { navGroups } from '@/features/navigation/navConfig'

export function OverviewPage() {
  const modules = navGroups.flatMap((g) => g.items).filter((i) => i.to !== '/' && i.to !== '/design-system')
  return (
    <>
      <PageHeader title="Welcome to MSP Platform" description="The learning platform for Microsoft Student Partners. Dashboards arrive in later phases." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Modules" description="Routes are live; their features are built phase by phase." />
          <CardBody>
            <ul className="grid gap-3 sm:grid-cols-2">
              {modules.map((m) => (
                <li key={m.to}>
                  <Link to={m.to} className="flex items-center gap-3 rounded-lg border border-border p-3 transition-colors hover:border-brand hover:bg-brand-soft">
                    <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-soft text-brand-soft-fg">
                      <m.icon />
                    </span>
                    <span className="text-sm font-medium text-fg">{m.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="System status" />
          <CardBody className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="text-fg-muted">Backend connection</span>
              {isSupabaseConfigured ? <Badge tone="success">Configured</Badge> : <Badge tone="warning">Not configured</Badge>}
            </div>
            {!isSupabaseConfigured && (
              <p className="text-fg-muted">
                Copy <code className="rounded bg-surface-2 px-1 font-mono text-xs">.env.example</code> to <code className="rounded bg-surface-2 px-1 font-mono text-xs">.env.local</code> and set the Supabase URL and anon key.
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-fg-muted">Sign-in</span>
              <Badge>Phase 4</Badge>
            </div>
            <Link to="/design-system" className="inline-block pt-1 font-medium text-brand-soft-fg underline-offset-2 hover:underline dark:text-brand">
              Open the design system
            </Link>
          </CardBody>
        </Card>
      </div>
    </>
  )
}
