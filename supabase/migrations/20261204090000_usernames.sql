-- Unique usernames. The username is what the platform shows for a person from now on.
--
--  * profiles.username: lowercase letters, digits, "." and "_", 3 to 30 characters, unique.
--    Stored lowercase, so the unique index is also case-insensitive ("Ali" and "ali" collide).
--  * Required at sign up. Accounts that registered before this have no username yet; the app forces
--    them to their profile to choose one. Until they do, name displays fall back to the full name.
--  * Every database function that returned a person's name now returns the username (falling back to
--    the full name only while it is still empty). The real full name stays on the profile and in the
--    admin Users list, so admins can still tell who is who.

-- 1. Column + uniqueness -----------------------------------------------------------------
alter table public.profiles
  add column username text check (username is null or username ~ '^[a-z0-9._]{3,30}$');
create unique index profiles_username_key on public.profiles (username);
comment on column public.profiles.username is 'Unique, lowercase display handle shown across the platform. Set through set_username()/complete_profile() only.';

create function public.username_available(_username text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select lower(btrim(coalesce(_username, ''))) ~ '^[a-z0-9._]{3,30}$'
     and not exists (select 1 from public.profiles p where p.username = lower(btrim(_username)));
$$;
revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

create function public.set_username(_username text)
returns void language plpgsql security definer set search_path = ''
as $$
declare u text := lower(btrim(coalesce(_username, '')));
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if u !~ '^[a-z0-9._]{3,30}$' then
    raise exception 'username must be 3 to 30 characters: letters, numbers, dots and underscores' using errcode = 'check_violation';
  end if;
  begin
    update public.profiles set username = u where id = auth.uid();
  exception when unique_violation then
    raise exception 'that username is already taken' using errcode = 'unique_violation';
  end;
end;
$$;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- 2. Sign up: the username travels in the signup metadata ---------------------------------
-- The app checks availability first. If two people race for the same name, the loser still gets an
-- account (no username yet) and is sent to the profile page to pick another, instead of a failed signup.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare u text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
begin
  if u !~ '^[a-z0-9._]{3,30}$' then u := null; end if;
  begin
    insert into public.profiles (id, full_name, username)
    values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 200), u);
  exception when unique_violation then
    insert into public.profiles (id, full_name)
    values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 200));
  end;
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

-- 3. Profile completion takes the username too ---------------------------------------------
drop function public.complete_profile(text, text, text, text);
create function public.complete_profile(_full_name text, _phone text, _university text, _department text default null, _username text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare u text := lower(btrim(coalesce(_username, '')));
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if char_length(btrim(coalesce(_full_name, ''))) < 2 then raise exception 'full name is required' using errcode = 'check_violation'; end if;
  if _phone is null or _phone !~ '^[+0-9 ()-]{7,20}$' then raise exception 'a valid phone number is required' using errcode = 'check_violation'; end if;
  if char_length(btrim(coalesce(_university, ''))) < 2 then raise exception 'university is required' using errcode = 'check_violation'; end if;
  if u = '' then
    if not exists (select 1 from public.profiles where id = auth.uid() and username is not null) then
      raise exception 'a username is required' using errcode = 'check_violation';
    end if;
  elsif u !~ '^[a-z0-9._]{3,30}$' then
    raise exception 'username must be 3 to 30 characters: letters, numbers, dots and underscores' using errcode = 'check_violation';
  end if;
  begin
    update public.profiles
       set full_name = left(btrim(_full_name), 200),
           phone = btrim(_phone),
           university = left(btrim(_university), 200),
           department = nullif(left(btrim(coalesce(_department, '')), 200), ''),
           username = coalesce(nullif(u, ''), username),
           profile_completed_at = coalesce(profile_completed_at, now())
     where id = auth.uid();
  exception when unique_violation then
    raise exception 'that username is already taken' using errcode = 'unique_violation';
  end;
end;
$$;
revoke all on function public.complete_profile(text, text, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text) to authenticated;

-- 4. Session context carries the username (null = must choose one) -------------------------
create or replace function public.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object(
      'user_id', p.id,
      'full_name', p.full_name,
      'username', p.username,
      'is_active', p.is_active,
      'profile_completed', p.profile_completed_at is not null,
      'roles', coalesce((select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id), '[]'::jsonb),
      'role', (select ur.role from public.user_roles ur where ur.user_id = p.id
               order by case ur.role when 'admin' then 1 when 'instructor' then 2 else 3 end limit 1),
      'is_owner', exists (select 1 from public.platform_owner po where po.user_id = p.id))
    from public.profiles p where p.id = auth.uid()
  ) end;
$$;

-- 5. Show the username wherever a function returned a person's name -------------------------
-- Each affected function is re-created from its own current definition with the name expression
-- swapped, so nothing else about it changes. admin_list_users is excluded: it is re-created below
-- with both the real name and the username.
do $$
declare
  f record;
  def text;
  n int := 0;
begin
  for f in
    select p.oid, p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and p.prosrc ilike '%full_name%'
       and p.proname not in ('handle_new_user', 'complete_profile', 'my_context', 'admin_list_users')
  loop
    def := pg_get_functiondef(f.oid);
    def := regexp_replace(def, '\m([a-z_]+)\.full_name\M', 'coalesce(nullif(\1.username, ''''), \1.full_name)', 'g');
    def := replace(def, 'select full_name into', 'select coalesce(nullif(username, ''''), full_name) into');
    def := replace(def, 'nullif(full_name, '''')', 'coalesce(nullif(username, ''''), nullif(full_name, ''''))');
    def := replace(def, '(select full_name from public.profiles', '(select coalesce(nullif(username, ''''), full_name) from public.profiles');
    execute def;
    n := n + 1;
  end loop;
  raise notice 'rewrote % functions', n;
end $$;

-- 6. Admin Users list: real name AND username, searchable by either --------------------------
drop function public.admin_list_users(text, int, int, public.app_role, uuid);
create function public.admin_list_users(
  _search text default null,
  _limit int default 25,
  _offset int default 0,
  _role public.app_role default null,
  _track uuid default null
)
returns table (id uuid, email text, full_name text, role public.app_role, is_active boolean, is_owner boolean,
               email_confirmed boolean, profile_completed boolean, created_at timestamptz,
               last_sign_in_at timestamptz, total bigint, username text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select u.id, u.email::text, p.full_name, r.role, p.is_active,
           exists (select 1 from public.platform_owner po where po.user_id = u.id),
           u.email_confirmed_at is not null, p.profile_completed_at is not null,
           u.created_at, u.last_sign_in_at, count(*) over (), p.username
      from auth.users u
      join public.profiles p on p.id = u.id
      left join lateral (select ur.role from public.user_roles ur where ur.user_id = u.id
                         order by case ur.role when 'admin' then 1 when 'instructor' then 2 else 3 end limit 1) r on true
     where (_search is null or _search = '' or u.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%'
            or p.username ilike '%' || _search || '%')
       and (_role is null or r.role = _role)
       and (_track is null
            or exists (select 1 from public.track_instructors ti
                        where ti.track_id = _track and ti.instructor_id = u.id)
            or exists (select 1 from public.track_enrollments te
                        where te.track_id = _track and te.student_id = u.id and te.status <> 'dropped'))
     order by u.created_at desc
     limit least(greatest(_limit, 1), 100) offset greatest(_offset, 0);
end;
$$;
revoke all on function public.admin_list_users(text, int, int, public.app_role, uuid) from public, anon, authenticated;
grant execute on function public.admin_list_users(text, int, int, public.app_role, uuid) to authenticated;
