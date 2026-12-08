import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/App'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ThemeProvider } from '@/features/theme/ThemeProvider'
import { ToastProvider } from '@/features/toast/ToastProvider'

// The sign-up page reads published tracks through its own public RPC.
vi.mock('@/services/signup', () => ({
  getSignupTracks: vi.fn(async () => [
    { id: 't-front', title: 'Front-End', category: 'AC', description: 'Build the web' },
    { id: 't-pr', title: 'PR', category: 'OC', description: null },
    { id: 't-design', title: 'Graphic Design', category: 'Creative', description: null },
  ]),
}))

// Username availability goes through the app's own client, not the injected fake.
vi.mock('@/services/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/profile')>()
  return { ...actual, isUsernameAvailable: vi.fn(async () => true) }
})

type Captured = { email: string; password: string; options?: { data?: Record<string, string> } }

function fakeClient() {
  const signUpCalls: Captured[] = []
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signUp: vi.fn(async (payload: Captured) => {
        signUpCalls.push(payload)
        return { data: { session: null, user: {} }, error: null }
      }),
      signInWithPassword: vi.fn(async () => ({ data: {}, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
      resend: vi.fn(async () => ({ data: {}, error: null })),
      updateUser: vi.fn(async () => ({ data: {}, error: null })),
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(() => {
      const chain: Record<string, unknown> = {}
      const fn = () => chain
      Object.assign(chain, { select: fn, order: fn, eq: fn, in: fn, limit: fn, then: (r: (v: unknown) => void) => r({ data: [], error: null, count: 0 }) })
      return chain
    }),
  }
  return { client: client as unknown as SupabaseClient, signUpCalls }
}

function renderRegister(client: SupabaseClient) {
  const router = createMemoryRouter(routes, { initialEntries: ['/register'] })
  render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider client={client}>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  )
}

async function fillAccount(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText(/Full name/), 'New Student')
  await user.type(screen.getByLabelText(/Username/), 'new_student')
  await user.type(screen.getByLabelText(/^Email/), 'new.student@example.com')
  await user.type(screen.getByLabelText(/^Password/), 'Password123')
  await user.type(screen.getByLabelText(/Confirm password/), 'Password123')
  await user.type(screen.getByLabelText(/Phone/), '+20 100 555 0000')
  await user.type(screen.getByLabelText(/University/), 'Cairo University')
  await user.selectOptions(screen.getByLabelText(/Academic year/), 'Year 2')
}

describe('sign-up page: one application, every track the student picks', () => {
  it('sends the details and the answers once, for every selected track', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    // Published tracks are listed for someone with no account yet, grouped by committee.
    await waitFor(() => expect(screen.getByLabelText('Front-End')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Front-End'))
    await user.click(screen.getByLabelText('PR'))

    // The questions appear once, for both tracks.
    expect(screen.getByText(/sent to every track you picked/i)).toHaveTextContent('Front-End, PR')
    await user.type(screen.getByLabelText(/Why do you want to join/), 'I want to build things')
    await user.type(screen.getByLabelText(/^Experience/), 'Two years of side projects')
    await user.selectOptions(screen.getByLabelText(/Have you ever joined a Student Activity/), 'yes')
    await user.type(screen.getByLabelText(/If yes, please tell us a bit about it/), 'Student union board')
    await user.type(screen.getByLabelText(/Any Comments/), 'Thanks!')

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.track_ids).toBe('t-front,t-pr')
    expect(data.statement).toBe('I want to build things')
    expect(data.experience).toBe('Two years of side projects')
    expect(data.has_prior_activity).toBe('true')
    expect(data.prior_activity_details).toBe('Student union board')
    expect(data.comments).toBe('Thanks!')
    expect(data.phone).toBe('+20 100 555 0000')
    expect(data.university).toBe('Cairo University')
    expect(data.academic_year).toBe('Year 2')
    expect(data.username).toBe('new_student')

    // The confirmation screen says the application is saved for those tracks.
    await waitFor(() => expect(screen.getByText(/Check your email/)).toBeInTheDocument())
    expect(screen.getByText(/Front-End, PR/)).toBeInTheDocument()
  })

  it('lets a student create the account without applying yet', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await waitFor(() => expect(screen.getByLabelText('Front-End')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.track_ids).toBeUndefined()
    expect(data.statement).toBeUndefined()
    expect(data.phone).toBe('+20 100 555 0000')
  })
})
