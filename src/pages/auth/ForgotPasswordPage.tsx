import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MailIcon } from '@/components/icons'
import { Button, Card, CardBody, FormField, Input } from '@/components/ui'
import { NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { email, required } from '@/utils/validators'

export function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth()
  const [done, setDone] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const form = useFormState({ email: '' }, { email: [required('Enter your email'), email()] })

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    const res = await requestPasswordReset(v.email)
    if (res.error) setFormError(res.error)
    else setDone(true)
  })

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">Reset your password</h1>
          <p className="mt-1 text-sm text-fg-muted">Enter your account email and we will send you a reset link.</p>
        </div>
        <NotConfiguredBanner />
        {done ? (
          <p role="status" className="rounded-md bg-success-soft px-3 py-2.5 text-sm text-success">
            If an account exists for that email, a reset link is on its way. The link works once and expires soon.
          </p>
        ) : (
          <>
            {formError && (
              <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
                {formError}
              </p>
            )}
            <form onSubmit={onSubmit} noValidate className="space-y-4">
              <FormField label="Email" error={form.errors.email} required>
                <Input type="email" autoComplete="email" inputMode="email" leadingIcon={<MailIcon width={16} height={16} />} {...form.field('email')} />
              </FormField>
              <Button type="submit" fullWidth loading={form.submitting}>
                Send reset link
              </Button>
            </form>
          </>
        )}
        <p className="text-center text-sm">
          <Link to="/login" className="font-medium text-brand hover:underline">
            Back to sign in
          </Link>
        </p>
      </CardBody>
    </Card>
  )
}
