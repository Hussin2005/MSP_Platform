-- Experience: its own required text answer, separate from the yes/no student-activity question (which keeps its details and N/A behaviour).
-- Applications made before this migration keep NULL (the question did not exist yet).
alter table public.track_applications
  add column experience text check (experience is null or char_length(experience) <= 1000);

drop function public.apply_to_track(uuid, text, boolean, text, text);
create function public.apply_to_track(_track uuid, _statement text, _experience text, _has_prior_activity boolean, _prior_activity_details text default null, _comments text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); s text := btrim(coalesce(_statement, '')); x text := btrim(coalesce(_experience, '')); d text := btrim(coalesce(_prior_activity_details, '')); c text := btrim(coalesce(_comments, '')); new_id uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and role = 'student') then
    raise exception 'only students can apply' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.is_active and p.profile_completed_at is not null) then
    raise exception 'complete your profile before applying' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.tracks where id = _track and status = 'published') then
    raise exception 'track not available' using errcode = 'no_data_found'; end if;
  if char_length(s) = 0 or char_length(s) > 1000 then
    raise exception 'a statement of 1 to 1000 characters is required' using errcode = 'check_violation'; end if;
  if char_length(x) = 0 or char_length(x) > 1000 then
    raise exception 'tell us about your experience (1 to 1000 characters)' using errcode = 'check_violation'; end if;
  if _has_prior_activity is null then
    raise exception 'answer whether you have joined a student activity before' using errcode = 'check_violation'; end if;
  if _has_prior_activity then
    if char_length(d) = 0 or char_length(d) > 1000 then
      raise exception 'tell us about your previous student activity (1 to 1000 characters)' using errcode = 'check_violation'; end if;
  else
    d := 'N/A';
  end if;
  if char_length(c) > 1000 then
    raise exception 'comments must be 1000 characters or fewer' using errcode = 'check_violation'; end if;
  if exists (select 1 from public.track_enrollments where track_id = _track and student_id = uid and status in ('active', 'completed')) then
    raise exception 'you are already enrolled in this track' using errcode = 'check_violation'; end if;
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

drop function public.list_applications(uuid, public.application_status, uuid);
create function public.list_applications(_track uuid default null, _status public.application_status default null, _id uuid default null)
returns table (id uuid, track_id uuid, track_title text, student_id uuid, student_name text, student_email text, student_phone text,
               university text, department text, statement text, status public.application_status, interview_at timestamptz,
               interview_location text, decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text, created_at timestamptz,
               has_prior_activity boolean, prior_activity_details text, comments text, academic_year text, experience text)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.track_id, t.title, a.student_id, coalesce(nullif(p.username, ''), p.full_name), u.email::text, p.phone, p.university, p.department, a.statement, a.status,
         a.interview_at, a.interview_location, a.decided_by, coalesce(nullif(d.username, ''), d.full_name), a.decided_at, a.decision_note, a.created_at,
         a.has_prior_activity, a.prior_activity_details, a.comments, p.academic_year, a.experience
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
