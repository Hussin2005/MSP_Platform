-- Admin application analytics: applications per track (with its committee/category) by status,
-- plus imported Google Form applications whose owner has not signed up yet (they have no status).
create function public.admin_application_breakdown()
returns table (track_id uuid, title text, category text, track_status text,
               pending bigint, interview_scheduled bigint, waiting bigint, accepted bigint, rejected bigint,
               total bigint, imported_unclaimed bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
  select t.id, t.title, t.category, t.status::text,
    count(a.id) filter (where a.status = 'pending'),
    count(a.id) filter (where a.status = 'interview_scheduled'),
    count(a.id) filter (where a.status = 'waiting'),
    count(a.id) filter (where a.status = 'accepted'),
    count(a.id) filter (where a.status = 'rejected'),
    count(a.id),
    (select count(*) from public.legacy_applications l where l.track_id = t.id and l.claimed_by is null)
  from public.tracks t left join public.track_applications a on a.track_id = t.id
  group by t.id
  order by t.category nulls last, t.title;
end;
$$;
revoke all on function public.admin_application_breakdown() from public, anon;
grant execute on function public.admin_application_breakdown() to authenticated;
