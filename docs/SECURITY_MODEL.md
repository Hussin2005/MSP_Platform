# MSP Platform – Security Model (Phase 2)

Authorization is enforced in PostgreSQL (Row Level Security + secure functions). The browser only ever holds the anon key plus the user's own session JWT. The service role key is never used by the frontend and is not stored in this repository.

## Principles

1. **Default deny.** RLS is enabled on all 25 tables. `anon` has no privileges on any table or function. `authenticated` gets only the grants listed below, and rows are then filtered by policy.
2. **Roles come from the database only.** `public.user_roles` is the single source of truth. Signup metadata is ignored: the `on_auth_user_created` trigger always grants `student` (tested with a signup that claims `"role":"admin"`).
3. **No client write path to roles.** There is no INSERT/UPDATE/DELETE grant on `user_roles`. Only an admin can change roles, through `grant_role` / `revoke_role` (which refuse to remove the last admin). `profiles.is_active` is also admin-RPC only, and users can only update `full_name` and `avatar_url` on their own profile (column-level grant).
4. **Sensitive operations are secure functions.** Grading, attendance, points, badges, enrollment decisions, role changes and settings run as `SECURITY DEFINER` functions with a pinned `search_path`, check `auth.uid()` and the caller's role/course assignment, and execute as one transaction.
5. **Deactivated users lose privileges.** Role helpers require `profiles.is_active`.
6. **Append-only ledgers.** `point_transactions` rejects UPDATE/DELETE; `audit_logs` has no client write path and is only written by triggers.
7. **First admin bootstrap.** `bootstrap_first_admin(email)` exists for the database owner / service role only (execute revoked from all app roles) and works only while no admin exists. It has not been run: the first admin is an open product decision.

## Helper functions used by policies

`is_admin()`, `is_instructor()`, `is_course_instructor(course)`, `can_manage_course(course)` (admin or assigned instructor), `is_enrolled(course)` (status active or completed), `can_access_course(course)`, `instructs_student(student)`, `studies_with_instructor(instructor)` plus lookups `course_of_assignment / _submission / _session`, `owns_submission`. All are `STABLE SECURITY DEFINER` so policies do not recurse into RLS-protected tables.

## Access matrix

| Table | Student | Instructor (assigned course) | Admin |
|---|---|---|---|
| `profiles` | read own; read instructors of own courses; update own name/avatar | read own + students enrolled in own courses | read/update all |
| `user_roles` | read own | read own | read all (change only via RPC) |
| `tracks` | read active | read active | full |
| `courses` | read published (catalog) + own enrolled | same + assigned drafts | full |
| `course_instructors` | read for enrolled courses | read own courses | read; assign via RPC |
| `course_enrollments` | read own | read own courses | read; change via RPC |
| `enrollment_requests` | create own pending request for a published course; read own; cancel via RPC | none | read; decide via RPC |
| `course_modules`, `learning_materials` | read **published** items of enrolled courses | full on assigned courses | full |
| `assignments`, `assignment_attachments` | read published, enrolled courses | full on assigned courses | full |
| `submissions`, `submission_files` | create/edit own until graded or deadline; read own | read in assigned courses | read |
| `submission_feedback` | read own | add on assigned courses | read/add |
| `grades` | read own | read; write via `grade_submission` | read; write via RPC |
| `course_sessions` | read for enrolled courses | full on assigned courses | full |
| `attendance_records` | read own | read; write via `record_attendance` | read; write via RPC |
| `point_rules` | read active | read active | full |
| `point_transactions` | read own | read for assigned courses; award via `award_points` | read; award via RPC |
| `badges` | read active | read active | full |
| `student_badges` | read own | read for own students; award via `award_badge` | read; award via RPC |
| `announcements` | read published, platform-wide or enrolled course | full for own courses | full |
| `notifications` | read/mark read/delete own | same | same |
| `audit_logs` | none | none | read |
| `platform_settings` | none | none | read; write via RPC |

## Business rules enforced in the database

- Students cannot read or submit to courses they are not enrolled in (policies + submission trigger).
- Unpublished modules, materials and assignments are invisible to students.
- Submission: assignment published, student actively enrolled, deadline respected unless `allow_late`, immutable once graded.
- Score cannot exceed `max_score`; instructors cannot grade other courses' submissions.
- Attendance only for students enrolled in the session's course; re-marking updates the single record.
- Points: rule awards take the value from the rule and require a source event, so the same event cannot award the same rule twice. Manual awards by instructors are capped by `platform_settings.instructor_manual_points_max` (default 0, so instructors can only award through rules until an admin raises it). Admins can award any non-zero manual amount.
- Instructors may only be assigned if they hold the instructor role; only students can be enrolled.

## Open product decisions (not guessed in this phase)

| Decision | Current database behavior |
|---|---|
| Who can sign up | Database accepts any Supabase Auth signup as a student. Open vs invite-only is an Auth setting, not schema. |
| Enrollment mode | Students request, admin approves (or admin enrolls directly). Instructor-approval or open self-enroll would be a small RPC/policy change. |
| First admin | None set. Use `bootstrap_first_admin` once the email is chosen. |
| Instructor bonus points | Rules only (limit 0) until an admin changes the setting. |
| Language / branding | Not a database concern. |

## Secrets

No keys, passwords or tokens are committed. The frontend will need only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The database password and service role key stay in the owner's vault / Supabase dashboard.

## Test evidence

`supabase/tests/security_tests.sql` runs 123 assertions (impersonating anon, students, instructors and an admin through `request.jwt.claim.sub` and `SET ROLE authenticated`): privilege escalation attempts, cross-course isolation, deadline/lock rules, duplicate prevention, ledger immutability, audit coverage, RLS-on-every-table and FK index checks. All 123 passed on a local PostgreSQL 16 with a Supabase auth stub, and again on the hosted Supabase project (PostgreSQL 17, run inside a rolled-back transaction, no data left behind). Run it with `supabase/tests/run_tests.sh`.

## Known limits

- Storage buckets and storage policies are not part of this phase; tables hold `storage_path` strings only.
- Supabase Auth settings (email confirmation, password rules, signup toggle) are configured in the dashboard, not in SQL.
- Migrations are applied to the hosted project `msp-platform` (West Europe, London) and recorded in `supabase_migrations.schema_migrations`.

## Phase 4 additions
See `docs/AUTHENTICATION.md`. Added: profile completion gate on enrollment requests, admin-only role/activation RPCs with last-admin and self-change guards, Auth-level ban on deactivation, instructor invites claimed only by a confirmed matching email, `my_context()` as the single source of the user's role for the UI. No service role key is used anywhere in the app.
