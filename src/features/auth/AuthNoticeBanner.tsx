import { AlertIcon, CheckIcon, InfoIcon } from '@/components/icons'
import { useAuth } from './AuthProvider'

const notices = {
  expired: { tone: 'warning', text: 'Your session has ended. Please sign in again.' },
  deactivated: { tone: 'warning', text: 'This account has been deactivated. Contact an administrator.' },
  'no-profile': { tone: 'warning', text: 'We could not load your account. Please try again or contact an administrator.' },
  'password-updated': { tone: 'success', text: 'Password updated. Sign in with your new password.' },
  'signed-out': { tone: 'info', text: 'You have been signed out.' },
} as const

export function AuthNoticeBanner() {
  const { notice } = useAuth()
  if (!notice) return null
  const n = notices[notice]
  const Icon = n.tone === 'success' ? CheckIcon : n.tone === 'warning' ? AlertIcon : InfoIcon
  const color = n.tone === 'success' ? 'bg-success-soft text-success' : n.tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-brand-soft text-brand-soft-fg'
  return (
    <div role="status" className={`mb-4 flex items-start gap-2 rounded-md px-3 py-2.5 text-sm ${color}`}>
      <Icon width={18} height={18} className="mt-0.5 shrink-0" />
      <span>{n.text}</span>
    </div>
  )
}

export function NotConfiguredBanner() {
  const { configured } = useAuth()
  if (configured) return null
  return (
    <div role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2.5 text-sm text-warning">
      The app is not connected to the backend yet. Set <code className="font-mono">VITE_SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> (see README).
    </div>
  )
}
