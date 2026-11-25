-- Removes everything seed.sql and the E2E runs created.
delete from public.enrollment_requests where student_id::text like 'e2e00000-%';
delete from public.course_enrollments where student_id::text like 'e2e00000-%';
delete from public.course_modules where id::text like 'e2e30000-%';
delete from public.courses where id::text like 'e2e20000-%';
delete from public.tracks where id::text like 'e2e10000-%';
delete from public.instructor_invites where email like '%@msp-e2e.test';
delete from auth.users where email like '%@msp-e2e.test';   -- cascades profiles, roles, notifications
delete from public.audit_logs where created_at >= :'since';
