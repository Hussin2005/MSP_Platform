-- Admin enrollment management (Phase 5).
-- An admin can list the students of a track, enroll a student directly, or drop an enrollment.
-- Same rules as everywhere else: writes go through SECURITY DEFINER functions, the table stays read-only.

create or replace function public.admin_list_track_enrollments(_track uuid)
returns table (student_id uuid, full_name text, email text, status public.enrollment_status, enrolled_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select e.student_id, p.full_name, u.email::text, e.status, e.enrolled_at
      from public.track_enrollments e
      join public.profiles p on p.id = e.student_id
      join auth.users u on u.id = e.student_id
     where e.track_id = _track
     order by e.enrolled_at desc;
end;
$$;

create or replace function public.admin_enroll_student(_track uuid, _student uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare t_status public.track_status; n integer;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  select status into t_status from public.tracks where id = _track;
  if not found then raise exception 'track not found' using errcode = 'no_data_found'; end if;
  if t_status = 'archived' then raise exception 'an archived track cannot take students' using errcode = 'check_violation'; end if;
  if not exists (select 1 from public.user_roles where user_id = _student and role = 'student') then
    raise exception 'only a student account can be enrolled' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.profiles p where p.id = _student and p.is_active) then
    raise exception 'student not found or deactivated' using errcode = 'check_violation';
  end if;

  insert into public.track_enrollments (track_id, student_id, status, enrolled_by)
  values (_track, _student, 'active', auth.uid())
  on conflict (track_id, student_id) do update
    set status = 'active', enrolled_by = auth.uid()
    where public.track_enrollments.status = 'dropped';
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'the student is already enrolled in this track' using errcode = 'check_violation';
  end if;

  perform public.notify_user(_student, 'enrollment_added',
    'You were added to ' || (select title from public.tracks where id = _track),
    'An administrator enrolled you in this track.', '/student');
end;
$$;

create or replace function public.admin_drop_enrollment(_track uuid, _student uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  update public.track_enrollments set status = 'dropped'
   where track_id = _track and student_id = _student and status = 'active';
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'no active enrollment for this student and track' using errcode = 'no_data_found';
  end if;

  perform public.notify_user(_student, 'enrollment_dropped',
    'You were removed from ' || (select coalesce(title, 'a track') from public.tracks where id = _track),
    'An administrator ended your enrollment.', '/student');
end;
$$;

revoke all on function public.admin_list_track_enrollments(uuid), public.admin_enroll_student(uuid, uuid),
  public.admin_drop_enrollment(uuid, uuid) from public, anon;
grant execute on function public.admin_list_track_enrollments(uuid), public.admin_enroll_student(uuid, uuid),
  public.admin_drop_enrollment(uuid, uuid) to authenticated;
