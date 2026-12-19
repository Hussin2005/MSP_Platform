import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { getSupabase } from '@/services/supabase'
import { clearPersistedState } from '@/hooks/usePersistedState'
import type { AuthContextValue, AuthNotice, AuthResult, AuthStatus, Role, UserContext } from './types'

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

const ROLES: Role[] = ['admin', 'instructor', 'student']

/** Turn the raw RPC payload into a typed context, ignoring anything unexpected. */
export function parseContext(raw: unknown): UserContext | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.user_id !== 'string') return null
  const roles = Array.isArray(r.roles) ? (r.roles.filter((x): x is Role => ROLES.includes(x as Role))) : []
  const role = ROLES.includes(r.role as Role) ? (r.role as Role) : null
  return {
    userId: r.user_id,
    fullName: typeof r.full_name === 'string' ? r.full_name : '',
    username: typeof r.username === 'string' && r.username ? r.username : null,
    displayName: (typeof r.username === 'string' && r.username) || (typeof r.full_name === 'string' ? r.full_name : ''),
    isActive: r.is_active === true,
    profileCompleted: r.profile_completed === true,
    roles,
    role,
    isOwner: r.is_owner === true,
  }
}

/** Friendly messages. Never reveal whether an email exists. */
export function friendlyAuthError(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  const code = error?.code ?? ''
  const msg = (error?.message ?? '').toLowerCase()
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'Incorrect email or password.'
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'Please confirm your email address first. Check your inbox for the confirmation link.'
  if (code === 'user_banned' || msg.includes('banned')) return 'This account has been deactivated. Contact an administrator.'
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || error?.status === 429) return 'Too many attempts. Please wait a few minutes and try again.'
  if (code === 'weak_password') return 'That password is too weak. Use at least 8 characters with a letter and a number.'
  if (code === 'same_password') return 'Choose a password different from your current one.'
  if (code === 'signup_disabled') return 'Registration is currently closed.'
  if (msg.includes('network') || msg.includes('failed to fetch')) return 'Cannot reach the server. Check your connection and try again.'
  if (msg.includes('error sending') || msg.includes('not authorized') || code === 'unexpected_failure') return 'We could not send the email right now. Please try again later or contact an administrator.'
  return 'Something went wrong. Please try again.'
}

/** Friendly messages for passkey ceremonies. Cancelling the browser prompt is not an error worth shouting about. */
export function friendlyPasskeyError(error: { message?: string; code?: string; name?: string } | null | undefined): string {
  const code = error?.code ?? ''
  const msg = (error?.message ?? '').toLowerCase()
  const name = error?.name ?? ''
  if (name === 'NotAllowedError' || msg.includes('cancel') || msg.includes('not allowed') || msg.includes('timed out')) return 'Passkey sign-in was cancelled. Try again, or use your password.'
  if (code === 'passkey_disabled') return 'Passkeys are not enabled yet. Use your password.'
  if (msg.includes('not supported') || msg.includes('webauthn')) return 'This browser or device does not support passkeys. Use your password.'
  if (code === 'email_not_confirmed') return 'Please confirm your email address first. Check your inbox for the confirmation link.'
  if (code === 'user_banned' || msg.includes('banned')) return 'This account has been deactivated. Contact an administrator.'
  if (error?.code === 'over_request_rate_limit') return 'Too many attempts. Please wait a few minutes and try again.'
  return 'We could not sign you in with a passkey. Try again, or use your password.'
}

/** How long the page waits for a passkey prompt before it stops and says so. */
export const PASSKEY_TIMEOUT_MS = 60_000
export const PASSKEY_TIMEOUT_MESSAGE = 'Your passkey did not answer. Try again, or sign in with your password.'

/**
 * Wait for a passkey ceremony, but not forever: a device with no authenticator, or a prompt that
 * never comes back, would otherwise leave the button spinning with nothing to read.
 */
export function withPasskeyTimeout<T>(promise: Promise<T>, ms: number = PASSKEY_TIMEOUT_MS): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

interface AuthProviderProps {
  children: ReactNode
  /** Injectable for tests. Defaults to the real Supabase client. */
  client?: SupabaseClient | null
}

