# MSP Platform – Database Schema (Track-based, after the Tracks-only migration)

**Source of truth:** `supabase/migrations/`. This file is generated from the migrated schema and annotated by hand.

## Conventions

- Every table has a `uuid` primary key (`gen_random_uuid()`), except `platform_settings` (text key) and `profiles` (its `id` is the `auth.users` uuid).
- `created_at` / `updated_at` are `timestamptz`; `updated_at` is maintained by the `set_updated_at` trigger.
- Totals are never stored: a student's points are `SUM(point_transactions.points)` (view `student_point_totals`); late submissions are `submitted_at > assignments.due_at`; grading state is the presence of a `grades` row; a student's membership of a track is a `track_enrollments` row.
- There is no Courses concept. A **Track** is the main unit. Cross-track integrity uses composite FKs: a material's `(session_id, track_id)` and an assignment's optional `(session_id, track_id)` must reference a session of the same track.
- Student-owned data is protected with `ON DELETE RESTRICT` (tracks with enrollments/assignments/sessions and users with point history cannot be deleted; archive/deactivate instead).

## Tables

### Identity

#### `profiles`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no |  | auth.users (CASCADE) |
| `full_name` | text | no | `''::text` |  |
| `avatar_url` | text | yes |  |  |
| `is_active` | bool | no | `true` |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `profiles_full_name_check: CHECK ((char_length(full_name) <= 200))`

#### `user_roles`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `user_id` | uuid | no |  | profiles (CASCADE) |
| `role` | app_role | no |  |  |
| `granted_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `user_roles_user_role_key: UNIQUE (user_id, role)`

Indexes:
- `user_roles_role_idx on user_roles USING btree (role)`
- `UNIQUE user_roles_user_role_key on user_roles USING btree (user_id, role)`

### Learning structure

#### `tracks`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |
| `status` | track_status | no | `'draft'::track_status` | `draft`, `published`, `closed`, `archived`. A closed track is in the catalog and takes no new applications. |
| `requirements` | text | yes |  |  |
| `image_path` | text | yes |  |  |

Constraints:
- `tracks_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `tracks_status_idx on tracks USING btree (status)`
- `UNIQUE tracks_title_key on tracks USING btree (lower(title))`

#### `track_instructors`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `track_id` | uuid | no |  | tracks (CASCADE) |
| `instructor_id` | uuid | no |  | profiles (CASCADE) |
| `assigned_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `track_instructors_key: UNIQUE (track_id, instructor_id)`
- `track_instructors_one_track_per_instructor: UNIQUE (instructor_id)`

Indexes:
- `UNIQUE track_instructors_key on track_instructors USING btree (track_id, instructor_id)`
- `UNIQUE track_instructors_one_track_per_instructor on track_instructors USING btree (instructor_id)`
- `track_instructors_track_idx on track_instructors USING btree (track_id)`

#### `track_enrollments`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | enrollment_status | no | `'active'::enrollment_status` |  |
| `enrolled_by` | uuid | yes |  | profiles (SET NULL) |
| `enrolled_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `track_enrollments_key: UNIQUE (track_id, student_id)`

Indexes:
- `UNIQUE track_enrollments_key on track_enrollments USING btree (track_id, student_id)`
- `track_enrollments_student_idx on track_enrollments USING btree (student_id, status)`

#### `track_applications` (evolved from `enrollment_requests`)

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `track_id` | uuid | no |  | tracks (CASCADE) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | application_status | no | `'pending'` | pending, interview_scheduled, accepted, rejected |
| `statement` | text | no |  | 1 to 2000 characters |
| `interview_at` | timestamptz | yes |  | required while `interview_scheduled` |
| `interview_location` | text | yes |  |  |
| `decided_by` | uuid | yes |  | profiles (SET NULL) |
| `decided_at` | timestamptz | yes |  | set exactly when accepted or rejected |
| `decision_note` | text | yes |  |  |
| `created_at`, `updated_at` | timestamptz | no | `now()` |  |

Indexes: `UNIQUE track_applications_active_key (track_id, student_id) WHERE status IN ('pending','interview_scheduled','accepted')`, `track_applications_track_status_idx (track_id, status)`, plus student and track indexes.

