import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LockIcon, MailIcon, UserIcon, CheckIcon } from '@/components/icons'
import { Button, Card, CardBody, Checkbox, FormField, Input, PasswordInput, Select, Textarea } from '@/components/ui'
import { NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { ACADEMIC_YEARS, isUsernameAvailable } from '@/services/profile'
import { getSignupTracks, type SignupTrack } from '@/services/signup'
import { email, matches, maxLength, minLength, phone, required, strongPassword, username as usernameRule } from '@/utils/validators'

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
  const [appliedTo, setAppliedTo] = useState<string[]>([])
  const [tracks, setTracks] = useState<SignupTrack[]>([])
  const [tracksUnavailable, setTracksUnavailable] = useState(false)

  // The track list is public (published tracks only) and is loaded before anyone signs in.
  useEffect(() => {
    if (invitedAsInstructor) return
    let alive = true
    getSignupTracks()
      .then((list) => {
        if (alive) setTracks(list)
      })
      .catch(() => {
        if (alive) setTracksUnavailable(true)
      })
    return () => {
      alive = false
    }
  }, [invitedAsInstructor])

  const form = useFormState(
    {
      fullName: '',
      username: '',
      email: '',
      password: '',
      confirm: '',
      phone: '',
      university: '',
      department: '',
      academicYear: '',
      // The ids of the tracks picked, comma separated. The questions are answered once below.
      trackIds: '',
      statement: '',
      experience: '',
      hasPrior: '',
      priorDetails: '',
      comments: '',
    },
    (v) => ({
      fullName: [required('Enter your full name'), minLength(2), maxLength(200)],
      username: [required('Choose a username'), usernameRule()],
      email: [required('Enter your email'), email()],
      password: [required('Choose a password'), strongPassword()],
      confirm: [required('Repeat your password'), matches(v.password)],
      // An invited instructor already has a record; these belong to students only.
      phone: invitedAsInstructor ? [] : [required('Enter your phone number'), phone()],
      university: invitedAsInstructor ? [] : [required('Enter your university'), minLength(2), maxLength(200)],
      department: [maxLength(200)],
      academicYear: invitedAsInstructor ? [] : [required('Select your academic year')],
      // The application questions only apply once at least one track is picked, and the whole
      // application can be skipped and done later from Browse tracks.
      statement: !invitedAsInstructor && v.trackIds ? [required('Tell the instructors why you want to join.'), maxLength(1000, 'Keep it under 1000 characters.')] : [],
      experience: !invitedAsInstructor && v.trackIds ? [required('Tell us about your experience.'), maxLength(1000, 'Keep it under 1000 characters.')] : [],
      hasPrior: !invitedAsInstructor && v.trackIds ? [required('Tell us whether you have joined a student activity before.')] : [],
      priorDetails:
        !invitedAsInstructor && v.trackIds && v.hasPrior === 'yes'
          ? [required('Tell us a bit about your previous student activity.'), maxLength(1000, 'Keep it under 1000 characters.')]
          : [],
      comments: [maxLength(1000, 'Keep it under 1000 characters.')],
    }),
  )

  const selectedIds = useMemo(() => (form.values.trackIds ? form.values.trackIds.split(',') : []), [form.values.trackIds])
  const selectedTracks = useMemo(() => tracks.filter((t) => selectedIds.includes(t.id)), [tracks, selectedIds])

  const toggleTrack = (id: string) => {
    const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    form.setValue('trackIds', next.join(','))
  }

  // Grouped by committee, in the order the database returns them.
  const grouped = useMemo(() => {
    const map = new Map<string, SignupTrack[]>()
    for (const t of tracks) {
      const key = t.category ?? 'Other'
      map.set(key, [...(map.get(key) ?? []), t])
    }
    return [...map.entries()]
  }, [tracks])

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
    const res = await signUp({
      email: v.email,
      password: v.password,
      fullName: v.fullName,
      username: handle,
      inviteToken,
      details: invitedAsInstructor
        ? undefined
        : { phone: v.phone, university: v.university, department: v.department, academicYear: v.academicYear },
      application:
        !invitedAsInstructor && selectedTracks.length > 0
          ? {
              trackIds: selectedTracks.map((t) => t.id),
              statement: v.statement,
              experience: v.experience,
              hasPriorActivity: v.hasPrior === 'yes',
              priorActivityDetails: v.hasPrior === 'yes' ? v.priorDetails : '',
              comments: v.comments,
            }
          : undefined,
    })
    if (res.error) setFormError(res.error)
    else if (res.needsConfirmation === false) return // signed in: the router moves on to the profile step
    else {
      setAppliedTo(selectedTracks.map((t) => t.title))
      setSentTo(v.email.trim())
    }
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
          {appliedTo.length > 0 && (
            <p className="text-sm text-fg-muted">
              Your application is saved with your answers for{' '}
              <strong className="text-fg">{appliedTo.join(', ')}</strong>. It goes to the instructors of {appliedTo.length > 1 ? 'those tracks' : 'that track'} as soon as you confirm your email.
            </p>
          )}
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

          {!invitedAsInstructor && (
            <>
              <div className="border-t border-border pt-4">
                <h2 className="text-base font-semibold text-fg">Your details</h2>
                <p className="mt-1 text-xs text-fg-muted">Instructors of a track you apply to can see these.</p>
              </div>
              <FormField label="Phone" hint="Include the country code." error={form.errors.phone} required>
                <Input type="tel" autoComplete="tel" inputMode="tel" {...form.field('phone')} />
              </FormField>
              <FormField label="University" error={form.errors.university} required>
                <Input autoComplete="organization" {...form.field('university')} />
              </FormField>
              <FormField label="Department or major" error={form.errors.department}>
                <Input {...form.field('department')} />
              </FormField>
              <FormField label="Academic year" error={form.errors.academicYear} required>
                <Select
                  placeholder="Select your year"
                  options={ACADEMIC_YEARS.map((y) => ({ value: y, label: y }))}
                  {...form.field('academicYear')}
                />
              </FormField>

              <div className="border-t border-border pt-4">
                <h2 className="text-base font-semibold text-fg">Apply to tracks</h2>
                <p className="mt-1 text-xs text-fg-muted">
                  Pick one or more tracks. You answer the questions once and the same answers go to every track you pick. You can also skip this and apply later from Browse tracks.
                </p>
              </div>
              {tracksUnavailable ? (
                <p className="rounded-md bg-surface-2 px-3 py-2.5 text-sm text-fg-muted">
                  The track list could not be loaded right now. You can still create your account and apply from Browse tracks afterwards.
                </p>
              ) : (
                <fieldset className="rounded-md border border-border">
                  <legend className="px-1 text-sm font-medium text-fg">
                    Tracks{selectedTracks.length > 0 && <span className="ms-1 text-fg-muted">({selectedTracks.length} selected)</span>}
                  </legend>
                  <div className="max-h-64 space-y-3 overflow-y-auto p-3">
                    {tracks.length === 0 && <p className="text-sm text-fg-muted">No published tracks right now.</p>}
                    {grouped.map(([category, list]) => (
                      <div key={category} className="space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">{category}</p>
                        {list.map((t) => (
                          <Checkbox
                            key={t.id}
                            label={t.title}
                            checked={selectedIds.includes(t.id)}
                            onChange={() => toggleTrack(t.id)}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </fieldset>
              )}
              {selectedTracks.length > 0 && (
                <div className="space-y-4 rounded-md border border-border bg-surface-2 p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-fg">Your application answers</h3>
                    <p className="mt-1 text-xs text-fg-muted">
                      These answers are sent to every track you picked: {selectedTracks.map((t) => t.title).join(', ')}.
                    </p>
                  </div>
                  <FormField label="Why do you want to join?" required error={form.errors.statement} hint={`${form.values.statement.trim().length}/1000`}>
                    <Textarea maxLength={1000} rows={5} {...form.field('statement')} />
                  </FormField>
                  <FormField label="Experience" required error={form.errors.experience} hint={`${form.values.experience.trim().length}/1000`}>
                    <Textarea maxLength={1000} rows={4} {...form.field('experience')} />
                  </FormField>
                  <FormField label="Have you ever joined a Student Activity before?" required error={form.errors.hasPrior}>
                    <Select
                      placeholder="Select an answer"
                      options={[
                        { value: 'yes', label: 'Yes' },
                        { value: 'no', label: 'No' },
                      ]}
                      {...form.field('hasPrior')}
                    />
                  </FormField>
                  {form.values.hasPrior === 'yes' && (
                    <FormField label="If yes, please tell us a bit about it" required error={form.errors.priorDetails} hint={`${form.values.priorDetails.trim().length}/1000`}>
                      <Textarea maxLength={1000} rows={3} {...form.field('priorDetails')} />
                    </FormField>
                  )}
                  {form.values.hasPrior === 'no' && (
                    <p className="text-xs text-fg-muted">Your answer was No, so this part is saved as N/A.</p>
                  )}
                  <FormField label="Any Comments/Question?" error={form.errors.comments} hint={`${form.values.comments.trim().length}/1000`}>
                    <Textarea maxLength={1000} rows={3} {...form.field('comments')} />
                  </FormField>
                  <p className="text-xs text-fg-muted">
                    Your answers are saved now and reach the instructors of {selectedTracks.length > 1 ? 'these tracks' : 'this track'} as soon as you confirm your email.
                  </p>
                </div>
              )}
            </>
          )}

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
