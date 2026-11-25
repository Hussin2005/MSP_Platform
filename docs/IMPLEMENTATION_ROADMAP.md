# MSP Platform – Implementation Roadmap

**Phase 1 deliverable – November 25, 2026**

Phase 1 (this document set) is complete. Each phase below is executed only when explicitly requested, per the Master Instructions. No application code has been written.

---

## Phase 2 – Foundation and Project Setup

**Goal:** runnable empty shell deployed end to end.

- Scaffold Vite + React + TypeScript; configure Tailwind, React Router, ESLint.
- Create Supabase project; wire env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
- Migration 0001: `profiles` table, `current_user_role()`, signup trigger (auto-create profile), RLS policies.
- Auth screens: login, signup, forgot password; session persistence; `RequireAuth` guard.
- App shell: role-aware sidebar/topbar, placeholder-free dashboard with real user data.
- GitHub repo + Cloudflare Pages auto-deploy; env vars in Cloudflare dashboard.
- **Acceptance:** a user can sign up, log in, see their role-correct shell on the live URL, log out.

## Phase 3 – Tracks, Courses, Enrollments (Admin core)

- Migration: `tracks`, `courses`, `course_instructors`, `enrollments`, `track_enrollments` + RLS.
- Admin UI: track CRUD, course CRUD inside tracks, instructor assignment, enrollment management.
- Student UI: my tracks, course home with enrollment guard (`RequireEnrollment`).
- Edge Function: admin enrollment/unenrollment with validation.
- **Acceptance:** admin builds a track with a course, assigns an instructor, enrolls a student; the student sees only that course; a non-enrolled student gets nothing even via direct URL.

## Phase 4 – Content: Materials and Recorded Sessions

- Migration: `materials`, `sessions` + RLS; private `materials` Storage bucket with policies.
- Instructor UI: upload/order materials, add sessions (upload or embed link).
- Student UI: browse/download materials and watch sessions (signed URLs).
- Notifications on new material/session (Edge Function fan-out).
- **Acceptance:** instructor publishes content; enrolled students consume it; outsiders cannot open the signed URLs.

## Phase 5 – Assignments and Grading

- Migration: `assignments`, `submissions` + RLS; private `submissions` bucket.
- Instructor UI: assignment CRUD, grading queue, score + feedback form.
- Student UI: assignment list with due dates, file submission, status, grade + feedback view.
- Edge Function: grading with score bounds and instructor-assignment validation; notification on grade published.
- **Acceptance:** full loop assignment → submit → grade → feedback visible; score above max is rejected server-side.

## Phase 6 – Attendance

- Migration: `attendance` + RLS.
- Instructor UI: per-session roster marking (present/absent/excused), edit window.
- Student UI: attendance history and per-course percentage.
- Edge Function: attendance marking validation.
- **Acceptance:** instructor marks a session; students see updated percentages; backdating beyond the window fails.

## Phase 7 – Gamification: Points, Leaderboard, Achievements

- Migration: `bonus_points`, `achievements`, `user_achievements`; leaderboard and analytics views.
- Instructor UI: award bonus points with reason.
- Student UI: points breakdown, leaderboard (platform + per track), achievements page.
- Edge Function: bonus awarding validation.
- **Acceptance:** points move the leaderboard immediately; achievements unlock correctly; students cannot affect their own points.

## Phase 8 – Notifications, Analytics, Hardening and Launch

- Notification center UI + unread count; optional Supabase Realtime upgrade.
- Admin analytics dashboard (enrollments, submission and attendance rates, score averages).
- End-to-end hardening pass: RLS audit, negative-path tests (forged requests), responsive pass, loading/empty/error sweep.
- Final deployment verification on Cloudflare Pages.
- **Acceptance:** full checklist from the Master Instructions green on the live deployment.

---

## Cross-Phase Standards (applied every phase)

1. Inspect before modifying; preserve working code.
2. New schema only via versioned migrations with RLS.
3. No mock data, no dead buttons.
4. TypeScript strict; reusable components.
5. Loading, empty, success and error states on every data screen.
6. Responsive by default.
7. Feature tested against the real backend before being called complete.
8. End-of-phase report: what was built, files created/modified, DB changes, security changes, tests, known issues, checklist, suggested next step.

## Open Items Needed From the Owner Before Phase 2

- A Supabase account/project (free tier) — or credentials to create one.
- A GitHub repository for the code.
- A Cloudflare account for Pages deployment.
- Confirmation of the platform name/branding shown in the UI ("MSP").
