-- Track application & admission tests. Run after the migrations (scratch database or hosted; everything is rolled back).
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/application_tests.sql   (needs 00_local_supabase_stub.sql on non-Supabase Postgres)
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


create table tests.kv (k text primary key, v text);
grant all on tests.kv to public;
create function tests.app(_k text) returns uuid language sql stable as $$ select v::uuid from tests.kv where k = _k $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{}'),
 ('b0000000-0000-0000-0000-000000000001','inst1@t.test','{"full_name":"Inst One"}'),
 ('b0000000-0000-0000-0000-000000000002','inst2@t.test','{"full_name":"Inst Two"}'),
 ('b0000000-0000-0000-0000-000000000003','inst3@t.test','{"full_name":"Inst Three"}'),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"full_name":"Student One"}'),
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{"full_name":"Student Two"}'),
 ('c0000000-0000-0000-0000-000000000003','stu3@t.test','{"full_name":"Student Three"}'),
 ('c0000000-0000-0000-0000-000000000004','stu4@t.test','{"full_name":"Student Four"}');
update public.profiles set profile_completed_at = now(), phone = '+20 100 000 0000', university = 'Cairo University'
  where id in ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000004');
select public.bootstrap_first_admin('admin@t.test');
insert into public.user_roles(user_id, role) values
 ('b0000000-0000-0000-0000-000000000001','instructor'),('b0000000-0000-0000-0000-000000000002','instructor'),('b0000000-0000-0000-0000-000000000003','instructor');
delete from public.user_roles where user_id::text like 'b0000000-%' and role = 'student';
insert into public.tracks(id,title,status) values
 ('e0000000-0000-0000-0000-000000000001','Track X','published'),
 ('e0000000-0000-0000-0000-000000000002','Track Y','published'),
 ('e0000000-0000-0000-0000-000000000003','Track Draft','draft'),
 ('e0000000-0000-0000-0000-000000000004','Track NoInstructor','published');
insert into public.track_instructors(track_id,instructor_id) values
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002'),   -- two instructors on track X
 ('e0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000003');
insert into public.track_sessions(id,track_id,title,session_number,starts_at) values
 ('30000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','S1',1, now());
-- stu4 had a dropped enrollment in X before (tests "create or activate")
insert into public.track_enrollments(track_id,student_id,status) values ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000004','dropped');

