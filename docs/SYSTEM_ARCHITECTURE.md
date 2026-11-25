# MSP Platform – System Architecture

**Phase 1 deliverable – November 25, 2026**
**Status:** Approved by the user (Phase 2 started Nov 25, 2026).

> **Phase 2 note:** the implemented schema follows the user's Phase 2 entity list, which supersedes the draft data model in section 5 below. Differences: roles live in `user_roles` (not `profiles.role`); `enrollments` -> `course_enrollments`; `materials` -> `learning_materials` (+ `course_modules`); `sessions` -> `course_sessions`; `attendance` -> `attendance_records`; `bonus_points` -> `point_transactions` (+ `point_rules`); `achievements` -> `badges` / `student_badges`; `track_enrollments` dropped (derived from course enrollments); grades and feedback are separate tables. See `DATABASE_SCHEMA.md` and `SECURITY_MODEL.md`.

---

## 1. Project Discovery

A full inspection was performed before any design work:

- **No existing project, repository, or scaffold was supplied.** No `package.json`, no Vite/React source, no Supabase project, no migrations, no GitHub repo.
- **No existing technologies or dependencies to preserve.** The build is greenfield.
- **No implemented features exist.** Everything in the Master Project Instructions is net-new.
- **Known gaps to resolve in Phase 2 setup:**
  - Supabase project must be created (free tier) and its URL + anon key supplied via environment variables.
  - GitHub repository must be created for version control.
  - Cloudflare Pages project must be connected to that repo for deployment.

All architecture below is therefore designed from the Master Project Instructions and the stated business rules, not from inherited code.

---

## 2. Goals and Constraints

| Concern | Decision driver |
| --- | --- |
| Zero paid services | Supabase free tier + Cloudflare Pages free tier only |
| Strong security | PostgreSQL Row Level Security on every table; service-role key never shipped to the client |
| Three roles with different powers | Single `profiles` table with a `role` column, enforced by RLS and route guards |
| Real backend everywhere | No mock data; every screen reads/writes Supabase |
| Version-controlled schema | All schema changes as SQL migrations in the repo |

---

## 3. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Cloudflare Pages (CDN)                  │
│   React + TypeScript + Vite SPA (Tailwind, React Router)    │
└──────────────┬──────────────────────────────────────────────┘
               │ HTTPS (supabase-js, anon key only)
┌──────────────▼──────────────────────────────────────────────┐
│                         Supabase                            │
│  ┌─────────────┐  ┌──────────────────┐  ┌────────────────┐  │
│  │ Supabase    │  │ PostgreSQL       │  │ Supabase       │  │
│  │ Auth        │  │ + Row Level      │  │ Storage        │  │
│  │ (email/pwd, │  │ Security on      │  │ (materials,    │  │
│  │ JWT roles)  │  │ every table      │  │ submissions,   │  │
│  └─────────────┘  └──────────────────┘  │ avatars)       │  │
│                  ┌──────────────────┐   └────────────────┘  │
│                  │ Edge Functions   │                       │
│                  │ (sensitive ops:  │                       │
│                  │ grading, bonus,  │                       │
│                  │ notifications)   │                       │
│                  └──────────────────┘                       │
└─────────────────────────────────────────────────────────────┘
               ▲
