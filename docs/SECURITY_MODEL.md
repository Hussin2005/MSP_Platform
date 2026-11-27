# MSP Platform – Security Model (Phase 2)

Authorization is enforced in PostgreSQL (Row Level Security + secure functions). The browser only ever holds the anon key plus the user's own session JWT. The service role key is never used by the frontend and is not stored in this repository.

## Principles

1. **Default deny.** RLS is enabled on all 25 tables. `anon` has no privileges on any table or function. `authenticated` gets only the grants listed below, and rows are then filtered by policy.
2. **Roles come from the database only.** `public.user_roles` is the single source of truth. Signup metadata is ignored: the `on_auth_user_created` trigger always grants `student` (tested with a signup that claims `"role":"admin"`).
3. **No client write path to roles.** There is no INSERT/UPDATE/DELETE grant on `user_roles`. Only an admin can change roles, through `grant_role` / `revoke_role` (which refuse to remove the last admin). `profiles.is_active` is also admin-RPC only, and users can only update `full_name` and `avatar_url` on their own profile (column-level grant).
4. **Sensitive operations are secure functions.** Grading, attendance, points, badges, enrollment decisions, role changes and settings run as `SECURITY DEFINER` functions with a pinned `search_path`, check `auth.uid()` and the caller's role/track assignment, and execute as one transaction.
5. **Deactivated users lose privileges.** Role helpers require `profiles.is_active`.
6. **Append-only ledgers.** `point_transactions` rejects UPDATE/DELETE; `audit_logs` has no client write path and is only written by triggers.
7. **First admin bootstrap.** `bootstrap_first_admin(email)` exists for the database owner / service role only (execute revoked from all app roles) and works only while no admin exists. It has not been run: the first admin is an open product decision.

## Helper functions used by policies

`is_admin()`, `is_instructor()`, `is_track_instructor(track)`, `can_manage_track(track)` (admin or an instructor of that track), `is_enrolled_in_track(track)` (status active or completed), `can_access_track(track)`, `instructs_student`, `studies_with_instructor`, `track_of_assignment/submission/session`, `try_uuid`. All are `SECURITY DEFINER` with a fixed `search_path`.

## Access matrix

| Table | Student | Instructor (own track) | Admin |
|---|---|---|---|
| `profiles` | read own; read instructors of own track; update own name/avatar | read own + students enrolled in own track | read/update all |
| `user_roles` | read own | read own | read all (change only via RPC) |
| `tracks` | read published | read published + own | full |
| `track_instructors` | read for enrolled tracks | read own track | read; assign/unassign via RPC (one track per instructor) |
| `track_enrollments` | read own | read own track | read; change via RPC |
| `track_applications` | apply via `apply_to_track`; read own | read applications of own track (`list_applications` adds applicant details); schedule interview, decide, add notes via RPC | read all; same RPCs on any track |
| `application_notes` | none | read/add on own track | read/add |
| `application_events` | none | read on own track | read; append-only history |
| `learning_materials` | read **published** materials of enrolled tracks | full on own track | full |
| `assignments`, `assignment_attachments` | read published, enrolled tracks | full on own track | full |
| `submissions`, `submission_files` | create/edit own until graded or deadline; read own | read in own track | read |
| `submission_feedback` | read own | add on own track | read/add |
| `grades` | read own | read; write via `grade_submission` | read; write via RPC |
| `track_sessions` | read for enrolled tracks | full on own track (archive instead of delete) | full |
| `attendance_records` | read own | read; write via `record_attendance` | read; write via RPC |
| `point_rules` | read active | read active | full |
| `point_transactions` | read own | read for own track; award via `award_points` | read; award via RPC |
| `badges` | read active | read active | full |
| `student_badges` | read own | read for own students; award via `award_badge` | read; award via RPC |
| `announcements` | read published, platform-wide or enrolled track | full for own track | full |
| `notifications` | read/mark read/delete own | same | same |
| `audit_logs` | none | none | read |
| `platform_settings` | none | none | read; write via RPC |

## Business rules enforced in the database

- Students cannot read or submit to tracks they are not enrolled in (policies + submission trigger).
- Unpublished materials and assignments are invisible to students.
- Submission: assignment published, student actively enrolled, deadline respected unless `allow_late`, immutable once graded.
- Score cannot exceed `max_score`; instructors cannot grade other tracks' submissions.
- Attendance only for students enrolled in the session's track; re-marking updates the single record.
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

`supabase/tests/security_tests.sql` runs 188 assertions (plus 90 in `auth_tests.sql`) (impersonating anon, students, instructors and an admin through `request.jwt.claim.sub` and `SET ROLE authenticated`): privilege escalation attempts, cross-course isolation, deadline/lock rules, duplicate prevention, ledger immutability, audit coverage, RLS-on-every-table and FK index checks. All 123 passed on a local PostgreSQL 16 with a Supabase auth stub, and again on the hosted Supabase project (PostgreSQL 17, run inside a rolled-back transaction, no data left behind). Run it with `supabase/tests/run_tests.sh`.

## Known limits

- Storage buckets and storage policies are not part of this phase; tables hold `storage_path` strings only.
- Supabase Auth settings (email confirmation, password rules, signup toggle) are configured in the dashboard, not in SQL.
- Migrations are applied to the hosted project `msp-platform` (West Europe, London) and recorded in `supabase_migrations.schema_migrations`.

## Phase 4 additions
See `docs/AUTHENTICATION.md`. Added: profile completion gate on enrollment requests, admin-only role/activation RPCs with last-admin and self-change guards, Auth-level ban on deactivation, instructor invites claimed only by a confirmed matching email, `my_context()` as the single source of the user's role for the UI. No service role key is used anywhere in the app.

## Phase 7: assignments and evaluation
Submissions, files, feedback and grades are written only by `submit_assignment()` and `evaluate_submission()` (security definer, role and enrollment checked inside). Students need an active enrollment for their own submissions and grades. Grading history is staff-only. The private `assignment-files` bucket has track-scoped storage policies. The ledger guard reserves the `assignment` and `assignment_adjustment` source types for the evaluation function. See `docs/ASSIGNMENTS.md`.
