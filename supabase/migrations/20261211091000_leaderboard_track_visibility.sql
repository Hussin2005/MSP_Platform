-- Leaderboard track titles: only name a track the caller is allowed to see.
--
-- 20261211090000 added track_titles to leaderboard() and, because the function is security definer, it
-- read track_enrollments directly. That bypassed the tracks select policy, so the global board would have
-- told any signed-in user that another student belongs to a draft or archived track, and named it. The
-- filter list in the UI never had this problem (it goes through the policy), only the new column did.
--
-- Rule now: a track title is shown when the track is published, or when the caller can access it
-- (can_access_track = manages or is enrolled in it). So everyone still sees published tracks - what the
-- owner asked for - and a draft/archived track stays invisible to anyone outside it, as the platform
-- rules require. A student who belongs to a draft track still sees it on their own row.

create or replace function public.leaderboard(_track uuid default null, _limit integer default 50, _offset integer default 0)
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
               and (t.status = 'published' or public.can_access_track(t.id))
           ), '{}'::text[])
    from ranked
    order by ranked.r, ranked.name
    limit greatest(least(coalesce(_limit, 50), 200), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke execute on function public.leaderboard(uuid, integer, integer) from anon, public;
grant execute on function public.leaderboard(uuid, integer, integer) to authenticated;
