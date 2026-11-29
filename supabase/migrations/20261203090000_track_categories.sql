-- Track categories: group tracks under committee sections (OC, Creative, AC)
-- in the student catalog and the admin tracks list.
-- A track may have no category (NULL): it shows without a group heading.

alter table public.tracks
  add column category text check (category is null or char_length(category) between 1 and 100);

comment on column public.tracks.category is 'Committee / section the track belongs to (e.g. OC, Creative, AC). Shown as a group heading in the catalog and admin list.';

-- Classify the 19 committee tracks added on Nov 29, 2026: the committee is the
-- "X - " title prefix they were created with; the title keeps only the track name.
update public.tracks
   set category = split_part(title, ' - ', 1),
       title    = substr(title, char_length(split_part(title, ' - ', 1)) + 4)
 where title ~ '^(OC|Creative|AC) - ';

-- Catalog RPC: expose the category and list tracks grouped by it.
drop function public.catalog_tracks();
create function public.catalog_tracks()
returns table (id uuid, title text, description text, requirements text, image_path text, category text, instructors jsonb)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.description, t.requirements, t.image_path, t.category,
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', nullif(p.full_name, '')) order by p.full_name)
                   from public.track_instructors ti
                   join public.profiles p on p.id = ti.instructor_id
                   where ti.track_id = t.id), '[]'::jsonb)
    from public.tracks t
   where t.status = 'published'
   order by t.category nulls last, t.title;
$$;

revoke all on function public.catalog_tracks() from public, anon;
grant execute on function public.catalog_tracks() to authenticated;

-- Track statistics: expose the category so the admin list can group by it.
drop function public.get_track_stats(uuid);
create function public.get_track_stats(_track uuid default null)
returns table (track_id uuid, title text, category text, status public.track_status, instructors bigint, students bigint,
               sessions bigint, assignments bigint, submissions bigint, attendance_rate numeric, total_points bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_admin() or public.is_instructor()) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  return query
    select t.id, t.title, t.category, t.status,
      (select count(*) from public.track_instructors ti where ti.track_id = t.id),
      (select count(*) from public.track_enrollments te where te.track_id = t.id and te.status = 'active'),
      (select count(*) from public.track_sessions s where s.track_id = t.id and s.status = 'active'),
      (select count(*) from public.assignments a where a.track_id = t.id),
      (select count(*) from public.submissions sb join public.assignments a on a.id = sb.assignment_id where a.track_id = t.id),
      (select round(100.0 * count(*) filter (where ar.status in ('present','late')) / nullif(count(*), 0), 1)
         from public.attendance_records ar where ar.track_id = t.id),
      (select coalesce(sum(pt.points), 0)::bigint from public.point_transactions pt where pt.track_id = t.id)
    from public.tracks t
    where (_track is null or t.id = _track) and public.can_manage_track(t.id)
    order by t.category nulls last, t.title;
end;
$$;

revoke all on function public.get_track_stats(uuid) from public, anon, authenticated;
grant execute on function public.get_track_stats(uuid) to authenticated;
