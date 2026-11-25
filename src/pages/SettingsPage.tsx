import { PageHeader } from '@/components/PageHeader'
import { MonitorIcon, MoonIcon, SunIcon } from '@/components/icons'
import { Card, CardBody, CardHeader } from '@/components/ui'
import { cn } from '@/lib/cn'
import { useTheme, type ThemeSetting } from '@/features/theme/ThemeProvider'
import type { ReactNode } from 'react'

const options: { id: ThemeSetting; label: string; icon: ReactNode; hint: string }[] = [
  { id: 'light', label: 'Light', icon: <SunIcon />, hint: 'Bright surfaces' },
  { id: 'dark', label: 'Dark', icon: <MoonIcon />, hint: 'Low-glare surfaces' },
  { id: 'system', label: 'System', icon: <MonitorIcon />, hint: 'Follow your device' },
]

export function SettingsPage() {
  const { theme, setTheme } = useTheme()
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
    </>
  )
}
