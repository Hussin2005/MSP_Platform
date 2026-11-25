-- Phase 4 authentication + RBAC tests. Run after all migrations on a scratch database (see run_tests.sh).
-- Transaction rolled back at the end; raises if any assertion fails.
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

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{"role":"admin","full_name":"Admin"}', now()),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"role":"admin","full_name":"Stu One"}', now()),
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{}', now()),
 ('c0000000-0000-0000-0000-000000000003','stu3@t.test','{}', now());
select public.bootstrap_first_admin('admin@t.test');
insert into public.tracks(id,title) values ('d0000000-0000-0000-0000-000000000001','Web');
insert into public.courses(id,track_id,title,status) values
 ('e0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','Course A','published'),
 ('e0000000-0000-0000-0000-000000000003','d0000000-0000-0000-0000-000000000001','Course Draft','draft');
insert into public.course_modules(id,course_id,title,is_published) values
 ('f0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','M1',true);
insert into public.notifications(user_id,type,title) values ('c0000000-0000-0000-0000-000000000002','t','for stu2');

select tests.ok('signup metadata role is ignored (only student roles + the bootstrapped admin)',
  (select count(*) from public.user_roles where role='student') = 4 and (select count(*) from public.user_roles where role='admin') = 1);

-- ---------- anonymous ----------
select tests.as_anon();
select tests.fails('anon cannot call my_context', $q$select public.my_context()$q$);
select tests.fails('anon cannot list users', $q$select * from public.admin_list_users()$q$);
select tests.fails('anon cannot read profiles', $q$select * from public.profiles$q$);
select tests.fails('anon cannot invite instructors', $q$select public.invite_instructor('x@y.test')$q$);
select tests.fails('anon cannot complete a profile', $q$select public.complete_profile('A B','+201000000000','Uni')$q$);
select tests.fails('anon cannot read the invites table', $q$select * from public.instructor_invites$q$);
select tests.as_owner();

-- ---------- student: profile + session context ----------
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.ok('my_context reports student, incomplete profile', (select (public.my_context()->>'role') = 'student' and (public.my_context()->>'profile_completed') = 'false'));
select tests.fails('complete_profile rejects short name', $q$select public.complete_profile('A','+201000000000','Uni')$q$);
select tests.fails('complete_profile rejects bad phone', $q$select public.complete_profile('Stu Two','abc','Uni')$q$);
select tests.fails('complete_profile requires university', $q$select public.complete_profile('Stu Two','+201000000000','')$q$);
select tests.works('complete_profile succeeds', $q$select public.complete_profile('Stu Two','+20 100 000 0000','Cairo University','CS')$q$);
select tests.ok('my_context now reports completed', (select (public.my_context()->>'profile_completed') = 'true'));
select tests.works('student edits own phone', $q$update public.profiles set phone = '+20 111 111 1111' where id = auth.uid()$q$);
select tests.fails('student cannot set profile_completed_at directly', $q$update public.profiles set profile_completed_at = null where id = auth.uid()$q$);
select tests.fails('student cannot change is_active', $q$update public.profiles set is_active = false where id = auth.uid()$q$);
select tests.affects('student cannot update another profile', $q$update public.profiles set phone = '+20 999 999 9999' where id = 'c0000000-0000-0000-0000-000000000003'$q$, 0);
select tests.fails('student cannot write user_roles directly', $q$insert into public.user_roles(user_id, role) values (auth.uid(), 'admin')$q$);
select tests.fails('student cannot update user_roles', $q$update public.user_roles set role = 'admin' where user_id = auth.uid()$q$);
select tests.fails('student cannot grant_role to self', $q$select public.grant_role(auth.uid(), 'admin')$q$);
select tests.fails('student cannot set_user_role', $q$select public.set_user_role(auth.uid(), 'admin')$q$);
select tests.fails('student cannot invite instructors', $q$select public.invite_instructor('x@y.test')$q$);
select tests.fails('student cannot list users', $q$select * from public.admin_list_users()$q$);
select tests.fails('student cannot activate/deactivate', $q$select public.set_user_active('c0000000-0000-0000-0000-000000000003', false)$q$);
select tests.fails('student cannot run bootstrap_first_admin', $q$select public.bootstrap_first_admin('stu2@t.test')$q$);
select tests.fails('student cannot call claim/apply internals', $q$select public.apply_instructor_invite(auth.uid(), gen_random_uuid())$q$);
select tests.count_is('student cannot read invites', 'select * from public.instructor_invites', 0);
select tests.count_is('student cannot read audit log', 'select * from public.audit_logs', 0);