Triggers: `track_applications_guard` (allowed transitions, immutable identity/statement, decisions only by an instructor of the track or an admin, final states cannot change), `track_application_after_change` (history event, in-app notifications, enrollment upsert on acceptance).

#### `application_notes`: `id`, `application_id` (CASCADE), `author_id` (SET NULL), `body` (1 to 4000), `created_at`. Staff only.

#### `application_events`: `id`, `application_id` (CASCADE), `actor_id` (SET NULL), `from_status`, `to_status`, `note`, `created_at`. Append-only.

### Learning materials

#### `learning_materials`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `session_id` | uuid | no |  |  |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `material_type` | material_type | no | `'pdf'::material_type` |  |
| `url` | text | yes |  |  |
| `storage_path` | text | yes |  |  |
| `position` | integer | no | `0` |  |
| `is_published` | boolean | no | `false` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `learning_materials_link_check: CHECK (((material_type <> ALL (ARRAY['youtube'::material_type, 'onedrive'::material_type, 'external_link'::material_type])) OR (url IS NOT NULL)))`
- `learning_materials_position_check: CHECK (("position" >= 0))`
- `learning_materials_source_check: CHECK (((url IS NOT NULL) OR (storage_path IS NOT NULL)))`
- `learning_materials_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`
- `learning_materials_url_check: CHECK (((url IS NULL) OR (url ~* '^https?://'::text)))`

Indexes:
- `learning_materials_session_idx on learning_materials USING btree (session_id, "position")`
- `learning_materials_track_idx on learning_materials USING btree (track_id)`

### Assignments

#### `assignments`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `due_at` | timestamptz | yes |  |  |
| `max_score` | numeric(6,2) | no | `100` |  |
| `allow_late` | boolean | no | `false` |  |
| `is_published` | boolean | no | `false` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `session_id` | uuid | yes |  |  |

Constraints:
- `assignments_id_track_key: UNIQUE (id, track_id)`
- `assignments_max_score_check: CHECK ((max_score > (0)::numeric))`
- `assignments_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `UNIQUE assignments_id_track_key on assignments USING btree (id, track_id)`
- `assignments_session_idx on assignments USING btree (session_id)`
- `assignments_track_idx on assignments USING btree (track_id, due_at)`

#### `assignment_attachments`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `assignment_id` | uuid | no |  | assignments (CASCADE) |
| `file_name` | text | no |  |  |
| `storage_path` | text | no |  |  |
| `mime_type` | text | yes |  |  |
| `size_bytes` | int8 | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `assignment_attachments_size_bytes_check: CHECK (((size_bytes IS NULL) OR (size_bytes >= 0)))`

Indexes:
- `assignment_attachments_assignment_idx on assignment_attachments USING btree (assignment_id)`

#### `submissions`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `assignment_id` | uuid | no |  | assignments (RESTRICT) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `body` | text | yes |  |  |
| `submitted_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `submissions_key: UNIQUE (assignment_id, student_id)`

Indexes:
- `submissions_student_idx on submissions USING btree (student_id)`
- `UNIQUE submissions_key on submissions USING btree (assignment_id, student_id)`

#### `submission_files`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `submission_id` | uuid | no |  | submissions (CASCADE) |
| `file_name` | text | no |  |  |
| `storage_path` | text | no |  |  |
| `mime_type` | text | yes |  |  |
| `size_bytes` | int8 | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `submission_files_size_bytes_check: CHECK (((size_bytes IS NULL) OR (size_bytes >= 0)))`

Indexes:
- `submission_files_submission_idx on submission_files USING btree (submission_id)`

#### `submission_feedback`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `submission_id` | uuid | no |  | submissions (CASCADE) |
| `author_id` | uuid | yes |  | profiles (SET NULL) |
| `body` | text | no |  |  |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `submission_feedback_body_check: CHECK (((char_length(body) >= 1) AND (char_length(body) <= 5000)))`

Indexes:
- `submission_feedback_submission_idx on submission_feedback USING btree (submission_id)`

