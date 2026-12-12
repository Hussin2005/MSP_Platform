# Attendance check-in by code or QR

Students mark themselves present for one session by redeeming a code the instructor opens for that session,
typed by hand or read from the QR code on the instructor's screen.

- Instructor: Attendance > pick a session > **Open check-in code**. The code and its QR appear; the roster
  below splits into **Checked in** (present and late, with the time they checked in) and **Not checked in**,
  where the instructor sets the remaining students by hand with the usual statuses.
- Student: **My attendance** > type the code, or **Scan QR** with the phone camera. A scanned QR opens the
  same page with the code already filled in, so the phone's own camera app works too.

## Decisions this feature makes

| Question | What the platform does |
| --- | --- |
| One code per session or one per instructor? | One per **session**. Opening a code closes that session's previous code, and a live code is unique across the platform, so a typed code can only ever mean one session. |
| How long does a code live? | **30 minutes** from the moment it is opened. The instructor can close it earlier (**Close code**) or replace it (**New code**). |
| What stops a check-in for a closed session? | The code must be live (not closed, not expired) **and** the session must be active (not archived) **and** the current time must fall between **one hour before** the session start and **twelve hours after** it. |
| How is "late" decided? | Against the session's own start time: present up to **15 minutes** after the start, late after that. Checking in before the start counts as present. |
| Can a student check in twice? | No. There is one attendance record per student and session; a second check-in returns the existing record and changes nothing. |
| Does a check-in overwrite a manual mark? | Never. If the instructor already marked the student absent or excused, the check-in is refused and the manual mark stands; the instructor can change it on the roster. |
| Who may open a code? | The track's instructors and admins (`can_manage_track`). A student cannot open one. |
| Who may redeem a code? | Only the signed-in student, only for themselves, and only when they are enrolled (active or completed) in the session's track. |
| What is in the QR? | A link: `<site>/student/attendance?code=<CODE>`. The page reads the code from the URL. |
| Points | A check-in awards points through the same attendance ledger as a manual mark (present 5, late 2 by the default rules). |

## Where it lives

- `supabase/migrations/20261215090000_session_checkin.sql`: the `session_checkin_codes` table, the columns
  `attendance_records.checked_in_at` and `checkin_code_id`, and the functions `open_checkin_code`,
  `close_checkin_code`, `current_checkin_code`, `checkin_with_code` (plus `attendance_roster` with
  `checked_in_at`).
- `supabase/tests/checkin_tests.sql`: 51 tests, rolled back.
- `src/services/checkin.ts`, `src/features/attendance/` (`CheckinCodeCard`, `StudentCheckinCard`, `QrScanner`,
  `QrCode`), `src/features/gamification/AttendanceManager.tsx`, `src/pages/student/StudentAttendancePage.tsx`.
- `public/_headers`: `Permissions-Policy` allows the camera on this site only (`camera=(self)`), so the in-app
  scanner works; everything else (microphone, geolocation, payment) stays off.

## Limits

- The camera scanner needs HTTPS and a browser with `getUserMedia` (Chrome, Safari 14.3+, Firefox). Typing the
  code always works, so a blocked camera is never a dead end.
- A student can only check in for themselves and only while the code is live: sharing the code with someone at
  home is limited by its 30-minute life and the session window, not prevented.
- There is no per-student rate limit; the code is the only secret, and a wrong code is simply refused.
