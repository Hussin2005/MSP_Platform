-- Phase 10 performance fixtures for the HOSTED project: 250 students, 60 applicants, 12 instructors, 8 tracks.
-- Everything uses ids/emails with the prefixes 'ae...' / '@msp-perf.test' and is removed by cleanup-perf.sql.
-- IMPORTANT: run `select cron.alter_job(jobid, active := false) from cron.job where jobname = 'send-email-outbox'` first,
-- otherwise the queued application emails would be sent to these fake addresses. cleanup-perf.sql deletes the queued rows.
create temp table _p as select extensions.crypt('E2e-Test-pass-1', extensions.gen_salt('bf')) as h;
create function pg_temp.uid(k text, n int) returns uuid language sql as $$ select ('ae' || k || '0000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- users: 12 instructors (k=10), 310 students (k=20)
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
select '00000000-0000-0000-0000-000000000000', pg_temp.uid(k, n), 'authenticated', 'authenticated', email, (select h from _p), now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', nm), now(), now(), '', '', '', '', '', '', '', ''
from (select '10' k, n, 'perf-instructor-' || n || '@msp-perf.test' email, 'Perf Instructor ' || n nm from generate_series(1, 12) n
      union all select '20', n, 'perf-student-' || n || '@msp-perf.test', 'Perf Student ' || n from generate_series(1, 310) n) v;
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email', jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u where u.email like '%@msp-perf.test';
delete from public.user_roles where user_id::text like 'ae10%'; insert into public.user_roles(user_id, role) select pg_temp.uid('10', n), 'instructor' from generate_series(1, 12) n;
update public.profiles set profile_completed_at = now(), phone = '+20 100 000 0000', university = 'Perf University', department = 'CS' where id::text like 'ae%';
-- tracks
insert into public.tracks(id, title, description, status) select pg_temp.uid('30', n), 'Perf Track ' || n, 'Performance fixture', 'published' from generate_series(1, 8) n;
insert into public.track_instructors(track_id, instructor_id) select pg_temp.uid('30', t), pg_temp.uid('10', t) from generate_series(1, 8) t
union all select pg_temp.uid('30', t), pg_temp.uid('10', t + 8) from generate_series(1, 4) t;  -- an instructor teaches one track; tracks 1-4 have two instructors
-- 12 sessions per track, 10 in the past
insert into public.track_sessions(id, track_id, title, session_number, starts_at)
select pg_temp.uid('40', t * 100 + s), pg_temp.uid('30', t), 'Perf T' || t || ' Session ' || s, s, now() + ((s - 11) || ' days')::interval from generate_series(1, 8) t, generate_series(1, 12) s;
-- 6 published materials per track
insert into public.learning_materials(track_id, title, material_type, url, is_published) select pg_temp.uid('30', t), 'Perf material ' || m, 'external_link', 'https://example.com/m' || m, true from generate_series(1, 8) t, generate_series(1, 6) m;
-- 5 published assignments per track
insert into public.assignments(id, track_id, title, status, max_points, submission_types, instructions, due_at, published_at)
select pg_temp.uid('50', t * 100 + a), pg_temp.uid('30', t), 'Perf T' || t || ' Assignment ' || a, 'published', 100, array['text'], 'do it', now() + interval '5 days', now() from generate_series(1, 8) t, generate_series(1, 5) a;
-- enrol every one of the first 250 students in 2 or 3 tracks
insert into public.track_enrollments(track_id, student_id, status)
select pg_temp.uid('30', ((n + k) % 8) + 1), pg_temp.uid('20', n), 'active' from generate_series(1, 250) n, generate_series(0, 2) k where k < 2 or n % 2 = 0
on conflict do nothing;
-- attendance for the 10 past sessions, 85% present, 10% late, 5% absent
insert into public.attendance_records(session_id, student_id, status, track_id)
select s.id, e.student_id, case when random() < .85 then 'present' when random() < .67 then 'late' else 'absent' end::public.attendance_status, e.track_id
from public.track_enrollments e join public.track_sessions s on s.track_id = e.track_id and s.starts_at < now() where e.student_id::text like 'ae20%';
-- submissions for 70% of student x assignment pairs; 60% of those graded
insert into public.submissions(assignment_id, student_id, body)
select a.id, e.student_id, 'perf answer' from public.track_enrollments e join public.assignments a on a.track_id = e.track_id where e.student_id::text like 'ae20%' and random() < .7;
insert into public.grades(submission_id, score, graded_by)
select s.id, (50 + floor(random() * 51))::int, pg_temp.uid('10', 1) from public.submissions s where s.student_id::text like 'ae20%' and random() < .6;
-- points ledger: attendance points
insert into public.point_transactions(student_id, track_id, points, source_type, source_id, reason, attendance_id)
select a.student_id, a.track_id, case a.status when 'present' then 5 when 'late' then 2 end, 'attendance_record', a.id, 'Attendance: ' || a.status, a.id from public.attendance_records a where a.student_id::text like 'ae20%' and a.status in ('present', 'late');
-- 60 applicants (students 251..310) with pending applications to one or two tracks
insert into public.track_applications(student_id, track_id, status, statement)
select pg_temp.uid('20', n), pg_temp.uid('30', ((n + k) % 8) + 1), 'pending', 'Perf application statement ' || n from generate_series(251, 310) n, generate_series(0, 1) k where k = 0 or n % 3 = 0;
analyze;
select 'students' k, count(*) from public.profiles where id::text like 'ae20%' union all select 'enrollments', count(*) from public.track_enrollments where student_id::text like 'ae20%' union all
select 'attendance', count(*) from public.attendance_records where student_id::text like 'ae20%' union all select 'submissions', count(*) from public.submissions where student_id::text like 'ae20%' union all
select 'grades', count(*) from public.grades g join public.submissions s on s.id = g.submission_id where s.student_id::text like 'ae20%' union all select 'points', count(*) from public.point_transactions where student_id::text like 'ae20%' union all
select 'applications', count(*) from public.track_applications where student_id::text like 'ae20%' union all select 'notifications', count(*) from public.notifications where user_id::text like 'ae%' union all select 'outbox queued', count(*) from public.notification_outbox;
-- a perf admin so the admin dashboards can be timed
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values ('00000000-0000-0000-0000-000000000000', pg_temp.uid('11', 1), 'authenticated', 'authenticated', 'perf-admin@msp-perf.test', (select h from _p), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Perf Admin"}', now(), now(), '', '', '', '', '', '', '', '');
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, 'email', jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), now(), now(), now() from auth.users where email = 'perf-admin@msp-perf.test';
delete from public.user_roles where user_id = pg_temp.uid('11', 1); insert into public.user_roles(user_id, role) values (pg_temp.uid('11', 1), 'admin');
