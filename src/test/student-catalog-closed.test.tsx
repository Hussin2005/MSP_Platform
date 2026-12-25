import { render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/App'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { ThemeProvider } from '@/features/theme/ThemeProvider'
import { ToastProvider } from '@/features/toast/ToastProvider'
import type { CatalogTrack } from '@/services/learning'

// The toast hook is stubbed; the provider itself stays real, because the sign-up page renders it.
vi.mock('@/features/toast/ToastProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/toast/ToastProvider')>()
  return { ...actual, useToast: () => ({ toast: vi.fn() }) }
})

const catalog: CatalogTrack[] = [
  { id: 'oc1', title: 'PR', description: '', requirements: '', imagePath: null, status: 'published', category: 'OC', instructors: [] },
  { id: 'oc2', title: 'Fundraising', description: '', requirements: '', imagePath: null, status: 'closed', category: 'OC', instructors: [] },
]

vi.mock('@/services/learning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/learning')>()
  return {
    ...actual,
    getCatalog: vi.fn(async () => catalog),
    getMyEnrolledTrackIds: vi.fn(async () => [] as string[]),
  }
})

vi.mock('@/services/applications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/applications')>()
  return { ...actual, getMyApplications: vi.fn(async () => []) }
})

vi.mock('@/services/signup', () => ({
  getSignupTracks: vi.fn(async () => [
    { id: 't-pr', title: 'PR', category: 'OC', description: null, status: 'published' },
    { id: 't-fund', title: 'Fundraising', category: 'OC', description: null, status: 'closed' },
  ]),
  lookupLegacyApplication: vi.fn(async () => []),
}))

vi.mock('@/services/profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/profile')>()
  return { ...actual, isUsernameAvailable: vi.fn(async () => true) }
})

const { StudentCatalogPage } = await import('@/pages/student/StudentCatalogPage')

function fakeClient() {
  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signUp: vi.fn(async () => ({ data: { session: null, user: {} }, error: null })),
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
  return client as unknown as SupabaseClient
}

function renderRegister() {
  const router = createMemoryRouter(routes, { initialEntries: ['/register'] })
  render(
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider client={fakeClient()}>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>,
  )
}

describe('a closed track', () => {
  it('stays in the catalog, marked Closed, and offers no Apply button', async () => {
    render(<StudentCatalogPage />)

    expect(await screen.findByText('Fundraising')).toBeInTheDocument()
    expect(screen.getByText('Closed')).toBeInTheDocument()
    // Only the track that is still taking applications has an Apply button.
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
  })

  it('cannot be picked on the sign-up page', async () => {
    renderRegister()

    expect(await screen.findByText('Fundraising')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Not taking applications')).toBeInTheDocument())
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
  })
})
