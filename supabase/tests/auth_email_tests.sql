-- Account emails on the Email delivery page (admin_auth_emails + the auth counts in the summary).
-- Same conventions as phase5_tests.sql; everything is rolled back.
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

-- ---------- fixtures: one admin, one confirmed student, one unconfirmed student, one deleted user ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{}'),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"full_name":"Student One"}'),
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{"full_name":"Student Two"}'),
 ('c0000000-0000-0000-0000-000000000003','gone@t.test','{}');
select public.bootstrap_first_admin('admin@t.test');
update auth.users set confirmation_sent_at = now() - interval '2 hours', email_confirmed_at = now() - interval '2 hours' + interval '1 minute'
 where id = 'c0000000-0000-0000-0000-000000000001';
update auth.users set confirmation_sent_at = now() - interval '1 hour'
 where id = 'c0000000-0000-0000-0000-000000000002';
update auth.users set recovery_sent_at = now() - interval '30 minutes'
 where id = 'c0000000-0000-0000-0000-000000000001';
update auth.users set confirmation_sent_at = now(), deleted_at = now()
 where id = 'c0000000-0000-0000-0000-000000000003';

-- kept outside auth.users: an admin session may not read the auth schema directly
create table tests.kv (k text primary key, v timestamptz);
grant all on tests.kv to public;
insert into tests.kv values ('stu2_confirmation', (select confirmation_sent_at from auth.users where id = 'c0000000-0000-0000-0000-000000000002'));

-- ---------- the function exists and is closed to clients ----------
select tests.ok('admin_auth_emails exists', exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_auth_emails'));
select tests.ok('admin_auth_emails is security definer', (select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_auth_emails'));
select tests.as_anon();
select tests.fails('anon cannot read account emails', 'select * from public.admin_auth_emails()');
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot read account emails', 'select * from public.admin_auth_emails()');

-- ---------- the rows ----------
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.count_is('confirmation and reset rows are listed, the deleted user is not',
  $q$select * from public.admin_auth_emails()$q$, 3);
select tests.ok('the newest account email is first', (select kind from public.admin_auth_emails() limit 1) = 'password_reset');
select tests.ok('a confirmed address is marked confirmed',
  (select status = 'confirmed' from public.admin_auth_emails() where email = 'stu1@t.test' and kind = 'email_confirmation'));
select tests.ok('an unconfirmed address is still waiting',
  (select status = 'waiting' from public.admin_auth_emails() where email = 'stu2@t.test' and kind = 'email_confirmation'));
select tests.ok('the recipient name comes from the profile',
  (select recipient_name = 'Student One' from public.admin_auth_emails() where email = 'stu1@t.test' and kind = 'email_confirmation'));
select tests.ok('the send time is the auth server time',
  (select sent_at = (select v from tests.kv where k = 'stu2_confirmation')
     from public.admin_auth_emails() where kind = 'email_confirmation' and email = 'stu2@t.test'));
select tests.count_is('the type filter narrows the list', $q$select * from public.admin_auth_emails('email_confirmation')$q$, 2);
select tests.count_is('the page limit is honoured', $q$select * from public.admin_auth_emails(null, 1, 0)$q$, 1);
select tests.ok('the total count ignores the page limit', (select total_count = 3 from public.admin_auth_emails(null, 1, 0)));
select tests.fails('an unknown type is refused', $q$select * from public.admin_auth_emails('marketing')$q$);

-- ---------- the summary carries the account email counts ----------
select tests.ok('summary keeps the outbox counts',
  (select (public.admin_email_summary() ? 'pending') and (public.admin_email_summary() ? 'sent') and (public.admin_email_summary() ? 'failed')));
select tests.ok('summary counts the confirmation emails the auth server sent',
  (select (public.admin_email_summary() ->> 'authConfirmationSent')::int = 2));
select tests.ok('summary counts the addresses still waiting to confirm',
  (select (public.admin_email_summary() ->> 'authWaiting')::int = 1));
select tests.ok('summary counts the password reset emails',
  (select (public.admin_email_summary() ->> 'authResetSent')::int = 1));

-- ---------- report ----------
select tests.as_owner();
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
