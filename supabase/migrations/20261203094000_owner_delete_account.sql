-- Owner-only account deletion.
-- The platform owner (recorded in public.platform_owner, seeded with the first admin account)
-- is the only caller who can permanently delete a user account. Other admins can deactivate,
-- not delete. The owner account itself can never be deleted through the app.

-- 1. Who owns the platform ------------------------------------------------------
create table public.platform_owner (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_owner enable row level security;
revoke all on public.platform_owner from anon, authenticated, public;
-- No grants and no policies: only SECURITY DEFINER functions ever read it.

-- Seed with the first admin account (the platform owner's). Transferring ownership later is a
-- deliberate manual change to this table, never an app action.
insert into public.platform_owner (user_id)
select u.id
  from auth.users u
  join public.user_roles ur on ur.user_id = u.id and ur.role = 'admin'
 order by u.created_at
 limit 1
on conflict do nothing;

create function public.is_platform_owner()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.platform_owner where user_id = auth.uid()) $$;

-- 2. Session context learns the owner flag (same payload as before, plus is_owner) ------------
create or replace function public.my_context()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when auth.uid() is null then null else (
    select jsonb_build_object(
      'user_id', p.id,
      'full_name', p.full_name,
      'is_active', p.is_active,
      'profile_completed', p.profile_completed_at is not null,
      'is_owner', exists (select 1 from public.platform_owner po where po.user_id = p.id),
      'roles', coalesce((select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = p.id), '[]'::jsonb),
      'role', (select ur.role from public.user_roles ur where ur.user_id = p.id
               order by case ur.role when 'admin' then 1 when 'instructor' then 2 else 3 end limit 1))
    from public.profiles p where p.id = auth.uid()
  ) end;
$$;

-- 3. The ledger stays append-only, except for the deleted student's own rows --------------------
create or replace function public.block_ledger_changes()
returns trigger language plpgsql set search_path = ''
as $$
begin
  -- One escape hatch, set only by public.delete_user_account for the account being deleted.
  if tg_op = 'DELETE' and current_setting('msp.allow_ledger_delete', true) = 'on' then
    return old;
  end if;
  raise exception 'point_transactions is append-only; add a compensating transaction instead' using errcode = 'insufficient_privilege';
end;
$$;

-- 4. The deletion itself ----------------------------------------------------------------------
create function public.delete_user_account(_user uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  _owner uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  select po.user_id into _owner from public.platform_owner po order by po.created_at limit 1;
  if _owner is null then raise exception 'platform owner is not configured' using errcode = 'insufficient_privilege'; end if;
  if auth.uid() <> _owner then raise exception 'only the platform owner can delete accounts' using errcode = 'insufficient_privilege'; end if;
  if _user is null or not exists (select 1 from public.profiles where id = _user) then
    raise exception 'user not found' using errcode = 'no_data_found';
  end if;
  if _user = _owner then raise exception 'the platform owner account cannot be deleted' using errcode = 'check_violation'; end if;

  -- A history row survives the deletion (audit_logs.actor_id has no FK on purpose).
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data)
  select auth.uid(), 'DELETE_ACCOUNT', 'auth.users', u.id, jsonb_build_object('email', u.email)
    from auth.users u where u.id = _user;

  -- The student's own ledger rows are personal data and go with the account.
  perform set_config('msp.allow_ledger_delete', 'on', true);
  delete from public.point_transactions where student_id = _user;
  perform set_config('msp.allow_ledger_delete', 'off', true);

  -- The auth delete cascades the profile, roles, applications, enrollments, submissions,
  -- attendance, badges, notifications, invitations and auth identities/sessions; every
  -- creator/actor column on other rows sets itself to null, so platform content stays.
  delete from auth.users where id = _user;
end;
$$;

-- 5. Privileges (default-deny, then grant) ------------------------------------------------------
revoke all on function public.is_platform_owner(), public.delete_user_account(uuid) from public, anon, authenticated;
grant execute on function public.is_platform_owner(), public.delete_user_account(uuid) to authenticated;