│  GitHub repo: source + /supabase/migrations (CI push to     │
│  Cloudflare Pages on merge to main)                         │
```

**Key principle:** the browser only ever holds the **anon key**. All authorization is enforced in Postgres through RLS, and anything a student must never be able to forge (grades, bonus points, attendance confirmation) goes through an Edge Function using the service role key server-side.

---

## 4. Roles and Access Model

One `profiles` table extends `auth.users`:

| Role | Can do |
| --- | --- |
| `admin` | Everything: manage users, tracks, courses, assign instructors, view analytics |
| `instructor` | Manage content/sessions/assignments/attendance for courses they are assigned to; grade submissions; award bonus points; give feedback |
| `student` | View only enrolled tracks/courses; consume materials and sessions; submit assignments; see own grades, points, attendance, leaderboard |

A user has exactly one role. Role is set at signup (default `student`) and changeable only by admins. All RLS policies read the role through a security-definer helper `public.current_user_role()` to avoid recursive policy lookups.

---

## 5. Data Model (PostgreSQL)

Core tables (all with `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()`, and RLS enabled):

| Table | Purpose | Key columns / constraints |
| --- | --- | --- |
| `profiles` | User identity + role | `id` FK → `auth.users`, `role` CHECK in (`admin`,`instructor`,`student`), `full_name`, `avatar_url` |
| `tracks` | Learning tracks | `title`, `description`, `is_active` |
| `courses` | Courses inside a track | `track_id` FK → tracks, `title`, `description`, `is_published` |
| `course_instructors` | Many-to-many: instructors ↔ courses | UNIQUE(`course_id`,`instructor_id`) |
| `enrollments` | Many-to-many: students ↔ courses | UNIQUE(`course_id`,`student_id`), `status` (`active`,`completed`,`dropped`) |
| `track_enrollments` | Optional roll-up: students ↔ tracks | UNIQUE(`track_id`,`student_id`) |
| `materials` | Course files/links | `course_id` FK, `title`, `storage_path` or `external_url`, `order_index` |
| `sessions` | Recorded sessions | `course_id` FK, `title`, `video_url` (Storage or embed), `session_date`, `order_index` |
| `assignments` | Course assignments | `course_id` FK, `title`, `description`, `due_at`, `max_score` |
| `submissions` | Student submissions | UNIQUE(`assignment_id`,`student_id`), `storage_path`, `submitted_at`, `score`, `feedback`, `graded_by`, `graded_at` |
| `attendance` | Per-session attendance | UNIQUE(`session_id`,`student_id`), `status` (`present`,`absent`,`excused`), `marked_by` |
| `bonus_points` | Gamification points | `student_id`, `course_id` (nullable for platform-wide), `points`, `reason`, `awarded_by` |
| `achievements` / `user_achievements` | Badge definitions + awards | UNIQUE(`user_id`,`achievement_id`) |
| `notifications` | Per-user notifications | `user_id`, `type`, `title`, `body`, `is_read`, `link` |

**Business rules enforced at the database level:**

- Multi-track platform → `tracks` is a first-class table.
- Course belongs to exactly one track (`courses.track_id NOT NULL`); a track holds many courses.
- Students enroll in many tracks and many courses → `track_enrollments` + `enrollments`.
- Instructor teaches many courses; a course may have many instructors → `course_instructors`.
- Per-course independence → materials, sessions, assignments, enrollments and attendance all hang off `course_id`/`session_id`, never off tracks directly.
- Access wall → every RLS read policy on course content checks `enrollments` (students) or `course_instructors` (instructors).

---

## 6. Security Architecture (RLS Summary)

| Table | student | instructor | admin |
| --- | --- | --- | --- |
| `profiles` | read own | read own | all |
| `tracks` / `courses` | read active/published (courses further gated by enrollment for content) | read assigned + children | all |
| `materials`, `sessions` | read only if enrolled in the course | read/write assigned courses | all |
| `assignments` | read if enrolled | CRUD on assigned courses | all |
| `submissions` | insert/read own (no update after graded) | read/grade students in assigned courses | all |
| `attendance` | read own | read/write assigned courses | all |
| `bonus_points` | read own | insert for assigned courses | all |
| `notifications` | read/update own `is_read` | — | all |
| leaderboards (view) | read (public within platform) | read | read |

**Storage buckets:** `materials`, `submissions`, `avatars`. All private; access via signed URLs gated by storage policies mirroring the table rules above (enrolled students and assigned instructors only).

**Secrets:** only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` reach the frontend. The service-role key lives exclusively in Edge Function secrets.

---

## 7. Sensitive Operations (Server-Side Only)

These must never be trustable from the browser, so each is an Edge Function (service-role) with explicit validation:

1. **Grading a submission** – verifies caller is an assigned instructor, score ≤ `max_score`.
2. **Awarding bonus points** – verifies instructor assignment and positive point bounds.
3. **Marking attendance** – verifies instructor assignment; prevents backdating beyond a window.
4. **Enrolling / unenrolling students** (when performed by admin on behalf of a student) – validates track/course consistency.
5. **Notification fan-out** – new assignment, grade published, session added → inserts into `notifications`.
6. **Leaderboard computation** (if it becomes expensive) – computed server-side from `bonus_points` + `submissions.score`.

Reads (course content, own grades) stay client-side via supabase-js because RLS already enforces them.

---

## 8. Notifications and Analytics

- **Notifications:** table-driven (in-app bell + unread count). Phase-later options: Supabase Realtime subscription on `notifications` for instant delivery.
- **Analytics (admin dashboard):** SQL views over enrollments, submissions (average scores, submission rates), attendance rates, and points distribution. Leaderboard is a ranked view over `bonus_points` aggregated per student per track/course.

---

## 9. Frontend Module Map

| Module | Responsibilities |
| --- | --- |
| `auth` | Login, signup, password reset, session persistence, route guards |
| `layout` | App shell, role-aware sidebar/nav, notification bell |
| `tracks` | Track listing and detail |
| `courses` | Course detail, materials, sessions |
| `assignments` | Assignment lists, submission upload, grading UI |
| `attendance` | Session roster marking, student attendance history |
| `gamification` | Points, leaderboard, achievements |
| `admin` | User management, track/course CRUD, instructor assignment, analytics |
| `notifications` | Notification list and read state |
| `shared` | Reusable components (tables, forms, modals, empty/loading/error states) |

Routing and per-role journeys are detailed in `USER_FLOWS.md`; decisions and rationale in `TECHNICAL_DECISIONS.md`; sequencing in `IMPLEMENTATION_ROADMAP.md`.
