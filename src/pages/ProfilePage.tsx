import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { Badge, Button, Card, CardBody, CardHeader, FormField, Input, Select, Skeleton } from '@/components/ui'
import { useAuth } from '@/features/auth/AuthProvider'
import { roleHome } from '@/features/auth/types'
import { useToast } from '@/features/toast/ToastProvider'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useFormState } from '@/hooks/useFormState'
import { ACADEMIC_YEARS, getMyProfile, saveProfile, type Profile } from '@/services/profile'
import { maxLength, minLength, phone, required, username as usernameRule } from '@/utils/validators'

function ProfileForm({ profile, onboarding }: { profile: Profile; onboarding: boolean }) {
  const { refreshContext, context } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  // Accounts from before usernames existed are sent here until they choose one.
  const needsUsername = !context?.username
  const form = useFormState(
    { fullName: profile.fullName, username: profile.username, phone: profile.phone, university: profile.university, department: profile.department, academicYear: profile.academicYear },
    {
      fullName: [required('Enter your full name'), minLength(2), maxLength(200)],
      username: [required('Choose a username'), usernameRule()],
      phone: [required('Enter your phone number'), phone()],
      university: [required('Enter your university'), maxLength(200)],
      department: [maxLength(200)],
      academicYear: [required('Select your academic year')],
    },
  )

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null)
    try {
      await saveProfile({ ...v, username: v.username.trim().toLowerCase() })
      await refreshContext()
      toast({ title: 'Profile saved', tone: 'success' })
      if ((onboarding || needsUsername) && context?.role) navigate(roleHome[context.role], { replace: true })
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not save your profile')
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger">
          {formError}
        </p>
      )}
      {needsUsername && !onboarding && (
        <p role="status" className="rounded-md bg-warning-soft px-3 py-2.5 text-sm text-fg">Choose a username to continue. It is what other people see on the platform.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Username" hint="Unique. 3 to 30 letters, numbers, dots or underscores." error={form.errors.username} required>
          <Input autoComplete="username" autoCapitalize="none" spellCheck={false} {...form.field('username')} />
        </FormField>
        <FormField label="Full name" error={form.errors.fullName} required>
          <Input autoComplete="name" {...form.field('fullName')} />
        </FormField>
        <FormField label="Phone" hint="Include the country code." error={form.errors.phone} required>
          <Input type="tel" autoComplete="tel" inputMode="tel" {...form.field('phone')} />
        </FormField>
        <FormField label="University" error={form.errors.university} required>
          <Input autoComplete="organization" {...form.field('university')} />
        </FormField>
        <FormField label="Academic year" error={form.errors.academicYear} required>
          <Select
            placeholder="Select your year"
            options={ACADEMIC_YEARS.map((y) => ({ value: y, label: y }))}
            {...form.field('academicYear')}
          />
        </FormField>
        <FormField label="Department or major" error={form.errors.department}>
          <Input {...form.field('department')} />
        </FormField>
      </div>
      <div className="flex justify-end">
        <Button type="submit" loading={form.submitting}>
          {onboarding ? 'Save and continue' : 'Save changes'}
        </Button>
      </div>
    </form>
  )
}

export function ProfilePage({ onboarding = false }: { onboarding?: boolean }) {
  const { context, email } = useAuth()
  const { data, loading, error } = useAsyncData(() => getMyProfile(context!.userId), [context?.userId])
  return (
    <>
      <PageHeader
        title={onboarding ? 'Complete your profile' : 'Your profile'}
        description={onboarding ? 'We need a few details before you can browse tracks and apply to tracks.' : 'Your personal information.'}
      />
      <Card className="max-w-3xl">
        <CardHeader
          title="Personal information"
          description={email ?? undefined}
          action={context?.role ? <Badge tone="brand" className="capitalize">{context.role}</Badge> : undefined}
        />
        <CardBody>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : error || !data ? (
            <p role="alert" className="text-sm text-danger">{error ?? 'Could not load your profile'}</p>
          ) : (
            <ProfileForm profile={data} onboarding={onboarding} />
          )}
        </CardBody>
      </Card>
    </>
  )
}
