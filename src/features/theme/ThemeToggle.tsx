import type { ReactNode } from 'react'
import { Dropdown } from '@/components/ui'
import { IconButton } from '@/components/ui'
import { MonitorIcon, MoonIcon, SunIcon } from '@/components/icons'
import { useTheme, type ThemeSetting } from './ThemeProvider'

const options: { id: ThemeSetting; label: string; icon: ReactNode }[] = [
  { id: 'light', label: 'Light', icon: <SunIcon width={16} height={16} /> },
  { id: 'dark', label: 'Dark', icon: <MoonIcon width={16} height={16} /> },
  { id: 'system', label: 'System', icon: <MonitorIcon width={16} height={16} /> },
]

export function ThemeToggle() {
  const { theme, resolved, setTheme } = useTheme()
  return (
    <Dropdown
      trigger={({ ref, ...props }) => (
        <IconButton ref={ref} label={`Theme: ${theme}. Change theme`} {...props}>
          {resolved === 'dark' ? <MoonIcon /> : <SunIcon />}
        </IconButton>
      )}
      items={options.map((o) => ({ id: o.id, label: o.id === theme ? `${o.label} (current)` : o.label, icon: o.icon, onSelect: () => setTheme(o.id) }))}
    />
  )
}
