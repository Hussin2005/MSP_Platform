# Track applications and admission

Students apply to a track; the track's instructors (or an admin) review, optionally interview, then accept or reject. Applications and enrollments are separate tables. Acceptance creates (or re-activates) the enrollment in the same transaction.

## Statuses and transitions
`pending` -> `interview_scheduled` | `accepted` | `rejected`; `interview_scheduled` -> `accepted` | `rejected` (rescheduling keeps the status). `accepted` and `rejected` are final. Enforced by the `track_applications_guard` trigger, so no client or SQL path can skip it.

## Rules
- One active application per student and track (`pending`, `interview_scheduled`, `accepted`). A rejected student may apply again; the old row stays as history. An accepted student cannot apply again. If an admin later drops the enrollment, the admin re-enrolls the student with `enroll_student`.
- Students apply only to published tracks, with a complete profile, an active account and a required statement (max 1000 characters).
- All writes go through SECURITY DEFINER functions: `apply_to_track`, `schedule_interview`, `decide_application`, `add_application_note`. The tables are read-only for app roles. `decide_application` locks the row (`FOR UPDATE`), so the first decision wins and any later one fails with "application already decided".
- Instructors read and act only on applications of their own track (`can_manage_track`); admins on all. All instructors of a track see the same application and notes. Students see only their own applications, never the notes or history.
- Track content stays closed until an `active` or `completed` `track_enrollments` row exists (existing RLS). A pending, interviewed or rejected application grants nothing.

## Notifications (in-app, guaranteed)
Written by a trigger in the same transaction as the change, so they cannot be lost:
- New application: every instructor of the track. If the track has no instructor, every admin.
- Interview scheduled or changed, accepted, rejected: the student.
Shown on the Notifications page (mark read, open link).

## Email (not built)
No email is sent for applications yet. Edge Functions cannot connect to SMTP ports 25 and 587 (Supabase limits page), so the Gmail account used for Supabase Auth would need port 465 or the Gmail HTTP API, plus deploying a function and storing the app password as a function secret. Nothing paid is involved, but it needs the owner's go-ahead. Planned design: a `notification_outbox` table (unique per application, recipient and kind, with status and attempts), an Edge Function that sends queued rows with retries, and a link of the form `{SITE_URL}/instructor/applications/{id}` that requires sign-in (no tokens in links).

## Tests
`supabase/tests/application_tests.sql` (SQL, runs in a rolled-back transaction), `scripts/e2e/api-tests.mjs` (real Auth + PostgREST) and `scripts/e2e/ui-tests.mjs` (browser, `PART=apps` for the application flow).
