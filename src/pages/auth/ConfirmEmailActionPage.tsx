import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { EmailOtpType } from '@supabase/supabase-js'
import { Button, Card, CardBody, EmptyState } from '@/components/ui'
import { getSupabase } from '@/services/supabase'

const ALLOWED_TYPES: Record<string, EmailOtpType> = {
  recovery: 'recovery',
  signup: 'signup',
  invite: 'invite',
  email_change: 'email_change',
  magiclink: 'magiclink',
}

/**
 * Landing page for emailed auth links (reset, confirm signup). Mail scanners fetch every link in an
 * email before a person ever clicks, which burns the one-time token in a direct verify URL. This
 * page is safe to prefetch: the token is only spent when a real person presses the button.
 */
export function ConfirmEmailActionPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const tokenHash = params.get('token_hash') ?? ''
  const type = ALLOWED_TYPES[params.get('type') ?? '']
  const next = params.get('next')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : type === 'recovery' ? '/reset-password' : '/login'
  const title = type === 'recovery' ? 'Reset your password' : 'Confirm your email'
  const cta = type === 'recovery' ? 'Continue to password reset' : 'Confirm email address'

  if (!tokenHash || !type) {
    return (
      <Card>
        <CardBody className="p-6 sm:p-8">
          <EmptyState
            title="This link is incomplete"
            description="Request a new email and open the link exactly as it appears."
            action={
              <Link to="/forgot-password" className="text-sm font-medium text-brand hover:underline">
                Request a new link
              </Link>
            }
          />
        </CardBody>
      </Card>
    )
  }

  const confirm = async () => {
    const client = getSupabase()
    if (!client) {
      setError('The app is not connected to the backend yet.')
      return
    }
    setBusy(true)
    setError(null)
    const { error: verifyError } = await client.auth.verifyOtp({ token_hash: tokenHash, type })
    if (verifyError) {
      setError('This link is invalid or has expired. Request a new one.')
      setBusy(false)
      return
    }
    if (type === 'recovery') {
      navigate(target, { replace: true })
      return
    }
    // Stay on this page: verifying signs the person in, and a redirect through the sign-in guards swaps whole layouts mid-render.
    setBusy(false)
    setDone(true)
  }

  if (done) {
    return (
      <Card>
        <CardBody className="space-y-5 p-6 sm:p-8">
          <div>
            <h1 className="text-2xl font-semibold text-fg">Email confirmed</h1>
            <p className="mt-1 text-sm text-fg-muted">Your email address is confirmed. Continue to finish setting up your account.</p>
          </div>
          <a href={target === '/login' ? '/' : target} className="inline-flex h-10 w-full items-center justify-center rounded-md border border-transparent bg-brand px-4 text-sm font-medium text-brand-fg hover:bg-brand-hover">
            Continue
          </a>
        </CardBody>
      </Card>
    )
  }

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">{title}</h1>
          <p className="mt-1 text-sm text-fg-muted">Press the button to finish. This keeps the emailed link safe from mail scanners.</p>
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {error}
          </p>
        )}
        <Button onClick={confirm} fullWidth loading={busy}>
          {cta}
        </Button>
      </CardBody>
    </Card>
  )
}
