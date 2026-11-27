# Testing (Phase 10)

Run: `npm test` (unit), `scripts/e2e/run-api-suites.sh phase7-api phase8-api phase9-api phase10-security` (live API against Supabase), `scripts/e2e/phase*-ui.mjs` (browser journeys, need Chrome and `npm run build`), `phase10-perf.mjs` with `seed-perf.sql` (performance).

Results at Phase 10: live API 73 + 77 + 147 + 178 checks pass; security findings fixed: `sync_attendance_points` was executable by any signed-in user (medium); stray TRUNCATE/TRIGGER/REFERENCES grants (low); RLS per-row function calls made submissions and enrolments slow (performance). No critical or high findings.

Performance (310 students, 625 enrolments, 6.9k attendance rows, 2.2k submissions, 8 tracks, 12 instructors; London project, client in Cairo): all dashboard, list, leaderboard, analytics and report calls 170-340 ms median including about 180 ms of network latency; 42 parallel dashboard loads (210 calls) in 2 s without errors.

## Remaining limits
- Measured at ~300 students on the free tier (shared CPU, 500 MB database, 1 GB storage, 50 MB per file bucket limits as configured). Not a guarantee for larger or heavier use.
- "Submissions" and "grades" policies still resolve the track of each row through a small function; fine at thousands of rows, revisit past ~50,000.
- The leaderboard and analytics compute on demand; add materialised views if they become slow.
- Gmail free SMTP: about 500 emails a day; no delivery receipts or bounce handling.
- No automatic database backups on the free tier; follow `docs/BACKUP_RECOVERY.md`.
- Access tokens stay valid until they expire (1 hour by default) after a sign-out or deactivation on the API; refresh tokens are revoked immediately.
- The sign-up and password-reset emails go through the same Gmail sender and Supabase rate limits.
