# MSP Platform – Technical Decisions

**Phase 1 deliverable – November 25, 2026**

Architecture Decision Records (ADR style). Each records the decision, the alternatives, and why.

---

## ADR-001: Supabase as the entire backend

**Decision:** Use Supabase (Auth + PostgreSQL + Storage + Edge Functions) as the only backend.
**Alternatives:** custom Node/Nest API, Firebase, Pocketbase.
**Rationale:** mandated by the Master Instructions; free tier covers the load; RLS gives database-enforced authorization without maintaining an API layer; migrations are plain SQL and version-controllable.
**Consequence:** No server framework to deploy; sensitive logic lives in Edge Functions (Deno).

## ADR-002: Authorization enforced by Row Level Security, not client checks

**Decision:** Every table has RLS enabled with per-role policies; the frontend never decides access, it only renders what comes back.
**Rationale:** client-side checks are bypassable by design. With RLS, a forged request from a modified client gets nothing.
**Consequence:** A security-definer helper `current_user_role()` and membership-check helpers (`is_enrolled_in_track(track_id)`, `is_track_instructor(track_id)`) keep policies readable and non-recursive.

## ADR-003: Single `profiles` table with a role column (one role per user)

**Decision:** `profiles.role` in (`admin`,`instructor`,`student`), default `student`.
**Alternatives:** Supabase app_metadata roles, many-to-many role tables.
**Rationale:** one role per user matches the product; reading it from a table keeps admin role changes simple and auditable. JWT custom claims were rejected to avoid stale-token role drift.
**Consequence:** Route guards read the role from `profiles` after login and cache it in app state.

## ADR-004: Edge Functions for writes that must not be forgeable

**Decision:** Grading, bonus points, attendance marking, admin-side enrollment changes and notification fan-out go through Edge Functions holding the service-role key.
**Rationale:** RLS alone could let an instructor update any row their policy touches in unintended ways (e.g. score > max); a function adds validation that cannot be skipped.
**Consequence:** Client calls `supabase.functions.invoke(...)`; functions validate caller identity, role, and business bounds before writing.

## ADR-005: Tracks are the only learning unit (no courses)

**Decision:** Courses are removed. Sessions, materials, assignments, attendance, points and announcements reference `track_id`. Materials belong to a session. An instructor teaches exactly one track (`unique(instructor_id)`); a track can have several instructors. Students request a track and an admin approves.
**Rationale:** the business owner simplified the model: one level (Track) instead of two (Track and Course). Fewer joins and simpler access checks.
**Consequence:** a session with data cannot be deleted (restrict FKs), it is archived. Cross-track integrity uses composite foreign keys. Migration `20261128090000_tracks_only` ran on an empty hosted database.

## ADR-006: Private Storage buckets with signed URLs

**Decision:** `materials`, `submissions`, `avatars` are private buckets; the UI requests short-lived signed URLs.
**Rationale:** track materials must not be public links; submissions are private to student + instructor + admin.
**Consequence:** Storage RLS mirrors table policies (enrolled students and assigned instructors only).

## ADR-007: Vite + React + TypeScript + Tailwind, no component library

**Decision:** Hand-built reusable components styled with Tailwind.
**Alternatives:** MUI, Ant Design, shadcn/ui.
**Rationale:** mandated stack; Tailwind keeps bundle small on the free CDN; a small internal `shared` component set (tables, forms, modals, state wrappers) is enough.
**Consequence:** Design tokens defined once in Tailwind config; responsive design is a per-component requirement.

## ADR-008: Cloudflare Pages hosting wired to GitHub

**Decision:** GitHub is the single source of truth; Cloudflare Pages builds `main` automatically (`npm run build`, output `dist/`).
**Rationale:** mandated; free; atomic previews per PR.
**Consequence:** Environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) are set in the Cloudflare dashboard, never committed.

## ADR-009: Schema managed as version-controlled SQL migrations

**Decision:** All DDL lives in `/supabase/migrations`, applied in order; no manual dashboard edits to production schema.
**Rationale:** reproducible environments and reviewable security changes (RLS policies are code).
**Consequence:** Every phase that touches the schema ships a new migration file.

## ADR-010: No mock data, no placeholder interactions

**Decision:** Every UI element is wired to the real backend or does not ship.
**Rationale:** explicit Master Instruction rule.
**Consequence:** Features land behind complete vertical slices (schema → policies → function → UI), and each screen implements loading, empty, error and success states.

## ADR-011: Leaderboard and analytics as SQL views first

**Decision:** Leaderboard = ranked view over `bonus_points` + assignment scores; admin analytics = aggregate views.
**Alternatives:** precomputed tables with triggers.
**Rationale:** free-tier friendly and always consistent; can be promoted to materialized views if reads become hot.
**Consequence:** Views are created in migrations and covered by RLS-safe access patterns.

## ADR-012: In-app notifications stored in a table, Realtime optional later

**Decision:** Notifications are rows in `notifications`; the bell polls on navigation. Supabase Realtime subscription is a later enhancement.
**Rationale:** keeps Phase-early scope small; Realtime adds connection management complexity.
**Consequence:** The notification module is built so Realtime can be added without changing the table or UI contract.

