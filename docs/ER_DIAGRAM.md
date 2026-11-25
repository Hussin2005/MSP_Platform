# MSP Platform – Entity Relationship Diagram

Generated from the migrated schema (foreign keys). Renders in GitHub (Mermaid).

```mermaid
erDiagram
    profiles ||--o{ user_roles : "user_id"
    profiles ||--o{ course_instructors : "instructor_id"
    profiles ||--o{ course_enrollments : "student_id"
    profiles ||--o{ enrollment_requests : "student_id"
    profiles ||--o{ submissions : "student_id"
    profiles ||--o{ attendance_records : "student_id"
    profiles ||--o{ point_transactions : "student_id"
    profiles ||--o{ student_badges : "student_id"
    profiles ||--o{ notifications : "user_id"
    tracks ||--o{ courses : "track_id"
    courses ||--o{ course_instructors : "course_id"
    courses ||--o{ course_enrollments : "course_id"
    courses ||--o{ enrollment_requests : "course_id"
    courses ||--o{ course_modules : "course_id"
    courses ||--o{ learning_materials : "course_id"
    courses ||--o{ assignments : "course_id"
    courses ||--o{ course_sessions : "course_id"
    courses ||--o{ point_rules : "course_id"
    courses ||--o{ point_transactions : "course_id"
    courses ||--o{ announcements : "course_id"
    course_modules ||--o{ learning_materials : "module_id"
    course_modules ||--o{ assignments : "module_id"
    assignments ||--o{ assignment_attachments : "assignment_id"
    assignments ||--o{ submissions : "assignment_id"
    submissions ||--o{ submission_files : "submission_id"
    submissions ||--o{ submission_feedback : "submission_id"
    submissions ||--o| grades : "submission_id"
    course_sessions ||--o{ attendance_records : "session_id"
    point_rules ||--o{ point_transactions : "rule_id"
    badges ||--o{ student_badges : "badge_id"
    auth_users ||--|| profiles : "id (same uuid)"
```

Actor columns (`created_by`, `granted_by`, `assigned_by`, `enrolled_by`, `decided_by`, `graded_by`, `marked_by`, `awarded_by`, `updated_by`, `author_id`) point to `profiles` with `ON DELETE SET NULL` and are omitted from the diagram for readability.

## Reading guide

- **Track → Course → everything else.** Content (modules, materials, assignments, sessions) hangs off `courses`, never off tracks.
- **Students** reach a course through `course_enrollments`; **instructors** through `course_instructors`.
- **Submissions → grades / feedback / files** form the assignment chain; `point_transactions` is an append-only ledger.
