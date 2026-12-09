-- Column sorting for the lists the server pages through.
--
-- The Users list, the Email delivery tables and the leaderboard are read one page at a time, so a
-- client-side sort would only reorder the ten rows on screen. These functions take the sort column
-- and direction instead and order the whole set before the page is cut.
--
-- Both new parameters are optional and appended, so every existing caller keeps working:
--   _sort -> which column to order by (see each function's whitelist); null keeps today's order
--   _dir  -> 'asc' or 'desc'; anything else is treated as 'asc'
-- Each direction is a separate CASE so the ordering stays type-safe: the CASEs for the other
-- columns are null for every row and so do not affect the result. The original order stays as the
-- final tie-breaker, which keeps the list stable.

-- 1. Admin > Users ----------------------------------------------------------------------------------

drop function if exists public.admin_list_users(text, int, int, public.app_role, uuid);
drop function if exists public.admin_list_users(text, int, int, public.app_role, uuid, text, text);

create function public.admin_list_users(
  _search text default null,
  _limit int default 25,
  _offset int default 0,
  _role public.app_role default null,
  _track uuid default null,
  _sort text default null,
  _dir text default 'asc'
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
     order by
       case when _sort = 'user' and coalesce(_dir, 'asc') <> 'desc' then coalesce(nullif(p.username, ''), p.full_name) end asc nulls last,
       case when _sort = 'user' and _dir = 'desc' then coalesce(nullif(p.username, ''), p.full_name) end desc nulls last,
       case when _sort = 'role' and coalesce(_dir, 'asc') <> 'desc' then r.role::text end asc nulls last,
       case when _sort = 'role' and _dir = 'desc' then r.role::text end desc nulls last,
       case when _sort = 'active' and coalesce(_dir, 'asc') <> 'desc' then p.is_active end asc nulls last,
       case when _sort = 'active' and _dir = 'desc' then p.is_active end desc nulls last,
       case when _sort = 'last_sign_in' and coalesce(_dir, 'asc') <> 'desc' then u.last_sign_in_at end asc nulls last,
       case when _sort = 'last_sign_in' and _dir = 'desc' then u.last_sign_in_at end desc nulls last,
       u.created_at desc, u.id
     limit least(greatest(_limit, 1), 100) offset greatest(_offset, 0);
end;
$$;

revoke all on function public.admin_list_users(text, int, int, public.app_role, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_users(text, int, int, public.app_role, uuid, text, text) to authenticated;

comment on function public.admin_list_users(text, int, int, public.app_role, uuid, text, text) is
  'Admin Users list: search, role and track filters, and the sort column (_sort: user, role, active, last_sign_in).';

-- 2. Admin > Email delivery: platform emails --------------------------------------------------------

drop function if exists public.admin_email_deliveries(text, integer, integer);
drop function if exists public.admin_email_deliveries(text, integer, integer, text, text);

create function public.admin_email_deliveries(
  _status text default null,
  _limit integer default 25,
  _offset integer default 0,
  _sort text default null,
  _dir text default 'asc'
)
returns table (id uuid, kind text, recipient_name text, to_email text, subject text, status text, attempts integer,
               last_error text, created_at timestamptz, sent_at timestamptz, application_id uuid, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select o.id, o.kind, coalesce(nullif(p.username, ''), p.full_name), o.to_email, o.subject, o.status, o.attempts, o.last_error, o.created_at, o.sent_at,
           o.application_id, count(*) over ()
    from public.notification_outbox o left join public.profiles p on p.id = o.recipient_id
    where _status is null or o.status = _status
    order by
      case when _sort = 'kind' and coalesce(_dir, 'asc') <> 'desc' then o.kind end asc nulls last,
      case when _sort = 'kind' and _dir = 'desc' then o.kind end desc nulls last,
      case when _sort = 'recipient' and coalesce(_dir, 'asc') <> 'desc' then coalesce(nullif(p.username, ''), p.full_name, o.to_email) end asc nulls last,
      case when _sort = 'recipient' and _dir = 'desc' then coalesce(nullif(p.username, ''), p.full_name, o.to_email) end desc nulls last,
      case when _sort = 'status' and coalesce(_dir, 'asc') <> 'desc' then o.status end asc nulls last,
      case when _sort = 'status' and _dir = 'desc' then o.status end desc nulls last,
      case when _sort = 'attempts' and coalesce(_dir, 'asc') <> 'desc' then o.attempts end asc nulls last,
      case when _sort = 'attempts' and _dir = 'desc' then o.attempts end desc nulls last,
      case when _sort = 'queued' and coalesce(_dir, 'asc') <> 'desc' then o.created_at end asc nulls last,
      case when _sort = 'queued' and _dir = 'desc' then o.created_at end desc nulls last,
      case when _sort = 'sent' and coalesce(_dir, 'asc') <> 'desc' then o.sent_at end asc nulls last,
      case when _sort = 'sent' and _dir = 'desc' then o.sent_at end desc nulls last,
      o.created_at desc, o.id
    limit greatest(least(coalesce(_limit, 25), 100), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke all on function public.admin_email_deliveries(text, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.admin_email_deliveries(text, integer, integer, text, text) to authenticated;

-- 3. Admin > Email delivery: account emails ---------------------------------------------------------

drop function if exists public.admin_auth_emails(text, integer, integer);
drop function if exists public.admin_auth_emails(text, integer, integer, text, text);

create function public.admin_auth_emails(
  _kind text default null,
  _limit integer default 25,
  _offset integer default 0,
  _sort text default null,
  _dir text default 'asc'
)
returns table (row_key text, kind text, email text, recipient_name text, status text, sent_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _kind is not null and _kind not in ('email_confirmation', 'password_reset', 'email_change') then
    raise exception 'unknown account email type' using errcode = 'check_violation';
  end if;
  return query
    with account_emails as (
      select 'email_confirmation:' || u.id::text as row_key,
             'email_confirmation'::text as kind,
             u.email::text as email,
             p.full_name as recipient_name,
             case when u.email_confirmed_at is not null then 'confirmed' else 'waiting' end::text as status,
             u.confirmation_sent_at as sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.confirmation_sent_at is not null and u.deleted_at is null
      union all
      select 'password_reset:' || u.id::text, 'password_reset', u.email::text, p.full_name, 'sent'::text, u.recovery_sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.recovery_sent_at is not null and u.deleted_at is null
      union all
      select 'email_change:' || u.id::text, 'email_change', u.email::text, p.full_name, 'sent'::text, u.email_change_sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.email_change_sent_at is not null and u.deleted_at is null
    )
    select a.row_key, a.kind, a.email, a.recipient_name, a.status, a.sent_at, count(*) over ()
      from account_emails a
     where _kind is null or a.kind = _kind
     order by
       case when _sort = 'kind' and coalesce(_dir, 'asc') <> 'desc' then a.kind end asc nulls last,
       case when _sort = 'kind' and _dir = 'desc' then a.kind end desc nulls last,
       case when _sort = 'recipient' and coalesce(_dir, 'asc') <> 'desc' then a.recipient_name end asc nulls last,
       case when _sort = 'recipient' and _dir = 'desc' then a.recipient_name end desc nulls last,
       case when _sort = 'email' and coalesce(_dir, 'asc') <> 'desc' then a.email end asc nulls last,
       case when _sort = 'email' and _dir = 'desc' then a.email end desc nulls last,
       case when _sort = 'status' and coalesce(_dir, 'asc') <> 'desc' then a.status end asc nulls last,
       case when _sort = 'status' and _dir = 'desc' then a.status end desc nulls last,
       case when _sort = 'sent' and coalesce(_dir, 'asc') <> 'desc' then a.sent_at end asc nulls last,
       case when _sort = 'sent' and _dir = 'desc' then a.sent_at end desc nulls last,
       a.sent_at desc, a.row_key
     limit greatest(least(coalesce(_limit, 25), 100), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke all on function public.admin_auth_emails(text, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.admin_auth_emails(text, integer, integer, text, text) to authenticated;

comment on function public.admin_auth_emails(text, integer, integer, text, text) is
  'Account emails (confirmation, password reset, email change) as the auth server last sent them. Admin only, read-only.';
