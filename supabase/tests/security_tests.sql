-- Database validation + security tests. Run after the migrations on a scratch database.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/security_tests.sql   (needs 00_local_supabase_stub.sql on non-Supabase Postgres)
-- Every test is an assertion; the script ends by raising if any failed. Runs in a transaction that is rolled back.
begin;
create schema tests;
grant usage on schema tests to public;
create table tests.results (n serial, name text, ok boolean, detail text);
grant all on tests.results to public;
grant usage on sequence tests.results_n_seq to public;

create function tests.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u::text, true); execute 'set local role authenticated'; end $$;
create function tests.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', '', true); execute 'set local role anon'; end $$;
create function tests.as_owner() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true); end $$;
create function tests.ok(_name text, _cond boolean) returns void language plpgsql as $$
begin insert into tests.results(name, ok) values (_name, coalesce(_cond, false)); end $$;
-- the statement must fail (any error); records the SQLSTATE
create function tests.fails(_name text, _sql text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
    insert into tests.results(name, ok, detail) values (_name, false, 'statement succeeded but should have failed');
  exception when others then
    insert into tests.results(name, ok, detail) values (_name, true, sqlstate);
  end;
end $$;
-- the statement must succeed
create function tests.works(_name text, _sql text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
    insert into tests.results(name, ok) values (_name, true);
  exception when others then
    insert into tests.results(name, ok, detail) values (_name, false, sqlstate || ' ' || sqlerrm);
  end;
end $$;
create function tests.count_is(_name text, _sql text, _expected bigint) returns void language plpgsql as $$
declare c bigint;
begin
  execute 'select count(*) from (' || _sql || ') q' into c;
  insert into tests.results(name, ok, detail) values (_name, c = _expected, 'got ' || c || ', expected ' || _expected);
end $$;

create function tests.affects(_name text, _sql text, _expected bigint) returns void language plpgsql as $$
declare c bigint;
begin
  execute _sql; get diagnostics c = row_count;
  insert into tests.results(name, ok, detail) values (_name, c = _expected, 'rows ' || c || ', expected ' || _expected);
end $$;

-- ---------- fixtures (as owner; bypasses RLS) ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{"role":"admin","full_name":"Admin"}'),
 ('b0000000-0000-0000-0000-000000000001','inst1@t.test','{"full_name":"Inst One"}'),
 ('b0000000-0000-0000-0000-000000000002','inst2@t.test','{}'),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"role":"admin"}'),   -- tries to smuggle role via metadata
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{}'),
 ('c0000000-0000-0000-0000-000000000003','stu3@t.test','{}');
select tests.ok('signup ignores client role metadata (all new users are student only)',
  (select count(*) from public.user_roles where role <> 'student') = 0 and (select count(*) from public.user_roles) = 6);
update public.profiles set profile_completed_at = now();  -- Phase 4: enrollment requests need a completed profile
select public.bootstrap_first_admin('admin@t.test');
select tests.ok('bootstrap creates exactly one admin', (select count(*) from public.user_roles where role='admin') = 1);
select tests.fails('bootstrap cannot be run twice', $q$select public.bootstrap_first_admin('stu2@t.test')$q$);
insert into public.user_roles(user_id, role) values
 ('b0000000-0000-0000-0000-000000000001','instructor'),('b0000000-0000-0000-0000-000000000002','instructor');
delete from public.user_roles where user_id in ('b0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002') and role='student';

insert into public.tracks(id,title,status) values
 ('e0000000-0000-0000-0000-000000000001','Track A','published'),('e0000000-0000-0000-0000-000000000002','Track B','published'),('e0000000-0000-0000-0000-000000000003','Track Draft','draft');
insert into public.track_instructors(track_id,instructor_id) values ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),('e0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000002');
insert into public.track_enrollments(track_id,student_id) values ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001'),('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002'),('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003');
insert into public.track_sessions(id,track_id,title,session_number,starts_at) values
 ('30000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','S1',1, now()),
 ('30000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','S-B',1, now());
insert into public.learning_materials(id,track_id,session_id,title,url,is_published) values
 ('10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Pub A','https://x.example',true),
 ('10000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Hidden A','https://x.example',false),
 ('10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','Pub B','https://x.example',true);
