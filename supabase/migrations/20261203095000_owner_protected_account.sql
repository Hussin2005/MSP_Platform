-- The platform owner account (public.platform_owner) is protected from every other admin.
-- Any admin can still deactivate or re-role ordinary accounts. The owner account cannot be
-- deactivated and its roles cannot be changed, by anyone, including the owner themselves:
-- demoting or deactivating it would leave the platform with no account that can delete users.
--
-- Enforced in two places:
--   1. The admin RPCs refuse the change with a clear message.
--   2. BEFORE triggers on profiles and user_roles refuse the same change from any other path
--      (grant_role / revoke_role, a future RPC, a direct client write).
-- A direct database connection (no end-user JWT, e.g. a maintenance fix) is still allowed,
-- so transferring ownership stays a deliberate manual operation, never an app action.

-- 1. Deactivation refuses the owner -------------------------------------------------------------
create or replace function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if not _active and exists (select 1 from public.platform_owner po where po.user_id = _user) then
    raise exception 'the platform owner account cannot be deactivated' using errcode = 'insufficient_privilege';
  end if;
  if _user = auth.uid() and not _active then raise exception 'admins cannot deactivate themselves' using errcode = 'check_violation'; end if;
  update public.profiles set is_active = _active where id = _user;
  if not found then raise exception 'user not found' using errcode = 'no_data_found'; end if;
  update auth.users set banned_until = case when _active then null else now() + interval '100 years' end where id = _user;
end;
$$;

-- 2. Role changes refuse the owner --------------------------------------------------------------
create or replace function public.set_user_role(_user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from public.platform_owner po where po.user_id = _user) then
    raise exception 'the platform owner role cannot be changed' using errcode = 'insufficient_privilege';
  end if;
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

-- 3. Same refusal at the table, whatever the caller used ----------------------------------------
create function public.protect_owner_account()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  _target uuid;
begin
  -- No end-user JWT means a direct database connection (maintenance, ownership transfer): allow.
  if auth.uid() is null then return coalesce(new, old); end if;

  if tg_table_name = 'profiles' then
    if old.is_active is not distinct from new.is_active then return new; end if;
    if not new.is_active and exists (select 1 from public.platform_owner po where po.user_id = new.id) then
      raise exception 'the platform owner account cannot be deactivated' using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;

  _target := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  if exists (select 1 from public.platform_owner po where po.user_id = _target) then
    raise exception 'the platform owner role cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger profiles_protect_owner before update of is_active on public.profiles
  for each row execute function public.protect_owner_account();
create trigger user_roles_protect_owner before insert or update or delete on public.user_roles
  for each row execute function public.protect_owner_account();

-- 4. The admin user list tells the app which row is the owner -----------------------------------
drop function if exists public.admin_list_users(text, int, int);
create function public.admin_list_users(_search text default null, _limit int default 25, _offset int default 0)
returns table (id uuid, email text, full_name text, role public.app_role, is_active boolean, is_owner boolean,
               email_confirmed boolean, profile_completed boolean, created_at timestamptz,
               last_sign_in_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select u.id, u.email::text, p.full_name, r.role, p.is_active,
           exists (select 1 from public.platform_owner po where po.user_id = u.id),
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

-- 5. Privileges (default-deny, then grant) ------------------------------------------------------
revoke all on function public.protect_owner_account() from public, anon, authenticated;
revoke all on function public.set_user_active(uuid, boolean), public.set_user_role(uuid, public.app_role),
  public.admin_list_users(text, int, int) from public, anon, authenticated;
grant execute on function public.set_user_active(uuid, boolean), public.set_user_role(uuid, public.app_role),
  public.admin_list_users(text, int, int) to authenticated;
