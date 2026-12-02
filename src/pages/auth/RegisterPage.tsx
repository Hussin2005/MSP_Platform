import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LockIcon, MailIcon, UserIcon, CheckIcon } from '@/components/icons'
import { Button, Card, CardBody, FormField, Input, PasswordInput } from '@/components/ui'
import { NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { isUsernameAvailable } from '@/services/profile'
import { email, matches, maxLength, minLength, required, strongPassword, username as usernameRule } from '@/utils/validators'

export function RegisterPage() {
  const { signUp } = useAuth()
  const [searchParams] = useSearchParams()
  // The invitation email links to /register?invite=instructor. Only the role is in the URL, never
  // who was invited, so the link reveals nothing if it is forwarded. The role itself is still
  // granted by the database when the invited email confirms; this only changes the wording.
  const invitedAsInstructor = searchParams.get('invite') === 'instructor'
  const inviteToken = invitedAsInstructor ? searchParams.get('token') ?? undefined : undefined
  const [formError, setFormError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const form = useFormState(
    { fullName: '', username: '', email: '', password: '', confirm: '' },
    (v) => ({
      fullName: [required('Enter your full name'), minLength(2), maxLength(200)],
      username: [required('Choose a username'), usernameRule()],
      email: [required('Enter your email'), email()],
      password: [required('Choose a password'), strongPassword()],
      confirm: [required('Repeat your password'), matches(v.password)],
    }),
  )

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    const handle = v.username.trim().toLowerCase()
    try {
      if (!(await isUsernameAvailable(handle))) {
        setFormError('That username is already taken. Choose another one.')
        return
      }
    } catch {
      setFormError('Could not check the username right now. Please try again.')
      return
    }
    const res = await signUp({ email: v.email, password: v.password, fullName: v.fullName, username: handle, inviteToken })
    if (res.error) setFormError(res.error)
    else if (res.needsConfirmation === false) return // signed in: the router moves on to the profile step
    else setSentTo(v.email.trim())
  })

  if (sentTo) {
    return (
      <Card>
        <CardBody className="space-y-4 p-6 text-center sm:p-8">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-soft text-success">
            <CheckIcon />
          </span>
          <h1 className="text-2xl font-semibold text-fg">Check your email</h1>
          <p className="text-sm text-fg-muted">
            If <strong className="text-fg">{sentTo}</strong> can be registered, we sent a confirmation link. Open it, then sign in to finish your profile.
          </p>
          {invitedAsInstructor && (
            <p className="text-sm text-fg-muted">Sign in with this same email after confirming. Your instructor access is granted automatically.</p>
          )}
          <p className="text-sm text-fg-muted">
            Nothing arrived?{' '}
            <Link to={`/resend-confirmation?email=${encodeURIComponent(sentTo)}`} className="font-medium text-brand hover:underline">
              Send the confirmation email again
            </Link>
          </p>
          <Link to="/login" className="inline-block text-sm font-medium text-brand hover:underline">
            Back to sign in
          </Link>
        </CardBody>
      </Card>
    )
  }

  return (
    <Card>
      <CardBody className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-fg">
            {invitedAsInstructor ? 'Create your instructor account' : 'Create your student account'}
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {invitedAsInstructor
              ? 'You were invited as an instructor. Register with the email address the invitation was sent to, then sign in. Instructor access is granted automatically.'
              : 'Instructors are invited by an administrator and use the same page with their invited email.'}
          </p>
        </div>
        <NotConfiguredBanner />
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {formError}
          </p>
        )}
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormField label="Full name" error={form.errors.fullName} required>
            <Input autoComplete="name" leadingIcon={<UserIcon width={16} height={16} />} {...form.field('fullName')} />
          </FormField>
          <FormField label="Username" hint="Shown to everyone on the platform. 3 to 30 letters, numbers, dots or underscores. Must be unique." error={form.errors.username} required>
            <Input autoComplete="username" autoCapitalize="none" spellCheck={false} {...form.field('username')} />
          </FormField>
          <FormField label="Email" error={form.errors.email} required>
            <Input type="email" autoComplete="email" inputMode="email" leadingIcon={<MailIcon width={16} height={16} />} {...form.field('email')} />
          </FormField>
          <FormField label="Password" hint="At least 8 characters with a letter and a number." error={form.errors.password} required>
            <PasswordInput autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('password')} />
          </FormField>
          <FormField label="Confirm password" error={form.errors.confirm} required>
            <PasswordInput autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('confirm')} />
          </FormField>
          <Button type="submit" fullWidth loading={form.submitting}>
            Create account
          </Button>
        </form>
        <p className="text-center text-sm text-fg-muted">
          Already registered?{' '}
          <Link to="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </p>
      </CardBody>
    </Card>
  )
}