export function AuthProvider({ children, client: injected }: AuthProviderProps) {
  const client = injected === undefined ? getSupabase() : injected
  const [status, setStatus] = useState<AuthStatus>(client ? 'loading' : 'signed-out')
  const [session, setSession] = useState<Session | null>(null)
  const [context, setContext] = useState<UserContext | null>(null)
  const [recovery, setRecovery] = useState(false)
  const [notice, setNotice] = useState<AuthNotice>(null)
  const intentionalSignOut = useRef(false)
  const hadSession = useRef(false)

  // 1. Track the Supabase session (restored from storage on load, refreshed automatically).
  useEffect(() => {
    if (!client) return
    let alive = true
    client.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      if (!data.session) setStatus('signed-out')
      hadSession.current = Boolean(data.session)
    })
    const { data: sub } = client.auth.onAuthStateChange((event, next) => {
      // Never call supabase APIs directly in this callback (can deadlock); only set state.
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') {
        setRecovery(false)
        setContext(null)
        setStatus('signed-out')
        if (!intentionalSignOut.current && hadSession.current) setNotice((n) => n ?? 'expired')
        intentionalSignOut.current = false
        hadSession.current = false
      } else if (next) {
        hadSession.current = true
      }
      setSession(next)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [client])

  const loadContext = useCallback(async () => {
    if (!client) return
    const { data, error } = await client.rpc('my_context')
    const parsed = error ? null : parseContext(data)
    if (!parsed) {
      // No profile row or a rejected token: do not keep a half-signed-in session around.
      intentionalSignOut.current = true
      setNotice(error ? 'expired' : 'no-profile')
      await client.auth.signOut()
      return
    }
    if (!parsed.isActive) {
      intentionalSignOut.current = true
      setNotice('deactivated')
      await client.auth.signOut()
      return
    }
    setContext(parsed)
    setStatus('signed-in')
  }, [client])

  // 2. When the session user changes, load roles/profile state from the database.
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!client || !userId) return
    void loadContext()
  }, [client, userId, loadContext])

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: Boolean(client),
      status,
      email: session?.user.email ?? null,
      context,
      recovery,
      notice,
      clearNotice: () => setNotice(null),
      async signIn(email, password): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password })
        if (error) {
          const unconfirmed = error.code === 'email_not_confirmed' || (error.message ?? '').toLowerCase().includes('email not confirmed')
          return { error: friendlyAuthError(error), needsConfirmation: unconfirmed }
        }
        setNotice(null)
        return {}
      },
      async signInWithPasskey(): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        const settled = await withPasskeyTimeout(client.auth.signInWithPasskey())
        if (settled === 'timeout') return { error: PASSKEY_TIMEOUT_MESSAGE }
        const { error } = settled
        if (error) return { error: friendlyPasskeyError(error) }
        setNotice(null)
        return {}
      },
      async signUp({ email, password, fullName, username, inviteToken, details, application }): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        // Roles are assigned by the database (always "student"); nothing here can change that.
        // The profile details and the application answers ride along as metadata. The database writes
        // them onto the profile at confirmation, which completes it, and only then turns the answers
        // into applications, so nothing is written for an account that never confirms.
        const metadata: Record<string, string> = { full_name: fullName.trim(), username: username.trim().toLowerCase() }
        if (details) {
          metadata.phone = details.phone.trim()
          metadata.university = details.university.trim()
          metadata.academic_year = details.academicYear.trim()
          metadata.department = details.department.trim()
        }
        if (application) {
          metadata.track_ids = application.trackIds.join(',')
          // No answers means the student kept the ones from their MSP form application; the
          // database then leaves those alone instead of replacing them with blanks.
          if (application.statement !== undefined) {
            metadata.statement = application.statement.trim()
            metadata.experience = (application.experience ?? '').trim()
            metadata.has_prior_activity = application.hasPriorActivity ? 'true' : 'false'
            metadata.prior_activity_details = (application.priorActivityDetails ?? '').trim()
            metadata.comments = (application.comments ?? '').trim()
            if (application.answersEdited !== undefined) {
              metadata.answers_edited = application.answersEdited ? 'true' : 'false'
            }
          }
        }
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { data: metadata, emailRedirectTo: `${window.location.origin}/login` },
        })
        if (error) return { error: friendlyAuthError(error) }
        if (data.session) return { needsConfirmation: false }
        // Registered from a personal instructor invitation: the emailed link already proved the address,
        // so confirm it now (the database checks the secret token) and sign in without a second email.
        if (inviteToken) {
          const { data: ok } = await client.rpc('confirm_invited_signup', { _email: email.trim(), _token: inviteToken })
          if (ok === true) {
            const signedIn = await client.auth.signInWithPassword({ email: email.trim(), password })
            if (!signedIn.error) return { needsConfirmation: false }
          }
        }
        return { needsConfirmation: true }
      },
      async signOut() {
        intentionalSignOut.current = true
        clearPersistedState()
        setNotice('signed-out')
        if (client) await client.auth.signOut()
        setContext(null)
        setStatus('signed-out')
      },
      async requestPasswordReset(email): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
        // Same answer whether or not the address exists, so the form cannot be used to probe for accounts.
        if (error && (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) return { error: friendlyAuthError(error) }
        return {}
      },
      async resendConfirmation(email): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        const { error } = await client.auth.resend({ type: 'signup', email: email.trim() })
        // Same answer whether or not the address exists, so the form cannot be used to probe for accounts.
        if (error && (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit')) return { error: friendlyAuthError(error) }
        return {}
      },
      async updatePassword(password): Promise<AuthResult> {
        if (!client) return { error: 'The app is not connected to the backend yet.' }
        const { error } = await client.auth.updateUser({ password })
        if (error) return { error: friendlyAuthError(error) }
        intentionalSignOut.current = true
        setNotice('password-updated')
        await client.auth.signOut()
        return {}
      },
      refreshContext: loadContext,
    }),
    [client, status, session, context, recovery, notice, loadContext],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
