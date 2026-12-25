# MSP Platform – User Flows

**Phase 1 deliverable – November 25, 2026**

Covers the designed journeys for the three roles and the frontend routing architecture. Nothing here is implemented yet.

---

## 1. Routing Architecture

React Router v6, with a role-aware guard wrapping protected areas:

```
/                        → redirect by role to the role home
/login                   → public
/signup                  → public (default role: student)
/forgot-password         → public

/app                     → authenticated shell (sidebar + topbar)
  /app/dashboard         → role-aware dashboard (all roles)

  # Student
  /app/tracks                      → track catalog (apply) + my applications
  /app/tracks/:trackId             → track home (guard: must be enrolled): sessions, materials, assignments
  /app/grades                      → my grades and feedback
  /app/attendance                  → my attendance history
  /app/leaderboard                 → platform / per-track leaderboard
  /app/achievements                → my badges

  # Instructor (adds)
  /app/teaching                          → my track (one only)
  /app/teaching/sessions                 → sessions, materials (planned UI)
  /app/teaching/assignments              → create/edit assignments (planned UI)
  /app/teaching/grading                  → submission queue (planned UI)
  /app/teaching/attendance               → mark per-session attendance (planned UI)

  # Admin (adds)
  /app/admin                     → analytics overview
  /app/admin/users               → manage users and roles
  /app/admin/tracks              → CRUD tracks, assign instructors, review applications, statistics

/app/notifications         → notification center (all roles)
/app/profile               → own profile (all roles)
```

**Guards:**
- `RequireAuth` – redirects to `/login` when there is no session.
- `RequireRole("admin" | "instructor" | "student")` – role check from `profiles`.
- `RequireEnrollment(trackId)` – student-facing track routes; redirects non-enrolled students to `/app/tracks`. RLS is the real enforcement; the guard only prevents dead-end screens.
- `RequireInstructorAssignment(trackId)` – instructor teaching routes.

Every data screen ships with loading, empty, error and success states (no fake buttons, no dead links).

---

## 2. Admin Journey

1. **Sign in** → lands on `/app/admin` analytics overview: total users, active tracks, enrollment counts, average scores, attendance rate.
2. **Create a track** (`/app/admin/tracks` → New): title, description, active flag.
3. **Publish the track** (status draft, published, closed or archived). A closed track stays visible to students but takes no new applications.
4. **Assign instructors** to the track: an instructor can hold only one track.
5. **Manage users** (`/app/admin/users`): change a role, deactivate an account, reset access.
6. **Review track applications** (instructors of the track do this too), or enroll students directly.
7. **Monitor**: per-track submission rates, grading backlog, attendance, leaderboard integrity.

## 3. Instructor Journey

1. **Sign in** → `/app/teaching` shows your track.
2. **Prepare sessions**: upload materials (files to Storage or external links) and add recorded sessions with ordering.
3. **Create an assignment**: title, description, due date, max score → enrolled students get a notification.
4. **Mark attendance** per session from the roster (present / absent / excused).
5. **Grade submissions** from the grading queue: view submission file, enter score (validated against max) and written feedback → student notified.
6. **Award bonus points** to a student with a reason (participation, helping others, early submission).
7. **Track the roster**: per-student grades, attendance percentage, points.

## 4. Student Journey

1. **Sign up / sign in** → `/app/dashboard` shows enrolled tracks, upcoming deadlines, unread notifications, current points and leaderboard position.
2. **Request a track** from the catalog; after admin approval open it (non-enrolled tracks are never reachable: route guard + RLS).
3. **Open the track** → materials, recorded sessions, assignments, own attendance.
4. **Consume content**: download/view materials, watch session recordings.
5. **Submit an assignment** before the due date (file upload to Storage); sees status (submitted / graded) and later the score + feedback.
6. **Earn points**: assignment scores + instructor bonus points feed the leaderboard.
7. **Check leaderboard and achievements** (`/app/leaderboard`, `/app/achievements`).
8. **Notifications**: new assignments, published grades, new sessions appear in the bell and `/app/notifications`.

---

## 5. Cross-Cutting Flows

- **First signup:** account created with role `student`; admin may later promote to `instructor` or `admin`.
- **Enrollment gate:** any attempt (direct URL) to open a track the student is not enrolled in ends at the guard, and even a forged client is blocked by RLS with an empty result.
- **Feedback loop:** grade published → notification → student opens assignment → sees score + feedback.
- **Gamification loop:** score/bonus inserted → leaderboard view reflects it → achievements checked and awarded.
