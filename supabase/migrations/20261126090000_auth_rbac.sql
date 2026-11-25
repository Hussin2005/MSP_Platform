-- Phase 4: authentication support and role-based access control.
-- Adds: profile fields + completion, admin user management RPCs, secure instructor invitations
-- (claimed only by a CONFIRMED email, never by client input), account deactivation that also blocks sign-in.

-- 1. Profile details ------------------------------------------------------------
alter table public.profiles
  add column phone                text check (phone is null or phone ~ '^[+0-9 ()-]{7,20}$'),
  add column university           text check (university is null or char_length(university) between 1 and 200),
  add column department           text check (department is null or char_length(department) between 1 and 200),
  add column profile_completed_at timestamptz;

-- Users may edit these on their own row (RLS limits it to their row). profile_completed_at is RPC-only.
grant update (phone, university, department) on public.profiles to authenticated;

create function public.complete_profile(_full_name text, _phone text, _university text, _department text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if char_length(btrim(coalesce(_full_name, ''))) < 2 then raise exception 'full name is required' using errcode = 'check_violation'; end if;
  if _phone is null or _phone !~ '^[+0-9 ()-]{7,20}$' then raise exception 'a valid phone number is required' using errcode = 'check_violation'; end if;
  if char_length(btrim(coalesce(_university, ''))) < 2 then raise exception 'university is required' using errcode = 'check_violation'; end if;
  update public.profiles
     set full_name = left(btrim(_full_name), 200),
         phone = btrim(_phone),
         university = left(btrim(_university), 200),
         department = nullif(left(btrim(coalesce(_department, '')), 200), ''),
         profile_completed_at = coalesce(profile_completed_at, now())
   where id = auth.uid();
end;
$$;

-- 2. Session context for the app (one round trip, own data only) --------------------
create function public.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object(
      'user_id', p.id,
      'full_name', p.full_name,
      'is_active', p.is_active,
      'profile_completed', p.profile_completed_at is not null,
      'roles', coalesce((select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id), '[]'::jsonb),
      'role', (select ur.role from public.user_roles ur where ur.user_id = p.id
               order by case ur.role when 'admin' then 1 when 'instructor' then 2 else 3 end limit 1))
    from public.profiles p where p.id = auth.uid()
  ) end;
$$;

-- 3. Deactivation also blocks sign-in and token refresh at the auth layer ----------------
create or replace function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _user = auth.uid() and not _active then raise exception 'admins cannot deactivate themselves' using errcode = 'check_violation'; end if;
  update public.profiles set is_active = _active where id = _user;
  if not found then raise exception 'user not found' using errcode = 'no_data_found'; end if;
  update auth.users set banned_until = case when _active then null else now() + interval '100 years' end where id = _user;
end;
$$;

