-- Phase 5 tests: track image + requirements, catalog with instructors, admin enrollment management,
-- and the email outbox. Same conventions as application_tests.sql; everything is rolled back.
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
create function tests.fails(_name text, _sql text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
    insert into tests.results(name, ok, detail) values (_name, false, 'statement succeeded but should have failed');
  exception when others then
    insert into tests.results(name, ok, detail) values (_name, true, sqlstate);
  end;
end $$;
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

create table tests.kv (k text primary key, v text);
grant all on tests.kv to public;
create function tests.app(_k text) returns uuid language sql stable as $$ select v::uuid from tests.kv where k = _k $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{}'),
 ('b0000000-0000-0000-0000-000000000001','inst1@t.test','{"full_name":"Inst One"}'),
 ('b0000000-0000-0000-0000-000000000002','inst2@t.test','{"full_name":"Inst Two"}'),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"full_name":"Student One"}'),
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{"full_name":"Student Two"}');
update public.profiles set profile_completed_at = now(), phone = '+20 100 000 0000', university = 'Cairo University'
  where id in ('c0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002');
select public.bootstrap_first_admin('admin@t.test');
insert into public.user_roles(user_id, role) values
 ('b0000000-0000-0000-0000-000000000001','instructor'),('b0000000-0000-0000-0000-000000000002','instructor');
delete from public.user_roles where user_id::text like 'b0000000-%' and role = 'student';
insert into public.tracks(id,title,status,requirements,image_path) values
 ('e0000000-0000-0000-0000-000000000001','Track X','published','Know the basics of Git.','e0000000-0000-0000-0000-000000000001/cover.png'),
 ('e0000000-0000-0000-0000-000000000002','Track NoInstructor','published',null,null),
 ('e0000000-0000-0000-0000-000000000003','Track Archived','archived',null,null);
insert into public.track_instructors(track_id,instructor_id) values
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002');

-- ---------- schema ----------
select tests.ok('tracks has requirements and image_path', (select count(*) from information_schema.columns where table_schema='public' and table_name='tracks' and column_name in ('requirements','image_path')) = 2);
select tests.ok('notification_outbox exists with RLS and no client policies',
  (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='notification_outbox')
  and not exists (select 1 from pg_policies where schemaname='public' and tablename='notification_outbox'));
select tests.ok('outbox is unique per application, recipient and kind', exists (select 1 from pg_indexes where indexname='notification_outbox_unique'));

-- ---------- catalog ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('catalog lists published tracks only', (select array_agg(title order by title) from public.catalog_tracks()) = array['Track NoInstructor','Track X']);
select tests.ok('catalog carries requirements and image', (select requirements = 'Know the basics of Git.' and image_path like '%/cover.png' from public.catalog_tracks() where title='Track X'));
select tests.ok('catalog carries both instructor names', (select jsonb_array_length(instructors) from public.catalog_tracks() where title='Track X') = 2);
select tests.works('student update attempt on track image runs (and is silently blocked by RLS)', $q$update public.tracks set image_path='x/y.png' where title='Track X'$q$);
select tests.as_anon();
select tests.fails('anon cannot read the catalog', 'select * from public.catalog_tracks()');
select tests.as_owner();
select tests.ok('the student update changed nothing', (select image_path from public.tracks where title='Track X') = 'e0000000-0000-0000-0000-000000000001/cover.png');

