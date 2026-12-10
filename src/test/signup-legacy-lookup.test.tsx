import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/App'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ThemeProvider } from '@/features/theme/ThemeProvider'
import { ToastProvider } from '@/features/toast/ToastProvider'
import { lookupLegacyApplication } from '@/services/signup'

vi.mock('@/services/signup', () => ({
  getSignupTracks: vi.fn(async () => [
    { id: 't-pr', title: 'PR', category: 'OC', description: null },
    { id: 't-design', title: 'Graphic Design', category: 'Creative', description: null },
    { id: 't-front', title: 'Front-End', category: 'AC', description: null },
  ]),
  lookupLegacyApplication: vi.fn(async () => []),
}))

vi.mock('@/services/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/profile')>()
  return { ...actual, isUsernameAvailable: vi.fn(async () => true) }
})

const lookup = vi.mocked(lookupLegacyApplication)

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

async function fillAccount(user: ReturnType<typeof userEvent.setup>, phone = '+20 100 555 0000') {
  await user.type(await screen.findByLabelText(/Full name/), 'New Student')
  await user.type(screen.getByLabelText(/^Username/), 'new_student')
  await user.type(screen.getByLabelText(/^Email/), 'new.student@example.com')
  await user.type(screen.getByLabelText(/^Phone/), phone)
  await user.type(screen.getByLabelText(/^University/), 'Cairo University')
  await user.selectOptions(screen.getByLabelText(/^Academic year/), 'Year 2')
  await user.type(screen.getByLabelText(/^Password/), 'Password123')
  await user.type(screen.getByLabelText(/Confirm password/), 'Password123')
}

describe('sign-up page: a phone number from the imported MSP form', () => {
  beforeEach(() => {
    lookup.mockReset()
    lookup.mockResolvedValue([])
  })

  it('shows the imported application and preselects its track', async () => {
    lookup.mockResolvedValue([{ trackId: 't-design', trackTitle: 'Graphic Design', submittedAt: '2026-03-12T10:00:00Z' }])
    const user = userEvent.setup()
    const { client } = fakeClient()
    renderRegister(client)

    await fillAccount(user)

    expect(await screen.findByText(/You already applied through the MSP form/)).toBeInTheDocument()
    expect(screen.getByText(/Graphic Design, applied .*2026/)).toBeInTheDocument()
    expect(screen.getByText(/application moves to your account automatically/)).toBeInTheDocument()
    // The track comes preselected, so the student does not have to find it again.
    expect(await screen.findByText(/Applying to 1 track: Graphic Design/)).toBeInTheDocument()
    expect(lookup).toHaveBeenCalledWith('+20 100 555 0000')
  })

  it('keeps the answers on file when the questions are left blank', async () => {
    lookup.mockResolvedValue([{ trackId: 't-design', trackTitle: 'Graphic Design', submittedAt: '2026-03-12T10:00:00Z' }])
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await screen.findByText(/You already applied through the MSP form/)
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.phone).toBe('+20 100 555 0000')
    expect(data.track_ids).toBe('t-design')
    // Nothing is sent for the questions: the database keeps the answers from the form.
    expect(data.statement).toBeUndefined()
    expect(data.experience).toBeUndefined()
    expect(data.comments).toBeUndefined()
  })

  it('sends an edited answer set, which then replaces the form answers', async () => {
    lookup.mockResolvedValue([{ trackId: 't-design', trackTitle: 'Graphic Design', submittedAt: '2026-03-12T10:00:00Z' }])
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await screen.findByText(/You already applied through the MSP form/)

    // Starting to write makes the whole set required again, so a partial set can never replace the form.
    await user.type(screen.getByLabelText(/Why do you want to join/), 'A better reason')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(signUpCalls).toHaveLength(0)
    expect(await screen.findByText('Tell us about your experience.')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/^Experience/), 'More experience')
    await user.selectOptions(screen.getByLabelText(/Have you ever joined a Student Activity/), 'no')
    await user.type(screen.getByLabelText(/Any Comments/), 'N/A')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    await waitFor(() => expect(signUpCalls).toHaveLength(1))
    const data = signUpCalls[0].options?.data ?? {}
    expect(data.track_ids).toBe('t-design')
    expect(data.statement).toBe('A better reason')
    expect(data.experience).toBe('More experience')
    expect(data.has_prior_activity).toBe('false')
    expect(data.comments).toBe('N/A')
  })

  it('lets the student take the preselected track back out', async () => {
    lookup.mockResolvedValue([{ trackId: 't-design', trackTitle: 'Graphic Design', submittedAt: '2026-03-12T10:00:00Z' }])
    const user = userEvent.setup()
    const { client } = fakeClient()
    renderRegister(client)

    await fillAccount(user)
    await screen.findByText(/Applying to 1 track: Graphic Design/)
    await user.click(screen.getByRole('tab', { name: 'Creative' }))
    await user.click(await screen.findByRole('button', { name: 'Remove' }))

    expect(await screen.findByText('No tracks picked yet.')).toBeInTheDocument()
  })

  it('leaves the page as it was for a number that is not in the import', async () => {
    const user = userEvent.setup()
    const { client, signUpCalls } = fakeClient()
    renderRegister(client)

    await fillAccount(user, '+20 100 555 0001')
    await waitFor(() => expect(lookup).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 50))

    expect(screen.queryByText(/You already applied through the MSP form/)).toBeNull()
    // The questions are required again, exactly as before this change.
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(signUpCalls).toHaveLength(0)
    expect(await screen.findByText('Tell the instructors why you want to join.')).toBeInTheDocument()
  })

  it('does not look anything up before the number is long enough', async () => {
    const user = userEvent.setup()
    const { client } = fakeClient()
    renderRegister(client)

    await user.type(await screen.findByLabelText(/^Phone/), '12345')
    await new Promise((r) => setTimeout(r, 700))
    expect(lookup).not.toHaveBeenCalled()
  })
})
