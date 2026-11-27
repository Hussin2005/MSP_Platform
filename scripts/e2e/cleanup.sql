-- Removes everything seed.sql and the E2E runs created.
delete from public.enrollment_requests where student_id::text like 'e2e00000-%';
delete from public.attendance_records where track_id::text like 'e2e10000-%';
delete from public.submissions where assignment_id in (select id from public.assignments where track_id::text like 'e2e10000-%');
delete from public.assignments where track_id::text like 'e2e10000-%';
delete from public.learning_materials where track_id::text like 'e2e10000-%';
delete from public.track_enrollments where student_id::text like 'e2e00000-%';
delete from public.track_instructors where track_id::text like 'e2e10000-%';
delete from public.track_sessions where track_id::text like 'e2e10000-%';
delete from public.tracks where id::text like 'e2e10000-%';
delete from public.instructor_invites where email like '%@msp-e2e.test';
delete from auth.users where email like '%@msp-e2e.test';   -- cascades profiles, roles, notifications
delete from public.audit_logs where created_at >= :'since';
