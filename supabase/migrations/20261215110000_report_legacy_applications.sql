-- Reports: the applications export gains a second sheet with everyone who came in through the old Google Form.
--
-- The existing reviewer list (list_legacy_applications) only returns people who have not signed up yet, so it
-- cannot answer "did this person sign up, and where did their application end up". This function returns every
-- imported row the caller may review, including the ones already claimed, together with the account claim and
-- the application the claim produced.
--
-- Permissions are the ones the reviewer list already uses: an admin sees every track, an instructor only the
-- tracks they manage. Paging keeps the export from pulling the whole table in one request.

create function public.report_legacy_applications(_track uuid default null, _limit integer default 500, _offset integer default 0)
returns table (
  full_name text,
  phone text,
  whatsapp text,
  university text,
  academic_year text,
  track_title text,
  submitted_at timestamptz,
  signed_up boolean,
  signed_up_at timestamptz,
  application_status text,
  application_created_at timestamptz,
  total_count bigint
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if _track is not null and not public.can_manage_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    select l.full_name, l.phone, l.whatsapp, l.university, l.academic_year, t.title, l.submitted_at,
           l.claimed_by is not null, l.claimed_at,
           a.status::text, a.created_at,
           count(*) over ()
    from public.legacy_applications l
    join public.tracks t on t.id = l.track_id
    left join public.track_applications a on a.id = l.claimed_application_id
    where public.can_manage_track(l.track_id)
      and (_track is null or l.track_id = _track)
    order by l.submitted_at, l.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;
revoke all on function public.report_legacy_applications(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.report_legacy_applications(uuid, integer, integer) to authenticated;

comment on function public.report_legacy_applications(uuid, integer, integer) is
  'Applications report, Google Form sheet: every imported legacy application the caller may review (admin: all tracks, instructor: own tracks), with the account claim and the application it produced.';
