# Assignments, submissions and evaluation (Phase 7)

Migration: `supabase/migrations/20261130090000_assignments_evaluation.sql`. Tests: `supabase/tests/phase7_tests.sql` (166), `scripts/e2e/phase7-api.mjs` (live API and storage), `scripts/e2e/phase7-ui.mjs` (live browser), `src/test/assignments.test.ts`.

## Model
- An assignment belongs to a **track** and optionally to a **session**. Fields: title, description, instructions, `starts_at`, `due_at`, `max_score` (grade scale), `max_points` (points a full grade is worth), `submission_types` (file, text, link), `allowed_extensions`, `allow_late`, `allow_resubmission`, `status`, instruction attachments.
- Status: `draft` (staff only) -> `published` (students notified once) -> `closed` (visible, no submissions) -> `archived` (hidden from students, who keep their own grade). Only drafts can be deleted. A draft cannot be restored once submissions exist.
- Creating an assignment publishes it straight away by default: the New assignment form saves the assignment, uploads its attachments and then sets it to `published`, so students are notified at once and staff never have to publish it by hand (Dec 8, 2026). The form also has a **Save as draft** checkbox for preparing an assignment in advance; a draft stays invisible to students and is published later from the assignments list. Setting an **Opens** date keeps the assignment visible but `upcoming` for students until that time.
- Grades and points are separate. `grades` holds the score. Points live only in the append-only `point_transactions` ledger.

## Who can do what
| Action | Student (active enrollment) | Instructor of the track | Admin |
|---|---|---|---|
| See published/closed assignments and attachments | yes | all statuses | all |
| Create, edit, publish, close, archive | no | yes | yes |
| Submit / replace before the deadline | yes, via `submit_assignment()` | no | no |
| View submissions, open files | own only | own track | all |
| Evaluate | no | yes, via `evaluate_submission()` | yes |
| Read grading history | no | yes | yes |

Direct INSERT/UPDATE/DELETE on submissions, files, feedback and grades is revoked for every client role. The two functions are the only write path.

## Submission rules (checked in the database)
Active enrollment, status `published`, start date reached, deadline (or `allow_late`, then the submission is flagged late), at least one of text/file/link, allowed formats, file extension in the assignment list, 1 byte to 25 MB, at most 10 files, https-only links, file path inside the student's own folder `<track>/<assignment>/submissions/<student>/<file>`, and the object must exist in storage. A replacement creates a new version (all earlier versions are kept in `submission_versions`) and replaces the whole submission. An evaluated submission is locked.

## Evaluation and points
`points = round(max_points * score / max_score)`. The first evaluation inserts one `assignment` transaction keyed by the submission. A regrade inserts an `assignment_adjustment` for the difference only, so the net always equals the current grade. Repeating the same grade and feedback is a no-op. The submission row is locked during evaluation, so parallel calls cannot double-award. Every change writes a `grade_history` row (score, previous score, feedback, points delta, grader). Instructor `max_points` is capped by the platform setting `assignment_points_max` (default 100); admins up to 10000.

## Notifications
Published (students), first submission (instructors), evaluated and points (student), deadline within 24 hours and not submitted (`send_assignment_reminders()`, pg_cron every 30 minutes, once per student per assignment).

## Storage
Private bucket `assignment-files` (25 MB, allow-listed MIME types, no HTML). Reads and writes go through RLS storage policies. The UI opens files with short-lived signed URLs. Submitted files cannot be deleted by users, which keeps the audit trail.

## Screens
Student: `/student/assignments` (filter by track and status), `/student/assignments/:id`. Instructor: `/instructor/assignments`, `/instructor/assignments/:id`. Admin: `/admin/tracks/:trackId/assignments`, `/admin/assignments/:id`.
Screenshots: `docs/screenshots/phase7/`.

## Known limits
- Submitted files of replaced versions stay in storage by design.
- Deadline reminders depend on the `pg_cron` extension.
- The points ledger has a foreign key to profiles and submissions, so a user or submission that earned points cannot be deleted.
- No bulk download (zip) of submissions yet.