-- 4. Admin: list users and set a single role --------------------------------------------
create function public.admin_list_users(_search text default null, _limit int default 25, _offset int default 0)
returns table (id uuid, email text, full_name text, role public.app_role, is_active boolean,
               email_confirmed boolean, profile_completed boolean, created_at timestamptz,
               last_sign_in_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select u.id, u.email::text, p.full_name, r.role, p.is_active,
           u.email_confirmed_at is not null, p.profile_completed_at is not null,
           u.created_at, u.last_sign_in_at, count(*) over ()
      from auth.users u
      join public.profiles p on p.id = u.id
      left join lateral (select ur.role from public.user_roles ur where ur.user_id = u.id
                         order by case ur.role when 'admin' then 1 when 'instructor' then 2 else 3 end limit 1) r on true
     where _search is null or _search = '' or u.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%'
     order by u.created_at desc
     limit least(greatest(_limit, 1), 100) offset greatest(_offset, 0);
end;
$$;

create function public.set_user_role(_user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _user = auth.uid() then raise exception 'admins cannot change their own role' using errcode = 'check_violation'; end if;
  if not exists (select 1 from public.profiles where id = _user) then raise exception 'user not found' using errcode = 'no_data_found'; end if;
  if _role <> 'admin' and exists (select 1 from public.user_roles where user_id = _user and role = 'admin')
     and (select count(*) from public.user_roles where role = 'admin') <= 1 then
    raise exception 'cannot remove the last admin' using errcode = 'check_violation';
  end if;
  delete from public.user_roles where user_id = _user and role <> _role;
  insert into public.user_roles (user_id, role, granted_by) values (_user, _role, auth.uid()) on conflict (user_id, role) do nothing;
end;
$$;

-- 5. Instructor invitations --------------------------------------------------------------
create type public.invite_status as enum ('pending', 'accepted', 'revoked');

create table public.instructor_invites (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  status      public.invite_status not null default 'pending',
  invited_by  uuid references public.profiles (id) on delete set null,
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  expires_at  timestamptz not null default now() + interval '14 days',
  created_at  timestamptz not null default now()
);
create unique index instructor_invites_pending_key on public.instructor_invites (email) where status = 'pending';
create index instructor_invites_invited_by_idx on public.instructor_invites (invited_by);
create index instructor_invites_accepted_by_idx on public.instructor_invites (accepted_by);
alter table public.instructor_invites enable row level security;
revoke all on public.instructor_invites from anon, authenticated, public;
grant select on public.instructor_invites to authenticated;
create policy instructor_invites_admin_select on public.instructor_invites for select to authenticated using (public.is_admin());
create trigger audit_instructor_invites after insert or update or delete on public.instructor_invites
  for each row execute function public.audit_row_change();

-- Internal: make a user an instructor (replaces the default student role).
create function public.apply_instructor_invite(_user uuid, _invite uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.user_roles where user_id = _user and role = 'student';
  insert into public.user_roles (user_id, role, granted_by)
    values (_user, 'instructor', (select invited_by from public.instructor_invites where id = _invite))
    on conflict (user_id, role) do nothing;
  update public.instructor_invites set status = 'accepted', accepted_by = _user, accepted_at = now() where id = _invite;
end;
$$;

-- Claim: only when the auth user's email is CONFIRMED and matches a pending, unexpired invite.
create function public.claim_instructor_invite()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare inv uuid;
begin
  if new.email_confirmed_at is null or new.email is null then return new; end if;
  select id into inv from public.instructor_invites
   where email = lower(new.email) and status = 'pending' and expires_at > now() limit 1;
  if inv is not null and exists (select 1 from public.profiles where id = new.id) then
    perform public.apply_instructor_invite(new.id, inv);
  end if;
  return new;
end;
$$;
-- Runs after the profile-creating trigger (alphabetical order: on_auth_user_created < z_...).
create trigger z_claim_instructor_invite
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.claim_instructor_invite();

create function public.invite_instructor(_email text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare e text := lower(btrim(_email)); inv uuid; uid uuid;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = 'check_violation'; end if;
  update public.instructor_invites set status = 'revoked' where email = e and status = 'pending' and expires_at <= now();
  insert into public.instructor_invites (email, invited_by) values (e, auth.uid()) returning id into inv;
  -- If a confirmed account with this email already exists, promote it right away.
  select id into uid from auth.users where lower(email) = e and email_confirmed_at is not null;
  if uid is not null and exists (select 1 from public.profiles where id = uid) then
    if exists (select 1 from public.user_roles where user_id = uid and role = 'admin') then
      raise exception 'that account is an admin' using errcode = 'check_violation';
    end if;
    perform public.apply_instructor_invite(uid, inv);
  end if;
  return inv;
end;
$$;

create function public.revoke_instructor_invite(_invite uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  update public.instructor_invites set status = 'revoked' where id = _invite and status = 'pending';
end;
$$;

-- 6. Privileges for the new functions (default-deny, then grant) -----------------------------
revoke all on function
  public.complete_profile(text, text, text, text), public.my_context(), public.set_user_active(uuid, boolean),
  public.admin_list_users(text, int, int), public.set_user_role(uuid, public.app_role),
  public.apply_instructor_invite(uuid, uuid), public.claim_instructor_invite(),
  public.invite_instructor(text), public.revoke_instructor_invite(uuid)
  from public, anon, authenticated;
grant execute on function
  public.complete_profile(text, text, text, text), public.my_context(), public.set_user_active(uuid, boolean),
  public.admin_list_users(text, int, int), public.set_user_role(uuid, public.app_role),
  public.invite_instructor(text), public.revoke_instructor_invite(uuid)
  to authenticated;
