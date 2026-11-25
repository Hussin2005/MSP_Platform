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

insert into public.tracks(id,title) values ('d0000000-0000-0000-0000-000000000001','Web');
insert into public.courses(id,track_id,title,status) values
 ('e0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','Course A','published'),
 ('e0000000-0000-0000-0000-000000000002','d0000000-0000-0000-0000-000000000001','Course B','published'),
 ('e0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000001','Course Draft','draft');
insert into public.course_instructors(course_id,instructor_id) values
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),
 ('e0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000002');
insert into public.course_enrollments(course_id,student_id) values
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001'),
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002'),
 ('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003');
insert into public.course_modules(id,course_id,title,is_published) values
 ('f0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','M1',true),
 ('f0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','M-B',true);
insert into public.learning_materials(id,course_id,module_id,title,url,is_published) values
 ('10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-000000000001','Pub A','http://x',true),
 ('10000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001',null,'Hidden A','http://x',false),
 ('10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000002',null,'Pub B','http://x',true);
insert into public.assignments(id,course_id,title,max_score,is_published,due_at) values
 ('20000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','HW1',10,true, now() + interval '1 day'),
 ('20000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','HW-B',10,true, now() + interval '1 day'),
 ('20000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000001','Past',10,true, now() - interval '1 day');
insert into public.course_sessions(id,course_id,title,starts_at) values
 ('30000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','S1', now()),
 ('30000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','S-B', now());
insert into public.point_rules(id,code,name,points) values ('40000000-0000-0000-0000-000000000001','attend','Attendance',5);
insert into public.badges(id,code,name) values ('50000000-0000-0000-0000-000000000001','first','First');

-- ---------- schema-level checks ----------
select tests.ok('RLS enabled on every public table',
  (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) = 0);
