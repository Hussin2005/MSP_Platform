-- Applications list: the reviewer list shows when an application reached its current status (accepted, rejected or set to waiting), not only when the student applied.
-- status_changed_at is the latest application_events row for the application, which every status change writes, and falls back to created_at.

drop function public.list_applications(uuid, public.application_status, uuid);
create function public.list_applications(_track uuid default null, _status public.application_status default null, _id uuid default null)
returns table (id uuid, track_id uuid, track_title text, student_id uuid, student_name text, student_email text, student_phone text,
               university text, department text, statement text, status public.application_status, interview_at timestamptz,
               interview_location text, decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text, created_at timestamptz,
               has_prior_activity boolean, prior_activity_details text, comments text, academic_year text, experience text,
               status_changed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.track_id, t.title, a.student_id, coalesce(nullif(p.username, ''), p.full_name), u.email::text, p.phone, p.university, p.department, a.statement, a.status,
         a.interview_at, a.interview_location, a.decided_by, coalesce(nullif(d.username, ''), d.full_name), a.decided_at, a.decision_note, a.created_at,
         a.has_prior_activity, a.prior_activity_details, a.comments, p.academic_year, a.experience,
         coalesce((select max(e.created_at) from public.application_events e where e.application_id = a.id), a.created_at)
  from public.track_applications a
  join public.tracks t on t.id = a.track_id
  join public.profiles p on p.id = a.student_id
  join auth.users u on u.id = a.student_id
  left join public.profiles d on d.id = a.decided_by
  where public.can_manage_track(a.track_id)
    and (_track is null or a.track_id = _track) and (_status is null or a.status = _status) and (_id is null or a.id = _id)
  order by a.created_at desc;
$$;
revoke all on function public.list_applications(uuid, public.application_status, uuid) from public, anon, authenticated;
grant execute on function public.list_applications(uuid, public.application_status, uuid) to authenticated;
