export type Role = 'admin' | 'instructor' | 'student'

/** What `public.my_context()` returns. Roles come from the database, never from the JWT or the client. */
export interface UserContext {
  userId: string
  fullName: string
  /** Unique handle shown across the platform. Null until the user picks one (they are sent to their profile). */
  username: string | null
  /** What the UI shows for this person: the username, or the full name until a username is set. */
  displayName: string
  isActive: boolean
  profileCompleted: boolean
  roles: Role[]
  role: Role | null
  /** Only the platform owner can permanently delete accounts. Comes from the database. */
  isOwner: boolean
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in'

/** Why the user was signed out without asking for it. Shown once on the login page. */
export type AuthNotice = 'expired' | 'deactivated' | 'no-profile' | 'password-updated' | 'signed-out' | null

export interface AuthResult {
  error?: string
  /** True when the account was created but needs email confirmation first. */
  needsConfirmation?: boolean
}

/** What the sign-up page collects beyond the account fields. The whole profile is asked there, so an application can be created as soon as the email is confirmed. */
export interface SignupDetails {
  phone: string
  university: string
  academicYear: string
  department: string
}

/** A track application answered on the sign-up page. Sent to the database when the email is confirmed. */
export interface SignupApplication {
  /** Every track the student picked. The same answers go to each one. */
  trackIds: string[]
  /**
   * The answers. Left out when the student already applied through the MSP form and kept the
   * answers on file: the database then keeps what the form said instead of overwriting it.
   */
  statement?: string
  experience?: string
  hasPriorActivity?: boolean
  priorActivityDetails?: string
  comments?: string
  /**
   * True when the student changed the answers the sign-up page filled in from their Google Form.
   * Only a changed set replaces the form text; an untouched set leaves every imported application
   * with the answers it already has.
   */
  answersEdited?: boolean
}

export interface AuthContextValue {
  configured: boolean
  status: AuthStatus
  email: string | null
  context: UserContext | null
  /** True while a password-recovery session is active (user clicked the reset link). */
  recovery: boolean
  notice: AuthNotice
  clearNotice: () => void
  signIn: (email: string, password: string) => Promise<AuthResult>
  /** Sign in with a passkey (fingerprint, face or device PIN). No email or password needed. */
  signInWithPasskey: () => Promise<AuthResult>
  signUp: (input: {
    email: string
    password: string
    fullName: string
    username: string
    inviteToken?: string
    details?: SignupDetails
    application?: SignupApplication
  }) => Promise<AuthResult>
  signOut: () => Promise<void>
  requestPasswordReset: (email: string) => Promise<AuthResult>
  /** Send the confirmation link again. The answer never reveals whether the address has an account. */
  resendConfirmation: (email: string) => Promise<AuthResult>
  updatePassword: (password: string) => Promise<AuthResult>
  refreshContext: () => Promise<void>
}

export const roleHome: Record<Role, string> = { admin: '/admin', instructor: '/instructor', student: '/student' }
