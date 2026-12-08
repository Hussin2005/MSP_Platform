-- Sign up in one flow: the sign-up page collects the phone and the application answers once,
-- and the answers become one application per chosen track when the profile is completed.
-- Run after all migrations on a scratch database (see run_tests.sh).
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
create function tests.count_is(_name text, _sql text, _expected bigint) returns void language plpgsql as $$
declare c bigint;
begin
  execute 'select count(*) from (' || _sql || ') q' into c;
  insert into tests.results(name, ok, detail) values (_name, c = _expected, 'got ' || c || ', expected ' || _expected);
end $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('b0000000-0000-0000-0000-00000000000b','inst@t.test','{"full_name":"Inst One"}');
insert into public.user_roles(user_id, role) values ('b0000000-0000-0000-0000-00000000000b','instructor');
delete from public.user_roles where user_id = 'b0000000-0000-0000-0000-00000000000b' and role = 'student';
insert into public.tracks(id,title,status,category,description) values
 ('e0000000-0000-0000-0000-00000000000a','Track Signup','published','OC','A track to sign up for'),
 ('e0000000-0000-0000-0000-00000000000c','Track Signup Two','published','AC',null),
 ('e0000000-0000-0000-0000-00000000000b','Track Hidden','draft','OC',null);
insert into public.track_instructors(track_id,instructor_id) values
 ('e0000000-0000-0000-0000-00000000000a','b0000000-0000-0000-0000-00000000000b');

-- ---------- the public track list ----------
select tests.as_anon();
select tests.ok('anon can call signup_tracks', (select count(*) from public.signup_tracks()) >= 1);
select tests.count_is('signup_tracks lists published tracks only', $q$select 1 from public.signup_tracks() where id = 'e0000000-0000-0000-0000-00000000000b'$q$, 0);
select tests.ok('signup_tracks exposes only id, title, category, description',
  (select proargnames = array['id','title','category','description'] from pg_proc
    where proname='signup_tracks' and pronamespace='public'::regnamespace));
select tests.fails('anon still cannot read the tracks table', 'select * from public.tracks');
select tests.fails('anon cannot call apply_signup_applications',
  $q$select public.apply_signup_applications('d0000000-0000-0000-0000-000000000001')$q$);
select tests.as_owner();

-- ---------- sign up answering the questions once for two tracks ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0000000-0000-0000-0000-000000000001','signup1@t.test', $json${
   "full_name":"Signup One","username":"signup_one","phone":"+20 100 111 2233",
   "track_ids":"e0000000-0000-0000-0000-00000000000a,e0000000-0000-0000-0000-00000000000c",
   "statement":"I want to join these tracks","experience":"Two years of projects",
   "has_prior_activity":"true","prior_activity_details":"Student union","comments":"Thanks"}$json$);

