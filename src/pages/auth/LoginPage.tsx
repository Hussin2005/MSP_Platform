import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { MailIcon, LockIcon } from '@/components/icons'
import { Button, Card, CardBody, FormField, Input, PasswordInput } from '@/components/ui'
import { AuthNoticeBanner, NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { email, required } from '@/utils/validators'

export function LoginPage() {
  const { signIn, signInWithPasskey } = useAuth()
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const passkeysSupported = typeof window !== 'undefined' && 'PublicKeyCredential' in window
  const navigate = useNavigate()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)
  const [unconfirmed, setUnconfirmed] = useState(false)
  const form = useFormState({ email: '', password: '' }, { email: [required('Enter your email'), email()], password: [required('Enter your password')] })

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    const res = await signIn(v.email, v.password)
    if (res.error) {
      setFormError(res.error)
      setUnconfirmed(Boolean(res.needsConfirmation))
      return
    }
    // The role-based redirect happens in <PublicOnly/> once the database role is loaded.
    const from = (location.state as { from?: string } | null)?.from
    navigate(from && from !== '/login' ? from : '/', { replace: true })
  })

  const onPasskey = async () => {
    setFormError(null)
    setUnconfirmed(false)
    setPasskeyBusy(true)
    const res = await signInWithPasskey()
    setPasskeyBusy(false)
    if (res.error) {
      setFormError(res.error)
      return
    }
    const from = (location.state as { from?: string } | null)?.from
    navigate(from && from !== '/login' ? from : '/', { replace: true })
  }

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">Sign in</h1>
          <p className="mt-1 text-sm text-fg-muted">Welcome back to MSP Platform.</p>
        </div>
        <AuthNoticeBanner />
        <NotConfiguredBanner />
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {formError}
          </p>
        )}
        {unconfirmed && (
          <p className="text-sm">
            <Link to={`/resend-confirmation?email=${encodeURIComponent(form.values.email.trim())}`} className="font-medium text-brand hover:underline">
              Send a new confirmation email
            </Link>
          </p>
        )}
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField label="Email" error={form.errors.email} required>
            <Input type="email" autoComplete="username" inputMode="email" leadingIcon={<MailIcon width={16} height={16} />} {...form.field('email')} />
          </FormField>
          <FormField label="Password" error={form.errors.password} required>
            <PasswordInput autoComplete="current-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('password')} />
          </FormField>
          <div className="flex justify-end">
            <Link to="/forgot-password" className="text-sm font-medium text-brand hover:underline">
              Forgot password?
            </Link>
          </div>
          <Button type="submit" fullWidth loading={form.submitting}>
            Sign in
          </Button>
        </form>
        {passkeysSupported && (
          <Button type="button" variant="secondary" fullWidth loading={passkeyBusy} onClick={() => void onPasskey()}>
            Sign in with a passkey
          </Button>
        )}
        <p className="text-center text-sm text-fg-muted">
          New student?{' '}
          <Link to="/register" className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </p>
        <p className="text-center text-sm text-fg-muted">
          Did not get the confirmation email?{' '}
          <Link to="/resend-confirmation" className="font-medium text-brand hover:underline">
            Send it again
          </Link>
        </p>
      </CardBody>
    </Card>
  )
}