#### `grades`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `submission_id` | uuid | no |  | submissions (CASCADE) |
| `score` | numeric | no |  |  |
| `graded_by` | uuid | yes |  | profiles (SET NULL) |
| `graded_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `grades_score_check: CHECK ((score >= (0)::numeric))`
- `grades_submission_id_key: UNIQUE (submission_id)`

Indexes:
- `UNIQUE grades_submission_id_key on grades USING btree (submission_id)`

### Attendance

#### `track_sessions`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `starts_at` | timestamptz | no |  |  |
| `ends_at` | timestamptz | yes |  |  |
| `recording_url` | text | yes |  |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `session_number` | integer | yes |  |  |
| `status` | session_status | no | `'active'::session_status` |  |

Constraints:
- `track_sessions_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`
- `track_sessions_id_track_key: UNIQUE (id, track_id)`
- `track_sessions_number_key: UNIQUE (track_id, session_number) DEFERRABLE`
- `track_sessions_session_number_check: CHECK ((session_number > 0))`
- `track_sessions_time_check: CHECK (((ends_at IS NULL) OR (ends_at > starts_at)))`

Indexes:
- `UNIQUE track_sessions_id_track_key on track_sessions USING btree (id, track_id)`
- `UNIQUE track_sessions_number_key on track_sessions USING btree (track_id, session_number)`
- `track_sessions_track_idx on track_sessions USING btree (track_id, session_number)`

#### `attendance_records`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `session_id` | uuid | no |  | track_sessions (RESTRICT) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | attendance_status | no |  |  |
| `note` | text | yes |  |  |
| `marked_by` | uuid | yes |  | profiles (SET NULL) |
| `marked_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `instructor_id` | uuid | yes |  | profiles (SET NULL) |

Constraints:
- `attendance_records_key: UNIQUE (session_id, student_id)`

Indexes:
- `UNIQUE attendance_records_key on attendance_records USING btree (session_id, student_id)`
- `attendance_records_student_idx on attendance_records USING btree (student_id)`
- `attendance_records_track_idx on attendance_records USING btree (track_id)`

### Gamification

#### `point_rules`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `code` | text | no |  |  |
| `name` | text | no |  |  |
| `description` | text | yes |  |  |
| `points` | integer | no |  |  |
| `is_active` | boolean | no | `true` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | yes |  | tracks (CASCADE) |

Constraints:
- `point_rules_code_check: CHECK ((code ~ '^[a-z0-9_]{2,60}$'::text))`
- `point_rules_code_key: UNIQUE (code)`
- `point_rules_points_check: CHECK (((points <> 0) AND (abs(points) <= 10000)))`

Indexes:
- `UNIQUE point_rules_code_key on point_rules USING btree (code)`
- `point_rules_track_idx on point_rules USING btree (track_id)`

