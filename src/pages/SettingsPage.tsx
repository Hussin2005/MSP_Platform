import { PageHeader } from '@/components/PageHeader'
import { MonitorIcon, MoonIcon, SunIcon } from '@/components/icons'
import { Button, Card, CardBody, CardHeader } from '@/components/ui'
import { friendlyPasskeyError } from '@/features/auth/AuthProvider'
import { useToast } from '@/features/toast/ToastProvider'
import { addPasskey, listPasskeys, passkeysSupported, removePasskey } from '@/services/passkeys'
import { cn } from '@/lib/cn'
import { useTheme, type ThemeSetting } from '@/features/theme/ThemeProvider'
import { useState, type ReactNode } from 'react'
import { useAsyncData } from '@/hooks/useAsyncData'
import { listPreferences, setPreference } from '@/services/notifications'

const options: { id: ThemeSetting; label: string; icon: ReactNode; hint: string }[] = [
  { id: 'light', label: 'Light', icon: <SunIcon />, hint: 'Bright surfaces' },
  { id: 'dark', label: 'Dark', icon: <MoonIcon />, hint: 'Low-glare surfaces' },
  { id: 'system', label: 'System', icon: <MonitorIcon />, hint: 'Follow your device' },
]

function PasskeysCard() {
  const { toast } = useToast()
  const list = useAsyncData(listPasskeys, [])
  const [busy, setBusy] = useState(false)
  const supported = passkeysSupported()
  const add = async () => {
    setBusy(true)
    try {
      await addPasskey()
      toast({ title: 'Passkey added', tone: 'success' })
      await list.reload()
    } catch (e) {
      toast({ title: 'Could not add a passkey', description: friendlyPasskeyError(e as { message?: string; code?: string; name?: string }), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: string) => {
    try {
      await removePasskey(id)
      toast({ title: 'Passkey removed', tone: 'success' })
    } catch {
      toast({ title: 'Could not remove the passkey', tone: 'error' })
    }
    await list.reload()
  }
  return (
    <Card className="mt-4 max-w-2xl" data-testid="passkeys-card">
      <CardHeader title="Passkeys" description="Sign in with your fingerprint, face or device PIN instead of typing your password. Your password keeps working." />
      <CardBody>
        {!supported && <p className="text-sm text-fg-muted">This browser does not support passkeys.</p>}
        {list.error && <p role="alert" className="mb-3 text-sm text-danger">Passkeys are not available right now.</p>}
        {(list.data ?? []).length > 0 && (
          <ul className="mb-4 divide-y divide-border">
            {(list.data ?? []).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-medium text-fg">{p.name}</p>
                  <p className="text-xs text-fg-muted">Added {new Date(p.createdAt).toLocaleDateString()}</p>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={() => void remove(p.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        {supported && (
          <Button type="button" loading={busy} onClick={() => void add()}>
            Add a passkey
          </Button>
        )}
      </CardBody>
    </Card>
  )
}

export function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const prefs = useAsyncData(listPreferences, [])
  return (
    <>
      <PageHeader title="Settings" description="Personal preferences for this device." />
      <Card className="max-w-2xl">
        <CardHeader title="Appearance" description="Choose how MSP Platform looks. Saved on this device." />
        <CardBody>
          <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
            {options.map((o) => {
              const selected = theme === o.id
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setTheme(o.id)}
                  className={cn(
                    'flex flex-col items-start gap-2 rounded-lg border p-4 text-start transition-colors',
                    selected ? 'border-brand bg-brand-soft text-brand-soft-fg' : 'border-border hover:border-border-strong hover:bg-surface-2',
                  )}
                >
                  {o.icon}
                  <span className="text-sm font-semibold">{o.label}</span>
                  <span className={cn('text-xs', selected ? 'text-brand-soft-fg' : 'text-fg-muted')}>{o.hint}</span>
                </button>
              )
            })}
          </div>
        </CardBody>
      </Card>
      <PasskeysCard />
      <Card className="mt-4 max-w-2xl">
        <CardHeader title="Notifications" description="Choose which in-app notifications you receive. Application and security notifications are always on." />
        <CardBody>
          {prefs.error && <p role="alert" className="mb-3 text-sm text-danger">{prefs.error}</p>}
          <ul className="divide-y divide-border">
            {(prefs.data ?? []).map((p) => (
              <li key={p.category} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-medium text-fg">{p.label}</p>
                  <p className="text-xs text-fg-muted">{p.description}</p>
                </div>
                <input
                  type="checkbox"
                  aria-label={`${p.label} notifications`}
                  data-testid={`pref-${p.category}`}
                  checked={p.inApp}
                  disabled={p.isCritical}
                  onChange={(e) => void setPreference(p.category, e.target.checked).then(prefs.reload).catch(() => prefs.reload())}
                />
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </>
  )
}
