# Learning content (Phase 6)

All learning content belongs to a **Track**. There are no Courses.

## Model
- `track_sessions`: title, `session_number` (also the display order), description, `starts_at`, optional `ends_at`, `status` (`active` or `archived`), timestamps. Every session has a track. There is no maximum number of sessions. A new session gets the next number automatically. Reordering renumbers 1..n (`reorder_sessions`).
- `learning_materials`: title, description, `material_type`, either an external `url` or a stored `storage_path` (exactly one), optional `session_id` (a material can belong directly to the track), `is_published`, `created_by` (uploader, set by the database, never by the client), `file_name`, `mime_type`, `size_bytes`, timestamps.
- A material or session can never move to another track.

## Access rules (enforced by RLS, not by the UI)
- Students need an **active** enrollment (`track_enrollments.status = 'active'`) to see sessions, published materials, assignments, announcements and files of a track. Dropped, completed and never-enrolled students see nothing private.
- Archived sessions and their materials are hidden from students.
- Only the track's instructors and admins create, edit, delete and reorder sessions and materials.
- `delete_session(session, 'refuse'|'delete'|'keep')`: refused when the session has attendance records (archive it instead). Materials must be deleted or kept on the track. Remaining sessions are renumbered. It returns the file paths that the app then removes from Storage.
- `track_learning_summary(track)`: progress (completed sessions / active sessions, a session is completed when its end, or its start without an end, is in the past), the student's own attendance counts, assignment counts and the instructors. It fails for anyone without access.

## Files
- Private bucket `track-materials` (not public, 50 MB limit, allowed types: PDF, PowerPoint, Word, Excel, CSV, text, ZIP, PNG, JPEG, MP4, WebM).
- Path: `<track id>/<session id | general>/<uuid>-<safe file name>`. The database rejects a path outside the material's own track folder.
- Staff manage files in their track folder. Students read a file only if a published material points at it and they are actively enrolled. There is no public URL: the app opens files through 60-second signed URLs.
- Uploads are validated in the browser (type, size) and again by the bucket. If recording the material fails after an upload, the file is removed again. Deleting a material removes the row first, then the file. A file that cannot be removed stays private and the user is told.
- Large recordings should be shared as YouTube or OneDrive links. Links must be `https`, and a YouTube/OneDrive material must use a matching host.
- **Link limits:** external links are not private. Anyone who has a YouTube or OneDrive link may be able to open it, depending on the owner's sharing settings. The UI says so.

## Screens
- Student: `/student/tracks` (active tracks), `/student/tracks/:trackId` (dashboard: progress, attendance, assignments, instructors, announcements, track materials, sessions with materials and completed/upcoming labels).
- Instructor: `/instructor/track` (Sessions and Materials tabs for their own track).
- Admin: `/admin/tracks/:trackId/content` (same manager, any track).

## Tests
`supabase/tests/phase6_tests.sql` (database), `src/test/materials.test.ts` (validation), `scripts/phase6-storage-e2e.mjs` (live storage security) and `scripts/e2e/phase6-ui.mjs` (browser, with screenshots in `docs/screenshots/phase6`). The last two need test fixtures in the live project and clean up after themselves.

## Not in this phase
Announcement authoring (students can read track announcements that exist), assignment screens, attendance screens, a separate display-order column (session number is the order).
