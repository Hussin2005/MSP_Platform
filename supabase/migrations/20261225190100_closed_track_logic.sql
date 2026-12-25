-- Closed tracks: visible to students, closed to new applications.
--
-- The owner asked (Dec 25, 2026) for a status he can put on a track once it has enough applicants:
-- the track keeps showing in Browse tracks and on the sign-up page, but nobody can apply to it any
-- more, while the students already in it keep their access, sessions, materials and points as they
-- are. Nothing is hidden and no enrollment is touched.
--
--   * tracks select policy  - a closed track is readable like a published one (drafts and archived
--                             tracks stay private to their members).
--   * catalog_tracks        - Browse tracks returns closed tracks too, with their status, so the
--                             page can label them instead of offering Apply.
--   * signup_tracks         - the sign-up picker shows them as closed and cannot pick them.
--   * apply_to_track        - refuses a closed track with its own message.
--   * leaderboard           - a closed track can be filtered like a published one, so the track
--                             filter (which now lists closed tracks) never errors.
--
-- apply_signup_applications already skips any track that is not published, so a closed track chosen
-- before it was closed creates nothing. Pending applications on a closed track stay pending: the
-- instructors can still interview, accept or reject them.

-- 1. Closed tracks are part of the public catalog ---------------------------------------------
drop policy tracks_select on public.tracks;
create policy tracks_select on public.tracks for select to authenticated using (
  status in ('published', 'closed') or public.can_access_track(id));

-- 2. catalog_tracks: closed tracks included, with their status ---------------------------------
drop function public.catalog_tracks();
create function public.catalog_tracks()
returns table (id uuid, title text, description text, requirements text, image_path text, category text, status public.track_status, instructors jsonb)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.description, t.requirements, t.image_path, t.category, t.status,
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', nullif(p.full_name, '')) order by p.full_name)
                   from public.track_instructors ti
                   join public.profiles p on p.id = ti.instructor_id
                   where ti.track_id = t.id), '[]'::jsonb)
    from public.tracks t
   where t.status in ('published', 'closed')
   -- closed tracks sit at the end of their committee, so the tracks taking applications come first
   order by t.category nulls last, (t.status = 'closed'), t.title;
$$;

revoke all on function public.catalog_tracks() from public, anon;
grant execute on function public.catalog_tracks() to authenticated;

comment on function public.catalog_tracks() is
  'The catalog students browse: published and closed tracks with requirements and instructors. A closed track takes no applications.';

-- 3. signup_tracks: the public picker knows which tracks are closed ----------------------------
drop function public.signup_tracks();
create function public.signup_tracks()
returns table (id uuid, title text, category text, description text, status public.track_status)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.category, t.description, t.status
    from public.tracks t
   where t.status in ('published', 'closed')
   order by t.category nulls last, (t.status = 'closed'), t.title;
$$;
revoke all on function public.signup_tracks() from public;
grant execute on function public.signup_tracks() to anon, authenticated;

comment on function public.signup_tracks() is
  'Published and closed tracks (id, title, category, description, status) for the public sign-up page. No other track field is exposed.';

-- 4. apply_to_track: a closed track says so ---------------------------------------------------
create or replace function public.apply_to_track(_track uuid, _statement text, _experience text, _has_prior_activity boolean, _prior_activity_details text default null, _comments text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); s text := btrim(coalesce(_statement, '')); x text := btrim(coalesce(_experience, '')); d text := btrim(coalesce(_prior_activity_details, '')); c text := btrim(coalesce(_comments, '')); new_id uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and role = 'student') then
    raise exception 'only students can apply' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.is_active and p.profile_completed_at is not null) then
    raise exception 'complete your profile before applying' using errcode = 'insufficient_privilege'; end if;
  -- A closed track is still in the catalog, so it gets its own message instead of "not available".
  if exists (select 1 from public.tracks where id = _track and status = 'closed') then
    raise exception 'this track is closed and is not taking new applications' using errcode = 'check_violation'; end if;
  if not exists (select 1 from public.tracks where id = _track and status = 'published') then
    raise exception 'track not available' using errcode = 'no_data_found'; end if;
  if char_length(s) = 0 or char_length(s) > 2000 then
    raise exception 'a statement of 1 to 2000 characters is required' using errcode = 'check_violation'; end if;
  if char_length(x) = 0 or char_length(x) > 2000 then
    raise exception 'tell us about your experience (1 to 2000 characters)' using errcode = 'check_violation'; end if;
  if _has_prior_activity is null then
    raise exception 'answer whether you have joined a student activity before' using errcode = 'check_violation'; end if;
  if _has_prior_activity then
    if char_length(d) = 0 or char_length(d) > 2000 then
      raise exception 'tell us about your previous student activity (1 to 2000 characters)' using errcode = 'check_violation'; end if;
  else
    d := 'N/A';
  end if;
  if char_length(c) > 2000 then
    raise exception 'comments must be 2000 characters or fewer' using errcode = 'check_violation'; end if;
  if exists (select 1 from public.track_enrollments where track_id = _track and student_id = uid and status in ('active', 'completed')) then
    raise exception 'you are already enrolled in this track' using errcode = 'check_violation'; end if;
  -- A rejection is final for the student: the track cannot be applied to again. An instructor can
  -- still reopen the same application with "Back to pending".
  if exists (select 1 from public.track_applications where track_id = _track and student_id = uid and status = 'rejected') then
    raise exception 'you were not accepted in this track, so you cannot apply to it again' using errcode = 'check_violation'; end if;
  begin
    insert into public.track_applications (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments)
    values (_track, uid, s, x, _has_prior_activity, d, nullif(c, '')) returning id into new_id;
  exception when unique_violation then
    raise exception 'you already have an active application for this track' using errcode = 'unique_violation';
  end;
  return new_id;
end;
$$;
revoke all on function public.apply_to_track(uuid, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.apply_to_track(uuid, text, text, boolean, text, text) to authenticated;

-- 5. leaderboard: a closed track can be filtered, and its title shown, like a published one ------
create or replace function public.leaderboard(_track uuid default null, _limit integer default 50, _offset integer default 0)
returns table (rank bigint, student_id uuid, full_name text, total_points bigint, is_me boolean, total_count bigint, track_titles text[])
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not (public.can_access_track(_track) or exists (
      select 1 from public.tracks t where t.id = _track and t.status in ('published', 'closed'))) then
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
               and (t.status in ('published', 'closed') or public.can_access_track(t.id))
           ), '{}'::text[])
    from ranked
    order by ranked.r, ranked.name
    limit greatest(least(coalesce(_limit, 50), 200), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke execute on function public.leaderboard(uuid, integer, integer) from anon, public;
grant execute on function public.leaderboard(uuid, integer, integer) to authenticated;
