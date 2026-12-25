import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { LockIcon, MailIcon, UserIcon, CheckIcon } from '@/components/icons'
import { Badge, Button, Card, CardBody, CardHeader, FormField, Input, PasswordInput, Select, Textarea } from '@/components/ui'
import { NotConfiguredBanner } from '@/features/auth/AuthNoticeBanner'
import { useAuth } from '@/features/auth/AuthProvider'
import { useFormState } from '@/hooks/useFormState'
import { cn } from '@/lib/cn'
import { ACADEMIC_YEARS, isUsernameAvailable } from '@/services/profile'
import { getSignupTracks, lookupLegacyApplication, type LegacySignupApplication, type SignupTrack } from '@/services/signup'
import { formatDate } from '@/utils/format'
import { phoneDigits } from '@/utils/phone'
import { email, matches, maxLength, minLength, phone, required, strongPassword, username as usernameRule } from '@/utils/validators'

// Committees in the order they were announced; any other category sorts after them alphabetically.
// Kept local to this page: the sign-up flow must not change how the student catalog behaves.
const CATEGORY_ORDER = ['OC', 'Creative', 'AC']

/** The imported Google Form applications found for the phone number typed so far. */
type LegacyLookup =
  | { status: 'idle' | 'checking' | 'none'; applications: LegacySignupApplication[] }
  | { status: 'found'; applications: LegacySignupApplication[] }

/** The application answers, as they sit in the boxes on the page. */
type FormAnswers = { statement: string; experience: string; hasPrior: string; priorDetails: string; comments: string }

/**
 * Whether the student changed the answers the page filled in from their Google Form. With nothing
 * filled in, anything they wrote counts as their own. Only a change replaces the text on file.
 */
function answersChanged(values: FormAnswers, prefilled: FormAnswers | null): boolean {
  if (!prefilled) {
    return [values.statement, values.experience, values.hasPrior, values.comments].some((x) => x.trim() !== '')
  }
  return (
    values.statement.trim() !== prefilled.statement.trim() ||
    values.experience.trim() !== prefilled.experience.trim() ||
    values.hasPrior !== prefilled.hasPrior ||
    values.comments.trim() !== prefilled.comments.trim() ||
    (values.hasPrior === 'yes' && values.priorDetails.trim() !== prefilled.priorDetails.trim())
  )
}

