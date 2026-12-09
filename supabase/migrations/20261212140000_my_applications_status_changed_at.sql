-- My applications (student view): the student's own list shows when an application reached its current status
-- (accepted, rejected, or set to waiting), the same status_changed_at the reviewer list shows.
-- Students cannot read application_events (that policy covers track managers only), so the date is computed here.
-- status_changed_at is the latest application_events row for the application, which every status change writes,
-- and falls back to created_at.

create function public.list_my_applications()
returns table (id uuid, track_id uuid, track_title text, status public.application_status, statement text,
               has_prior_activity boolean, prior_activity_details text, experience text, comments text,
               interview_at timestamptz, interview_location text, decision_note text, decided_at timestamptz,
               created_at timestamptz, status_changed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.track_id, t.title, a.status, a.statement,
         a.has_prior_activity, a.prior_activity_details, a.experience, a.comments,
         a.interview_at, a.interview_location, a.decision_note, a.decided_at, a.created_at,
         coalesce((select max(e.created_at) from public.application_events e where e.application_id = a.id), a.created_at)
  from public.track_applications a
  join public.tracks t on t.id = a.track_id
  where a.student_id = auth.uid()
  order by a.created_at desc;
$$;

revoke all on function public.list_my_applications() from public, anon, authenticated;
grant execute on function public.list_my_applications() to authenticated;