-- ---------- admin enrollment management ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('student cannot list enrollments', $q$select * from public.admin_list_track_enrollments('e0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('student cannot enroll anyone', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('student cannot drop anyone', $q$select public.admin_drop_enrollment('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('instructor cannot enroll students directly', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.fails('admin cannot enroll an instructor account', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('admin cannot enroll into an archived track', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000002')$q$);
select tests.works('admin enrolls a student', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('duplicate direct enrollment rejected', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.as_owner();
select tests.count_is('exactly one active enrollment row', $q$select 1 from public.track_enrollments where track_id='e0000000-0000-0000-0000-000000000001' and student_id='c0000000-0000-0000-0000-000000000002' and status='active'$q$, 1);
select tests.count_is('student got an in-app notification', $q$select 1 from public.notifications where user_id='c0000000-0000-0000-0000-000000000002' and type='enrollment_added'$q$, 1);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.count_is('admin list returns the enrollment with email', $q$select 1 from public.admin_list_track_enrollments('e0000000-0000-0000-0000-000000000001') where email='stu2@t.test' and status='active'$q$, 1);
select tests.as_owner();
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin drops the enrollment', $q$select public.admin_drop_enrollment('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('dropping twice rejected', $q$select public.admin_drop_enrollment('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.works('admin re-enrolls after a drop (same row re-activated)', $q$select public.admin_enroll_student('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.as_owner();
select tests.count_is('still exactly one enrollment row, active again', $q$select 1 from public.track_enrollments where track_id='e0000000-0000-0000-0000-000000000001' and student_id='c0000000-0000-0000-0000-000000000002' and status='active'$q$, 1);
select tests.count_is('drop also notified the student', $q$select 1 from public.notifications where user_id='c0000000-0000-0000-0000-000000000002' and type='enrollment_dropped'$q$, 1);

-- ---------- outbox: application received ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.works('student applies to track X', $q$insert into tests.kv values ('app1', public.apply_to_track('e0000000-0000-0000-0000-000000000001','I love cloud','exp',false))$q$);
select tests.works('student applies to the instructor-less track', $q$insert into tests.kv values ('app2', public.apply_to_track('e0000000-0000-0000-0000-000000000002','me too','exp',false))$q$);
select tests.as_owner();
select tests.count_is('both instructors of track X got a queued email', $q$select 1 from public.notification_outbox where application_id=tests.app('app1') and kind='application_received' and status='pending'$q$, 2);
select tests.ok('instructor emails go to their addresses with a sign-in link', (select bool_and(to_email in ('inst1@t.test','inst2@t.test') and body like '%localhost:5173/instructor/applications/%') from public.notification_outbox where application_id=tests.app('app1')));
select tests.count_is('no instructor: the admin got the queued email instead', $q$select 1 from public.notification_outbox where application_id=tests.app('app2') and kind='application_received' and to_email='admin@t.test' and subject like '%no instructor%'$q$, 1);
select tests.count_is('no duplicate rows for the same application and recipient', $q$select 1 from (select 1 from public.notification_outbox group by application_id, recipient_id, kind having count(*)>1) d$q$, 0);

-- ---------- outbox: claim and resolve ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('app users cannot claim the outbox', 'select * from public.claim_outbox_batch(5)');
select tests.fails('app users cannot resolve outbox rows', $q$select public.resolve_outbox_email((select id from public.notification_outbox limit 1), true)$q$);
select tests.count_is('app users see no outbox rows', 'select * from public.notification_outbox', 0);
select tests.as_owner();
select tests.count_is('claim takes the 3 due rows', 'select * from public.claim_outbox_batch(10)', 3);
select tests.ok('claimed rows are sending with one attempt', (select bool_and(status='sending' and attempts=1) from public.notification_outbox));
select tests.count_is('a second claim finds nothing due', 'select * from public.claim_outbox_batch(10)', 0);
select tests.works('resolve one as failed (goes back to pending with backoff)', $q$select public.resolve_outbox_email((select id from public.notification_outbox where to_email='inst2@t.test'), false, 'smtp boom')$q$);
select tests.ok('failed send re-queues with the error kept', (select status='pending' and attempts=1 and last_error='smtp boom' and next_attempt_at > now() from public.notification_outbox where to_email='inst2@t.test'));
select tests.works('resolve the rest as sent', $q$select public.resolve_outbox_email(id, true) from public.notification_outbox where status='sending'$q$);
select tests.count_is('two sent, one pending retry', $q$select 1 from public.notification_outbox where status='sent'$q$, 2);

-- ---------- outbox: interview + decision ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor schedules an interview', $q$select public.schedule_interview(tests.app('app1'), now() + interval '1 day', 'Meet link')$q$);
select tests.as_owner();
select tests.count_is('student got the interview email', $q$select 1 from public.notification_outbox where application_id=tests.app('app1') and recipient_id='c0000000-0000-0000-0000-000000000001' and kind='interview_scheduled' and to_email='stu1@t.test' and body like '%Meet link%'$q$, 1);
-- send it, then reschedule: the same row is re-queued, not duplicated
select tests.works('send the interview email', $q$select public.resolve_outbox_email((select id from public.claim_outbox_batch(10) where kind='interview_scheduled'), true)$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor reschedules', $q$select public.schedule_interview(tests.app('app1'), now() + interval '2 days', 'New link')$q$);
select tests.as_owner();
select tests.count_is('still exactly one interview email row', $q$select 1 from public.notification_outbox where application_id=tests.app('app1') and kind='interview_scheduled'$q$, 1);
select tests.ok('the row is queued again with the new details and no attempts', (select status='pending' and attempts=0 and body like '%New link%' from public.notification_outbox where application_id=tests.app('app1') and kind='interview_scheduled'));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor accepts', $q$select public.decide_application(tests.app('app1'), true, 'welcome')$q$);
select tests.as_owner();
select tests.count_is('acceptance queued the acceptance email', $q$select 1 from public.notification_outbox where application_id=tests.app('app1') and kind='application_accepted' and to_email='stu1@t.test'$q$, 1);
select tests.count_is('acceptance created the enrollment', $q$select 1 from public.track_enrollments where track_id='e0000000-0000-0000-0000-000000000001' and student_id='c0000000-0000-0000-0000-000000000001' and status='active'$q$, 1);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin rejects the instructor-less application', $q$select public.decide_application(tests.app('app2'), false, 'not this time')$q$);
select tests.as_owner();
select tests.ok('rejection email carries the note and says other tracks are still open', (select body like '%not this time%' and body like '%You cannot apply to this track again, but you can apply to other tracks%' from public.notification_outbox where application_id=tests.app('app2') and kind='application_rejected'));

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
