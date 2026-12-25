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
    { id: 't-pr', title: 'PR', category: 'OC', description: null, status: 'published' },
    { id: 't-design', title: 'Graphic Design', category: 'Creative', description: 'Make things look good', status: 'published' },
    { id: 't-front', title: 'Front-End', category: 'AC', description: null, status: 'published' },
  ]),
  // These students are not in the imported Google Form list, so the phone lookup finds nothing.
  lookupLegacyApplication: vi.fn(async () => []),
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
  await user.type(screen.getByLabelText(/^Username/), 'new_student')
  await user.type(screen.getByLabelText(/^Email/), 'new.student@example.com')
  await user.type(screen.getByLabelText(/^Phone/), '+20 100 555 0000')
  await user.type(screen.getByLabelText(/^University/), 'Cairo University')
  await user.selectOptions(screen.getByLabelText(/^Academic year/), 'Year 2')
  await user.type(screen.getByLabelText(/^Password/), 'Password123')
  await user.type(screen.getByLabelText(/Confirm password/), 'Password123')
}

async function answerQuestions(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/Why do you want to join/), 'I want to build things')
  await user.type(screen.getByLabelText(/^Experience/), 'Two years of side projects')
  await user.selectOptions(screen.getByLabelText(/Have you ever joined a Student Activity/), 'yes')
  await user.type(screen.getByLabelText(/If yes, please tell us a bit about it/), 'Student union board')
  await user.type(screen.getByLabelText(/Any Comments/), 'Thanks!')
}

describe('sign-up page: answer once, apply to several tracks', () => {
  it('sends the phone and the answers once, for every track picked', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await answerQuestions(user)

    // The same browse section the student catalog uses: one committee at a time.
    await user.click(await screen.findByRole('button', { name: 'Apply' }))
    await user.click(screen.getByRole('tab', { name: 'Creative' }))
    await user.click(await screen.findByRole('button', { name: 'Apply' }))
    expect(screen.getByText(/Applying to 2 tracks: PR, Graphic Design/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.track_ids).toBe('t-pr,t-design')
    expect(data.statement).toBe('I want to build things')
    expect(data.experience).toBe('Two years of side projects')
    expect(data.has_prior_activity).toBe('true')
    expect(data.prior_activity_details).toBe('Student union board')
    expect(data.comments).toBe('Thanks!')
    expect(data.phone).toBe('+20 100 555 0000')
    expect(data.username).toBe('new_student')
    // The whole profile is collected here, so the application can be created at confirmation.
    expect(data.university).toBe('Cairo University')
    expect(data.academic_year).toBe('Year 2')
    expect(data.role).toBeUndefined()

    await waitFor(() => expect(screen.getByText(/Check your email/)).toBeInTheDocument())
    expect(screen.getByText(/PR, Graphic Design/)).toBeInTheDocument()
  })

  it('shows the track picker before the application questions', async () => {
    const { client } = fakeClient()
    renderRegister(client)

    const tracksHeading = await screen.findByRole('heading', { name: 'Apply to tracks' })
    const applicationHeading = screen.getByRole('heading', { name: 'Your application' })
    // Node.compareDocumentPosition bit 4 means the argument comes after this node.
    expect(tracksHeading.compareDocumentPosition(applicationHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(/Your answers below are used for all of them/)).toBeInTheDocument()
  })

  it('requires every visible application question before sign-up, even when no track is selected', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await screen.findByRole('tab', { name: 'OC' })
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(signUpCalls).toHaveLength(0)
    expect(await screen.findByText('Tell the instructors why you want to join.')).toBeInTheDocument()
    expect(screen.getByText('Tell us about your experience.')).toBeInTheDocument()
    expect(screen.getByText('Tell us whether you have joined a student activity before.')).toBeInTheDocument()
    expect(screen.getByText('Add a comment or question, or enter N/A.')).toBeInTheDocument()
  })

  it('lets a student create the account without applying to a track after answering all questions', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await answerQuestions(user)
    await screen.findByRole('tab', { name: 'OC' })
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.track_ids).toBeUndefined()
    expect(data.statement).toBeUndefined()
    expect(data.phone).toBe('+20 100 555 0000')
  })
})