#### `point_transactions`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `student_id` | uuid | no |  | profiles (RESTRICT) |
| `rule_id` | uuid | yes |  | point_rules (SET NULL) |
| `points` | integer | no |  |  |
| `source_type` | text | no |  |  |
| `source_id` | uuid | yes |  |  |
| `reason` | text | yes |  |  |
| `awarded_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | yes |  | tracks (RESTRICT) |

Constraints:
- `point_transactions_points_check: CHECK ((points <> 0))`
- `point_transactions_source_pair: CHECK (((source_id IS NULL) OR (source_type <> ''::text)))`
- `point_transactions_source_type_check: CHECK (((char_length(source_type) >= 1) AND (char_length(source_type) <= 60)))`

Indexes:
- `point_transactions_rule_idx on point_transactions USING btree (rule_id)`
- `UNIQUE point_transactions_source_key on point_transactions USING btree (student_id, source_type, source_id, COALESCE(rule_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE (source_id IS NOT NULL)`
- `point_transactions_student_idx on point_transactions USING btree (student_id, created_at DESC)`
- `point_transactions_track_idx on point_transactions USING btree (track_id)`

#### `badges`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `code` | text | no |  |  |
| `name` | text | no |  |  |
| `description` | text | yes |  |  |
| `icon` | text | yes |  |  |
| `is_active` | bool | no | `true` |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `badges_code_check: CHECK ((code ~ '^[a-z0-9_]{2,60}$'::text))`
- `badges_code_key: UNIQUE (code)`

Indexes:
- `UNIQUE badges_code_key on badges USING btree (code)`

#### `student_badges`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `badge_id` | uuid | no |  | badges (CASCADE) |
| `awarded_by` | uuid | yes |  | profiles (SET NULL) |
| `awarded_at` | timestamptz | no | `now()` |  |

Constraints:
- `student_badges_key: UNIQUE (student_id, badge_id)`

Indexes:
- `student_badges_badge_idx on student_badges USING btree (badge_id)`
- `UNIQUE student_badges_key on student_badges USING btree (student_id, badge_id)`

### Platform

#### `notifications`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `user_id` | uuid | no |  | profiles (CASCADE) |
| `type` | text | no |  |  |
| `title` | text | no |  |  |
| `body` | text | yes |  |  |
| `link` | text | yes |  |  |
| `read_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |

Indexes:
- `notifications_unread_idx on notifications USING btree (user_id) WHERE (read_at IS NULL)`
- `notifications_user_idx on notifications USING btree (user_id, created_at DESC)`

#### `notification_outbox`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `application_id` | uuid | no |  | track_applications (CASCADE) |
| `to_email` | text | no |  |  |
| `kind` | text | no |  |  |
| `subject` | text | no |  |  |
| `body` | text | no |  |  |
| `status` | text | no | `'pending'` |  |
| `attempts` | int | no | `0` |  |
| `last_error` | text | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |
| `sent_at` | timestamptz | yes |  |  |

Constraints:
- `UNIQUE (application_id, to_email, kind)` — one mail of each kind per recipient and application, so retries never send duplicates.
- `kind` is one of `application_received`, `interview_scheduled`, `application_accepted`, `application_rejected`; `status` is `pending`, `sent` or `failed`.

Not readable by app roles. Written by the `track_application_after_change` trigger; processed only by the `send-email` Edge Function through `claim_outbox_batch` / `resolve_outbox_email` (granted to `service_role` only). Failed rows are retried with backoff by the `send-email-outbox` pg_cron job (every minute, via pg_net; URL, hook secret and anon key read from the Supabase Vault secrets `send_email_function_url`, `send_email_hook_secret`, `send_email_anon_key`).

#### `announcements`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `author_id` | uuid | yes |  | profiles (SET NULL) |
| `title` | text | no |  |  |
| `body` | text | no |  |  |
| `is_published` | boolean | no | `true` |  |
| `published_at` | timestamptz | no | `now()` |  |
| `expires_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |
| `track_id` | uuid | yes |  | tracks (CASCADE) |

Constraints:
- `announcements_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `announcements_track_idx on announcements USING btree (track_id, published_at DESC)`

#### `audit_logs`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `actor_id` | uuid | yes |  |  |
| `action` | text | no |  |  |
| `table_name` | text | no |  |  |
| `record_id` | uuid | yes |  |  |
| `old_data` | jsonb | yes |  |  |
| `new_data` | jsonb | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |

Indexes:
- `audit_logs_actor_idx on audit_logs USING btree (actor_id)`
- `audit_logs_table_idx on audit_logs USING btree (table_name, created_at DESC)`

#### `platform_settings`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `key` | text | no |  |  |
| `value` | jsonb | no |  |  |
| `updated_by` | uuid | yes |  | profiles (SET NULL) |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `platform_settings_key_check: CHECK ((key ~ '^[a-z0-9_]{2,80}$'::text))`

## View

- `student_point_totals` (`security_invoker`): `student_id`, `total_points`, `transactions`. RLS of `point_transactions` applies to whoever queries it.

## Functions and triggers

Helpers (used by RLS): `has_role`, `is_admin`, `is_instructor`, `is_track_instructor`, `can_manage_track`, `is_enrolled_in_track`, `can_access_track`, `instructs_student`, `studies_with_instructor`, `track_of_assignment`, `track_of_submission`, `track_of_session`, `try_uuid`, `owns_submission`, `submission_is_graded`, `assignment_is_published`.

RPCs (single transaction each): `grant_role`, `revoke_role`, `set_user_active`, `enroll_student`, `set_enrollment_status`, `assign_instructor`, `unassign_instructor`, `reorder_sessions`, `leaderboard`, `get_track_stats`, `apply_to_track`, `schedule_interview`, `decide_application`, `add_application_note`, `list_applications`, `cancel_enrollment_request`, `catalog_tracks`, `update_track_details` (an instructor's own track: description, requirements, image), `admin_list_track_enrollments`, `admin_enroll_student`, `admin_drop_enrollment`, `grade_submission`, `record_attendance`, `award_points`, `award_badge`, `delete_badge`, `update_platform_setting`. Not callable by app users: `bootstrap_first_admin`, `notify_user`, `queue_application_email`, `claim_outbox_batch`, `resolve_outbox_email`.

Triggers:
- `on_auth_user_created`: creates profile + `student` role for every new auth user (role is hardcoded, never read from signup data).
- `set_updated_at` on all mutable tables.
- Role checks: instructors must hold the `instructor` role, enrolled/requesting users the `student` role.
- Submissions: assignment must be published, student actively enrolled, deadline respected unless `allow_late`, locked once graded. Submission files lock the same way.
- Grades: `score <= assignments.max_score`.
- Attendance: student must be enrolled in the track of the session; `track_id` is filled from the session and `instructor_id` is the responsible instructor.
- Instructors: `unique(instructor_id)` on `track_instructors` means an instructor teaches exactly one track; a track can have several instructors.
- Sessions: `session_number` is assigned automatically (next free number), unique per track (deferrable, so `reorder_sessions` can swap numbers); `track_id` can never change on sessions, materials or assignments. A session with attendance, materials or assignments cannot be deleted (foreign keys restrict); archive it instead.
- `point_transactions`: UPDATE and DELETE blocked (append-only; correct with a compensating row).
- `track_application_after_change`: queues the matching `notification_outbox` rows in the same transaction as each application change.
- `audit_row_change`: writes to `audit_logs` for roles, instructors, enrollments, enrollment decisions, grades, points, badges, tracks, track sessions, settings and account (de)activation.

## Duplicate prevention summary

| Rule | Mechanism |
|---|---|
| One enrollment per student and track | `unique (track_id, student_id)` |
| One track per instructor | `unique (instructor_id)` on `track_instructors` |
| One session number per track | `unique (track_id, session_number)` (deferrable) |
| One open enrollment request per student and track | partial unique index on `status = 'pending'` |
| One attendance record per student and session | `unique (session_id, student_id)` |
| One submission per student and assignment | `unique (assignment_id, student_id)` |
| One grade per submission | `unique (submission_id)` |
| One award per source event and rule | unique index on `(student_id, source_type, source_id, rule_id)` where `source_id is not null`; `award_points` requires a source for rule awards |
| One badge per student | `unique (student_id, badge_id)` |
| One email per application, recipient and kind | `unique (application_id, to_email, kind)` on `notification_outbox` |

## Not in this phase

- Notification fan-out beyond the events listed above.
- Seed data (no point rules, badges or tracks are created).

## Storage

Public bucket `track-images` (track cover images, path `<track_id>/<file>`, 5 MB limit, image types only). Anyone can read; only admins can upload, replace or delete. Private bucket `track-materials` (path `<track_id>/<session_id>/<file>`, 50 MB limit, document/video/image types). Staff of the track (and admins) manage files; students can read only files of **published** materials in tracks they are enrolled in.

## Leaderboards and statistics

`leaderboard(_track default null, _limit)` ranks active students by `SUM(point_transactions.points)` globally or for one track (track points have `track_id` set; platform-wide awards count only in the global board). `get_track_stats(_track)` returns instructors, students, sessions, assignments, submissions, attendance rate and points per track for admins and the track's instructors.

## Phase 7 additions
`assignments`: instructions, starts_at, max_points, status, submission_types, allowed_extensions, allow_resubmission, published_at. `submissions`: link_url, version, evaluation_status, evaluated_at, is_late. `submission_files.version`, `point_transactions.submission_id`. New tables: `submission_versions`, `grade_history`, `assignment_reminders`. New functions: `submit_assignment`, `evaluate_submission`, `send_assignment_reminders`. See `docs/ASSIGNMENTS.md`.
