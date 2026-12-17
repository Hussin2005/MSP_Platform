# Attendance and gamification (Phase 8)

Attendance, the central points ledger, leaderboards, badges and the student progress dashboard.
Migration: `supabase/migrations/20261130100000_attendance_gamification.sql`. Tests: `supabase/tests/phase8_tests.sql`.

## Attendance

A record is one student in one session: `attendance_records(session_id, student_id, status, note, marked_by, instructor_id, track_id)`.
`track_id` is copied from the session so a record can never disagree with its session, and one record per student per session is enforced by a unique index (re-marking updates the existing row).

Statuses: `present`, `late`, `absent`, `excused`.

Students can also record their own attendance for one session by redeeming the code (or scanning the QR) the
instructor opens for it: `checked_in_at` and `checkin_code_id` mark those rows. See
[Attendance check-in by code or QR](ATTENDANCE_CHECKIN.md) for the code lifetime, the late rule and the
permissions.

| Who | What they can do |
| --- | --- |
| Admin | View and mark attendance in any track, read any student's history |
| Instructor | View and mark attendance in the tracks they teach |
| Student | View their own records and summary |

Functions:
- `record_attendance(_session, _records jsonb, _award_points boolean default true)` - upsert one or more students in a session, then sync points. A session in an archived track is refused by a trigger.
- `attendance_roster(_session)` - the enrolled students of the session's track with the status already marked, if any.
- `attendance_history(_student?, _track?, _limit, _offset)` - records with session, track, marker and the points each record produced.
- `attendance_summary(_student?, _track?)` - counts per status, attendance rate, per track.
- `track_attendance_overview(_track)` - per track: students, sessions, status counts, marked records, attendance rate.
- `track_students(_track)` - the roster used by the marking screens.

## Points

`point_transactions` is the only place a student's points exist. Every row records the student, the track when the award belongs to one, the amount, the reason, the source (`assignment`, `assignment_adjustment`, `attendance_record`, `attendance_adjustment`, `manual`, `reversal`, `workshop`, `achievement`), the related record and who issued it.

The ledger is append-only: a wrong award is corrected by an adjustment or a reversal row, never by editing history. Students cannot write to it at all; the only writes come from the security-definer functions.

### Rules
`point_rules(code, name, description, points, track_id, is_active)`. A rule with `track_id` wins over the platform-wide rule with the same code, so a track can pay attendance differently.

Seeded platform rules (admin-editable):

| Code | Points |
| --- | --- |
| `attendance_present` | 5 |
| `attendance_late` | 2 |

No rule exists for `absent` or `excused`, so those statuses award nothing by default.

### Attendance points
`sync_attendance_points(attendance_id)` compares the points already on the ledger for that record with what the current status is worth, and writes only the difference. Consequences:
- Marking present twice never double-awards.
- Changing `present` to `late` writes a `-3` adjustment.
- Changing to `absent` or `excused` removes the attendance points with a negative adjustment.
- A unique partial index on `attendance_id` keeps the first award single, and a trigger refuses any direct insert that tries to pay the same attendance twice.

### Manual awards
`award_points(_student, _track, _rule, _points, _source_type, _source_id, _reason)`:
- Admin: any amount up to the ceiling in `platform_settings`.
- Instructor: only in a track they teach, and only up to `platform_settings.instructor_manual_points_max` (0 by default, so an admin must raise it before instructors can award manually).
- A reason is always required, and only students receive points.

`reverse_point_transaction(_id, _reason)` is admin-only, requires a reason, and refuses to reverse assignment or attendance rows (those change by re-evaluating the submission or re-marking attendance) and refuses to reverse a reversal.

## Leaderboards

