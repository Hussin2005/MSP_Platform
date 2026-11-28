import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MailIcon } from '@/components/icons'
import { Button, Card, CardBody, FormField, Input } from '@/components/ui'
import { NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { email, required } from '@/utils/validators'

/** Seconds this browser waits before asking for another email. The server also rate-limits per address. */
const COOLDOWN_SECONDS = 60

/**
 * Send the "confirm your email" link again. The page gives the same answer for every address, so it
 * cannot be used to find out whether someone has an account here.
 */
export function ResendConfirmationPage() {
  const { resendConfirmation } = useAuth()
  const [params] = useSearchParams()
  const [sent, setSent] = useState(false)
  const [wait, setWait] = useState(0)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useFormState({ email: params.get('email') ?? '' }, { email: [required('Enter your email'), email()] })

  useEffect(() => {
    if (wait <= 0) return
    const id = window.setTimeout(() => setWait(wait - 1), 1000)
    return () => window.clearTimeout(id)
  }, [wait])

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    const res = await resendConfirmation(v.email)
    if (res.error) {
      setFormError(res.error)
      return
    }
    setSent(true)
    setWait(COOLDOWN_SECONDS)
  })

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">Resend confirmation email</h1>
          <p className="mt-1 text-sm text-fg-muted">We will send a new confirmation link to your email address.</p>
        </div>
        <NotConfiguredBanner />
        {sent && (
          <p role="status" className="rounded-md bg-success-soft px-3 py-2.5 text-sm text-success">
            If that address belongs to an account that is not confirmed yet, a new confirmation link is on its way. Check your inbox and the spam folder, then open the link and press the button on the page.
          </p>
        )}
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {formError}
          </p>
        )}
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField label="Email" error={form.errors.email} required>
            <Input type="email" autoComplete="email" inputMode="email" leadingIcon={<MailIcon width={16} height={16} />} {...form.field('email')} />
          </FormField>
          <Button type="submit" fullWidth loading={form.submitting} disabled={wait > 0}>
            {wait > 0 ? `Send again in ${wait}s` : sent ? 'Send again' : 'Send confirmation email'}
          </Button>
        </form>
        <p className="text-center text-sm">
          <Link to="/login" className="font-medium text-brand hover:underline">
            Back to sign in
          </Link>
        </p>
      </CardBody>
    </Card>
  )
}
