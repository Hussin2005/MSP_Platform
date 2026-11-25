# MSP Platform – Database Schema (Phase 2)

**Source of truth:** `supabase/migrations/`. This file is generated from the migrated schema and annotated by hand.

## Conventions

- Every table has a `uuid` primary key (`gen_random_uuid()`), except `platform_settings` (text key) and `profiles` (its `id` is the `auth.users` uuid).
- `created_at` / `updated_at` are `timestamptz`; `updated_at` is maintained by the `set_updated_at` trigger.
- Totals are never stored: a student's points are `SUM(point_transactions.points)` (view `student_point_totals`); late submissions are `submitted_at > assignments.due_at`; grading state is the presence of a `grades` row; track membership is derived from course enrollments.
- Cross-course integrity uses composite FKs (e.g. a material's `module_id` must belong to the same `course_id`).
- Student-owned data is protected with `ON DELETE RESTRICT` (courses with enrollments/assignments/sessions and users with point history cannot be deleted; archive/deactivate instead).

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
| `is_active` | bool | no | `true` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `tracks_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `UNIQUE tracks_title_key on tracks USING btree (lower(title))`

#### `courses`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `track_id` | uuid | no |  | tracks (RESTRICT) |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `status` | course_status | no | `'draft'::course_status` |  |
| `starts_on` | date | yes |  |  |
| `ends_on` | date | yes |  |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `courses_dates_check: CHECK (((ends_on IS NULL) OR (starts_on IS NULL) OR (ends_on >= starts_on)))`
- `courses_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `courses_status_idx on courses USING btree (status)`
- `UNIQUE courses_track_title_key on courses USING btree (track_id, lower(title))`

#### `course_instructors`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (CASCADE) |
| `instructor_id` | uuid | no |  | profiles (CASCADE) |
| `assigned_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `course_instructors_key: UNIQUE (course_id, instructor_id)`

Indexes:
- `course_instructors_instructor_idx on course_instructors USING btree (instructor_id)`
- `UNIQUE course_instructors_key on course_instructors USING btree (course_id, instructor_id)`

#### `course_enrollments`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (RESTRICT) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | enrollment_status | no | `'active'::enrollment_status` |  |
| `enrolled_by` | uuid | yes |  | profiles (SET NULL) |
| `enrolled_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `course_enrollments_key: UNIQUE (course_id, student_id)`

Indexes:
- `course_enrollments_student_idx on course_enrollments USING btree (student_id, status)`
- `UNIQUE course_enrollments_key on course_enrollments USING btree (course_id, student_id)`

#### `enrollment_requests`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (CASCADE) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | request_status | no | `'pending'::request_status` |  |
| `message` | text | yes |  |  |
| `decided_by` | uuid | yes |  | profiles (SET NULL) |
| `decided_at` | timestamptz | yes |  |  |
| `decision_note` | text | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `enrollment_requests_message_check: CHECK (((message IS NULL) OR (char_length(message) <= 1000)))`

Indexes:
- `enrollment_requests_status_idx on enrollment_requests USING btree (status, created_at)`
- `enrollment_requests_student_idx on enrollment_requests USING btree (student_id)`
- `UNIQUE enrollment_requests_pending_key on enrollment_requests USING btree (course_id, student_id) WHERE (status = 'pending'::request_status)`

### Learning materials

#### `course_modules`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (CASCADE) |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `position` | int4 | no | `0` |  |
| `is_published` | bool | no | `false` |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `course_modules_id_course_key: UNIQUE (id, course_id)`
- `course_modules_position_check: CHECK (("position" >= 0))`
- `course_modules_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `course_modules_course_idx on course_modules USING btree (course_id, "position")`
- `UNIQUE course_modules_id_course_key on course_modules USING btree (id, course_id)`

#### `learning_materials`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (CASCADE) |
| `module_id` | uuid | yes |  | course_modules (CASCADE) |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `material_type` | material_type | no | `'document'::material_type` |  |
| `url` | text | yes |  |  |
| `storage_path` | text | yes |  |  |
| `position` | int4 | no | `0` |  |
| `is_published` | bool | no | `false` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `learning_materials_position_check: CHECK (("position" >= 0))`
- `learning_materials_source_check: CHECK (((url IS NOT NULL) OR (storage_path IS NOT NULL)))`
- `learning_materials_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `learning_materials_course_idx on learning_materials USING btree (course_id, "position")`
- `learning_materials_module_idx on learning_materials USING btree (module_id)`

### Assignments

#### `assignments`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (RESTRICT) |
| `module_id` | uuid | yes |  | course_modules (NO ACTION) |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `due_at` | timestamptz | yes |  |  |
| `max_score` | numeric | no | `100` |  |
| `allow_late` | bool | no | `false` |  |
| `is_published` | bool | no | `false` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `assignments_id_course_key: UNIQUE (id, course_id)`
- `assignments_max_score_check: CHECK ((max_score > (0)::numeric))`
- `assignments_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `assignments_course_idx on assignments USING btree (course_id, due_at)`
- `assignments_module_idx on assignments USING btree (module_id)`
- `UNIQUE assignments_id_course_key on assignments USING btree (id, course_id)`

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

#### `course_sessions`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | no |  | courses (RESTRICT) |
| `title` | text | no |  |  |
| `description` | text | yes |  |  |
| `starts_at` | timestamptz | no |  |  |
| `ends_at` | timestamptz | yes |  |  |
| `recording_url` | text | yes |  |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `course_sessions_time_check: CHECK (((ends_at IS NULL) OR (ends_at > starts_at)))`
- `course_sessions_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `course_sessions_course_idx on course_sessions USING btree (course_id, starts_at)`

#### `attendance_records`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `session_id` | uuid | no |  | course_sessions (RESTRICT) |
| `student_id` | uuid | no |  | profiles (CASCADE) |
| `status` | attendance_status | no |  |  |
| `note` | text | yes |  |  |
| `marked_by` | uuid | yes |  | profiles (SET NULL) |
| `marked_at` | timestamptz | no | `now()` |  |

Constraints:
- `attendance_records_key: UNIQUE (session_id, student_id)`

Indexes:
- `attendance_records_student_idx on attendance_records USING btree (student_id)`
- `UNIQUE attendance_records_key on attendance_records USING btree (session_id, student_id)`

### Gamification

#### `point_rules`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `code` | text | no |  |  |
| `name` | text | no |  |  |
| `description` | text | yes |  |  |
| `points` | int4 | no |  |  |
| `course_id` | uuid | yes |  | courses (CASCADE) |
| `is_active` | bool | no | `true` |  |
| `created_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `point_rules_code_check: CHECK ((code ~ '^[a-z0-9_]{2,60}$'::text))`
- `point_rules_code_key: UNIQUE (code)`
- `point_rules_points_check: CHECK (((points <> 0) AND (abs(points) <= 10000)))`

Indexes:
- `point_rules_course_idx on point_rules USING btree (course_id)`
- `UNIQUE point_rules_code_key on point_rules USING btree (code)`

#### `point_transactions`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `student_id` | uuid | no |  | profiles (RESTRICT) |
| `course_id` | uuid | yes |  | courses (RESTRICT) |
| `rule_id` | uuid | yes |  | point_rules (SET NULL) |
| `points` | int4 | no |  |  |
| `source_type` | text | no |  |  |
| `source_id` | uuid | yes |  |  |
| `reason` | text | yes |  |  |
| `awarded_by` | uuid | yes |  | profiles (SET NULL) |
| `created_at` | timestamptz | no | `now()` |  |

Constraints:
- `point_transactions_points_check: CHECK ((points <> 0))`
- `point_transactions_source_pair: CHECK (((source_id IS NULL) OR (source_type <> ''::text)))`
- `point_transactions_source_type_check: CHECK (((char_length(source_type) >= 1) AND (char_length(source_type) <= 60)))`

Indexes:
- `point_transactions_course_idx on point_transactions USING btree (course_id)`
- `point_transactions_rule_idx on point_transactions USING btree (rule_id)`
- `point_transactions_student_idx on point_transactions USING btree (student_id, created_at DESC)`
- `UNIQUE point_transactions_source_key on point_transactions USING btree (student_id, source_type, source_id, COALESCE(rule_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE (source_id IS NOT NULL)`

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

#### `announcements`

| Column | Type | Null | Default | References |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |  |
| `course_id` | uuid | yes |  | courses (CASCADE) |
| `author_id` | uuid | yes |  | profiles (SET NULL) |
| `title` | text | no |  |  |
| `body` | text | no |  |  |
| `is_published` | bool | no | `true` |  |
| `published_at` | timestamptz | no | `now()` |  |
| `expires_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no | `now()` |  |
| `updated_at` | timestamptz | no | `now()` |  |

Constraints:
- `announcements_title_check: CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))`

Indexes:
- `announcements_course_idx on announcements USING btree (course_id, published_at DESC)`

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

Helpers (used by RLS): `has_role`, `is_admin`, `is_instructor`, `is_course_instructor`, `can_manage_course`, `is_enrolled`, `can_access_course`, `instructs_student`, `studies_with_instructor`, `course_of_assignment`, `course_of_submission`, `course_of_session`, `owns_submission`, `submission_is_graded`, `assignment_is_published`.

RPCs (single transaction each): `grant_role`, `revoke_role`, `set_user_active`, `enroll_student`, `set_enrollment_status`, `assign_instructor`, `decide_enrollment_request`, `cancel_enrollment_request`, `grade_submission`, `record_attendance`, `award_points`, `award_badge`, `update_platform_setting`. Not callable by app users: `bootstrap_first_admin`, `notify_user`.

Triggers:
- `on_auth_user_created`: creates profile + `student` role for every new auth user (role is hardcoded, never read from signup data).
- `set_updated_at` on all mutable tables.
- Role checks: instructors must hold the `instructor` role, enrolled/requesting users the `student` role.
- Submissions: assignment must be published, student actively enrolled, deadline respected unless `allow_late`, locked once graded. Submission files lock the same way.
- Grades: `score <= assignments.max_score`.
- Attendance: student must be enrolled in the session's course.
- `point_transactions`: UPDATE and DELETE blocked (append-only; correct with a compensating row).
- `audit_row_change`: writes to `audit_logs` for roles, instructors, enrollments, enrollment decisions, grades, points, badges, courses, tracks, settings and account (de)activation.

## Duplicate prevention summary

| Rule | Mechanism |
|---|---|
| One enrollment per student and course | `unique (course_id, student_id)` |
| One open enrollment request per student and course | partial unique index on `status = 'pending'` |
| One attendance record per student and session | `unique (session_id, student_id)` |
| One submission per student and assignment | `unique (assignment_id, student_id)` |
| One grade per submission | `unique (submission_id)` |
| One award per source event and rule | unique index on `(student_id, source_type, source_id, rule_id)` where `source_id is not null`; `award_points` requires a source for rule awards |
| One badge per student | `unique (student_id, badge_id)` |

## Not in this phase

- Supabase Storage buckets and storage policies (tables store `storage_path` only).
- Leaderboard views, analytics views, notification fan-out beyond the events listed above.
- Seed data (no point rules, badges or tracks are created).