insert into public.assignments(id,track_id,title,max_score,is_published,due_at) values
 ('20000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','HW1',10,true, now() + interval '1 day'),
 ('20000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','HW-B',10,true, now() + interval '1 day'),
 ('20000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000001','Past',10,true, now() - interval '1 day');
insert into public.point_rules(id,code,name,points) values ('40000000-0000-0000-0000-000000000001','attend','Attendance',5);
insert into public.badges(id,code,name) values ('50000000-0000-0000-0000-000000000001','first','First');

-- ---------- schema-level checks ----------
select tests.ok('RLS enabled on every public table',
  (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) = 0);
select tests.ok('all 30 tables exist (26 + notification_outbox + 3 from Phase 7)', (select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE') = 30);
select tests.ok('every table uses a uuid primary key (except profiles->auth uuid, platform_settings text key)',
  (select count(*) from information_schema.columns c join information_schema.tables t using(table_schema,table_name)
   where c.table_schema='public' and t.table_type='BASE TABLE' and c.column_name='id' and c.data_type<>'uuid') = 0);
select tests.ok('every structural FK column is indexed',
  (select count(*) from pg_constraint k
   where k.contype='f' and k.connamespace='public'::regnamespace and k.confdeltype <> 'n'  -- actor columns (ON DELETE SET NULL, audit only) are intentionally unindexed
   and not exists (select 1 from pg_index i where i.indrelid=k.conrelid and (i.indkey::int2[])[0] = k.conkey[1])) = 0);

-- ---------- anon ----------
select tests.as_anon();
select tests.fails('anon cannot read tracks', 'select * from public.tracks');
select tests.fails('anon cannot read profiles', 'select * from public.profiles');
select tests.fails('anon cannot call is_admin()', 'select public.is_admin()');
select tests.as_owner();

-- ---------- student 1 (enrolled in A) ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('student1 has no admin role despite metadata attempt', not public.is_admin());
select tests.count_is('student sees own profile + instructor of own track only', 'select 1 from public.profiles', 2);
select tests.count_is('student sees published materials of enrolled track only', 'select 1 from public.learning_materials', 1);
select tests.count_is('student cannot see unpublished material', $q$select 1 from public.learning_materials where title='Hidden A'$q$, 0);
select tests.count_is('student cannot see materials of other track', $q$select 1 from public.learning_materials where title='Pub B'$q$, 0);
select tests.count_is('student sees assignments of own track only', 'select 1 from public.assignments', 2);
select tests.count_is('student sees only own enrollment', 'select 1 from public.track_enrollments', 1);
select tests.count_is('student sees published tracks but not drafts', 'select 1 from public.tracks', 2);
select tests.fails('student cannot self-grant admin (insert)', $q$insert into public.user_roles(user_id, role) values ('c0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('student cannot self-grant admin (rpc)', $q$select public.grant_role('c0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('student cannot update roles', $q$update public.user_roles set role='admin' where user_id='c0000000-0000-0000-0000-000000000001'$q$);
select tests.fails('student cannot delete roles', $q$delete from public.user_roles$q$);
select tests.fails('student cannot update is_active', $q$update public.profiles set is_active=false where id=auth.uid()$q$);
select tests.works('student can update own full_name', $q$update public.profiles set full_name='New' where id=auth.uid()$q$);
select tests.affects('student cannot rename another profile (0 rows)', $q$update public.profiles set full_name='x' where id='c0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.fails('student cannot create a track', $q$insert into public.tracks(title) values ('X')$q$);
select tests.fails('student cannot create a session', $q$insert into public.track_sessions(track_id,title,starts_at) values ('e0000000-0000-0000-0000-000000000001','X', now())$q$);
select tests.fails('student cannot self-enroll directly', $q$insert into public.track_enrollments(track_id,student_id) values ('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('student cannot call enroll_student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('student cannot create assignment', $q$insert into public.assignments(track_id,title) values ('e0000000-0000-0000-0000-000000000001','x')$q$);
select tests.fails('student cannot create material', $q$insert into public.learning_materials(track_id,title,url) values ('e0000000-0000-0000-0000-000000000001','x','https://u.example')$q$);
select tests.fails('student cannot grade', $q$select public.grade_submission(gen_random_uuid(), 5, null)$q$);
select tests.fails('student cannot write attendance rpc', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001','[]'::jsonb)$q$);
select tests.fails('student cannot insert attendance directly', $q$insert into public.attendance_records(session_id,student_id,status) values ('30000000-0000-0000-0000-000000000001', auth.uid(), 'present')$q$);
select tests.fails('student cannot award points to self (rpc)', $q$select public.award_points(auth.uid(), null, null, 100, 'manual', null, 'x')$q$);
select tests.fails('student cannot insert point_transactions', $q$insert into public.point_transactions(student_id,points,source_type) values (auth.uid(), 100, 'manual')$q$);
select tests.fails('student cannot award themselves a badge', $q$insert into public.student_badges(student_id,badge_id) values (auth.uid(),'50000000-0000-0000-0000-000000000001')$q$);
select tests.count_is('student sees no audit_logs', 'select 1 from public.audit_logs', 0);
select tests.fails('student cannot write audit_logs', $q$insert into public.audit_logs(action,table_name) values ('x','y')$q$);
select tests.count_is('student sees no platform_settings', 'select 1 from public.platform_settings', 0);
select tests.fails('student cannot update platform settings', $q$select public.update_platform_setting('instructor_manual_points_max','999'::jsonb)$q$);
-- submissions
select tests.works('student submits to enrolled track assignment', $q$select public.submit_assignment('20000000-0000-0000-0000-000000000001', 'my work')$q$);
select tests.fails('a second direct insert is rejected (no table privilege, one submission per student)', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000001', auth.uid(), 'again')$q$);
select tests.fails('cannot submit to track not enrolled in', $q$select public.submit_assignment('20000000-0000-0000-0000-000000000002', 'x')$q$);
select tests.fails('cannot submit after deadline (late not allowed)', $q$select public.submit_assignment('20000000-0000-0000-0000-000000000003', 'x')$q$);
select tests.fails('cannot submit as another student', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002','x')$q$);
select tests.works('student can replace own ungraded submission', $q$select public.submit_assignment('20000000-0000-0000-0000-000000000001', 'edited')$q$);
select tests.fails('student cannot edit a submission row directly', $q$update public.submissions set body='direct' where student_id=auth.uid()$q$);
-- enrollment request rules
select tests.fails('cannot request a draft track', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000003','my statement','exp',false)$q$);
select tests.fails('cannot request a track already enrolled in', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','my statement','exp',false)$q$);
select tests.fails('cannot create an already-approved request', $q$insert into public.track_applications(track_id, student_id, status, statement) values ('e0000000-0000-0000-0000-000000000002', auth.uid(), 'accepted', 'x')$q$);
select tests.works('can request enrollment in a published track', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000002','my statement','exp',false)$q$);
select tests.fails('duplicate pending request rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000002','my statement','exp',false)$q$);
select tests.fails('student cannot approve own request', $q$select public.decide_application((select id from public.track_applications limit 1), true, null)$q$);
select tests.as_owner();

-- ---------- instructor 1 (track A) ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.count_is('instructor sees materials of own track incl. unpublished', 'select 1 from public.learning_materials', 2);
select tests.count_is('instructor sees submissions of own track', 'select 1 from public.submissions', 1);
select tests.count_is('instructor sees enrollments of own track only', 'select 1 from public.track_enrollments', 2);
select tests.count_is('instructor sees profiles of own students (+self)', 'select 1 from public.profiles', 3);
select tests.works('instructor creates assignment in own track', $q$insert into public.assignments(track_id,title) values ('e0000000-0000-0000-0000-000000000001','New HW')$q$);
select tests.fails('instructor cannot create assignment in other track', $q$insert into public.assignments(track_id,title) values ('e0000000-0000-0000-0000-000000000002','x')$q$);
select tests.affects('instructor update on other track affects 0 rows', $q$update public.learning_materials set title='hack' where id='10000000-0000-0000-0000-000000000003'$q$, 0);
select tests.fails('material session must belong to the same track', $q$insert into public.learning_materials(track_id,session_id,title,url) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','x','https://u.example')$q$);
select tests.fails('instructor cannot grant roles', $q$select public.grant_role('b0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('instructor cannot create track', $q$insert into public.tracks(title) values ('Y')$q$);
select tests.fails('instructor cannot enroll students', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003')$q$);
select tests.fails('grade above max_score rejected', format($q$select public.grade_submission(%L, 11, 'x')$q$, (select id from public.submissions limit 1)));
select tests.fails('negative grade rejected', format($q$select public.grade_submission(%L, -1, 'x')$q$, (select id from public.submissions limit 1)));
select tests.works('instructor grades own-track submission', format($q$select public.grade_submission(%L, 8, 'Nice work')$q$, (select id from public.submissions limit 1)));
select tests.count_is('feedback stored', 'select 1 from public.submission_feedback', 1);
select tests.fails('instructor cannot write grades directly', $q$update public.grades set score=10$q$);
-- Phase 8: recording attendance also awards points; these two checks cover recording only, so they opt out of points.
select tests.works('attendance for own track session', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000001","status":"present"},{"student_id":"c0000000-0000-0000-0000-000000000002","status":"late"}]'::jsonb, false)$q$);
select tests.works('re-recording attendance updates instead of duplicating', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000001","status":"absent"}]'::jsonb, false)$q$);
select tests.count_is('exactly one attendance row per student+session', $q$select 1 from public.attendance_records where student_id='c0000000-0000-0000-0000-000000000001'$q$, 1);
select tests.fails('attendance for other track session rejected', $q$select public.record_attendance('30000000-0000-0000-0000-000000000002', '[]'::jsonb)$q$);
select tests.fails('attendance for non-enrolled student rejected', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000003","status":"present"}]'::jsonb)$q$);
select tests.fails('direct duplicate attendance insert rejected', $q$insert into public.attendance_records(session_id,student_id,status) values ('30000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','present')$q$);
-- points
select tests.works('rule-based award', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000001', 'attended')$q$);
select tests.fails('duplicate award for same source event rejected', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000001', 'attended')$q$);
select tests.fails('rule award without source is rejected', $q$select public.award_points('c0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, null, null, null)$q$);
select tests.fails('instructor manual award blocked by default limit (0)', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001', null, 50, 'manual', null, 'x')$q$);
select tests.fails('instructor cannot award points in other track', $q$select public.award_points('c0000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000002', null)$q$);
select tests.fails('ledger rows cannot be updated', $q$update public.point_transactions set points=999$q$);
select tests.fails('ledger rows cannot be deleted', $q$delete from public.point_transactions$q$);
select tests.works('instructor awards badge to own student', $q$select public.award_badge('c0000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001')$q$);
select tests.fails('duplicate badge rejected', $q$select public.award_badge('c0000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001')$q$);
select tests.fails('instructor cannot award badge to non-student of theirs', $q$select public.award_badge('c0000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000001')$q$);
select tests.count_is('instructor sees no audit_logs', 'select 1 from public.audit_logs', 0);
select tests.as_owner();

-- ---------- student 1 again: grade visibility & lock ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student sees own grade', 'select 1 from public.grades', 1);
select tests.count_is('student sees feedback on own submission', 'select 1 from public.submission_feedback', 1);
select tests.count_is('student sees own attendance only', 'select 1 from public.attendance_records', 1);
select tests.count_is('student sees own point history', 'select 1 from public.point_transactions', 1);
select tests.ok('point total is derived from ledger', (select total_points from public.student_point_totals) = 5);
select tests.count_is('student sees notifications for own events', 'select 1 from public.notifications', 5);
select tests.fails('graded submission is locked for edits', $q$select public.submit_assignment('20000000-0000-0000-0000-000000000001', 'tamper')$q$);
select tests.fails('files cannot be added after grading', format($q$insert into public.submission_files(submission_id,file_name,storage_path) values (%L,'a','b')$q$, (select id from public.submissions limit 1)));
select tests.works('student marks own notification read', $q$update public.notifications set read_at = now() where user_id = auth.uid()$q$);
select tests.fails('student cannot change notification content', $q$update public.notifications set title='x'$q$);
select tests.as_owner();

-- ---------- student 3 (track B only) isolation ----------
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('student3 cannot see track A submissions/grades', 'select 1 from public.submissions', 0);
select tests.count_is('student3 sees no track A sessions', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('student3 sees no track A attendance', 'select 1 from public.attendance_records', 0);
select tests.count_is('student3 sees no other students profiles', 'select 1 from public.profiles', 2);
select tests.as_owner();

-- ---------- instructor 2: cross-track isolation ----------
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor2 cannot see track A submissions', 'select 1 from public.submissions', 0);
select tests.fails('instructor2 cannot grade track A submission', format($q$select public.grade_submission(%L, 1, null)$q$, (select id from public.submissions limit 1)));
select tests.as_owner();

-- ---------- admin ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.ok('admin recognised from user_roles', public.is_admin());
select tests.works('admin creates track', $q$insert into public.tracks(title) values ('AI')$q$);
select tests.fails('duplicate track title (case-insensitive) rejected', $q$insert into public.tracks(title) values ('ai')$q$);
select tests.works('admin enrolls student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.works('re-enrolling is idempotent (no duplicate)', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('direct duplicate enrollment rejected', $q$insert into public.track_enrollments(track_id,student_id) values ('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('cannot assign non-instructor to track', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('cannot enroll a non-student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001')$q$);
select tests.works('admin approves a request atomically', format($q$select public.decide_application(%L, true, 'welcome')$q$, (select id from public.track_applications limit 1)));
select tests.fails('request cannot be decided twice', format($q$select public.decide_application(%L, false, null)$q$, (select id from public.track_applications limit 1)));
select tests.works('admin grants instructor role', $q$select public.grant_role('c0000000-0000-0000-0000-000000000002','instructor')$q$);
select tests.works('admin revokes it', $q$select public.revoke_role('c0000000-0000-0000-0000-000000000002','instructor')$q$);
select tests.fails('cannot revoke last admin', $q$select public.revoke_role('a0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('admin cannot deactivate self', $q$select public.set_user_active('a0000000-0000-0000-0000-000000000001', false)$q$);
select tests.works('admin raises instructor manual limit', $q$select public.update_platform_setting('instructor_manual_points_max','25'::jsonb)$q$);
select tests.works('admin can read audit log', 'select * from public.audit_logs');
select tests.ok('audit log captured role/enrollment/grade/points events',
  (select count(distinct table_name) from public.audit_logs where table_name in ('user_roles','track_enrollments','grades','point_transactions','tracks')) = 5);
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor manual award within raised limit', $q$select public.award_points('c0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001', null, 20, 'manual', null, 'participation')$q$);
select tests.fails('instructor manual award above limit', $q$select public.award_points('c0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001', null, 26, 'manual', null, 'x')$q$);
select tests.as_owner();
-- deactivated users lose access
update public.profiles set is_active = false where id = 'b0000000-0000-0000-0000-000000000001';
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.ok('deactivated instructor has no instructor privileges', not public.is_instructor());
select tests.as_owner();
-- atomicity: failing inside an RPC leaves nothing behind
select tests.fails('rpc with bad row rolls back whole call', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000002","status":"present"},{"student_id":"c0000000-0000-0000-0000-000000000003","status":"present"}]'::jsonb)$q$);


-- ================= Track-based architecture tests =================
update public.profiles set is_active = true where id = 'b0000000-0000-0000-0000-000000000001';

-- instructors: exactly one track each; a track may have several instructors
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.fails('an instructor cannot be assigned to a second track (rpc)', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('instructor teaching track B cannot also be assigned to track A', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002')$q$);
select tests.as_owner();
select tests.fails('database enforces one track per instructor (unique)', $q$insert into public.track_instructors(track_id,instructor_id) values ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002')$q$);
insert into public.user_roles(user_id,role) values ('c0000000-0000-0000-0000-000000000003','instructor');
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('a track can have several instructors', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003')$q$);
select tests.count_is('track B now has 2 instructors', $q$select 1 from public.track_instructors where track_id='e0000000-0000-0000-0000-000000000002'$q$, 2);
select tests.works('admin unassigns an instructor', $q$select public.unassign_instructor('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003')$q$);
select tests.works('after unassigning the instructor can join another track', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003')$q$);
select tests.works('admin unassigns again', $q$select public.unassign_instructor('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003')$q$);
select tests.fails('non-instructor cannot be assigned', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
-- track management
select tests.works('admin edits a track', $q$update public.tracks set title='Track A (edited)', description='d' where id='e0000000-0000-0000-0000-000000000001'$q$);
select tests.works('admin creates and archives a track', $q$insert into public.tracks(id,title,status) values ('e0000000-0000-0000-0000-0000000000a1','Archived One','archived')$q$);
select tests.works('admin sees track statistics', $q$select * from public.get_track_stats()$q$);
select tests.ok('statistics: track A has 1 instructor and 2 active students',
  (select instructors = 1 and students = 2 from public.get_track_stats('e0000000-0000-0000-0000-000000000001')));
select tests.as_owner();

-- instructor 1: dynamic sessions, materials, assignments
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor adds 20 sessions without choosing numbers', $q$insert into public.track_sessions(track_id,title,description,starts_at) select 'e0000000-0000-0000-0000-000000000001','Session '||g, 'desc', now() + g * interval '1 day' from generate_series(1,20) g$q$);
select tests.count_is('track A now has 21 sessions (no limit)', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 21);
select tests.ok('session numbers are consecutive 1..21', (select min(session_number)=1 and max(session_number)=21 and count(distinct session_number)=21 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'));
select tests.fails('duplicate session number in a track rejected', $q$insert into public.track_sessions(track_id,title,session_number,starts_at) values ('e0000000-0000-0000-0000-000000000001','dup',1, now())$q$);
select tests.works('same session number allowed in another track (independent numbering)', $q$select 1 from public.track_sessions where session_number = 1 and track_id='e0000000-0000-0000-0000-000000000001'$q$);
select tests.fails('instructor cannot add a session to another track', $q$insert into public.track_sessions(track_id,title,starts_at) values ('e0000000-0000-0000-0000-000000000002','x', now())$q$);
select tests.works('instructor edits a session (title, description, date)', $q$update public.track_sessions set title='HTML Basics', description='intro', starts_at = now() + interval '2 days' where title='Session 2'$q$);
select tests.fails('a session cannot be moved to another track', $q$update public.track_sessions set track_id='e0000000-0000-0000-0000-000000000002' where title='Session 3'$q$);
select tests.works('instructor reorders sessions (reverse order)', format($q$select public.reorder_sessions('e0000000-0000-0000-0000-000000000001', %L::uuid[])$q$, (select array_agg(id order by session_number desc)::text from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001')));
select tests.ok('reorder took effect (first session is now last)', (select session_number from public.track_sessions where id='30000000-0000-0000-0000-000000000001') = 21);
select tests.fails('reorder with an incomplete list rejected', $q$select public.reorder_sessions('e0000000-0000-0000-0000-000000000001', '{}'::uuid[])$q$);
select tests.fails('instructor cannot reorder another track', $q$select public.reorder_sessions('e0000000-0000-0000-0000-000000000002', '{}'::uuid[])$q$);
select tests.works('an empty session can be deleted', $q$delete from public.track_sessions where title='Session 20'$q$);
select tests.fails('a session with attendance and materials cannot be deleted', $q$delete from public.track_sessions where id='30000000-0000-0000-0000-000000000001'$q$);
select tests.works('a session with data can be archived instead', $q$update public.track_sessions set status='archived' where title='Session 19'$q$);
-- materials: several per session, supported types
select tests.works('add a YouTube link material', $q$insert into public.learning_materials(track_id,session_id,title,material_type,url,position,is_published) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Video','youtube','https://youtube.com/watch?v=x',1,true)$q$);
select tests.works('add a PDF material stored in Storage', $q$insert into public.learning_materials(track_id,session_id,title,material_type,storage_path,position,is_published) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Slides PDF','pdf','e0000000-0000-0000-0000-000000000001/30000000-0000-0000-0000-000000000001/a.pdf',2,true)$q$);
select tests.works('add OneDrive, PowerPoint, Word, video, external and attachment materials', $q$insert into public.learning_materials(track_id,session_id,title,material_type,url) select 'e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001', t, t::public.material_type, case when t='onedrive' then 'https://1drv.ms/' else 'https://example.org/' end||t from unnest(array['onedrive','powerpoint','word','video','external_link','attachment']) t$q$);
select tests.count_is('one session holds many materials', $q$select 1 from public.learning_materials where session_id='30000000-0000-0000-0000-000000000001'$q$, 10);
select tests.works('instructor reorders and edits a material', $q$update public.learning_materials set position=5, title='Renamed' where title='Video'$q$);
select tests.works('instructor removes a material', $q$delete from public.learning_materials where title='Renamed'$q$);
select tests.fails('link-type material without url rejected', $q$insert into public.learning_materials(track_id,session_id,title,material_type,storage_path) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','x','youtube','p')$q$);
select tests.fails('javascript: urls rejected', $q$insert into public.learning_materials(track_id,session_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','x','external_link','javascript:alert(1)')$q$);
select tests.fails('instructor cannot add material to another track session', $q$insert into public.learning_materials(track_id,session_id,title,url) values ('e0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000002','x','https://u.example')$q$);
-- assignments: track level, optional session
select tests.works('assignment linked to a session', $q$insert into public.assignments(track_id,session_id,title) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Session HW')$q$);
select tests.count_is('assignment without a session exists too (track level)', $q$select 1 from public.assignments where track_id='e0000000-0000-0000-0000-000000000001' and session_id is null$q$, 3);
select tests.fails('assignment cannot point at a session of another track', $q$insert into public.assignments(track_id,session_id,title) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','bad')$q$);
select tests.ok('attendance row carries track and responsible instructor', (select bool_and(track_id='e0000000-0000-0000-0000-000000000001' and instructor_id='b0000000-0000-0000-0000-000000000001') from public.attendance_records));
select tests.as_owner();

-- students: enrollment in several tracks and isolation
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student1 is enrolled in two tracks', $q$select 1 from public.track_enrollments where student_id=auth.uid()$q$, 2);
select tests.count_is('student1 sees materials of both tracks it is in', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000002'$q$, 1);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.count_is('student2 (track A only) sees NO materials of track B', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.count_is('student2 sees no sessions of track B', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.count_is('student2 sees no assignments of track B', $q$select 1 from public.assignments where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.count_is('student2 sees only the published materials of track A (unpublished hidden)', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000001'$q$, 2);
select tests.count_is('student2 does not see archived sessions', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 19);
select tests.fails('student cannot see another track leaderboard', $q$select * from public.leaderboard('e0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('student cannot read statistics', $q$select * from public.get_track_stats()$q$);
select tests.fails('student cannot request an archived track', $q$select public.apply_to_track('e0000000-0000-0000-0000-0000000000a1','my statement','exp',false)$q$);
select tests.count_is('archived track is hidden from the catalog', $q$select 1 from public.tracks where id='e0000000-0000-0000-0000-0000000000a1'$q$, 0);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('student3 (track B only) sees NO materials of track A', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor of track B sees nothing of track A (materials)', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('instructor of track B sees no sessions of track A', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.fails('instructor of track B cannot record attendance in track A', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001','[]'::jsonb)$q$);
select tests.affects('instructor of track B cannot edit track A', $q$update public.tracks set title='x' where id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('instructor sees statistics of own track only', $q$select 1 from public.get_track_stats()$q$, 1);
select tests.as_owner();

-- points and leaderboards (student1: 5 track A + 7 platform-wide; student2: 20 track A)
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin awards platform-wide points (no track)', $q$select public.award_points('c0000000-0000-0000-0000-000000000001', null, null, 7, 'achievement', null, 'special achievement')$q$);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('track leaderboard: student2 first with 20', (select rank = 1 and total_points = 20 from public.leaderboard('e0000000-0000-0000-0000-000000000001') where student_id='c0000000-0000-0000-0000-000000000002'));
select tests.ok('track leaderboard counts only track points for student1 (5)', (select rank = 2 and total_points = 5 from public.leaderboard('e0000000-0000-0000-0000-000000000001') where student_id='c0000000-0000-0000-0000-000000000001'));
select tests.ok('global leaderboard: student1 has 12 (5 track + 7 platform-wide)', (select total_points = 12 and rank = 2 from public.leaderboard(null, 100) where student_id='c0000000-0000-0000-0000-000000000001'));
select tests.ok('global leaderboard: student2 first with 20', (select total_points = 20 and rank = 1 from public.leaderboard(null, 100) where student_id='c0000000-0000-0000-0000-000000000002'));
select tests.ok('points total matches the ledger', (select total_points from public.student_point_totals) = 12);
select tests.as_owner();
select tests.as_anon();
select tests.fails('anon cannot read the leaderboard', 'select * from public.leaderboard()');
select tests.as_owner();

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed: %', f, (select string_agg(name || ' [' || coalesce(detail,'') || ']', E'\n') from tests.results where not ok); end if;
end $$;
rollback;
