-- Student progress now follows recorded attendance instead of the calendar.
-- A session counts for a student only once the instructor or admin has recorded them present or late.
-- Excused and absent do not count. Staff keep the track-wide number of sessions held (time based).
create or replace function public.track_learning_summary(_track uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare staff boolean; total integer; done integer; att jsonb; asg jsonb;
begin
  staff := public.can_manage_track(_track);
  if not staff and not public.is_active_in_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  select count(*), count(*) filter (where coalesce(ends_at, starts_at) < now())
    into total, done from public.track_sessions where track_id = _track and status = 'active';
  if not staff then
    select jsonb_build_object(
      'present', count(*) filter (where status = 'present'), 'late', count(*) filter (where status = 'late'),
      'absent', count(*) filter (where status = 'absent'), 'excused', count(*) filter (where status = 'excused'),
      'marked', count(*)) into att
      from public.attendance_records where track_id = _track and student_id = auth.uid();
    select jsonb_build_object(
      'total', count(*),
      'submitted', count(*) filter (where exists (select 1 from public.submissions s where s.assignment_id = a.id and s.student_id = auth.uid())))
      into asg from public.assignments a where a.track_id = _track and a.is_published;
    -- progress: sessions this student was recorded present or late in (active sessions only)
    select count(*) into done
      from public.attendance_records ar
      join public.track_sessions ts on ts.id = ar.session_id and ts.status = 'active'
      where ar.track_id = _track and ar.student_id = auth.uid() and ar.status in ('present', 'late');
  end if;
  return jsonb_build_object(
    'sessions_total', total, 'sessions_completed', done,
    'progress_pct', case when total = 0 then 0 else round(100.0 * done / total)::int end,
    'attendance', att, 'assignments', asg,
    'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb)
                    from public.track_instructors ti join public.profiles p on p.id = ti.instructor_id where ti.track_id = _track));
end;
$$;
revoke execute on function public.track_learning_summary(uuid) from anon, public;
grant execute on function public.track_learning_summary(uuid) to authenticated;
