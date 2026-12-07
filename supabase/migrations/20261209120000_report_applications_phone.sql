-- Reports: the Applications report now carries each applicant's phone number, so an admin (or the track's
-- instructors) can reach applicants from the exported file instead of opening every application one by one.
-- The "Decided at" column is dropped at the same time: the report is about who applied and when, not the decision.
-- Who may see it is unchanged: the same can_manage_track() check, and instructors already see the phone of
-- students who applied to their track on the application page. Same rows, same order, same paging.
-- The returned column list changes, so the function is dropped and recreated; the grants are restored below.

drop function if exists public.report_applications(uuid, integer, integer);

create function public.report_applications(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (student_name text, phone text, status text, applied_at timestamptz, interview_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.full_name, p.phone, a.status::text, a.created_at, a.interview_at, count(*) over ()
    from public.track_applications a join public.profiles p on p.id = a.student_id
    where a.track_id = _track order by a.created_at, a.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

revoke all on function public.report_applications(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.report_applications(uuid, integer, integer) to authenticated;