## ADR-013: List filters are remembered per browser tab

**Decision:** Filters, searches, sorts, open tabs, the picked session/track and the page number on list pages are kept in `sessionStorage` through `usePersistedState` / `usePersistedPage` (`src/hooks/usePersistedState.ts`). Signing out clears them.
**Alternatives:** URL query parameters (shareable, but an in-app "Back to ..." link or the sidebar would still drop them); `localStorage` (survives for days, so a filter set once can quietly hide records later); React state only (what it replaced).
**Rationale:** the owner asked that a filter he set is still there after a refresh and after opening an application and coming back. A per-tab store covers refresh and every way of navigating back without changing any link.
**Consequence:** The filter control always shows the remembered value and the list keeps its "X of Y" count, so a restored filter is visible, not silent. The page is remembered too, so someone on rows 11-20 stays on them after a refresh or after opening an application and coming back; changing a filter or a search starts paging again at the first page, and a remembered page past the end of a shorter list is corrected to the last real page (`useClampPage`) instead of showing an empty table. A remembered track or session that no longer exists falls back to the first one, and a remembered tab that is not on the page falls back to the first tab.

## ADR-014: A rejected application closes that track to the student

**Decision:** once an application to a track is `rejected`, that student cannot apply to that track again. `apply_to_track` refuses it with "you were not accepted in this track, so you cannot apply to it again", the catalog shows a `Not accepted` badge in place of the Apply button, the sign-up answers skip the track, and a claimed Google Form application does not reopen it. The rejected row stays as history.
**Alternatives:** keeping the old rule (a rejection is history and the student may try again); deleting the rejected row so the partial unique index blocks it, which would lose the decision and its notes; a hard database trigger, which the RPC-only write path makes unnecessary.
**Rationale:** the owner saw a student rejected on a track apply to it again two days later and asked for it to stop (Dec 21, 2026).
**Consequence:** a decision is final for the track's instructors, and only an administrator can reopen a decided application as pending (`set_application_pending`, allowed for accepted/rejected by the guard trigger for an admin alone). Reopening an accepted application also drops the enrollment it created, so the student loses access to the track, and the student is told. A reopened rejection puts the student back in review and the track is open to them again. Instructors keep "Back to pending" for the open statuses (interview scheduled, waiting). Waiting stays an open, undecided state and blocks nothing. Migration: `supabase/migrations/20261221170000_block_reapply_after_rejection.sql`. The rejection email used to end with "You can apply again.", which the rule now refuses; since `supabase/migrations/20261225204500_rejection_email_other_tracks.sql` it closes with "You can apply to other tracks." The owner asked for the refusal not to be spelled out in the email.

## ADR-015: A closed track stays visible and takes no new applications

**Decision:** `track_status` gains `closed`, between `published` and `archived`. A closed track is readable like a published one, appears in Browse tracks and in the sign-up picker with a `Closed` badge, and offers no Apply button; the students already in it keep their sessions, materials, attendance and points untouched, and pending applications on it stay pending so the instructors can still decide them. `apply_to_track` refuses it with "this track is closed and is not taking new applications", `apply_signup_applications` skips it (it only ever applies to published tracks), and the leaderboard can still filter it.
**Alternatives:** hiding the track (`archived`, which the owner rejected: "مش عاوزه يختفى"); a manual "applications open" switch per track, which is the same thing with a second field to keep in sync.
**Rationale:** the owner wants to stop applications on a track once it has enough applicants while it stays visible to students (Dec 25, 2026).
**Consequence:** `catalog_tracks` and `signup_tracks` return `status`; both RPCs and the `tracks` select policy list closed tracks next to published ones, and closed tracks sort after the open ones inside their committee. Nothing is deleted and no enrollment changes. Migrations: `supabase/migrations/20261225190000_closed_track_status.sql` (the enum value, committed on its own) and `supabase/migrations/20261225190100_closed_track_logic.sql`.

## ADR-016: Interview times in emails are written in Cairo time

**Decision:** the interview notice and its email print the interview clock time in `Africa/Cairo` with the label `(Cairo time)`, e.g. "26 Dec 2026, 05:00 PM (Cairo time)", instead of "2026-12-26 15:00 UTC.".
**Alternatives:** keeping UTC (what it was, and what the platform's own screen disagreed with); formatting in the database server's zone; storing a formatted string on the application (wrong again the moment an instructor reschedules).
**Rationale:** the platform shows an interview in the viewer's own time (the student's browser, i.e. Egypt time) while the email said UTC, so the two were two hours apart; the owner read an interview email and asked for the email to carry the time the platform shows (Dec 25, 2026).
**Consequence:** the formatting lives where the email is composed, in `track_application_after_change`, for a new interview and for a reschedule, and the in-app notification carries the same wording. The stored value stays `timestamptz`, so any other display can still render it in another zone, and `Africa/Cairo` follows Egypt's daylight saving, so summer interviews print at UTC+3 with no code change. Assignment deadlines and session notices still print UTC; they were not part of this request. Migration: `supabase/migrations/20261225210000_interview_time_cairo.sql`.
