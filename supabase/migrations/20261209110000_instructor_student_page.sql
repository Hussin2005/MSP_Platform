-- One student as seen by their instructor: profile, the connecting track, session attendance,
-- assignment submissions and track points. The caller must instruct the student (or be an admin).

create or replace function public.instructor_get_student(_student uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t_id uuid;
  t_title text;
  out jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if not (public.is_admin() or public.instructs_student(_student)) then
    raise exception 'not allowed to view this student' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.profiles p where p.id = _student) then
    return null;
  end if;

  -- The track connecting the caller to the student (an instructor teaches one track).
  select ti.track_id, t.title into t_id, t_title
  from public.track_instructors ti
  join public.track_enrollments te on te.track_id = ti.track_id and te.student_id = _student
  join public.tracks t on t.id = ti.track_id
  where ti.instructor_id = auth.uid()
  order by te.enrolled_at desc
  limit 1;
  -- An admin has no teaching connection; fall back to the student's latest track.
  if t_id is null and public.is_admin() then
    select te.track_id, t.title into t_id, t_title
    from public.track_enrollments te join public.tracks t on t.id = te.track_id
    where te.student_id = _student
    order by te.enrolled_at desc
    limit 1;
  end if;

  select jsonb_build_object(
    'id', p.id,
    'full_name', p.full_name,
    'username', p.username,
    'phone', p.phone,
    'university', p.university,
    'department', p.department,
    'academic_year', p.academic_year,
    'created_at', p.created_at,
    'track_id', t_id,
    'track_title', t_title,
    'enrollment_status', case when t_id is not null then (
      select te.status::text from public.track_enrollments te
      where te.track_id = t_id and te.student_id = _student) end,
    'points', case when t_id is not null then (
      select coalesce(sum(pt.points), 0)::bigint from public.point_transactions pt
      where pt.student_id = _student and pt.track_id = t_id) end,
    'attendance', case when t_id is not null then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'session_id', s.id,
        'session_number', s.session_number,
        'title', s.title,
        'starts_at', s.starts_at,
        'status', ar.status,
        'note', ar.note
      ) order by s.session_number), '[]'::jsonb)
      from public.track_sessions s
      left join public.attendance_records ar on ar.session_id = s.id and ar.student_id = _student
      where s.track_id = t_id and s.status = 'active') else '[]'::jsonb end,
    'assignments', case when t_id is not null then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'assignment_id', a.id,
        'title', a.title,
        'due_at', a.due_at,
        'max_score', a.max_score,
        'submitted_at', sub.submitted_at,
        'version', sub.version,
        'is_late', sub.is_late,
        'evaluation_status', sub.evaluation_status,
        'score', g.score
      ) order by a.due_at asc nulls last, a.created_at), '[]'::jsonb)
      from public.assignments a
      left join public.submissions sub on sub.assignment_id = a.id and sub.student_id = _student
      left join public.grades g on g.submission_id = sub.id
      where a.track_id = t_id and a.status in ('published', 'closed')) else '[]'::jsonb end
  ) into out
  from public.profiles p
  where p.id = _student;
  return out;
end;
$$;

revoke all on function public.instructor_get_student(uuid) from public, anon;
grant execute on function public.instructor_get_student(uuid) to authenticated;
