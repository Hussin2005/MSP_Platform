# Notifications, analytics and reports (Phase 9)

Migration: `supabase/migrations/20261201090000_notifications_analytics.sql`.
Tests: `scripts/e2e/phase9-api.mjs` (real API, 147 checks), `scripts/e2e/phase9-ui.mjs` (browser, 19 checks), `src/test/reports-all-tracks.test.tsx`, `src/test/reports-google-form-sheet.test.tsx`.

## Notifications
- In-app notifications exist for: new application, status change, interview, accept/reject, new enrollment, new session, new material, new assignment, deadline soon, evaluation/grade (feedback is part of it), attendance recorded or corrected, points and badges.
- Each type maps to a category (`notification_category()`): applications, account, enrollments, content, assignments, grading, attendance, rewards.
- Preferences: `my_notification_preferences()` / `set_notification_preference()`. Applications and account are critical and cannot be switched off (the database refuses). A `before insert` trigger on `notifications` applies the preference, so every notification path respects it.
- A student accepted through an application gets only the acceptance notice, not a second "enrolled" one. Instructors of the track are told about every new student.
- Email stays on the approved Phase 5 workflow: every assigned instructor gets an email per new application, admins when nobody is assigned, links are app paths that need sign-in, bodies carry the student's name only, one outbox row per application + recipient + kind (no duplicates), retries with backoff, failed rows kept. Other events are in-app only, to stay inside the free Gmail limit.
- Admin page `/admin/emails`: sent / queued / failed counts, list without bodies, retry for failed rows.

## Analytics (all server-side, role-checked, set-based)
- Admin: `admin_overview`, `application_trend`, `admin_enrollment_distribution`, `admin_activity` (paginated, no row contents).
- Instructor and admin: `track_analytics_list` (one row per track the caller manages; instructors only get assigned tracks) and `track_analytics(track)` (applicants, accepted, active, sessions, attendance rate and per session, assignment completion and evaluation, points). Leaderboard reuses `leaderboard(track)`.
- Pages: `/admin`, `/instructor/analytics`, `/analytics/tracks/:trackId`.

## Reports
- `report_applications`, `report_attendance`, `report_submissions`, `report_students`: manager-only, paginated (max 1000 per call), names and learning data only. No emails and no application text; every report carries the student's phone number, which the track's reviewers already see on the application page.
- `report_all_applications`, `report_all_attendance`, `report_all_submissions`, `report_all_students`: the same four reports for every track at once, admin only (`is_admin()`). Same columns plus `track_title` first; ordered by track, then the single-track order.
- `/reports` builds each report in the browser page by page (500 rows per request, 50,000 max). An admin picks one track or "All tracks" (the default for an admin), and the all-tracks sheet starts with a Track column.
- Every report downloads as an Excel workbook (`exceljs`, loaded only when someone downloads it), so all four cards behave the same way: one sheet named after the report, the header row frozen and filtered, phone columns kept as text, and date columns written as dates. Applications has a second sheet, "Google Form respondents", listing everyone imported from the old Google Form (`report_legacy_applications`): name, phone and track first, then WhatsApp when it differs, university, academic year, form date, whether they signed up, when, and the status and date of the application the claim produced.
- `report_legacy_applications` follows the reviewer rule: an admin sees every track, an instructor only their own. Both sheets therefore show the caller only what they may already review.
- Cell values are written as text, never as formulas, and phone columns keep their leading zero. Dates in every workbook are shown as `yyyy-mm-dd hh:mm` in UTC.
- The two exports outside `/reports` use the same writer through `downloadSheet`: the dashboard's tracks table (`tracks-summary.xlsx`, sheet "Tracks") and the Analytics page's "Applications by track" and "People per track" tables. Their buttons read "Download Excel" like the reports page. The CSV helpers are gone.

## Performance
Aggregates run once per request with grouped CTEs (no per-track queries). New indexes: applications by track and date, enrollments by track and status, attendance by track and status, audit log by date, notifications by user and category, outbox by status. Lists are paginated; the frontend never loads whole tables.

## Known limits
- Email only for the application workflow; other events are in-app.
- Preferences cover in-app notifications only.
- Activity feed reads the audit log, so wording is generic ("Created session").