-- ---------- schema ----------
select tests.ok('RLS enabled on every public table', (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) = 0);
select tests.ok('application_status has exactly the 5 statuses', (select array_agg(e.enumlabel::text order by e.enumsortorder) from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='application_status') = array['pending','interview_scheduled','waiting','accepted','rejected']);
select tests.ok('old enrollment_requests table and request_status type are gone', to_regclass('public.enrollment_requests') is null and not exists (select 1 from pg_type where typname='request_status' and typnamespace='public'::regnamespace));
select tests.ok('old decide_enrollment_request / cancel_enrollment_request are gone', not exists (select 1 from pg_proc where proname in ('decide_enrollment_request','cancel_enrollment_request')));
select tests.ok('no Courses concept reintroduced', to_regclass('public.courses') is null);
select tests.ok('one-active-application unique index exists', exists (select 1 from pg_indexes where indexname='track_applications_active_key'));
select tests.as_anon();
select tests.fails('anon cannot read applications', 'select * from public.track_applications');
select tests.fails('anon cannot apply', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','hi','exp',false)$q$);
select tests.as_owner();

-- ---------- applying ----------
select tests.as_user('c0000000-0000-0000-0000-000000000003');   -- profile NOT completed
select tests.fails('incomplete profile cannot apply', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','I want to join','exp',false)$q$);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('empty statement rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','   ','exp',false)$q$);
select tests.fails('statement over 1000 chars rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001',repeat('x',1001),'exp',false)$q$);
select tests.fails('experience answer is required', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','hi','exp',null)$q$);
select tests.fails('yes without details rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','hi','exp',true, '  ')$q$);
select tests.fails('comments over 1000 chars rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','hi','exp',false, null, repeat('x',1001))$q$);
select tests.fails('cannot apply to a draft track', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000003','hi','exp',false)$q$);
select tests.fails('cannot apply to a track that does not exist', $q$select public.apply_to_track('e0000000-0000-0000-0000-0000000000ff','hi','exp',false)$q$);
select tests.fails('direct INSERT into track_applications is denied', $q$insert into public.track_applications(track_id,student_id,statement) values ('e0000000-0000-0000-0000-000000000001', auth.uid(), 'x')$q$);
select tests.works('student applies to track X', $q$insert into tests.kv values ('app1', public.apply_to_track('e0000000-0000-0000-0000-000000000001','I love cloud','exp',false))$q$);
select tests.fails('duplicate active application rejected', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','again','exp',false)$q$);
select tests.works('student can apply to a second track independently', $q$insert into tests.kv values ('app1y', public.apply_to_track('e0000000-0000-0000-0000-000000000002','and also Y','exp',false))$q$);
select tests.count_is('student sees own 2 applications', 'select 1 from public.track_applications', 2);
select tests.count_is('pending application gives NO access to track X sessions', 'select 1 from public.track_sessions', 0);
select tests.fails('student cannot update own application status', $q$update public.track_applications set status='accepted' where student_id = auth.uid()$q$);
select tests.fails('student cannot delete own application', $q$delete from public.track_applications where student_id = auth.uid()$q$);
select tests.fails('student cannot decide own application', $q$select public.decide_application(tests.app('app1'), true)$q$);
select tests.fails('student cannot schedule own interview', $q$select public.schedule_interview(tests.app('app1'), now() + interval '1 day')$q$);
select tests.fails('student cannot add notes', $q$select public.add_application_note(tests.app('app1'), 'x')$q$);
select tests.count_is('student gets no reviewer view', 'select * from public.list_applications()', 0);
select tests.count_is('student sees no notes or history', 'select 1 from public.application_notes union all select 1 from public.application_events', 0);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.count_is('another student sees none of the first student''s applications', 'select 1 from public.track_applications', 0);
select tests.as_owner();

-- ---------- notifications to instructors ----------
select tests.count_is('instructor 1 got an in-app notification', $q$select 1 from public.notifications where user_id='b0000000-0000-0000-0000-000000000001' and type='application_received'$q$, 1);
select tests.count_is('instructor 2 (same track) got one too', $q$select 1 from public.notifications where user_id='b0000000-0000-0000-0000-000000000002' and type='application_received'$q$, 1);
select tests.count_is('instructor of track Y got only the Y application', $q$select 1 from public.notifications where user_id='b0000000-0000-0000-0000-000000000003'$q$, 1);
select tests.count_is('admin not notified when the track has instructors', $q$select 1 from public.notifications where user_id='a0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.works('student 2 applies to the track with no instructor', $q$insert into tests.kv values ('appw', public.apply_to_track('e0000000-0000-0000-0000-000000000004','join please','exp',false))$q$);
select tests.as_owner();
select tests.count_is('admin notified when the track has no instructor', $q$select 1 from public.notifications where user_id='a0000000-0000-0000-0000-000000000001' and type='application_received'$q$, 1);
select tests.count_is('notification links point to the application', $q$select 1 from public.notifications where user_id='b0000000-0000-0000-0000-000000000001' and link = '/instructor/applications/' || tests.app('app1')$q$, 1);

-- ---------- reviewers ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.count_is('instructor 1 sees the application', 'select 1 from public.list_applications()', 1);
select tests.ok('reviewer view carries the student details', (select student_email = 'stu1@t.test' and student_name = 'Student One' and university = 'Cairo University' and statement = 'I love cloud' from public.list_applications() limit 1));
select tests.count_is('instructor 1 sees nothing of track Y or NoInstructor', $q$select 1 from public.track_applications where track_id <> 'e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.works('instructor adds an interview note', $q$select public.add_application_note(tests.app('app1'), 'Strong motivation')$q$);
select tests.fails('empty note rejected', $q$select public.add_application_note(tests.app('app1'), '  ')$q$);
select tests.fails('instructor cannot decide an application of another track', $q$select public.decide_application(tests.app('app1y'), true)$q$);
select tests.fails('instructor cannot decide a track with no instructor', $q$select public.decide_application(tests.app('appw'), true)$q$);
select tests.fails('interview in the past rejected', $q$select public.schedule_interview(tests.app('app1'), now() - interval '2 days')$q$);
select tests.works('instructor schedules an interview', $q$select public.schedule_interview(tests.app('app1'), now() + interval '2 days', 'Teams link')$q$);
select tests.as_owner();
select tests.ok('status is interview_scheduled', (select status = 'interview_scheduled' from public.track_applications where id = tests.app('app1')));
select tests.count_is('student notified about the interview', $q$select 1 from public.notifications where user_id='c0000000-0000-0000-0000-000000000001' and type='application_interview_scheduled'$q$, 1);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor 2 sees the same application', 'select 1 from public.list_applications()', 1);
select tests.count_is('instructor 2 sees instructor 1''s note', 'select 1 from public.application_notes', 1);
select tests.works('instructor 2 reschedules the interview', $q$select public.schedule_interview(tests.app('app1'), now() + interval '3 days', 'Room 4')$q$);
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000003');
select tests.count_is('instructor of Y sees no X application via the view', $q$select 1 from public.list_applications(null,null,tests.app('app1'))$q$, 0);
select tests.count_is('instructor of Y sees no X application via the table', $q$select 1 from public.track_applications where id = tests.app('app1')$q$, 0);
select tests.count_is('instructor of Y sees no notes of X', 'select 1 from public.application_notes', 0);
select tests.fails('instructor of Y cannot decide X', $q$select public.decide_application(tests.app('app1'), true)$q$);
select tests.fails('instructor of Y cannot schedule X', $q$select public.schedule_interview(tests.app('app1'), now() + interval '1 day')$q$);
select tests.fails('instructor of Y cannot add a note to X', $q$select public.add_application_note(tests.app('app1'), 'x')$q$);
select tests.fails('instructor cannot update an application directly', $q$update public.track_applications set status='accepted'$q$);
select tests.as_owner();
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student still sees no notes (staff only)', 'select 1 from public.application_notes', 0);
select tests.count_is('interview scheduled application still gives NO track access', 'select 1 from public.track_sessions', 0);
select tests.as_owner();

-- ---------- accept: exactly-once enrollment, decision record ----------
select tests.count_is('no enrollment before acceptance', $q$select 1 from public.track_enrollments where student_id='c0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.works('instructor 2 accepts', $q$select public.decide_application(tests.app('app1'), true, 'Welcome!')$q$);
select tests.fails('second decision rejected (accept again)', $q$select public.decide_application(tests.app('app1'), true)$q$);
select tests.fails('conflicting decision rejected (reject after accept)', $q$select public.decide_application(tests.app('app1'), false)$q$);
select tests.fails('cannot schedule an interview after the decision', $q$select public.schedule_interview(tests.app('app1'), now() + interval '1 day')$q$);
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('the other instructor cannot decide it again', $q$select public.decide_application(tests.app('app1'), false)$q$);
select tests.as_owner();
select tests.ok('decision recorded: who and when', (select status='accepted' and decided_by='b0000000-0000-0000-0000-000000000002' and decided_at is not null and decision_note='Welcome!' from public.track_applications where id = tests.app('app1')));
select tests.count_is('exactly one active enrollment created', $q$select 1 from public.track_enrollments where student_id='c0000000-0000-0000-0000-000000000001' and track_id='e0000000-0000-0000-0000-000000000001' and status='active'$q$, 1);
select tests.count_is('student notified of the decision', $q$select 1 from public.notifications where user_id='c0000000-0000-0000-0000-000000000001' and type='application_accepted'$q$, 1);
select tests.fails('decided application cannot be changed even by the owner', $q$update public.track_applications set status='pending' where id = tests.app('app1')$q$);
select tests.fails('decided application cannot be edited (statement)', $q$update public.track_applications set statement='changed' where id = tests.app('app1')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student immediately sees the accepted track session', 'select 1 from public.track_sessions', 1);
select tests.fails('accepted student cannot apply again', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000001','again','exp',false)$q$);
select tests.count_is('student still has no access to track Y content (pending there)', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.as_owner();
select tests.ok('history has 4 events (applied, interview, reschedule, accepted)', (select count(*) = 4 from public.application_events where application_id = tests.app('app1')));
select tests.ok('history shows who accepted', (select actor_id = 'b0000000-0000-0000-0000-000000000002' and from_status = 'interview_scheduled' and to_status = 'accepted' from public.application_events where application_id = tests.app('app1') and to_status = 'accepted'));
select tests.fails('history is append-only', $q$delete from public.application_events$q$);

-- ---------- reject, then re-apply ----------
select tests.as_user('b0000000-0000-0000-0000-000000000003');
select tests.works('instructor rejects directly from pending', $q$select public.decide_application(tests.app('app1y'), false, 'Not this time')$q$);
select tests.as_owner();
select tests.count_is('rejection creates no enrollment', $q$select 1 from public.track_enrollments where student_id='c0000000-0000-0000-0000-000000000001' and track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('rejected student gets no access to Y', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.ok('student sees the rejection note', (select decision_note = 'Not this time' and status = 'rejected' from public.track_applications where id = tests.app('app1y')));
select tests.works('rejected student can apply again (new application)', $q$insert into tests.kv values ('app1y2', public.apply_to_track('e0000000-0000-0000-0000-000000000002','second try','exp',false))$q$);
select tests.fails('and not twice', $q$select public.apply_to_track('e0000000-0000-0000-0000-000000000002','third','exp',false)$q$);
select tests.as_owner();
select tests.count_is('old rejected application kept as history', $q$select 1 from public.track_applications where student_id='c0000000-0000-0000-0000-000000000001' and track_id='e0000000-0000-0000-0000-000000000002'$q$, 2);

-- ---------- admin ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.count_is('admin sees all applications', 'select 1 from public.list_applications()', 4);
select tests.works('admin accepts an application of a track with no instructor', $q$select public.decide_application(tests.app('appw'), true)$q$);
select tests.as_owner();
select tests.ok('admin acceptance created the enrollment', exists (select 1 from public.track_enrollments where student_id='c0000000-0000-0000-0000-000000000002' and track_id='e0000000-0000-0000-0000-000000000004' and status='active' and enrolled_by='a0000000-0000-0000-0000-000000000001'));

-- ---------- create or activate: a dropped enrollment is re-activated, never duplicated ----------
select tests.as_user('c0000000-0000-0000-0000-000000000004');
select tests.works('student with a dropped enrollment applies', $q$insert into tests.kv values ('app4', public.apply_to_track('e0000000-0000-0000-0000-000000000001','back again','exp',false))$q$);
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor accepts', $q$select public.decide_application(tests.app('app4'), true)$q$);
select tests.as_owner();
select tests.ok('dropped enrollment re-activated, still exactly one row', (select count(*) = 1 and bool_and(status = 'active') from public.track_enrollments where student_id='c0000000-0000-0000-0000-000000000004' and track_id='e0000000-0000-0000-0000-000000000001'));
select tests.ok('every accepted application has an active enrollment', not exists (select 1 from public.track_applications a where a.status='accepted' and not exists (select 1 from public.track_enrollments e where e.track_id=a.track_id and e.student_id=a.student_id and e.status in ('active','completed'))));
select tests.ok('no student has two active applications for one track', not exists (select 1 from public.track_applications where status in ('pending','interview_scheduled','accepted') group by track_id, student_id having count(*) > 1));
select tests.fails('a rejected application cannot be reopened (even as owner)', $q$update public.track_applications set status='pending' where id = tests.app('app1y')$q$);
select tests.fails('interview status needs a time', format($q$update public.track_applications set status='interview_scheduled', interview_at=null where id=%L$q$, (select id from public.track_applications where status='pending' limit 1)));

-- ---------- deleting a user with applications is not blocked by the history ----------
select tests.fails('history cannot be edited while the application exists', $q$update public.application_events set note='x'$q$);
select tests.works('deleting a student cascades their applications and history', $q$delete from auth.users where id = 'c0000000-0000-0000-0000-000000000004'$q$);
select tests.count_is('history of the deleted student is gone with the application', $q$select 1 from public.application_events where application_id = tests.app('app4')$q$, 0);

select tests.works('deleting the instructor who decided does not fail', $q$delete from auth.users where id = 'b0000000-0000-0000-0000-000000000002'$q$);
select tests.ok('the decision survives with decided_by cleared', (select status = 'accepted' and decided_by is null and decided_at is not null from public.track_applications where id = tests.app('app1')));
select tests.fails('but the decided application still cannot be edited', $q$update public.track_applications set decision_note='x' where id = tests.app('app1')$q$);

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
