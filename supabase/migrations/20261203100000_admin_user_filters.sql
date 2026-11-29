-- Admin > Users: filter the account list by role, and by track membership.
--
-- Two optional parameters are appended to admin_list_users, so every existing caller keeps working
-- (they pass _search/_limit/_offset by name or positionally and leave the new ones at their defaults):
--   _role  -> only accounts whose primary role is that role
--   _track -> only that track's instructors and the students enrolled in it (active or completed;
--             a dropped student is no longer a student of the track)
-- The two filters combine: _role = 'student' + _track = X returns the students of X.

drop function if exists public.admin_list_users(text, int, int);

create function public.admin_list_users(
  _search text default null,
  _limit int default 25,
  _offset int default 0,
  _role public.app_role default null,
  _track uuid default null
)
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
     where (_search is null or _search = '' or u.email ilike '%' || _search || '%' or p.full_name ilike '%' || _search || '%')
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
