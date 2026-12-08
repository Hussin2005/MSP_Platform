import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/App'
import { AuthProvider, PASSKEY_TIMEOUT_MESSAGE, PASSKEY_TIMEOUT_MS, friendlyAuthError, parseContext, withPasskeyTimeout } from '@/features/auth/AuthProvider'
import { getNavGroups } from '@/features/navigation/navConfig'
import { ThemeProvider } from '@/features/theme/ThemeProvider'
import { ToastProvider } from '@/features/toast/ToastProvider'

// The availability check goes through the app's own database client, not the injected auth fake.
vi.mock('@/services/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/profile')>()
  return { ...actual, isUsernameAvailable: vi.fn(async (u: string) => u !== 'taken_name') }
})

type Listener = (event: string, session: unknown) => void

/** A tiny in-memory stand-in for the Supabase client. Only what the auth layer calls. */
function fakeClient(opts: { session?: { user: { id: string; email: string } } | null; context?: unknown; rpcError?: boolean } = {}) {
  let listener: Listener = () => {}
  let session = opts.session ?? null
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session } })),
      onAuthStateChange: vi.fn((cb: Listener) => {
        listener = cb
        return { data: { subscription: { unsubscribe: vi.fn() } } }
      }),
      signInWithPassword: vi.fn(async ({ password }: { email: string; password: string }) => {
        if (password === 'Unconfirmed1') return { data: {}, error: { message: 'Email not confirmed', code: 'email_not_confirmed', status: 400 } }
        if (password !== 'Correct-pass1') return { data: {}, error: { message: 'Invalid login credentials', code: 'invalid_credentials', status: 400 } }
        session = { user: { id: 'u1', email: 'a@b.co' } }
        listener('SIGNED_IN', session)
        return { data: { session }, error: null }
      }),
      signUp: vi.fn(async () => ({ data: { session: null, user: {} }, error: null })),
      signInWithPasskey: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => {
        session = null
        listener('SIGNED_OUT', null)
        return { error: null }
      }),
      resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
      resend: vi.fn(async () => ({ data: {}, error: null })),
      updateUser: vi.fn(async () => ({ data: {}, error: null })),
    },
    rpc: vi.fn(async (name: string) => {
      if (name !== 'my_context') return { data: null, error: null }
      if (opts.rpcError) return { data: null, error: { message: 'JWT expired', code: 'PGRST303' } }
      return { data: opts.context ?? null, error: null }
    }),
    from: vi.fn(() => {
      const chain: Record<string, unknown> = {}
      const fn = () => chain
      Object.assign(chain, { select: fn, order: fn, eq: fn, in: fn, limit: fn, then: (r: (v: unknown) => void) => r({ data: [], error: null, count: 0 }) })
      return chain
    }),
  }
  return { client: client as unknown as SupabaseClient, raw: client, emit: (e: string, s: unknown) => listener(e, s), setSession: (s: typeof session) => (session = s) }
}

const ctx = (role: string, extra: Record<string, unknown> = {}) => ({ user_id: 'u1', full_name: 'Test User', username: 'test_user', is_active: true, profile_completed: true, roles: [role], role, ...extra })

function renderAt(path: string, client: SupabaseClient) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider client={client}>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  )
  return router
}

const signedIn = { user: { id: 'u1', email: 'a@b.co' } }

beforeEach(() => localStorage.clear())

describe('protected routes', () => {
  it('sends signed-out visitors to /login', async () => {
    const f = fakeClient()
    const router = renderAt('/admin/users', f.client)
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(router.state.location.pathname).toBe('/login')
  })

  it('redirects / to the role dashboard', async () => {
    for (const [role, path] of [['admin', '/admin'], ['instructor', '/instructor'], ['student', '/student']] as const) {
      const f = fakeClient({ session: signedIn, context: ctx(role) })
      const router = renderAt('/', f.client)
      await waitFor(() => expect(router.state.location.pathname).toBe(path))
    }
  })

  it('blocks a student from admin pages and shows the forbidden screen', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student') })
    const router = renderAt('/admin/users', f.client)
    await screen.findByText('You do not have access to this page')
    expect(router.state.location.pathname).toBe('/forbidden')
  })

  it('blocks an instructor from admin and student pages', async () => {
    for (const p of ['/admin', '/student', '/student/catalog']) {
      const f = fakeClient({ session: signedIn, context: ctx('instructor') })
      const router = renderAt(p, f.client)
      await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
    }
  })

  it('blocks admins from the student area too (role-specific)', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('admin') })
    const router = renderAt('/student', f.client)
    await waitFor(() => expect(router.state.location.pathname).toBe('/forbidden'))
  })

  it('sends a student with an incomplete profile to complete-profile', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student', { profile_completed: false }) })
    const router = renderAt('/student/catalog', f.client)
    await waitFor(() => expect(router.state.location.pathname).toBe('/complete-profile'))
  })

  it('sends anyone without a username to their profile until they choose one', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('instructor', { username: null }) })
    const router = renderAt('/instructor', f.client)
    await waitFor(() => expect(router.state.location.pathname).toBe('/profile'))
    const g = fakeClient({ session: signedIn, context: ctx('student', { username: null, profile_completed: false }) })
    const router2 = renderAt('/student/catalog', g.client)
    await waitFor(() => expect(router2.state.location.pathname).toBe('/complete-profile'))
  })

  it('lets signed-in users skip the login page', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student') })
    const router = renderAt('/login', f.client)
    await waitFor(() => expect(router.state.location.pathname).toBe('/student'))
  })

  it('shows only the links for the role', () => {
    const labels = (r: 'admin' | 'instructor' | 'student') => getNavGroups(r).flatMap((g) => g.items.map((i) => i.label))
    expect(labels('admin')).toContain('Users')
    expect(labels('student')).not.toContain('Users')
    expect(labels('instructor')).not.toContain('Users')
    expect(labels('student')).toContain('Browse tracks')
  })
})

