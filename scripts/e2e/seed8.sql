-- Phase 8 fixtures on top of seed.sql + seed7.sql: a second session in track 1, a session in track 2,
-- and a student enrolled in both tracks. Removed by cleanup.sql.
insert into public.track_sessions(id, track_id, title, session_number, starts_at) values
 ('e2e30000-0000-0000-0000-000000000002', 'e2e10000-0000-0000-0000-000000000001', 'E2E Session 2', 2, now() + interval '7 days'),
 ('e2e30000-0000-0000-0000-000000000003', 'e2e10000-0000-0000-0000-000000000002', 'E2E Draft Track Session 1', 1, now());
insert into public.track_enrollments(track_id, student_id, status) values
 ('e2e10000-0000-0000-0000-000000000002','e2e00000-0000-0000-0000-000000000003','active')
on conflict do nothing;
