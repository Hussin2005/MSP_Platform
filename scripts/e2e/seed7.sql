-- Phase 7 fixtures on top of seed.sql: enrollments, a second instructor for another track. Removed by cleanup.sql.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
values ('00000000-0000-0000-0000-000000000000','e2e00000-0000-0000-0000-000000000006','authenticated','authenticated','e2e-instructor2@msp-e2e.test', extensions.crypt('E2e-Test-pass-1', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{"full_name":"E2E Instructor Two"}', now(), now(), '', '', '', '', '', '', '', '');
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
values (gen_random_uuid(), 'e2e00000-0000-0000-0000-000000000006', 'e2e00000-0000-0000-0000-000000000006', 'email', '{"sub":"e2e00000-0000-0000-0000-000000000006","email":"e2e-instructor2@msp-e2e.test","email_verified":true}', now(), now(), now());
delete from public.user_roles where user_id = 'e2e00000-0000-0000-0000-000000000006'; insert into public.user_roles(user_id, role) values ('e2e00000-0000-0000-0000-000000000006','instructor');
update public.profiles set profile_completed_at = now(), phone='+20 100 000 0006', university='E2E University' where id = 'e2e00000-0000-0000-0000-000000000006';
update public.tracks set status='published' where id='e2e10000-0000-0000-0000-000000000002';
insert into public.track_instructors(track_id, instructor_id) values ('e2e10000-0000-0000-0000-000000000002','e2e00000-0000-0000-0000-000000000006');
insert into public.track_enrollments(track_id, student_id, status) values
 ('e2e10000-0000-0000-0000-000000000001','e2e00000-0000-0000-0000-000000000003','active'),
 ('e2e10000-0000-0000-0000-000000000001','e2e00000-0000-0000-0000-000000000005','active');
