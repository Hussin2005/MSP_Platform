# MSP Platform – System Architecture

**Phase 1 deliverable – November 25, 2026**
**Status:** Approved by the user (Phase 2 started Nov 25, 2026).

> **Tracks-only note:** courses were removed; Track is the only learning unit. Sections below were rewritten accordingly. Exact columns live in DATABASE_SCHEMA.md.
>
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
| `admin` | Everything: manage users, tracks, assign instructors, view analytics |
| `instructor` | Manage sessions/materials/assignments/attendance for the one track they teach; grade submissions; award bonus points; give feedback |
| `student` | View only enrolled tracks; consume materials and sessions; submit assignments; see own grades, points, attendance, leaderboard |

A user has exactly one role. Role is set at signup (default `student`) and changeable only by admins. All RLS policies read the role through a security-definer helper `public.current_user_role()` to avoid recursive policy lookups.

---

## 5. Data Model (PostgreSQL)

Core tables (all with `id uuid primary key default gen_random_uuid()`, `created_at timestamptz default now()`, and RLS enabled):

| Table | Purpose | Key columns / constraints |
| --- | --- | --- |
| `profiles` | User identity + role | `id` FK → `auth.users`, `role` CHECK in (`admin`,`instructor`,`student`), `full_name`, `avatar_url` |
| `tracks` | The learning unit | `title`, `description`, `status` (`draft`,`published`,`closed`,`archived`) |
| `track_instructors` | Instructors of a track | `unique(instructor_id)`: one track per instructor; several instructors per track |
| `track_enrollments` | Students in a track | `unique(track_id,student_id)`, `status` |
| `track_applications` | Student applies to a track; instructors or admin review | one active application per student and track (partial unique index); `status` pending, interview_scheduled, accepted, rejected |
| `application_notes` | Interview notes (staff only) | `application_id`, `author_id`, `body` |
| `application_events` | Append-only status history | `from_status`, `to_status`, `actor_id` |
| `track_sessions` | Dynamic sessions | `track_id`, `session_number` (auto, reorderable), `status` (`active`,`archived`) |
| `learning_materials` | Materials of a session | `session_id`, `track_id`, `material_type` (pdf, powerpoint, word, video, youtube, onedrive, external_link, attachment) |
| `assignments` | Track assignments | `track_id`, optional `session_id`, `due_at`, `max_score` |
| `submissions` | Student submissions | UNIQUE(`assignment_id`,`student_id`), `storage_path`, `submitted_at`, `score`, `feedback`, `graded_by`, `graded_at` |
| `attendance_records` | Per-session attendance | UNIQUE(`session_id`,`student_id`), `status` (`present`,`absent`,`excused`), `marked_by` |
| `point_transactions` | Gamification points ledger | `student_id`, `track_id` (null for platform-wide), `points`, `reason`, `awarded_by` |
| `achievements` / `user_achievements` | Badge definitions + awards | UNIQUE(`user_id`,`achievement_id`) |
| `notifications` | Per-user notifications | `user_id`, `type`, `title`, `body`, `is_read`, `link` |

**Business rules enforced at the database level:**

- Multi-track platform: `tracks` is the only learning unit. There are no courses.
- An instructor teaches exactly one track (`unique(instructor_id)`); a track can have several instructors.
- Students apply to a track (`apply_to_track`); an instructor of the track or an admin schedules an interview and accepts or rejects (`decide_application`). Acceptance creates or re-activates the `track_enrollments` row in the same transaction. See `docs/APPLICATIONS.md`.
- Per-track independence: sessions, materials, assignments, attendance and points all hang off `track_id`; materials belong to a session.
- Sessions with data are archived, never deleted (restrict foreign keys).
- Access wall: every RLS read policy on track content checks `track_enrollments` (students) or `track_instructors` (instructors).

---

## 6. Security Architecture (RLS Summary)

| Table | student | instructor | admin |
| --- | --- | --- | --- |
| `profiles` | read own | read own | all |
| `tracks` | read published; content gated by enrollment | read own track + children | all |
| `learning_materials`, `track_sessions` | read only if enrolled in the track | read/write own track | all |
| `assignments` | read if enrolled | CRUD on own track | all |
| `submissions` | insert/read own (no update after graded) | read/grade students in own track | all |
| `attendance` | read own | read/write own track | all |
| `point_transactions` | read own | insert for own track | all |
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
4. **Enrolling / unenrolling students** (when performed by admin on behalf of a student) – validates the track.
5. **Notification fan-out** – new assignment, grade published, session added → inserts into `notifications`.
6. **Leaderboard computation** (if it becomes expensive) – computed server-side from `bonus_points` + `submissions.score`.

Reads (track content, own grades) stay client-side via supabase-js because RLS already enforces them.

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
| `tracks` | Track catalog, requests, track home |
| `assignments` | Assignment lists, submission upload, grading UI |
| `attendance` | Session roster marking, student attendance history |
| `gamification` | Points, leaderboard, achievements |
| `admin` | User management, track CRUD, instructor assignment, analytics |
| `notifications` | Notification list and read state |
| `shared` | Reusable components (tables, forms, modals, empty/loading/error states) |

Routing and per-role journeys are detailed in `USER_FLOWS.md`; decisions and rationale in `TECHNICAL_DECISIONS.md`; sequencing in `IMPLEMENTATION_ROADMAP.md`.
