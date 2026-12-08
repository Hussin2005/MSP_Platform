-- Leaderboard, two things the owner asked for:
--   1. Each student's track is shown next to their name, so a global board is readable without
--      opening every profile. A student in several tracks gets every track, comma separated in the UI.
--   2. The track filter is for everyone, not only admins. Before this, leaderboard() refused any track
--      the caller could not access, so a student could only ever filter their own tracks. Now any
--      signed-in user may read the board of a published track; a draft or archived track still needs
--      access to it, exactly as before. The board itself keeps exposing only the display name, the
--      track titles and the points total - no email, phone or other private data.
-- Nothing else about ranking changes: same dense ranks, same "students only" exclusion, same paging.

-- 1. leaderboard(): add the track titles ----------------------------------------------------------------------

drop function if exists public.leaderboard(uuid, integer, integer);

create function public.leaderboard(_track uuid default null, _limit integer default 50, _offset integer default 0)
returns table (rank bigint, student_id uuid, full_name text, total_points bigint, is_me boolean, total_count bigint, track_titles text[])
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not (public.can_access_track(_track) or exists (
      select 1 from public.tracks t where t.id = _track and t.status = 'published')) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    with totals as (
      select p.id as sid, p.full_name as name, coalesce(sum(pt.points), 0)::bigint as total
      from public.profiles p
      left join public.point_transactions pt
        on pt.student_id = p.id and (_track is null or pt.track_id = _track)
      where p.is_active
        and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
        and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('admin', 'instructor'))
        and (_track is null or exists (
          select 1 from public.track_enrollments te
          where te.track_id = _track and te.student_id = p.id and te.status in ('active', 'completed')))
      group by p.id, p.full_name
    ), ranked as (
      select dense_rank() over (order by total desc) as r, sid, name, total, count(*) over () as c
      from totals
    )
    select ranked.r, ranked.sid, ranked.name, ranked.total, ranked.sid = auth.uid(), ranked.c,
           coalesce((
             select array_agg(t.title order by t.title)
             from public.track_enrollments te
             join public.tracks t on t.id = te.track_id
             where te.student_id = ranked.sid
               and te.status in ('active', 'completed')
               and (_track is null or te.track_id = _track)
           ), '{}'::text[])
    from ranked
    order by ranked.r, ranked.name
    limit greatest(least(coalesce(_limit, 50), 200), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke execute on function public.leaderboard(uuid, integer, integer) from anon, public;
grant execute on function public.leaderboard(uuid, integer, integer) to authenticated;

-- 2. my_rank(): the same access rule, so the "your rank" card never errors on a track the caller is
--    not enrolled in but is allowed to look at.
create or replace function public.my_rank(_track uuid default null)
returns table (rank bigint, total_points bigint, total_students bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not (public.can_access_track(_track) or exists (
      select 1 from public.tracks t where t.id = _track and t.status = 'published')) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    with totals as (
      select p.id as sid, coalesce(sum(pt.points), 0)::bigint as total
      from public.profiles p
      left join public.point_transactions pt
        on pt.student_id = p.id and (_track is null or pt.track_id = _track)
      where p.is_active
        and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
        and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('admin', 'instructor'))
        and (_track is null or exists (
          select 1 from public.track_enrollments te
          where te.track_id = _track and te.student_id = p.id and te.status in ('active', 'completed')))
      group by p.id
    ), ranked as (
      select dense_rank() over (order by total desc) as r, sid, total, count(*) over () as c from totals
    )
    select ranked.r, ranked.total, ranked.c from ranked where ranked.sid = auth.uid();
end;
$$;