select tests.ok('signup creates the profile', exists (select 1 from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'));
select tests.ok('signup keeps the username', (select username from public.profiles where id = 'd0000000-0000-0000-0000-000000000001') = 'signup_one');
select tests.ok('signup always creates a student, never the role in the metadata', (select array_agg(role::text) from public.user_roles where user_id = 'd0000000-0000-0000-0000-000000000001') = array['student']);
select tests.count_is('nothing is written before the email is confirmed', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.ok('the phone is not stored before confirmation', (select phone is null from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'));

update auth.users set email_confirmed_at = now() where id = 'd0000000-0000-0000-0000-000000000001';

select tests.ok('confirming stores the phone from the sign-up page',
  (select phone = '+20 100 111 2233' from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'));
select tests.ok('the profile still needs completing after signing up',
  (select profile_completed_at is null and university is null from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'));
select tests.count_is('no application until the profile is completed', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'$q$, 0);

-- the student signs in and finishes their profile
select tests.as_user('d0000000-0000-0000-0000-000000000001');
select public.complete_profile('Signup One', '+20 100 111 2233', 'Cairo University', 'IS', null, 'Year 3');
select tests.as_owner();

select tests.ok('completing the profile keeps it complete',
  (select profile_completed_at is not null and university = 'Cairo University' and academic_year = 'Year 3'
     from public.profiles where id = 'd0000000-0000-0000-0000-000000000001'));
select tests.count_is('the answers become one application per chosen track', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'$q$, 2);
select tests.ok('both applications carry the same answers',
  (select count(*) = 2 and bool_and(status = 'pending' and statement = 'I want to join these tracks'
          and experience = 'Two years of projects' and has_prior_activity and prior_activity_details = 'Student union'
          and comments = 'Thanks')
     from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'));
select tests.ok('the applications are pending, so nothing is unlocked yet',
  (select bool_and(status = 'pending') from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'));

-- completing the profile again does not duplicate them
select tests.as_user('d0000000-0000-0000-0000-000000000001');
select public.complete_profile('Signup One', '+20 100 111 2233', 'Cairo University', 'IS', null, 'Year 3');
select tests.as_owner();
select tests.count_is('completing the profile again does not duplicate them', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000001'$q$, 2);

-- the track's instructor sees its own application exactly like one sent from the catalogue
select tests.as_user('b0000000-0000-0000-0000-00000000000b');
select tests.count_is('the instructor sees only the application to their own track', $q$select 1 from public.list_applications()$q$, 1);
select tests.as_owner();

-- ---------- signing up with the whole profile: the application goes at confirmation ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0000000-0000-0000-0000-000000000008','signup8@t.test', $json${
   "full_name":"Signup Eight","username":"signup_eight","phone":"+20 100 111 2299",
   "university":"Ain Shams University","academic_year":"Year 2","department":"Media",
   "track_ids":"e0000000-0000-0000-0000-00000000000a,e0000000-0000-0000-0000-00000000000c",
   "statement":"Profile done at sign-up","experience":"One year","has_prior_activity":"false","comments":""}$json$);

select tests.ok('nothing reaches the profile before confirmation',
  (select university is null and profile_completed_at is null from public.profiles where id = 'd0000000-0000-0000-0000-000000000008'));
select tests.count_is('nothing is applied before confirmation', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000008'$q$, 0);

update auth.users set email_confirmed_at = now() where id = 'd0000000-0000-0000-0000-000000000008';

select tests.ok('confirming stores the whole profile from the sign-up page',
  (select phone = '+20 100 111 2299' and university = 'Ain Shams University' and academic_year = 'Year 2'
          and department = 'Media' and profile_completed_at is not null
     from public.profiles where id = 'd0000000-0000-0000-0000-000000000008'));
select tests.count_is('the applications exist as soon as the email is confirmed', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000008'$q$, 2);
select tests.ok('the applications carry the sign-up answers',
  (select bool_and(status = 'pending' and statement = 'Profile done at sign-up' and experience = 'One year' and not has_prior_activity)
     from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000008'));
select tests.as_user('b0000000-0000-0000-0000-00000000000b');
select tests.count_is('the instructor sees the sign-up application in their queue', $q$select 1 from public.list_applications()$q$, 2);
select tests.as_owner();

-- an invalid academic year keeps the profile incomplete, so nothing is applied
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0000000-0000-0000-0000-000000000009','signup9@t.test', $json${
   "full_name":"Signup Nine","username":"signup_nine","phone":"+20 100 111 2300",
   "university":"Ain Shams University","academic_year":"Year 9",
   "track_ids":"e0000000-0000-0000-0000-00000000000a",
   "statement":"Hello there","experience":"Some","has_prior_activity":"false"}$json$);
update auth.users set email_confirmed_at = now() where id = 'd0000000-0000-0000-0000-000000000009';
select tests.ok('an invalid academic year leaves the profile incomplete',
  (select profile_completed_at is null and academic_year is null from public.profiles where id = 'd0000000-0000-0000-0000-000000000009'));
select tests.count_is('an invalid academic year writes no application', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000009'$q$, 0);

-- ---------- what is refused ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0000000-0000-0000-0000-000000000003','signup3@t.test', $json${
   "full_name":"Signup Three","username":"signup_three","phone":"+20 100 111 2255",
   "track_ids":"e0000000-0000-0000-0000-00000000000b",
   "statement":"Draft","experience":"Some","has_prior_activity":"false"}$json$),
 ('d0000000-0000-0000-0000-000000000004','signup4@t.test', $json${
   "full_name":"Signup Four","username":"signup_four","phone":"+20 100 111 2266",
   "track_ids":"e0000000-0000-0000-0000-00000000000a",
   "statement":"   ","experience":"Some","has_prior_activity":"false"}$json$),
 ('d0000000-0000-0000-0000-000000000005','signup5@t.test', $json${
   "full_name":"Signup Five","username":"signup_five","phone":"not-a-phone",
   "track_ids":"e0000000-0000-0000-0000-00000000000a",
   "statement":"Hello","experience":"Some","has_prior_activity":"false"}$json$),
 ('d0000000-0000-0000-0000-000000000007','signup7@t.test', $json${
   "full_name":"Signup Seven","username":"signup_seven","phone":"+20 100 111 2288",
   "track_ids":"e0000000-0000-0000-0000-00000000000b,e0000000-0000-0000-0000-00000000000c",
   "statement":"One draft one published","experience":"Some","has_prior_activity":"false"}$json$);
update auth.users set email_confirmed_at = now()
 where id in ('d0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000004','d0000000-0000-0000-0000-000000000005','d0000000-0000-0000-0000-000000000007');

select tests.ok('a bad phone in the metadata is ignored', (select phone is null from public.profiles where id = 'd0000000-0000-0000-0000-000000000005'));

select tests.as_user('d0000000-0000-0000-0000-000000000003');
select public.complete_profile('Signup Three', '+20 100 111 2255', 'Helwan', null, null, 'Year 2');
select tests.as_owner();
select tests.count_is('a draft track in the list creates nothing', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000003'$q$, 0);

select tests.as_user('d0000000-0000-0000-0000-000000000004');
select public.complete_profile('Signup Four', '+20 100 111 2266', 'Helwan', null, null, 'Year 2');
select tests.as_owner();
select tests.count_is('an empty statement creates nothing', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000004'$q$, 0);

select tests.as_user('d0000000-0000-0000-0000-000000000007');
select public.complete_profile('Signup Seven', '+20 100 111 2288', 'Helwan', null, null, 'Year 4');
select tests.as_owner();
select tests.count_is('a draft track in a mixed list is skipped, the published one is kept', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000007'$q$, 1);
select tests.ok('the kept one is the published track',
  (select bool_and(track_id = 'e0000000-0000-0000-0000-00000000000c') from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000007'));

-- ---------- an application already on record wins ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('d0000000-0000-0000-0000-000000000006','signup6@t.test', $json${
   "full_name":"Signup Six","username":"signup_six","phone":"+20 100 111 2277",
   "track_ids":"e0000000-0000-0000-0000-00000000000a,e0000000-0000-0000-0000-00000000000c",
   "statement":"From the signup page","experience":"Some","has_prior_activity":"false"}$json$);
update public.profiles set profile_completed_at = now() where id = 'd0000000-0000-0000-0000-000000000006';
insert into public.track_applications(track_id, student_id, statement, experience, has_prior_activity, prior_activity_details)
values ('e0000000-0000-0000-0000-00000000000a','d0000000-0000-0000-0000-000000000006','From the Google Form import','Old answers',false,'N/A');
update auth.users set email_confirmed_at = now() where id = 'd0000000-0000-0000-0000-000000000006';
select tests.count_is('the track with an application on record is not duplicated, the other one is created', $q$select 1 from public.track_applications where student_id = 'd0000000-0000-0000-0000-000000000006'$q$, 2);
select tests.ok('the existing answers are not overwritten',
  (select statement = 'From the Google Form import' from public.track_applications
    where student_id = 'd0000000-0000-0000-0000-000000000006' and track_id = 'e0000000-0000-0000-0000-00000000000a'));

-- ---------- an unconfirmed account cannot act ----------
select tests.as_user('d0000000-0000-0000-0000-000000000003');
select tests.count_is('an unconfirmed signup sees no applications of its own', $q$select 1 from public.track_applications$q$, 0);
select tests.as_owner();

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