`leaderboard(_track?, _limit, _offset)` returns `rank, student_id, full_name, total_points, is_me, total_count, track_titles`.
- Global: every active student, ranked by the sum of all their transactions.
- Track: only students enrolled in that track, ranked by the points earned in that track. A student in several tracks appears once per track with that track's points, and never twice in one board.
- `track_titles` lists the tracks the student is enrolled in (active or completed), sorted by title; on a track board it holds only that track. The UI shows them next to the student's name, and a student with no enrollment shows `No track`.
- A title is only named when the caller may see that track: it is published, or the caller can access it (`can_access_track`). A draft or archived track therefore never appears on anyone else's row - the function is security definer, so it applies that rule itself instead of relying on the `tracks` policy.
- Ranks are dense ranks, so ties share a rank.
- Only the display name, the track titles and the total are exposed - no email, phone or other private data.
- The track filter is for every role: any signed-in user may read the board of a published track, not only the track they belong to. A draft or archived track still requires access to it (`can_access_track`). The filter lists what the `tracks` select policy returns: every published track plus any track the user belongs to.
- `total_count` is the full size of the board, separate from the page, so the UI can paginate.

`my_rank(_track?)` returns the caller's rank, points and the number of ranked students.

## Badges

`badges(code, name, description, icon, criteria, track_id, is_active, is_repeatable)`:
- `track_id` null means a platform-wide badge (admin only).
- A track badge is defined by an admin or an instructor of that track.
- `criteria` holds the rule in words; the platform does not evaluate it automatically.
- `is_repeatable` allows more than one award of the same badge to the same student.
- `delete_badge(_badge)` removes a badge definition: an admin can delete any badge, an instructor only a badge of a track they manage. The badge's awards go with it (`student_badges.badge_id` cascades) and the function returns how many were removed, which the delete dialog shows before confirming. Badge definitions are written to the audit log.
- `code` is required, unique and lowercase (`^[a-z0-9_]{2,60}$`), and it is generated from the name: lowercase, accents removed, spaces and other runs become one underscore, a numbered suffix (`_2`, `_3`, ...) when the code is taken, and a `badge_<hash>` when the name has no Latin letters or digits. The badge form does not ask for it and an edited badge keeps the code it already has. Awards and the student dashboard use the badge id, so the code is only a label the admin list shows under the name.

`student_badges(student_id, badge_id, awarded_by, awarded_at, note)`. A unique index on `(student_id, badge_id)` for non-repeatable badges prevents a duplicate award; `set_badge_repeatable` maintains the index when a badge flips between the two modes.

- `award_badge(_student, _badge, _note)` - admin, or an instructor of the student's track.
- `revoke_badge(_award, _reason)` - same rule; the award is deleted, the audit trigger keeps the trail.
- `save_badge(...)` - creates or edits a definition.

## Student dashboard

`student_gamification(_student?)` returns one JSON payload: total points, global rank and student count, per-track points/rank/attendance, the attendance summary, the badges held with their award time and note, and the 10 most recent transactions. A student only ever gets their own payload; staff can read a student they teach.

## Screens

| Route | Who | What |
| --- | --- | --- |
| `/admin/attendance` | Admin | Pick a track and session, mark the roster, read the track totals |
| `/admin/points` | Admin | Ledger, manual awards, point rules, instructor manual limit |
| `/admin/badges` | Admin | Badge definitions (platform and track), awards, revoke |
| `/instructor/attendance` | Instructor | Same marking screen for their own track |
| `/instructor/points` | Instructor | Ledger and manual awards in their track |
| `/student/achievements` | Student | Points, ranks, badges, recent transactions |
| `/student/attendance` | Student | Own attendance history and rate |
| `/leaderboard` | Signed in | Global board, plus a track filter when the user has access |

## Known limits

- Badge criteria are descriptive only; nothing awards a badge automatically yet.
- No notifications are sent for badges; points changes notify the student (existing `notify_user`).
- The leaderboard ranks students only; instructors and admins are not ranked.
- Attendance points depend on `point_rules`; deleting a rule leaves the transactions it already produced in place.
- Excused attendance counts toward neither the numerator nor the denominator of the attendance rate; `marked` shows how many sessions were recorded.

## Testing

- `supabase/tests/phase8_tests.sql`: 150 database tests (attendance rules, points sync, permissions, leaderboards, badges, dashboard).
- `scripts/e2e/phase8-api.mjs`: 75 live API checks against the hosted project. Seed with `seed.sql`, `seed7.sql`, `seed8.sql`; clean up with `cleanup.sql` and `cleanup-storage.sh`.