describe('session handling', () => {
  it('signs out and shows a notice when the session ends (expiry)', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student') })
    const router = renderAt('/student', f.client)
    await screen.findByRole('heading', { name: /Welcome/ })
    await act(async () => f.emit('SIGNED_OUT', null))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeInTheDocument()
  })

  it('does not call a manual sign-out an expiry', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student') })
    renderAt('/student', f.client)
    await screen.findByRole('heading', { name: /Welcome/ })
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))
    await screen.findByRole('heading', { name: 'Sign in' })
    expect(screen.queryByText('Your session has ended. Please sign in again.')).not.toBeInTheDocument()
    expect(screen.getByText('You have been signed out.')).toBeInTheDocument()
  })

  it('signs a deactivated account out immediately', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student', { is_active: false }) })
    const router = renderAt('/student', f.client)
    await waitFor(() => expect(f.raw.auth.signOut).toHaveBeenCalled())
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByText('This account has been deactivated. Contact an administrator.')).toBeInTheDocument()
  })

  it('signs out when the token is rejected by the database', async () => {
    const f = fakeClient({ session: signedIn, rpcError: true })
    const router = renderAt('/student', f.client)
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('treats a missing profile as not signed in', () => {
    expect(parseContext(null)).toBeNull()
    expect(parseContext({ user_id: 5 })).toBeNull()
    expect(parseContext({ user_id: 'x', roles: ['admin', 'root'], role: 'root', is_active: true })).toMatchObject({ roles: ['admin'], role: null })
  })

  it('reads the platform-owner flag from the database context, defaulting to false', () => {
    expect(parseContext({ user_id: 'x', roles: ['admin'], role: 'admin', is_active: true, is_owner: true })).toMatchObject({ isOwner: true })
    expect(parseContext({ user_id: 'x', roles: ['admin'], role: 'admin', is_active: true })).toMatchObject({ isOwner: false })
  })
})

