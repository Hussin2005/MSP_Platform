-- Temporary E2E fixtures for the HOSTED project. Removed by cleanup.sql. Never run against real users' data.
-- Test password for every account below: E2e-Test-pass-1
create temp table _p as select extensions.crypt('E2e-Test-pass-1', extensions.gen_salt('bf')) as h;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
select '00000000-0000-0000-0000-000000000000', v.id, 'authenticated', 'authenticated', v.email, (select h from _p), now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', v.name),
  now(), now(), '', '', '', '', '', '', '', ''
from (values
 ('e2e00000-0000-0000-0000-000000000001'::uuid, 'e2e-admin@msp-e2e.test', 'E2E Admin'),
 ('e2e00000-0000-0000-0000-000000000002'::uuid, 'e2e-instructor@msp-e2e.test', 'E2E Instructor'),
 ('e2e00000-0000-0000-0000-000000000003'::uuid, 'e2e-student@msp-e2e.test', 'E2E Student'),
 ('e2e00000-0000-0000-0000-000000000004'::uuid, 'e2e-newstudent@msp-e2e.test', 'E2E New Student'),
 ('e2e00000-0000-0000-0000-000000000005'::uuid, 'e2e-other@msp-e2e.test', 'E2E Other Student')
) v(id, email, name);
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email', jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u where u.email like 'e2e-%@msp-e2e.test';
-- roles (the signup trigger made them students)
delete from public.user_roles where user_id = 'e2e00000-0000-0000-0000-000000000001'; insert into public.user_roles(user_id, role) values ('e2e00000-0000-0000-0000-000000000001','admin');
delete from public.user_roles where user_id = 'e2e00000-0000-0000-0000-000000000002'; insert into public.user_roles(user_id, role) values ('e2e00000-0000-0000-0000-000000000002','instructor');
update public.profiles set profile_completed_at = now(), phone='+20 100 000 0001', university='E2E University' where id in ('e2e00000-0000-0000-0000-000000000003','e2e00000-0000-0000-0000-000000000005','e2e00000-0000-0000-0000-000000000001','e2e00000-0000-0000-0000-000000000002');
insert into public.tracks(id, title, description, status) values
 ('e2e10000-0000-0000-0000-000000000001', 'E2E Web Track', 'Temporary test track', 'published'),
 ('e2e10000-0000-0000-0000-000000000002', 'E2E Draft Track', 'Hidden draft', 'draft');
insert into public.track_instructors(track_id, instructor_id) values ('e2e10000-0000-0000-0000-000000000001', 'e2e00000-0000-0000-0000-000000000002');
insert into public.track_sessions(id, track_id, title, session_number, starts_at) values ('e2e30000-0000-0000-0000-000000000001', 'e2e10000-0000-0000-0000-000000000001', 'E2E Session 1', 1, now());
