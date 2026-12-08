# MSP Platform – Authentication and roles (Phase 4)

Supabase Auth handles identity (passwords, sessions, email). The database decides what each user may do. The frontend only reads the answer and shows or hides screens; it never grants anything.

## Roles
`admin`, `instructor`, `student`, stored in `public.user_roles` and read through the RPC `my_context()`. Row Level Security and security-definer RPCs enforce every rule. Roles cannot be written by clients (no insert/update grant on `user_roles`); only admin RPCs change them.

## Flows
| Flow | How it works |
| --- | --- |
| Student registration | `/register` (`signUp`) takes the account fields, the profile details (phone, university, academic year, department), the application questions answered once, and one or more tracks picked from the same committee-tabbed list the student catalog uses. A trigger creates the profile and the `student` role. Email confirmation is on, so the user confirms by email first; confirming stores the profile details, completes the profile and turns the answers into applications at that moment (see `APPLICATIONS.md`). |
| Complete profile | `/complete-profile` calls `complete_profile` (name, phone, university, department, academic year), prefilled with what the sign-up page collected; a student who signed up with the whole profile goes straight to the dashboard instead. It also applies the applications answered at sign-up. Enrollment requests are refused by RLS until the profile is complete. |
| Login | `signInWithPassword`. Wrong email and wrong password give the same message. |
| Role redirect | After login: admin `/admin`, instructor `/instructor`, student `/student`. |
| Session | Stored by supabase-js, refreshed automatically, survives reload. Expiry or a deactivated account signs the user out with a notice. |
| Protected routes | `RequireAuth`, `RequireRole`, `RequireProfile` guards. They are convenience only; data access is checked again by RLS. |
| Forgot / reset password | `/forgot-password` sends a Supabase recovery email; `/reset-password` sets the new password (PKCE). |
| Resend confirmation | `/resend-confirmation` calls `auth.resend({ type: 'signup' })` and sends the same "Confirm signup" email again. It is linked from the login page and from the "Check your email" screen, and a failed sign-in with an unconfirmed email offers it too. The page answers the same for every address (no account probing), waits 60 seconds per browser, and Supabase rate-limits sends per address and per project. |
| Showing a password | Password fields use `PasswordInput`, which adds a show/hide button. The value is never stored or logged; only the input type changes. |
| Logout | `signOut`, local state cleared. |
| Instructor accounts | Admin invites an email (`invite_instructor`). The invitation email links to `/register?invite=instructor`, which shows "Create your instructor account" instead of the student wording; the parameter carries only the role. When that person registers and confirms the same email, the database grants `instructor` automatically. Nobody can self-assign the role. |
| Roles, activate / deactivate, user list | Admin only (`set_user_role`, `set_user_active`, `admin_list_users`). Deactivation also bans the account in Auth, so sign-in and token refresh fail. Admins cannot change their own role or deactivate themselves; the last admin is protected. |
| Track access | A student sees track content only after an admin approves a track enrollment request (re-tested after the Tracks-only change). |

## Initial admin (no credentials in the code)
1. The owner registers normally in the app with the admin email and confirms the email.
2. The project owner runs once in the Supabase SQL editor (or psql as owner):
   `select public.bootstrap_first_admin('ADMIN_EMAIL');`
3. It works only while no admin exists, only for an existing confirmed account, and is not callable by app users. Everything else is then done in the Admin UI.

## Email (needed for confirmation, reset and invites)
Supabase's built-in sender only reaches project team members at 2 emails per hour, so a custom SMTP provider is required for real users. Plan: a dedicated Gmail account with an App Password (free), entered in Dashboard > Authentication > SMTP Settings (`smtp.gmail.com`, port 465). The app password is never stored in the repo.

## Signup mode (easy to change)
Dashboard > Authentication > Sign In / Providers > "Allow new users to sign up".
* On: any student can register (current setting).
* Off: only existing accounts can sign in; create accounts from the dashboard. Instructor invites then need the account to exist first.
No code change is required.

## Security tests
* `supabase/tests/security_tests.sql` (123) and `auth_tests.sql` (91): RLS, role escalation, cross-user access, invites, admin guards, deactivation. Run with `supabase/tests/run_tests.sh`.
* `scripts/e2e/api-tests.mjs` (64): real hosted Auth + API: invalid login, tampered and anonymous tokens, role escalation, cross-user isolation, enrollment approval, password change, logout, deactivation.
* `scripts/e2e/ui-tests.mjs`: browser run: redirects per role, forbidden pages, session persistence, logout, invalid login, light/dark/mobile, console errors.
* `scripts/e2e/seed.sql` / `cleanup.sql` create and remove temporary `@msp-e2e.test` fixtures.
Screenshots: `docs/screenshots/phase4/`.

## Known limits
* Session lifetime and inactivity timeout are Supabase project settings (Pro-only for custom timeboxes); the app handles expiry when it happens.
* Email-delivery limits depend on the SMTP provider (Gmail: about 500/day).
* Instructors invited by email are matched on a confirmed email address.