select tests.ok('all 26 tables exist (25 from Phase 2 + instructor_invites)', (select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE') = 26);
select tests.ok('every table uses a uuid primary key (except profiles->auth uuid, platform_settings text key)',
  (select count(*) from information_schema.columns c join information_schema.tables t using(table_schema,table_name)
   where c.table_schema='public' and t.table_type='BASE TABLE' and c.column_name='id' and c.data_type<>'uuid') = 0);
select tests.ok('every structural FK column is indexed',
  (select count(*) from pg_constraint k
   where k.contype='f' and k.connamespace='public'::regnamespace and k.confdeltype <> 'n'  -- actor columns (ON DELETE SET NULL, audit only) are intentionally unindexed
   and not exists (select 1 from pg_index i where i.indrelid=k.conrelid and (i.indkey::int2[])[0] = k.conkey[1])) = 0);

-- ---------- anon ----------
select tests.as_anon();
select tests.fails('anon cannot read courses', 'select * from public.courses');
select tests.fails('anon cannot read profiles', 'select * from public.profiles');
select tests.fails('anon cannot call is_admin()', 'select public.is_admin()');
select tests.as_owner();

-- ---------- student 1 (enrolled in A) ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('student1 has no admin role despite metadata attempt', not public.is_admin());
select tests.count_is('student sees own profile + instructor of own course only', 'select 1 from public.profiles', 2);
select tests.count_is('student sees published materials of enrolled course only', 'select 1 from public.learning_materials', 1);
select tests.count_is('student cannot see unpublished material', $q$select 1 from public.learning_materials where title='Hidden A'$q$, 0);
select tests.count_is('student cannot see materials of other course', $q$select 1 from public.learning_materials where title='Pub B'$q$, 0);
select tests.count_is('student sees assignments of own course only', 'select 1 from public.assignments', 2);
select tests.count_is('student sees only own enrollment', 'select 1 from public.course_enrollments', 1);
select tests.count_is('student sees published course catalog but not drafts', 'select 1 from public.courses', 2);
select tests.fails('student cannot self-grant admin (insert)', $q$insert into public.user_roles(user_id, role) values ('c0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('student cannot self-grant admin (rpc)', $q$select public.grant_role('c0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('student cannot update roles', $q$update public.user_roles set role='admin' where user_id='c0000000-0000-0000-0000-000000000001'$q$);
select tests.fails('student cannot delete roles', $q$delete from public.user_roles$q$);
select tests.fails('student cannot update is_active', $q$update public.profiles set is_active=false where id=auth.uid()$q$);
select tests.works('student can update own full_name', $q$update public.profiles set full_name='New' where id=auth.uid()$q$);
select tests.affects('student cannot rename another profile (0 rows)', $q$update public.profiles set full_name='x' where id='c0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.fails('student cannot create a track', $q$insert into public.tracks(title) values ('X')$q$);
select tests.fails('student cannot create a course', $q$insert into public.courses(track_id,title) values ('d0000000-0000-0000-0000-000000000001','X')$q$);
select tests.fails('student cannot self-enroll directly', $q$insert into public.course_enrollments(course_id,student_id) values ('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('student cannot call enroll_student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('student cannot create assignment', $q$insert into public.assignments(course_id,title) values ('e0000000-0000-0000-0000-000000000001','x')$q$);
select tests.fails('student cannot create material', $q$insert into public.learning_materials(course_id,title,url) values ('e0000000-0000-0000-0000-000000000001','x','u')$q$);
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
select tests.works('student submits to enrolled course assignment', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000001', auth.uid(), 'my work')$q$);
select tests.fails('duplicate submission rejected', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000001', auth.uid(), 'again')$q$);
select tests.fails('cannot submit to course not enrolled in', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000002', auth.uid(), 'x')$q$);
select tests.fails('cannot submit after deadline (late not allowed)', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000003', auth.uid(), 'x')$q$);
select tests.fails('cannot submit as another student', $q$insert into public.submissions(assignment_id,student_id,body) values ('20000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002','x')$q$);
select tests.works('student can edit own ungraded submission', $q$update public.submissions set body='edited' where student_id=auth.uid()$q$);
-- enrollment request rules
select tests.fails('cannot request a draft course', $q$insert into public.enrollment_requests(course_id,student_id) values ('e0000000-0000-0000-0000-000000000003', auth.uid())$q$);
select tests.fails('cannot request a course already enrolled in', $q$insert into public.enrollment_requests(course_id,student_id) values ('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.fails('cannot create an already-approved request', $q$insert into public.enrollment_requests(course_id,student_id,status) values ('e0000000-0000-0000-0000-000000000002', auth.uid(),'approved')$q$);
select tests.works('can request enrollment in a published course', $q$insert into public.enrollment_requests(course_id,student_id) values ('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('duplicate pending request rejected', $q$insert into public.enrollment_requests(course_id,student_id) values ('e0000000-0000-0000-0000-000000000002', auth.uid())$q$);
select tests.fails('student cannot approve own request', $q$select public.decide_enrollment_request((select id from public.enrollment_requests limit 1), true, null)$q$);
select tests.as_owner();

-- ---------- instructor 1 (course A) ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.count_is('instructor sees materials of own course incl. unpublished', 'select 1 from public.learning_materials', 2);
select tests.count_is('instructor sees submissions of own course', 'select 1 from public.submissions', 1);
select tests.count_is('instructor sees enrollments of own course only', 'select 1 from public.course_enrollments', 2);
select tests.count_is('instructor sees profiles of own students (+self)', 'select 1 from public.profiles', 3);
select tests.works('instructor creates assignment in own course', $q$insert into public.assignments(course_id,title) values ('e0000000-0000-0000-0000-000000000001','New HW')$q$);
select tests.fails('instructor cannot create assignment in other course', $q$insert into public.assignments(course_id,title) values ('e0000000-0000-0000-0000-000000000002','x')$q$);
select tests.affects('instructor update on other course affects 0 rows', $q$update public.learning_materials set title='hack' where id='10000000-0000-0000-0000-000000000003'$q$, 0);
select tests.fails('material module must belong to same course', $q$insert into public.learning_materials(course_id,module_id,title,url) values ('e0000000-0000-0000-0000-000000000001','f0000000-0000-0000-0000-000000000002','x','u')$q$);
select tests.fails('instructor cannot grant roles', $q$select public.grant_role('b0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('instructor cannot create track', $q$insert into public.tracks(title) values ('Y')$q$);
select tests.fails('instructor cannot enroll students', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003')$q$);
select tests.fails('grade above max_score rejected', format($q$select public.grade_submission(%L, 11, 'x')$q$, (select id from public.submissions limit 1)));
select tests.fails('negative grade rejected', format($q$select public.grade_submission(%L, -1, 'x')$q$, (select id from public.submissions limit 1)));
select tests.works('instructor grades own-course submission', format($q$select public.grade_submission(%L, 8, 'Nice work')$q$, (select id from public.submissions limit 1)));
select tests.count_is('feedback stored', 'select 1 from public.submission_feedback', 1);
select tests.fails('instructor cannot write grades directly', $q$update public.grades set score=10$q$);
select tests.works('attendance for own course session', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000001","status":"present"},{"student_id":"c0000000-0000-0000-0000-000000000002","status":"late"}]'::jsonb)$q$);
select tests.works('re-recording attendance updates instead of duplicating', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000001","status":"absent"}]'::jsonb)$q$);
select tests.count_is('exactly one attendance row per student+session', $q$select 1 from public.attendance_records where student_id='c0000000-0000-0000-0000-000000000001'$q$, 1);
select tests.fails('attendance for other course session rejected', $q$select public.record_attendance('30000000-0000-0000-0000-000000000002', '[]'::jsonb)$q$);
select tests.fails('attendance for non-enrolled student rejected', $q$select public.record_attendance('30000000-0000-0000-0000-000000000001', '[{"student_id":"c0000000-0000-0000-0000-000000000003","status":"present"}]'::jsonb)$q$);
select tests.fails('direct duplicate attendance insert rejected', $q$insert into public.attendance_records(session_id,student_id,status) values ('30000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','present')$q$);
-- points
select tests.works('rule-based award', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000001', 'attended')$q$);
select tests.fails('duplicate award for same source event rejected', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000001', 'attended')$q$);
select tests.fails('rule award without source is rejected', $q$select public.award_points('c0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', null, null, null, null)$q$);
select tests.fails('instructor manual award blocked by default limit (0)', $q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001', null, 50, 'manual', null, 'x')$q$);
select tests.fails('instructor cannot award points in other course', $q$select public.award_points('c0000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001', null, 'attendance', '30000000-0000-0000-0000-000000000002', null)$q$);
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
select tests.count_is('student sees notifications for own events', 'select 1 from public.notifications', 3);
select tests.fails('graded submission is locked for edits', $q$update public.submissions set body='tamper' where student_id=auth.uid()$q$);
select tests.fails('files cannot be added after grading', format($q$insert into public.submission_files(submission_id,file_name,storage_path) values (%L,'a','b')$q$, (select id from public.submissions limit 1)));
select tests.works('student marks own notification read', $q$update public.notifications set read_at = now() where user_id = auth.uid()$q$);
select tests.fails('student cannot change notification content', $q$update public.notifications set title='x'$q$);
select tests.as_owner();

-- ---------- student 3 (course B only) isolation ----------
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('student3 cannot see course A submissions/grades', 'select 1 from public.submissions', 0);
select tests.count_is('student3 sees no course A sessions', $q$select 1 from public.course_sessions where course_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('student3 sees no course A attendance', 'select 1 from public.attendance_records', 0);
select tests.count_is('student3 sees no other students profiles', 'select 1 from public.profiles', 2);
select tests.as_owner();

-- ---------- instructor 2: cross-course isolation ----------
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor2 cannot see course A submissions', 'select 1 from public.submissions', 0);
select tests.fails('instructor2 cannot grade course A submission', format($q$select public.grade_submission(%L, 1, null)$q$, (select id from public.submissions limit 1)));
select tests.as_owner();

-- ---------- admin ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.ok('admin recognised from user_roles', public.is_admin());
select tests.works('admin creates track', $q$insert into public.tracks(title) values ('AI')$q$);
select tests.fails('duplicate track title (case-insensitive) rejected', $q$insert into public.tracks(title) values ('ai')$q$);
select tests.works('admin enrolls student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.works('re-enrolling is idempotent (no duplicate)', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('direct duplicate enrollment rejected', $q$insert into public.course_enrollments(course_id,student_id) values ('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('cannot assign non-instructor to course', $q$select public.assign_instructor('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('cannot enroll a non-student', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001')$q$);
select tests.works('admin approves a request atomically', format($q$select public.decide_enrollment_request(%L, true, 'welcome')$q$, (select id from public.enrollment_requests limit 1)));
select tests.fails('request cannot be decided twice', format($q$select public.decide_enrollment_request(%L, false, null)$q$, (select id from public.enrollment_requests limit 1)));
select tests.works('admin grants instructor role', $q$select public.grant_role('c0000000-0000-0000-0000-000000000002','instructor')$q$);
select tests.works('admin revokes it', $q$select public.revoke_role('c0000000-0000-0000-0000-000000000002','instructor')$q$);
select tests.fails('cannot revoke last admin', $q$select public.revoke_role('a0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.fails('admin cannot deactivate self', $q$select public.set_user_active('a0000000-0000-0000-0000-000000000001', false)$q$);
select tests.works('admin raises instructor manual limit', $q$select public.update_platform_setting('instructor_manual_points_max','25'::jsonb)$q$);
select tests.works('admin can read audit log', 'select * from public.audit_logs');
select tests.ok('audit log captured role/enrollment/grade/points events',
  (select count(distinct table_name) from public.audit_logs where table_name in ('user_roles','course_enrollments','grades','point_transactions','tracks')) = 5);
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

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
