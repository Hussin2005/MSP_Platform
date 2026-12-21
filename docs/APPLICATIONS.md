# Track applications and admission

Students apply to a track; the track's instructors (or an admin) review, optionally interview, then accept or reject. Applications and enrollments are separate tables. Acceptance creates (or re-activates) the enrollment in the same transaction.

## Statuses and transitions
`pending` -> `interview_scheduled` | `accepted` | `rejected`; `interview_scheduled` -> `accepted` | `rejected` (rescheduling keeps the status). `accepted` and `rejected` are final. Enforced by the `track_applications_guard` trigger, so no client or SQL path can skip it.

## Rules
- One active application per student and track (`pending`, `interview_scheduled`, `accepted`). **A rejection closes that track to the student for good:** once an application to a track is `rejected`, `apply_to_track` refuses another one for that track and the catalog shows `Not accepted` instead of an Apply button. The sign-up answers skip that track too, and a claimed Google Form application never reopens it. The old row stays as history. A decided application is final for the track's instructors: only an administrator can reopen one as pending, and reopening an accepted application also ends the enrollment it created. An accepted student cannot apply again. If an admin later drops the enrollment, the admin re-enrolls the student with `enroll_student`.
- Students apply only to published tracks, with a complete profile, an active account and a required statement (max 2000 characters).
- All writes go through SECURITY DEFINER functions: `apply_to_track`, `schedule_interview`, `decide_application`, `add_application_note`. The tables are read-only for app roles. `decide_application` locks the row (`FOR UPDATE`), so the first decision wins and any later one fails with "application already decided".
- **A decision needs an internal note.** `decide_application(_application, _accept, _note, _internal_note)` refuses to accept or reject without a non-empty `_internal_note`, and stores it in `application_notes` in the same transaction, so every decision carries a written reason the student never sees. The decision dialog asks for it with a required field and blocks the submit with a message. `_note` is the separate message to the student and stays optional. On decided applications, the Decision card shows `Interview note` marked staff-only and `Note to the student` marked as shown to the student; older decisions without a decision-time internal note say none was recorded.
- Instructors read and act only on applications of their own track (`can_manage_track`); admins on all. All instructors of a track see the same application and notes. Students see only their own applications, never the notes or history.
- The reviewer view (`list_applications`) returns the applicant's phone and email, so the track's instructors can call them and agree an interview time. The Applications list shows the number as a call link, with a WhatsApp link when the number already carries a country code. Nothing is exposed to anyone else: a student never sees other applicants, and a number is only readable through this function for tracks the caller manages.
- Track content stays closed until an `active` or `completed` `track_enrollments` row exists (existing RLS). A pending, interviewed or rejected application grants nothing.

## Applying while signing up
The sign-up page (`/register`) does the whole first step: the account fields plus the details the profile needs (phone, university, academic year, and optionally the department), then the application questions answered once, then the same committee-tabbed track list a student browses, where each track can be added. One set of answers becomes an application to every track picked.

The account cannot act before the email is confirmed, and an application needs a complete profile (the rule `apply_to_track` enforces). Because the profile details are collected on the sign-up page, confirming the email is what completes the profile and writes the application:

1. At sign-up the answers and the profile details travel as signup metadata. Nothing is written to `track_applications`.
2. When the email is confirmed, `apply_signup_answers()` stores the details on the profile. When they are all valid (a phone, a university, a year from the allowed list) it also sets `profile_completed_at`, so the student lands on their dashboard after signing in instead of the profile form.
3. It then claims any imported Google Form applications by phone, as `complete_profile` does, and calls `apply_signup_applications()`, which turns the stored answers into one application per picked track.

A sign-up that does not carry valid profile details (an older client, or an account confirmed some other way) keeps the earlier behaviour: the profile stays incomplete and the answers are applied when the student completes it through `complete_profile`, which also calls `apply_signup_applications()`.

The rules are the same as `apply_to_track`: published tracks only, statement and experience 1 to 2000 characters, an answer on prior student activity (details required on Yes, saved as N/A on No), comments up to 2000 characters. A track the student already has an active application for is left alone, so nothing is duplicated. A draft or archived track in the list is skipped, and an account that never confirms its email produces no application at all.

### Someone who applied through the old Google Form
The phone number is looked up while the student types it (`legacy_signup_lookup`, public because the page has no session). It answers with the track and the form date only, never a name, an email or the answers, and it matches with `phone_key()`, the same rule the claim uses, so what the page shows and what gets claimed always agree.

When it finds an application, the page shows it under the phone field and preselects that track in the picker (the student can add or remove tracks). The application questions stay visible and start empty: the answers from the form are already on file, so leaving them blank keeps them, and filling them in replaces them.

At confirmation `claim_legacy_applications()` turns the imported rows into real applications with the form's answers. Answers typed on the sign-up page win over the form text, but only for the tracks picked on that page and only when the whole set is valid; otherwise the form answers are kept.

Every value in the metadata is untrusted input. Anything invalid skips that application and never breaks the profile step, so a bad payload just means the student applies later from Browse tracks.

The track list on the page comes from `signup_tracks()`, a public RPC that returns published tracks only (id, title, category, description). Nothing else about a track is exposed to a visitor, and the `tracks` table itself still needs a session.

## Notifications (in-app, guaranteed)
Written by a trigger in the same transaction as the change, so they cannot be lost:
- New application: every instructor of the track. If the track has no instructor, every admin.
- Interview scheduled or changed, accepted, rejected: the student.
Shown on the Notifications page (mark read, open link).

## Email (wired)
Sent through an outbox, so the database transaction never waits on SMTP:

1. The `track_application_after_change` trigger queues rows in `notification_outbox` (unique per application, recipient and kind, with status and attempts) in the same transaction as the change. Kinds: `application_received` (to every instructor of the track, or every admin if it has none), `interview_scheduled`, `application_accepted`, `application_rejected` (to the student).
2. A pg_cron job (`send-email-outbox`, every minute) calls the `send-email` Edge Function in `process-outbox` mode via pg_net. The job reads the function URL, the hook secret and the anon key from Supabase Vault secrets `send_email_function_url`, `send_email_hook_secret`, `send_email_anon_key`.
3. The function (`supabase/functions/send-email`) claims a batch with `claim_outbox_batch`, sends each mail over Gmail SMTP on port 465 (denomailer), then marks it `sent` or failed with `resolve_outbox_email`. Failed rows are retried with backoff; a row is never sent twice because claiming is atomic and the outbox row is unique per application, recipient and kind.

The function accepts either the service-role key as bearer or the anon JWT plus an `x-hook-secret` header equal to the `OUTBOX_HOOK_SECRET` function secret; everything else gets 401. The cron job uses the second form.

Links in the emails use `{site_url}/...` where `site_url` is a platform setting; set it with `update_platform_setting('site_url', '"<url>"')` once the public domain exists. Until then links point at localhost, which is expected in development.

## Tests
`supabase/tests/application_tests.sql` (SQL, runs in a rolled-back transaction), `scripts/e2e/api-tests.mjs` (real Auth + PostgREST) and `scripts/e2e/ui-tests.mjs` (browser, `PART=apps` for the application flow).