describe('login', () => {
  it('shows a generic error for wrong credentials (no account probing)', async () => {
    const f = fakeClient()
    renderAt('/login', f.client)
    await userEvent.type(await screen.findByLabelText(/Email/), 'a@b.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'wrong-pass1')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
  })

  it('validates empty fields without calling the server', async () => {
    const f = fakeClient()
    renderAt('/login', f.client)
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter your email')).toBeInTheDocument()
    expect(f.raw.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('signs in and lands on the role dashboard', async () => {
    const f = fakeClient({ context: ctx('instructor') })
    const router = renderAt('/login', f.client)
    await userEvent.type(await screen.findByLabelText(/Email/), 'a@b.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Correct-pass1')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/instructor'))
  })

  it('maps backend errors to friendly messages', () => {
    expect(friendlyAuthError({ code: 'email_not_confirmed' })).toMatch(/confirm your email/i)
    expect(friendlyAuthError({ code: 'user_banned' })).toMatch(/deactivated/i)
    expect(friendlyAuthError({ status: 429 })).toMatch(/too many/i)
    expect(friendlyAuthError({ message: 'boom' })).toBe('Something went wrong. Please try again.')
  })
})


/** The details the sign-up page asks for next to the account fields, so the profile is complete from sign-up. */
async function fillStudentDetails() {
  await userEvent.type(await screen.findByLabelText(/^Phone/), '+20 100 555 0000')
  await userEvent.type(screen.getByLabelText(/^University/), 'Cairo University')
  await userEvent.selectOptions(screen.getByLabelText(/^Academic year/), 'Year 2')
}

async function fillApplicationQuestions() {
  await userEvent.type(screen.getByLabelText(/Why do you want to join/), 'I want to contribute')
  await userEvent.type(screen.getByLabelText(/^Experience/), 'Personal projects')
  await userEvent.selectOptions(screen.getByLabelText(/Have you ever joined a Student Activity/), 'no')
  await userEvent.type(screen.getByLabelText(/Any Comments/), 'N/A')
}

describe('registration', () => {
  it('checks password strength and confirmation', async () => {
    const f = fakeClient()
    renderAt('/register', f.client)
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sara Ali')
    await userEvent.type(screen.getByLabelText(/^Email/), 'sara@x.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'short')
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'different')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Use at least 8 characters with a letter and a number')).toBeInTheDocument()
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument()
    expect(f.raw.auth.signUp).not.toHaveBeenCalled()
  })

  it('refuses a username that is already taken and does not create the account', async () => {
    const f = fakeClient()
    renderAt('/register', f.client)
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sara Ali')
    await userEvent.type(screen.getByLabelText(/^Username/), 'taken_name')
    await userEvent.type(screen.getByLabelText(/^Email/), 'sara@x.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Good-pass1')
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'Good-pass1')
    await fillStudentDetails()
    await fillApplicationQuestions()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText(/username is already taken/i)).toBeInTheDocument()
    expect(f.raw.auth.signUp).not.toHaveBeenCalled()
  })

  it('says instructor registration when the invitation link is opened', async () => {
    const f = fakeClient()
    renderAt('/register?invite=instructor', f.client)
    expect(await screen.findByRole('heading', { name: 'Create your instructor account' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Create your student account' })).not.toBeInTheDocument()
    expect(screen.getByText(/You were invited as an instructor/i)).toBeInTheDocument()
  })

  it('keeps the student wording on the plain registration page', async () => {
    const f = fakeClient()
    renderAt('/register', f.client)
    expect(await screen.findByRole('heading', { name: 'Create your student account' })).toBeInTheDocument()
  })

  it('sends the details the page collects (never a role) and asks to confirm the email', async () => {
    const f = fakeClient()
    renderAt('/register', f.client)
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sara Ali')
    await userEvent.type(screen.getByLabelText(/^Username/), 'Sara_Ali')
    await userEvent.type(screen.getByLabelText(/^Email/), 'sara@x.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Good-pass1')
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'Good-pass1')
    await fillStudentDetails()
    await fillApplicationQuestions()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByRole('heading', { name: 'Check your email' })
    const arg = (f.raw.auth.signUp.mock.calls as unknown as unknown[][])[0][0] as { options: { data: Record<string, unknown> } }
    expect(Object.keys(arg.options.data)).toEqual(['full_name', 'username', 'phone', 'university', 'academic_year', 'department'])
    expect(arg.options.data.username).toBe('sara_ali')
    expect(arg.options.data.phone).toBe('+20 100 555 0000')
    expect(arg.options.data.university).toBe('Cairo University')
    expect(arg.options.data.academic_year).toBe('Year 2')
    // No track was picked, so no application travels with the signup, and the role is never sent.
    expect(arg.options.data.track_ids).toBeUndefined()
    expect(arg.options.data.role).toBeUndefined()
  })
})

function stubConfirm(f: ReturnType<typeof fakeClient>, result: boolean) {
  const rpc = f.raw.rpc as unknown as { getMockImplementation: () => (n: string, a?: unknown) => unknown; mockImplementation: (fn: (n: string, a?: unknown) => unknown) => void }
  const base = rpc.getMockImplementation()
  rpc.mockImplementation(async (name, args) => (name === 'confirm_invited_signup' ? { data: result, error: null } : base(name, args)))
}

describe('instructor invitation registration', () => {
  async function fill() {
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sara Ali')
    await userEvent.type(screen.getByLabelText(/^Username/), 'Sara_Ali')
    await userEvent.type(screen.getByLabelText(/^Email/), 'sara@x.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Correct-pass1')
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'Correct-pass1')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
  }

  it('confirms the email with the invitation token and signs in, with no second confirmation step', async () => {
    const f = fakeClient()
    stubConfirm(f, true)
    renderAt('/register?invite=instructor&token=' + 'a'.repeat(64), f.client)
    await fill()
    await waitFor(() => expect(f.raw.auth.signInWithPassword).toHaveBeenCalled())
    expect(f.raw.rpc).toHaveBeenCalledWith('confirm_invited_signup', { _email: 'sara@x.co', _token: 'a'.repeat(64) })
    expect(screen.queryByRole('heading', { name: 'Check your email' })).not.toBeInTheDocument()
  })

  it('falls back to the normal confirmation email when the token is not accepted', async () => {
    const f = fakeClient()
    stubConfirm(f, false)
    renderAt('/register?invite=instructor&token=' + 'b'.repeat(64), f.client)
    await fill()
    await screen.findByRole('heading', { name: 'Check your email' })
  })

  it('never calls the confirm function on plain student registration', async () => {
    const f = fakeClient()
    renderAt('/register', f.client)
    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sara Ali')
    await userEvent.type(screen.getByLabelText(/^Username/), 'Sara_Ali')
    await userEvent.type(screen.getByLabelText(/^Email/), 'sara@x.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Correct-pass1')
    await userEvent.type(screen.getByLabelText(/Confirm password/), 'Correct-pass1')
    await fillStudentDetails()
    await fillApplicationQuestions()
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await screen.findByRole('heading', { name: 'Check your email' })
    expect(f.raw.rpc).not.toHaveBeenCalledWith('confirm_invited_signup', expect.anything())
  })
})

describe('password reset', () => {
  it('gives the same answer for any email', async () => {
    const f = fakeClient()
    renderAt('/forgot-password', f.client)
    await userEvent.type(await screen.findByLabelText(/Email/), 'nobody@x.co')
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByText(/If an account exists for that email/)).toBeInTheDocument()
  })

  it('rejects the reset page without a recovery session', async () => {
    const f = fakeClient()
    renderAt('/reset-password', f.client)
    expect(await screen.findByText('This reset link is invalid or has expired')).toBeInTheDocument()
  })

  it('updates the password with a recovery session, then signs out', async () => {
    const f = fakeClient({ session: signedIn, context: ctx('student') })
    const router = renderAt('/reset-password', f.client)
    await waitFor(() => expect(f.raw.auth.getSession).toHaveBeenCalled())
    await act(async () => f.emit('PASSWORD_RECOVERY', signedIn))
    await userEvent.type(await screen.findByLabelText(/^New password/), 'Brand-new1')
    await userEvent.type(screen.getByLabelText(/Confirm new password/), 'Brand-new1')
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }))
    await waitFor(() => expect(f.raw.auth.updateUser).toHaveBeenCalledWith({ password: 'Brand-new1' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(await screen.findByText(/Password updated/)).toBeInTheDocument()
  })
})

describe('resend confirmation and password visibility', () => {
  it('gives the same answer for any address and calls the resend endpoint', async () => {
    const f = fakeClient()
    renderAt('/resend-confirmation', f.client)
    await userEvent.type(await screen.findByLabelText(/Email/), 'nobody@x.co')
    await userEvent.click(screen.getByRole('button', { name: 'Send confirmation email' }))
    expect(await screen.findByText(/If that address belongs to an account that is not confirmed yet/)).toBeInTheDocument()
    expect(f.raw.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'nobody@x.co' })
  })

  it('offers the resend link when sign-in fails because the email is not confirmed', async () => {
    const f = fakeClient()
    renderAt('/login', f.client)
    await userEvent.type(await screen.findByLabelText(/Email/), 'a@b.co')
    await userEvent.type(screen.getByLabelText(/^Password/), 'Unconfirmed1')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    const link = await screen.findByRole('link', { name: 'Send a new confirmation email' })
    expect(link).toHaveAttribute('href', '/resend-confirmation?email=a%40b.co')
  })

  it('shows and hides the typed password', async () => {
    const f = fakeClient()
    renderAt('/login', f.client)
    const input = await screen.findByLabelText(/^Password/)
    expect(input).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input).toHaveAttribute('type', 'password')
  })
})

describe('passkey sign-in', () => {
  it('stops waiting for a prompt that never answers', async () => {
    vi.useFakeTimers()
    try {
      const pending = withPasskeyTimeout(new Promise(() => {}), PASSKEY_TIMEOUT_MS)
      await vi.advanceTimersByTimeAsync(PASSKEY_TIMEOUT_MS)
      await expect(pending).resolves.toBe('timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes an answer through before the deadline', async () => {
    await expect(withPasskeyTimeout(Promise.resolve({ error: null }), 5_000)).resolves.toEqual({ error: null })
  })

  it('turns the passkey button off and says what happened when nothing comes back', async () => {
    vi.stubGlobal('PublicKeyCredential', class {})
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const f = fakeClient()
      f.raw.auth.signInWithPasskey.mockImplementation(() => new Promise(() => {}))
      renderAt('/login', f.client)
      const button = await screen.findByRole('button', { name: /Sign in with a passkey/ })
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.click(button)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PASSKEY_TIMEOUT_MS)
      })
      expect(await screen.findByText(PASSKEY_TIMEOUT_MESSAGE)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Sign in with a passkey/ })).not.toBeDisabled()
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })
})
