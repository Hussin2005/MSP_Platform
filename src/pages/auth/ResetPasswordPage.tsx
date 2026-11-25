import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LockIcon } from '@/components/icons'
import { Button, Card, CardBody, EmptyState, FormField, Input, Spinner } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { matches, required, strongPassword } from '@/utils/validators'

/** Opened from the emailed reset link. The link creates a short-lived recovery session; without it this page does nothing. */
export function ResetPasswordPage() {
  const { recovery, status, updatePassword } = useAuth()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useFormState({ password: '', confirm: '' }, (v) => ({
    password: [required('Choose a new password'), strongPassword()],
    confirm: [required('Repeat the new password'), matches(v.password)],
  }))

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    const res = await updatePassword(v.password)
    if (res.error) setFormError(res.error)
    else navigate('/login', { replace: true })
  })

  if (status === 'loading') {
    return (
      <Card>
        <CardBody className="flex justify-center p-8">
          <Spinner />
        </CardBody>
      </Card>
    )
  }

  if (!recovery) {
    return (
      <Card>
        <CardBody className="p-6 sm:p-8">
          <EmptyState
            title="This reset link is invalid or has expired"
            description="Request a new link and open it on this device."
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

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">Choose a new password</h1>
          <p className="mt-1 text-sm text-fg-muted">You will be signed out afterwards and can sign in with the new password.</p>
        </div>
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {formError}
          </p>
        )}
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField label="New password" hint="At least 8 characters with a letter and a number." error={form.errors.password} required>
            <Input type="password" autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('password')} />
          </FormField>
          <FormField label="Confirm new password" error={form.errors.confirm} required>
            <Input type="password" autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('confirm')} />
          </FormField>
          <Button type="submit" fullWidth loading={form.submitting}>
            Update password
          </Button>
        </form>
      </CardBody>
    </Card>
  )
}