-- cross-user isolation
select tests.count_is('student sees only own profile', 'select * from public.profiles', 1);
select tests.count_is('student sees only own role row', 'select * from public.user_roles', 1);
select tests.count_is('student sees own notification', 'select * from public.notifications', 1);
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('another student cannot see stu2 notification', 'select * from public.notifications', 0);
select tests.count_is('another student cannot see stu2 profile', $q$select * from public.profiles where id = 'c0000000-0000-0000-0000-000000000002'$q$, 0);

-- enrollment: request never grants access
select tests.fails('cannot request enrollment on behalf of someone else', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000002')$q$);
select tests.fails('cannot request an unpublished course', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000003', auth.uid())$q$);
select tests.fails('incomplete profile cannot request enrollment', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.works('stu3 completes profile', $q$select public.complete_profile('Stu Three','+20 122 222 2222','Ain Shams')$q$);
select tests.fails('cannot insert an already approved request', $q$insert into public.enrollment_requests(course_id, student_id, status) values ('e0000000-0000-0000-0000-000000000001', auth.uid(), 'approved')$q$);
select tests.works('student requests enrollment in a published course', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.fails('duplicate pending request rejected', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.as_owner();
update public.profiles set is_active = false where id = 'c0000000-0000-0000-0000-000000000002';
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.fails('deactivated student cannot request enrollment', $q$insert into public.enrollment_requests(course_id, student_id) values ('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.as_owner();
update public.profiles set is_active = true where id = 'c0000000-0000-0000-0000-000000000002';
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('pending request gives NO access to course modules', 'select * from public.course_modules', 0);
select tests.fails('student cannot enroll self', $q$select public.enroll_student('e0000000-0000-0000-0000-000000000001', auth.uid())$q$);
select tests.fails('student cannot approve own request', $q$select public.decide_enrollment_request((select id from public.enrollment_requests limit 1), true)$q$);
select tests.count_is('student sees catalog: active tracks', 'select * from public.tracks', 1);
select tests.count_is('student sees only published courses', 'select * from public.courses', 1);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin approves the request', $q$select public.decide_enrollment_request((select id from public.enrollment_requests limit 1), true)$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('after approval the student sees the module', 'select * from public.course_modules', 1);
select tests.as_owner();

-- ---------- admin ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.ok('my_context reports admin', (public.my_context()->>'role') = 'admin');
select tests.count_is('admin lists all users', 'select * from public.admin_list_users()', 4);
select tests.count_is('admin user search by email', $q$select * from public.admin_list_users('stu2')$q$, 1);
select tests.ok('admin list exposes total for pagination', (select max(total) from public.admin_list_users(null, 2, 0)) = 4 and (select count(*) from public.admin_list_users(null, 2, 0)) = 2);
select tests.fails('admin cannot change own role', $q$select public.set_user_role(auth.uid(), 'student')$q$);
select tests.fails('admin cannot deactivate self', $q$select public.set_user_active(auth.uid(), false)$q$);
select tests.fails('invalid invite email rejected', $q$select public.invite_instructor('not-an-email')$q$);
select tests.works('admin sets a user to instructor', $q$select public.set_user_role('c0000000-0000-0000-0000-000000000001','instructor')$q$);
select tests.ok('role replaced, not duplicated', (select array_agg(role::text) from public.user_roles where user_id='c0000000-0000-0000-0000-000000000001') = array['instructor']);
select tests.works('admin sets it back to student', $q$select public.set_user_role('c0000000-0000-0000-0000-000000000001','student')$q$);
select tests.works('admin deactivates a user', $q$select public.set_user_active('c0000000-0000-0000-0000-000000000003', false)$q$);
select tests.as_owner();
select tests.ok('deactivation bans sign-in at the auth layer', (select banned_until > now() + interval '50 years' from auth.users where id='c0000000-0000-0000-0000-000000000003'));
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.ok('deactivated user context says inactive', (public.my_context()->>'is_active') = 'false');
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin reactivates', $q$select public.set_user_active('c0000000-0000-0000-0000-000000000003', true)$q$);
select tests.as_owner();
select tests.ok('reactivation clears the ban', (select banned_until is null from auth.users where id='c0000000-0000-0000-0000-000000000003'));

-- last-admin protection: promote a second admin, demote one, then the last cannot be removed
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin promotes stu1 to admin', $q$select public.set_user_role('c0000000-0000-0000-0000-000000000001','admin')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.works('new admin demotes the first', $q$select public.set_user_role('a0000000-0000-0000-0000-000000000001','student')$q$);
select tests.fails('cannot remove the last admin (self blocked)', $q$select public.set_user_role('c0000000-0000-0000-0000-000000000001','student')$q$);
select tests.as_owner();
select tests.ok('exactly one admin remains', (select count(*) from public.user_roles where role='admin') = 1);
-- restore
delete from public.user_roles where user_id='a0000000-0000-0000-0000-000000000001';
insert into public.user_roles(user_id, role) values ('a0000000-0000-0000-0000-000000000001','admin');
delete from public.user_roles where user_id='c0000000-0000-0000-0000-000000000001' and role='admin';
insert into public.user_roles(user_id, role) values ('c0000000-0000-0000-0000-000000000001','student') on conflict do nothing;

-- ---------- instructor invitations ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin invites an instructor (not signed up yet)', $q$select public.invite_instructor('  New.Teacher@T.test ')$q$);
select tests.fails('second pending invite for same email rejected', $q$select public.invite_instructor('new.teacher@t.test')$q$);
select tests.ok('invite email is normalised', exists (select 1 from public.instructor_invites where email = 'new.teacher@t.test' and status='pending'));
select tests.works('admin invites then revokes another', $q$select public.invite_instructor('revoked@t.test')$q$);
select tests.works('revoke works', $q$select public.revoke_instructor_invite((select id from public.instructor_invites where email='revoked@t.test'))$q$);
select tests.works('admin invites an expiring one', $q$select public.invite_instructor('late@t.test')$q$);
select tests.fails('inviting an admin account is refused', $q$select public.invite_instructor('admin@t.test')$q$);
select tests.as_owner();
update public.instructor_invites set expires_at = now() - interval '1 day' where email = 'late@t.test';

-- unconfirmed signup does NOT take the invite
insert into auth.users (id, email) values ('d1000000-0000-0000-0000-000000000001', 'New.Teacher@t.test');
select tests.ok('unconfirmed signup stays student', (select array_agg(role::text) from public.user_roles where user_id='d1000000-0000-0000-0000-000000000001') = array['student']);
select tests.ok('invite still pending', (select status from public.instructor_invites where email='new.teacher@t.test') = 'pending');
update auth.users set email_confirmed_at = now() where id='d1000000-0000-0000-0000-000000000001';
select tests.ok('confirming the email claims the invite -> instructor only', (select array_agg(role::text) from public.user_roles where user_id='d1000000-0000-0000-0000-000000000001') = array['instructor']);
select tests.ok('invite marked accepted with the account', (select status = 'accepted' and accepted_by = 'd1000000-0000-0000-0000-000000000001' from public.instructor_invites where email='new.teacher@t.test'));

insert into auth.users (id, email, email_confirmed_at) values ('d1000000-0000-0000-0000-000000000002', 'revoked@t.test', now()), ('d1000000-0000-0000-0000-000000000003', 'late@t.test', now());
select tests.ok('revoked invite gives nothing', (select array_agg(role::text) from public.user_roles where user_id='d1000000-0000-0000-0000-000000000002') = array['student']);
select tests.ok('expired invite gives nothing', (select array_agg(role::text) from public.user_roles where user_id='d1000000-0000-0000-0000-000000000003') = array['student']);

-- invite for an already registered, confirmed user promotes immediately
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('invite for existing confirmed account', $q$select public.invite_instructor('stu2@t.test')$q$);
select tests.as_owner();
select tests.ok('existing account became instructor', (select array_agg(role::text) from public.user_roles where user_id='c0000000-0000-0000-0000-000000000002') = array['instructor']);

-- an invite does not leak to other emails; changing a user's email to an invited one needs confirmation
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('another pending invite', $q$select public.invite_instructor('target@t.test')$q$);
select tests.as_owner();
update auth.users set email = 'target@t.test', email_confirmed_at = null where id = 'c0000000-0000-0000-0000-000000000003';
select tests.ok('unconfirmed email change does not claim', (select array_agg(role::text) from public.user_roles where user_id='c0000000-0000-0000-0000-000000000003') = array['student']);

-- instructor cannot manage roles or invites
select tests.as_user('d1000000-0000-0000-0000-000000000001');
select tests.ok('my_context reports instructor', (public.my_context()->>'role') = 'instructor');
select tests.fails('instructor cannot invite', $q$select public.invite_instructor('z@t.test')$q$);
select tests.fails('instructor cannot set roles', $q$select public.set_user_role('c0000000-0000-0000-0000-000000000003','admin')$q$);
select tests.fails('instructor cannot list all users', $q$select * from public.admin_list_users()$q$);
select tests.fails('instructor cannot grant_role', $q$select public.grant_role(auth.uid(),'admin')$q$);
select tests.count_is('instructor cannot read invites', 'select * from public.instructor_invites', 0);
select tests.as_owner();

-- audit trail
select tests.ok('role + invite changes are audited', (select count(distinct table_name) from public.audit_logs where table_name in ('user_roles','instructor_invites')) = 2);

select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
