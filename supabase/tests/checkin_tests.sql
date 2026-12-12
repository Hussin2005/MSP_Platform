-- Attendance check-in by code or QR: who may open a code, who may redeem it, what it records, and what it
-- refuses. Same conventions as phase8_tests.sql; everything is rolled back at the end.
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
create function tests.value_is(_name text, _sql text, _expected text) returns void language plpgsql as $$
declare v text;
begin
  execute _sql into v;
  insert into tests.results(name, ok, detail) values (_name, v is not distinct from _expected, 'got ' || coalesce(v, 'null'));
end $$;
-- The code of a session, read with the rights of the test owner: a student cannot read the table itself.
create function tests.live_code(_session uuid) returns text language sql security definer as $$
  select code from public.session_checkin_codes where session_id = _session and closed_at is null and expires_at > now() order by created_at desc limit 1 $$;
create function tests.last_code(_session uuid) returns text language sql security definer as $$
  select code from public.session_checkin_codes where session_id = _session order by created_at desc limit 1 $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a9000000-0000-0000-0000-000000000001','admin9@t.test','{"full_name":"Admin Nine"}'),
 ('b9000000-0000-0000-0000-000000000001','inst9a@t.test','{"full_name":"Inst Nine A"}'),
 ('b9000000-0000-0000-0000-000000000002','inst9b@t.test','{"full_name":"Inst Nine B"}'),
 ('c9000000-0000-0000-0000-000000000001','stu9a@t.test','{"full_name":"Amina Nine"}'),
 ('c9000000-0000-0000-0000-000000000002','stu9b@t.test','{"full_name":"Bassem Nine"}'),
 ('c9000000-0000-0000-0000-000000000003','stu9c@t.test','{"full_name":"Camil Nine"}'),
 ('c9000000-0000-0000-0000-000000000004','stu9d@t.test','{"full_name":"Dalia Nine"}');
delete from public.user_roles where user_id = 'a9000000-0000-0000-0000-000000000001';
insert into public.user_roles(user_id, role) values
 ('a9000000-0000-0000-0000-000000000001','admin'),
 ('b9000000-0000-0000-0000-000000000001','instructor'),('b9000000-0000-0000-0000-000000000002','instructor');
delete from public.user_roles where user_id::text like 'b9000000-%' and role = 'student';
insert into public.tracks(id,title,status) values
 ('e9000000-0000-0000-0000-000000000001','Track Nine X','published'),
 ('e9000000-0000-0000-0000-000000000002','Track Nine Y','published');
insert into public.track_instructors(track_id,instructor_id) values
 ('e9000000-0000-0000-0000-000000000001','b9000000-0000-0000-0000-000000000001'),
 ('e9000000-0000-0000-0000-000000000002','b9000000-0000-0000-0000-000000000002');
insert into public.track_enrollments(track_id,student_id,status) values
 ('e9000000-0000-0000-0000-000000000001','c9000000-0000-0000-0000-000000000001','active'),
 ('e9000000-0000-0000-0000-000000000001','c9000000-0000-0000-0000-000000000002','active'),
 ('e9000000-0000-0000-0000-000000000001','c9000000-0000-0000-0000-000000000003','dropped'),
 ('e9000000-0000-0000-0000-000000000002','c9000000-0000-0000-0000-000000000004','active');
insert into public.track_sessions(id,track_id,title,session_number,starts_at) values
 ('39000000-0000-0000-0000-000000000001','e9000000-0000-0000-0000-000000000001','SX now',1,now()),
 ('39000000-0000-0000-0000-000000000002','e9000000-0000-0000-0000-000000000001','SX late',2,now() - interval '40 minutes'),
 ('39000000-0000-0000-0000-000000000003','e9000000-0000-0000-0000-000000000001','SX old',3,now() - interval '3 days'),
 ('39000000-0000-0000-0000-000000000004','e9000000-0000-0000-0000-000000000002','SY now',1,now()),
 ('39000000-0000-0000-0000-000000000005','e9000000-0000-0000-0000-000000000001','SX archived',4,now());
update public.track_sessions set status = 'archived' where id = '39000000-0000-0000-0000-000000000005';

