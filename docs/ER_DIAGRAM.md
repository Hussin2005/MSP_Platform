# MSP Platform – Entity Relationship Diagram

Generated from the migrated schema (foreign keys). Renders in GitHub (Mermaid).

```mermaid
erDiagram
    profiles ||--o{ user_roles : "user_id"
    profiles ||--o{ track_instructors : "instructor_id (unique)"
    profiles ||--o{ track_enrollments : "student_id"
    profiles ||--o{ track_applications : "student_id"
    profiles ||--o{ submissions : "student_id"
    profiles ||--o{ attendance_records : "student_id"
    profiles ||--o{ point_transactions : "student_id"
    profiles ||--o{ student_badges : "student_id"
    profiles ||--o{ notifications : "user_id"
    tracks ||--o{ track_instructors : "track_id"
    tracks ||--o{ track_enrollments : "track_id"
    tracks ||--o{ track_applications : "track_id"
    tracks ||--o{ track_sessions : "track_id"
    tracks ||--o{ learning_materials : "track_id"
    tracks ||--o{ assignments : "track_id"
    tracks ||--o{ attendance_records : "track_id"
    tracks ||--o{ point_rules : "track_id"
    tracks ||--o{ point_transactions : "track_id"
    tracks ||--o{ announcements : "track_id"
    track_sessions ||--o{ learning_materials : "session_id"
    track_sessions ||--o{ assignments : "session_id (optional)"
    track_sessions ||--o{ attendance_records : "session_id"
    assignments ||--o{ assignment_attachments : "assignment_id"
    assignments ||--o{ submissions : "assignment_id"
    submissions ||--o{ submission_files : "submission_id"
    submissions ||--o{ submission_feedback : "submission_id"
    submissions ||--o| grades : "submission_id"
    point_rules ||--o{ point_transactions : "rule_id"
    badges ||--o{ student_badges : "badge_id"
    auth_users ||--|| profiles : "id (same uuid)"
```

Actor columns (`created_by`, `granted_by`, `assigned_by`, `enrolled_by`, `decided_by`, `graded_by`, `marked_by`, `awarded_by`, `updated_by`, `author_id`) point to `profiles` with `ON DELETE SET NULL` and are omitted from the diagram for readability.

## Reading guide

- **Track → everything else.** There are no courses. Sessions, materials, assignments, attendance, points and announcements hang off `tracks`; materials belong to a session.
- **Students** reach a track through `track_enrollments` (after an instructor or admin accepts a `track_applications` row); **instructors** through `track_instructors` (one track per instructor).
- **Submissions → grades / feedback / files** form the assignment chain; `point_transactions` is an append-only ledger.
