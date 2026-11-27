-- Removes everything seed.sql and the E2E runs created.
delete from public.track_applications where student_id::text like 'e2e00000-%';
-- the points ledger is append-only: lift its guard for the test rows only, inside this script.
-- It goes before attendance_records because a ledger row points at the attendance it paid for.
alter table public.point_transactions disable trigger user;
delete from public.point_transactions where student_id::text like 'e2e00000-%';
alter table public.point_transactions enable trigger user;
delete from public.attendance_records where track_id::text like 'e2e10000-%' or student_id::text like 'e2e00000-%';
delete from public.student_badges where student_id::text like 'e2e00000-%' or badge_id in (select id from public.badges where track_id::text like 'e2e10000-%' or code like 'e2e%');
delete from public.badges where track_id::text like 'e2e10000-%' or code like 'e2e%';
delete from public.point_rules where track_id::text like 'e2e10000-%' or code like 'e2e%';
delete from public.submissions where assignment_id in (select id from public.assignments where track_id::text like 'e2e10000-%');
alter table public.assignments disable trigger assignments_block_delete;
delete from public.assignments where track_id::text like 'e2e10000-%';
delete from public.learning_materials where track_id::text like 'e2e10000-%';
delete from public.track_enrollments where student_id::text like 'e2e00000-%';
delete from public.track_instructors where track_id::text like 'e2e10000-%';
delete from public.track_sessions where track_id::text like 'e2e10000-%';
alter table public.assignments enable trigger assignments_block_delete;
delete from public.tracks where id::text like 'e2e10000-%';
delete from public.instructor_invites where email like '%@msp-e2e.test';
delete from auth.users where email like '%@msp-e2e.test';   -- cascades profiles, roles, notifications
delete from public.audit_logs where created_at >= :'since';