-- ---------- opening a code ----------
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('the track instructor opens a code', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001')$q$);
select tests.ok('the code is 6 characters of the safe alphabet', exists (
  select 1 from public.session_checkin_codes where session_id = '39000000-0000-0000-0000-000000000001'
    and code ~ '^[A-HJ-NP-Z2-9]{6}$' and closed_at is null));
select tests.ok('the code expires in 30 minutes', exists (
  select 1 from public.session_checkin_codes where session_id = '39000000-0000-0000-0000-000000000001'
    and expires_at between now() + interval '29 minutes' and now() + interval '31 minutes'));
select tests.ok('the code records who opened it', exists (
  select 1 from public.session_checkin_codes where session_id = '39000000-0000-0000-0000-000000000001'
    and created_by = 'b9000000-0000-0000-0000-000000000001'));
select tests.fails('a code cannot be opened for an archived session', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000005')$q$);
select tests.fails('the code cannot live longer than 4 hours', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001', 600)$q$);

select tests.as_user('b9000000-0000-0000-0000-000000000002');
select tests.fails('another track''s instructor cannot open a code here', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001')$q$);
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot open a code', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001')$q$);
select tests.as_user('a9000000-0000-0000-0000-000000000001');
select tests.works('an admin can open a code for any track', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000004')$q$);

-- a second code for the same session closes the first
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('opening a new code closes the old one', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001')$q$);
select tests.count_is('one live code per session', $q$
  select 1 from public.session_checkin_codes where session_id = '39000000-0000-0000-0000-000000000001' and closed_at is null$q$, 1);
select tests.count_is('the session keeps its closed codes as history', $q$
  select 1 from public.session_checkin_codes where session_id = '39000000-0000-0000-0000-000000000001' and closed_at is not null$q$, 1);
select tests.ok('current_checkin_code returns the live code', exists (
  select 1 from public.current_checkin_code('39000000-0000-0000-0000-000000000001')));

-- ---------- redeeming a code ----------
-- A student in the track, on a session that started now: present.
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.value_is('check-in inside the grace period is present', $q$
  select status::text from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000001'))$q$, 'present');
select tests.value_is('a second check-in reports that a record already exists', $q$
  select already::text from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000001'))$q$, 'true');
select tests.count_is('checking in twice keeps one record', $q$
  select 1 from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000001'
    and student_id = 'c9000000-0000-0000-0000-000000000001'$q$, 1);
select tests.ok('the record says it came from a check-in', exists (
  select 1 from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000001'
    and student_id = 'c9000000-0000-0000-0000-000000000001'
    and checked_in_at is not null and checkin_code_id is not null
    and marked_by = 'c9000000-0000-0000-0000-000000000001'));
select tests.value_is('the check-in awards the present points', $q$
  select coalesce(sum(points), 0)::text from public.point_transactions where attendance_id = (
    select id from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000001'
      and student_id = 'c9000000-0000-0000-0000-000000000001')$q$, '5');
select tests.value_is('the student is told which session was recorded', $q$
  select track_title from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000001'))$q$, 'Track Nine X');

-- A session that started 40 minutes ago: late.
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('the instructor opens a code for the session that started 40 minutes ago', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('c9000000-0000-0000-0000-000000000002');
select tests.value_is('check-in 40 minutes after the start is late', $q$
  select status::text from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000002'))$q$, 'late');
select tests.value_is('a late check-in is worth the late points', $q$
  select coalesce(sum(points), 0)::text from public.point_transactions where attendance_id = (
    select id from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000002'
      and student_id = 'c9000000-0000-0000-0000-000000000002')$q$, '2');
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('the instructor closes the code', $q$
  select public.close_checkin_code('39000000-0000-0000-0000-000000000002')$q$);
select tests.ok('a closed session has no live code', not exists (
  select 1 from public.current_checkin_code('39000000-0000-0000-0000-000000000002')));

select tests.as_user('c9000000-0000-0000-0000-000000000003');
select tests.fails('a student who is not enrolled cannot check in', $q$
  select * from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000001'))$q$);

select tests.as_user('c9000000-0000-0000-0000-000000000004');
select tests.fails('a student of another track cannot check in', $q$
  select * from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000001'))$q$);

select tests.as_user('c9000000-0000-0000-0000-000000000002');
select tests.fails('an unknown code is refused', $q$ select * from public.checkin_with_code('ZZZZZZ')$q$);
select tests.fails('a malformed code is refused', $q$ select * from public.checkin_with_code('oops')$q$);
select tests.fails('an empty code is refused', $q$ select * from public.checkin_with_code('')$q$);

select tests.as_anon();
select tests.fails('an anonymous visitor cannot check in', $q$ select * from public.checkin_with_code('ZZZZZZ')$q$);
select tests.fails('an anonymous visitor cannot open a code', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000001')$q$);

-- ---------- the code stops working when it should ----------
select tests.as_owner();
update public.session_checkin_codes set closed_at = now()
 where session_id = '39000000-0000-0000-0000-000000000001' and closed_at is null;
select tests.as_user('c9000000-0000-0000-0000-000000000002');
select tests.fails('a closed code is refused', $q$
  select * from public.checkin_with_code(tests.last_code('39000000-0000-0000-0000-000000000001'))$q$);

select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('the instructor opens a fresh code', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000002')$q$);
select tests.as_owner();
update public.session_checkin_codes set created_at = now() - interval '1 hour', expires_at = now() - interval '1 minute'
 where session_id = '39000000-0000-0000-0000-000000000002' and closed_at is null;
select tests.as_user('c9000000-0000-0000-0000-000000000002');
select tests.fails('an expired code is refused', $q$
  select * from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000002'))$q$);

select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('a code on an old session can still be opened', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000003')$q$);
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.fails('a code on a session outside the check-in window is refused', $q$
  select * from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000003'))$q$);

-- ---------- a manual mark is never overwritten ----------
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.works('the instructor marks a student absent by hand', $q$
  select public.record_attendance('39000000-0000-0000-0000-000000000002',
    '[{"student_id":"c9000000-0000-0000-0000-000000000001","status":"absent","note":"no show"}]'::jsonb, true)$q$);
select tests.works('a fresh code for that session', $q$
  select * from public.open_checkin_code('39000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.value_is('a student marked absent by hand keeps the manual mark', $q$
  select status::text from public.checkin_with_code(tests.live_code('39000000-0000-0000-0000-000000000002'))$q$, 'absent');
select tests.count_is('and still has exactly one record', $q$
  select 1 from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000002'
    and student_id = 'c9000000-0000-0000-0000-000000000001'$q$, 1);
select tests.ok('the manual mark keeps its note and its author', exists (
  select 1 from public.attendance_records where session_id = '39000000-0000-0000-0000-000000000002'
    and student_id = 'c9000000-0000-0000-0000-000000000001'
    and note = 'no show' and checked_in_at is null
    and marked_by = 'b9000000-0000-0000-0000-000000000001'));

-- ---------- the roster shows the check-in ----------
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.ok('the roster shows when a student checked in', exists (
  select 1 from public.attendance_roster('39000000-0000-0000-0000-000000000001')
   where student_id = 'c9000000-0000-0000-0000-000000000001' and checked_in_at is not null and status = 'present'));
select tests.ok('the roster leaves checked_in_at empty for a manual mark', exists (
  select 1 from public.attendance_roster('39000000-0000-0000-0000-000000000002')
   where student_id = 'c9000000-0000-0000-0000-000000000001' and checked_in_at is null and status = 'absent'));
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot read the roster', $q$
  select * from public.attendance_roster('39000000-0000-0000-0000-000000000001')$q$);

-- ---------- schema level ----------
select tests.as_owner();
select tests.ok('RLS is enabled on the new table', (select relrowsecurity from pg_class where oid = 'public.session_checkin_codes'::regclass));
select tests.ok('the owner sees every code row', (select count(*) from public.session_checkin_codes) > 0);
select tests.as_user('c9000000-0000-0000-0000-000000000001');
select tests.count_is('a student sees no code rows through RLS', $q$ select 1 from public.session_checkin_codes$q$, 0);
select tests.as_user('b9000000-0000-0000-0000-000000000001');
select tests.ok('the instructor sees the codes of their own track', (select count(*) from public.session_checkin_codes) > 0);
select tests.fails('a student cannot insert a code row', $q$
  insert into public.session_checkin_codes (session_id, track_id, code, expires_at)
  values ('39000000-0000-0000-0000-000000000001','e9000000-0000-0000-0000-000000000001','ABCDEF', now() + interval '1 hour')$q$);
select tests.as_anon();
select tests.fails('anonymous cannot read code rows', $q$ select 1 from public.session_checkin_codes$q$);
select tests.as_owner();
select tests.ok('anon cannot call the new functions', not exists (
  select 1 from unnest(array['open_checkin_code(uuid,integer)','close_checkin_code(uuid)',
    'current_checkin_code(uuid)','checkin_with_code(text)','checkin_code_new()']) f
  where has_function_privilege('anon', 'public.' || f, 'execute')));

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed: %', f, (select string_agg(name || ' [' || coalesce(detail,'') || ']', E'\n') from tests.results where not ok); end if;
end $$;
rollback;