function groupByCategory(tracks: SignupTrack[]): { category: string | null; tracks: SignupTrack[] }[] {
  const groups = new Map<string | null, SignupTrack[]>()
  for (const t of tracks) {
    const list = groups.get(t.category) ?? []
    list.push(t)
    groups.set(t.category, list)
  }
  const rank = (c: string | null): [number, string] => {
    if (c === null) return [2, '']
    const i = CATEGORY_ORDER.indexOf(c)
    return i === -1 ? [1, c.toLowerCase()] : [0, String(i).padStart(4, '0')]
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      const [ra, sa] = rank(a)
      const [rb, sb] = rank(b)
      return ra - rb || sa.localeCompare(sb)
    })
    .map(([category, list]) => ({ category, tracks: list }))
}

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
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  // Someone who applied through the old Google Form is recognised by their phone number, so the
  // page can show the application they already sent and pick the track for them.
  const [legacy, setLegacy] = useState<LegacyLookup>({ status: 'idle', applications: [] })
  // Track ids this page selected on the student's behalf, so removing one is not undone on the
  // next render and changing the phone can take back only what the page added itself.
  const autoSelected = useRef<string[]>([])
  const trackIdsRef = useRef('')
  // The answers the Google Form gave, as they were put in the boxes: the baseline that tells an
  // edit apart from text that was already there.
  const prefill = useRef<FormAnswers | null>(null)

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
      phone: '',
      university: '',
      academicYear: '',
      department: '',
      password: '',
      confirm: '',
      statement: '',
      experience: '',
      hasPrior: '',
      priorDetails: '',
      comments: '',
      // The ids of the tracks picked, comma separated. The questions are answered once above.
      trackIds: '',
    },
    (v) => {
      // A recognised applicant already answered these questions on the form. Blank keeps the
      // answers on file; as soon as they write anything, every question is required again so the
      // set they send is complete and can replace what the form said.
      const picked = v.trackIds ? v.trackIds.split(',').filter(Boolean) : []
      const imported = new Set(legacy.applications.map((a) => a.trackId))
      const alreadyOnFile = legacy.status === 'found' && picked.every((id) => imported.has(id))
      const answersRequired = !invitedAsInstructor && (!alreadyOnFile || answersChanged(v, prefill.current))
      return {
      fullName: [required('Enter your full name'), minLength(2), maxLength(200)],
      username: [required('Choose a username'), usernameRule()],
      email: [required('Enter your email'), email()],
      phone: invitedAsInstructor ? [] : [required('Enter your phone number'), phone()],
      // Asked here as well as on the profile page: the profile is complete from sign-up, so the
      // application for the picked tracks can be created as soon as the email is confirmed.
      university: invitedAsInstructor ? [] : [required('Enter your university.'), minLength(2, 'Enter the name of your university.'), maxLength(200)],
      academicYear: invitedAsInstructor ? [] : [required('Choose your academic year.')],
      department: [maxLength(200)],
      password: [required('Choose a password'), strongPassword()],
      confirm: [required('Repeat your password'), matches(v.password)],
      // Student sign-up requires every question in the Your application section, whether or not
      // the student chooses a track now. Instructor invites do not show this section.
      statement: answersRequired ? [required('Tell the instructors why you want to join.'), maxLength(2000, 'Keep it under 2000 characters.')] : [maxLength(2000, 'Keep it under 2000 characters.')],
      experience: answersRequired ? [required('Tell us about your experience.'), maxLength(2000, 'Keep it under 2000 characters.')] : [maxLength(2000, 'Keep it under 2000 characters.')],
      hasPrior: answersRequired ? [required('Tell us whether you have joined a student activity before.')] : [],
      priorDetails:
        !invitedAsInstructor && v.hasPrior === 'yes'
          ? [required('Tell us a bit about your previous student activity.'), maxLength(2000, 'Keep it under 2000 characters.')]
          : [],
      comments: answersRequired ? [required('Add a comment or question, or enter N/A.'), maxLength(2000, 'Keep it under 2000 characters.')] : [maxLength(2000, 'Keep it under 2000 characters.')],
      }
    },
  )
  // Latest values for the effects below, which must not re-run on every keystroke.
  const valuesRef = useRef(form.values)
  valuesRef.current = form.values

  // Look the phone number up once the student pauses: 10 digits are the shortest the claim can
  // match, so nothing is sent before that. A failed lookup leaves the page exactly as it was.
  const phoneValue = form.values.phone
  useEffect(() => {
    if (invitedAsInstructor) return
    if (phoneDigits(phoneValue).length < 10) {
      setLegacy({ status: 'idle', applications: [] })
      return
    }
    let alive = true
    setLegacy({ status: 'checking', applications: [] })
    const timer = setTimeout(() => {
      lookupLegacyApplication(phoneValue)
        .then((applications) => {
          if (alive) setLegacy({ status: applications.length > 0 ? 'found' : 'none', applications })
        })
        .catch(() => {
          if (alive) setLegacy({ status: 'none', applications: [] })
        })
    }, 500)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [phoneValue, invitedAsInstructor])

  trackIdsRef.current = form.values.trackIds
  const importedKey = legacy.applications.map((a) => a.trackId).join(',')

  // Put the imported track(s) in the picker. Only tracks this page added are ever taken back, so
  // a track the student picked themselves survives a change of phone number.
  useEffect(() => {
    const wanted =
      legacy.status === 'found' ? legacy.applications.map((a) => a.trackId).filter((id) => tracks.some((t) => t.id === id)) : []
    const previous = autoSelected.current
    if (wanted.join(',') === previous.join(',')) return
    autoSelected.current = wanted
    const current = trackIdsRef.current ? trackIdsRef.current.split(',').filter(Boolean) : []
    const kept = current.filter((id) => !previous.includes(id) || wanted.includes(id))
    const merged = [...new Set([...kept, ...wanted])]
    form.setValue('trackIds', merged.join(','))
  }, [legacy.status, importedKey, tracks])

  // A recognised applicant gets the answers they sent on the form put straight into the boxes, so
  // they see what the instructors already have and only change what they want to. A box they have
  // typed in themselves is left alone, and changing the phone number fills in the new person's
  // answers only while nothing has been touched.
  const prefillKey =
    legacy.status === 'found' ? legacy.applications.map((a) => `${a.trackId}@${a.submittedAt}`).join('|') : ''
  useEffect(() => {
    const first = legacy.status === 'found' ? legacy.applications[0] : undefined
    if (!first) return
    const next: FormAnswers = {
      statement: first.statement,
      experience: first.experience,
      hasPrior: first.hasPriorActivity === true ? 'yes' : first.hasPriorActivity === false ? 'no' : '',
      priorDetails: first.hasPriorActivity === true ? first.priorActivityDetails : '',
      comments: first.comments,
    }
    const current = valuesRef.current
    const previous = prefill.current
    const fields: (keyof FormAnswers)[] = ['statement', 'experience', 'hasPrior', 'priorDetails', 'comments']
    for (const field of fields) {
      const untouched = !previous || current[field].trim() === previous[field].trim()
      if (untouched && current[field] !== next[field]) form.setValue(field, next[field])
    }
    prefill.current = next
  }, [prefillKey])

  const groups = useMemo(() => groupByCategory(tracks), [tracks])
  const currentGroup = groups.find((g) => g.category === activeCategory) ?? groups[0]

  const selectedIds = useMemo(() => (form.values.trackIds ? form.values.trackIds.split(',') : []), [form.values.trackIds])
  const selectedTracks = useMemo(() => tracks.filter((t) => selectedIds.includes(t.id)), [tracks, selectedIds])

  // Mirrors the validation above, so the asterisks match what the form actually asks for: the
  // questions are optional only while the answers on file are kept as they are.
  const importedIds = useMemo(() => new Set(legacy.applications.map((a) => a.trackId)), [legacy])
  const answersOnFile = legacy.status === 'found' && selectedIds.every((id) => importedIds.has(id))
  const answersEdited = answersChanged(form.values, prefill.current)
  const questionsRequired = !invitedAsInstructor && (!answersOnFile || answersEdited)

  const toggleTrack = (id: string) => {
    // A closed track can only be taken out, never added: it is not taking new applications.
    if (!selectedIds.includes(id) && tracks.find((t) => t.id === id)?.status === 'closed') return
    const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]
    form.setValue('trackIds', next.join(','))
  }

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
    // A recognised applicant sends the answers the boxes hold, filled in from the form or edited by
    // them, because any extra track they pick needs them too. The flag says whether they changed
    // anything: an untouched set leaves every imported application with its own answers.
    const sendAnswers =
      legacy.status === 'found' || [v.statement, v.experience, v.hasPrior, v.comments].some((x) => x.trim() !== '')
    const answersWereEdited = answersChanged(v, prefill.current)
    const res = await signUp({
      email: v.email,
      password: v.password,
      fullName: v.fullName,
      username: handle,
      inviteToken,
      details: invitedAsInstructor ? undefined : { phone: v.phone, university: v.university, academicYear: v.academicYear, department: v.department },
      // The tracks always go with the sign-up so the confirmation email and the claim know which
      // ones were picked. The answers go whenever the boxes hold any (typed, or filled in from the
      // MSP form); answers_edited says whether the student changed them.
      application:
        !invitedAsInstructor && selectedTracks.length > 0
          ? {
              trackIds: selectedTracks.map((t) => t.id),
              ...(sendAnswers
                ? {
                    statement: v.statement,
                    experience: v.experience,
                    hasPriorActivity: v.hasPrior === 'yes',
                    priorActivityDetails: v.hasPrior === 'yes' ? v.priorDetails : '',
                    comments: v.comments,
                    answersEdited: answersWereEdited,
                  }
                : {}),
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
            If <strong className="text-fg">{sentTo}</strong> can be registered, we sent a confirmation link. Open it, then sign in.
          </p>
          {appliedTo.length > 0 && (
            <p className="text-sm text-fg-muted">
              Your answers are saved for <strong className="text-fg">{appliedTo.join(', ')}</strong>. They are sent to the
              instructors of {appliedTo.length > 1 ? 'those tracks' : 'that track'} as soon as you confirm your email.
            </p>
          )}
          {legacy.status === 'found' && (
            <p className="text-sm text-fg-muted">
              Your MSP form application moves to your account as soon as you confirm your email. You do not need to apply again.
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
          {invitedAsInstructor && (
            <p className="mt-1 text-sm text-fg-muted">
              You were invited as an instructor. Register with the email address the invitation was sent to, then sign in. Instructor access is granted
              automatically.
            </p>
          )}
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
          {!invitedAsInstructor && (
            <>
              <FormField label="Phone" hint="Include the country code. Instructors of a track you apply to can see it." error={form.errors.phone} required>
                <Input type="tel" autoComplete="tel" inputMode="tel" {...form.field('phone')} />
              </FormField>
              {legacy.status === 'found' && (
                <div role="status" className="rounded-md border border-border bg-surface-2 px-3 py-2.5 text-sm">
                  <p className="font-medium text-fg">You already applied through the MSP form</p>
                  <ul className="mt-1 space-y-0.5 text-fg-muted">
                    {legacy.applications.map((a) => (
                      <li key={`${a.trackId}-${a.submittedAt}`}>
                        {a.trackTitle}, applied {formatDate(a.submittedAt)}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-fg-muted">
                    Your {legacy.applications.length > 1 ? 'applications move' : 'application moves'} to your account automatically when you
                    confirm your email. The {legacy.applications.length > 1 ? 'tracks are' : 'track is'} already selected below; you can add
                    more or remove {legacy.applications.length > 1 ? 'them' : 'it'}. Your answers from the form are filled in below;
                    change anything you like there and what you send replaces them.
                  </p>
                </div>
              )}
              <FormField label="University" error={form.errors.university} required>
                <Input autoComplete="organization" {...form.field('university')} />
              </FormField>
              <FormField label="Academic year" error={form.errors.academicYear} required>
                <Select placeholder="Select your year" options={ACADEMIC_YEARS.map((y) => ({ value: y, label: y }))} {...form.field('academicYear')} />
              </FormField>
              <FormField label="Department or major" hint="Optional." error={form.errors.department}>
                <Input {...form.field('department')} />
              </FormField>
            </>
          )}
          <FormField label="Password" hint="At least 8 characters with a letter and a number." error={form.errors.password} required>
            <PasswordInput autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('password')} />
          </FormField>
          <FormField label="Confirm password" error={form.errors.confirm} required>
            <PasswordInput autoComplete="new-password" leadingIcon={<LockIcon width={16} height={16} />} {...form.field('confirm')} />
          </FormField>

          {!invitedAsInstructor && (
            <>
              <div className="border-t border-border pt-4">
                <h2 className="text-base font-semibold text-fg">Apply to tracks</h2>
                <p className="mt-1 text-xs text-fg-muted">
                  Pick every track you want to apply to. Your answers below are used for all of them. You can also skip choosing tracks now and apply later from Browse tracks.
                </p>
              </div>
              {tracksUnavailable ? (
                <p className="rounded-md bg-surface-2 px-3 py-2.5 text-sm text-fg-muted">
                  The track list could not be loaded right now. You can still create your account and apply from Browse tracks afterwards.
                </p>
              ) : tracks.length === 0 ? (
                <p className="rounded-md bg-surface-2 px-3 py-2.5 text-sm text-fg-muted">No tracks right now.</p>
              ) : (
                <div className="space-y-3">
                  {groups.length > 1 && (
                    <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist">
                      {groups.map((g) => {
                        const id = g.category ?? 'Other'
                        const active = currentGroup?.category === g.category
                        return (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setActiveCategory(g.category)}
                            className={cn(
                              '-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                              active ? 'border-brand text-brand-soft-fg dark:text-brand' : 'border-transparent text-fg-muted hover:text-fg',
                            )}
                          >
                            {id}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  <div className="space-y-3">
                    {currentGroup?.tracks.map((t) => {
                      const added = selectedIds.includes(t.id)
                      return (
                        <Card key={t.id}>
                          <CardHeader title={t.title} description={t.description || undefined} />
                          <CardBody>
                            <div className="flex items-center justify-between gap-2">
                              {added ? (
                                <Badge tone="success">Added</Badge>
                              ) : t.status === 'closed' ? (
                                <Badge tone="danger">Closed</Badge>
                              ) : (
                                <span className="text-xs text-fg-muted">{t.category ?? 'Track'}</span>
                              )}
                              {added ? (
                                <Button type="button" size="sm" variant="ghost" onClick={() => toggleTrack(t.id)}>
                                  Remove
                                </Button>
                              ) : t.status === 'closed' ? (
                                <span className="text-xs text-fg-muted">Not taking applications</span>
                              ) : (
                                <Button type="button" size="sm" variant="secondary" onClick={() => toggleTrack(t.id)}>
                                  Apply
                                </Button>
                              )}
                            </div>
                          </CardBody>
                        </Card>
                      )
                    })}
                  </div>
                  <p className="text-sm text-fg">
                    {selectedTracks.length === 0
                      ? 'No tracks picked yet.'
                      : `Applying to ${selectedTracks.length} track${selectedTracks.length > 1 ? 's' : ''}: ${selectedTracks.map((t) => t.title).join(', ')}`}
                  </p>
                </div>
              )}

              <div className="border-t border-border pt-4">
                <h2 className="text-base font-semibold text-fg">Your application</h2>
                {legacy.status === 'found' && (
                  <p className="mt-1 text-xs text-fg-muted">
                    These are the answers you sent on the MSP form, filled in for you. Change anything you like; what you send here
                    replaces what the form said.
                  </p>
                )}
              </div>
              <FormField label="Why do you want to join?" error={form.errors.statement} required={questionsRequired} hint={`${form.values.statement.trim().length}/2000`}>
                <Textarea maxLength={2000} rows={5} {...form.field('statement')} />
              </FormField>
              <FormField label="Experience" error={form.errors.experience} required={questionsRequired} hint={`${form.values.experience.trim().length}/2000`}>
                <Textarea maxLength={2000} rows={4} {...form.field('experience')} />
              </FormField>
              <FormField label="Have you ever joined a Student Activity before?" error={form.errors.hasPrior} required={questionsRequired}>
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
                <FormField label="If yes, please tell us a bit about it" required error={form.errors.priorDetails} hint={`${form.values.priorDetails.trim().length}/2000`}>
                  <Textarea maxLength={2000} rows={3} {...form.field('priorDetails')} />
                </FormField>
              )}
              {form.values.hasPrior === 'no' && (
                <p className="text-xs text-fg-muted">Your answer was No, so this part is saved as N/A.</p>
              )}
              <FormField label="Any Comments/Question?" error={form.errors.comments} required={questionsRequired} hint={`${questionsRequired ? 'Required. Enter N/A if you have no comment or question. ' : ''}${form.values.comments.trim().length}/2000`}>
                <Textarea maxLength={2000} rows={3} {...form.field('comments')} />
              </FormField>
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
