-- Admins and instructors never appear on leaderboards and can never receive points,
-- even when the account also holds a student role (e.g. the owner's test account).
-- Points already granted are untouched; there is nothing to clean up.

-- 1. Leaderboards: exclude anyone holding an admin or instructor role.
create or replace function public.leaderboard(_track uuid default null, _limit integer default 50, _offset integer default 0)
returns table (rank bigint, student_id uuid, full_name text, total_points bigint, is_me boolean, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not public.can_access_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    with totals as (
      select p.id as sid, p.full_name as name, coalesce(sum(pt.points), 0)::bigint as total
      from public.profiles p
      left join public.point_transactions pt
        on pt.student_id = p.id and (_track is null or pt.track_id = _track)
      where p.is_active
        and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
        and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('admin', 'instructor'))
        and (_track is null or exists (
          select 1 from public.track_enrollments te
          where te.track_id = _track and te.student_id = p.id and te.status in ('active', 'completed')))
      group by p.id, p.full_name
    ), ranked as (
      select dense_rank() over (order by total desc) as r, sid, name, total, count(*) over () as c
      from totals
    )
    select ranked.r, ranked.sid, ranked.name, ranked.total, ranked.sid = auth.uid(), ranked.c
    from ranked
    order by ranked.r, ranked.name
    limit greatest(least(coalesce(_limit, 50), 200), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- 2. The caller's own standing: same exclusion.
create or replace function public.my_rank(_track uuid default null)
returns table (rank bigint, total_points bigint, total_students bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not public.can_access_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    with totals as (
      select p.id as sid, coalesce(sum(pt.points), 0)::bigint as total
      from public.profiles p
      left join public.point_transactions pt
        on pt.student_id = p.id and (_track is null or pt.track_id = _track)
      where p.is_active
        and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
        and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role in ('admin', 'instructor'))
        and (_track is null or exists (
          select 1 from public.track_enrollments te
          where te.track_id = _track and te.student_id = p.id and te.status in ('active', 'completed')))
      group by p.id
    ), ranked as (
      select dense_rank() over (order by total desc) as r, sid, total, count(*) over () as c from totals
    )
    select ranked.r, ranked.total, ranked.c from ranked where ranked.sid = auth.uid();
end;
$$;

-- 3. Manual and rule-based awards: refuse admins and instructors outright.
create or replace function public.award_points(
  _student uuid, _track uuid, _rule uuid, _points integer,
  _source_type text, _source_id uuid, _reason text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  r public.point_rules%rowtype;
  pts integer;
  stype text := _source_type;
  maxmanual integer;
  tid uuid;
begin
  if not (public.is_admin() or (_track is not null and public.is_track_instructor(_track))) then
    raise exception 'not allowed to award points' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.user_roles ur where ur.user_id = _student and ur.role = 'student') then
    raise exception 'points can only be awarded to students' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.user_roles ur where ur.user_id = _student and ur.role in ('admin', 'instructor')) then
    raise exception 'points cannot be awarded to admins or instructors' using errcode = 'check_violation';
  end if;
  if _track is not null and not exists (
      select 1 from public.track_enrollments where track_id = _track and student_id = _student and status in ('active','completed')) then
    raise exception 'student is not enrolled in that track' using errcode = 'check_violation';
  end if;
  if _reason is null or btrim(_reason) = '' then
    raise exception 'a reason is required for every award' using errcode = 'invalid_parameter_value';
  end if;
  if _rule is not null then
    select * into r from public.point_rules where id = _rule and is_active;
    if not found then raise exception 'rule not found or inactive' using errcode = 'no_data_found'; end if;
    if r.track_id is not null and r.track_id is distinct from _track then
      raise exception 'rule belongs to another track' using errcode = 'check_violation';
    end if;
    if _source_id is null or stype is null then
      raise exception 'rule awards require source_type and source_id' using errcode = 'invalid_parameter_value';
    end if;
    pts := r.points;
  else
    if _points is null or _points = 0 then raise exception 'points must be non-zero' using errcode = 'invalid_parameter_value'; end if;
    if not public.is_admin() then
      select coalesce((value #>> '{}')::integer, 0) into maxmanual from public.platform_settings where key = 'instructor_manual_points_max';
      if abs(_points) > coalesce(maxmanual, 0) then
        raise exception 'manual award exceeds the instructor limit (%)', coalesce(maxmanual, 0) using errcode = 'insufficient_privilege';
      end if;
    end if;
    pts := _points;
    stype := coalesce(stype, 'manual');
  end if;
  insert into public.point_transactions (student_id, track_id, rule_id, points, source_type, source_id, reason, awarded_by)
  values (_student, _track, _rule, pts, stype, _source_id, btrim(_reason), auth.uid())
  on conflict do nothing
  returning id into tid;
  if tid is null then
    raise exception 'duplicate award for the same source event' using errcode = 'unique_violation';
  end if;
  perform public.notify_user(_student, 'points', 'You received ' || pts || ' points', btrim(_reason), '/student/achievements');
  return tid;
end;
$$;

-- 4. Assignment points: skip targets holding an admin or instructor role.
create or replace function public.evaluate_submission(_submission uuid, _score numeric, _feedback text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.submissions%rowtype;
  a public.assignments%rowtype;
  g public.grades%rowtype;
  fb text := nullif(btrim(coalesce(_feedback, '')), '');
  rev integer; hid uuid; target integer; net integer; delta integer := 0; first_award boolean;
  enrolled boolean;
begin
  select * into s from public.submissions where id = _submission for update;
  if not found then raise exception 'submission not found' using errcode = 'no_data_found'; end if;
  select * into a from public.assignments where id = s.assignment_id;
  if not public.can_manage_track(a.track_id) then raise exception 'not allowed to evaluate this submission' using errcode = 'insufficient_privilege'; end if;
  if _score is null or _score < 0 or _score > a.max_score then
    raise exception 'the grade must be between 0 and %', a.max_score using errcode = 'check_violation';
  end if;
  if fb is not null and char_length(fb) > 5000 then raise exception 'feedback is too long (5000 characters at most)' using errcode = 'check_violation'; end if;

  select * into g from public.grades where submission_id = _submission;
  if found and g.score = _score and (fb is null or fb is not distinct from
       (select f.body from public.submission_feedback f where f.submission_id = _submission order by f.created_at desc, f.id desc limit 1)) then
    return jsonb_build_object('grade_id', g.id, 'changed', false, 'points_delta', 0);
  end if;

  select coalesce(max(revision), 0) + 1 into rev from public.grade_history where submission_id = _submission;
  insert into public.grades (submission_id, score, graded_by) values (_submission, _score, auth.uid())
    on conflict (submission_id) do update set score = excluded.score, graded_by = excluded.graded_by, graded_at = now()
    returning * into g;
  insert into public.grade_history (submission_id, revision, score, previous_score, feedback, graded_by)
    values (_submission, rev, _score, (select h.score from public.grade_history h where h.submission_id = _submission and h.revision = rev - 1), fb, auth.uid())
    returning id into hid;
  if fb is not null then
    insert into public.submission_feedback (submission_id, author_id, body) values (_submission, auth.uid(), fb);
  end if;
  update public.submissions set evaluation_status = 'evaluated', evaluated_at = now() where id = _submission;

  select exists (select 1 from public.track_enrollments where track_id = a.track_id and student_id = s.student_id and status in ('active', 'completed')) into enrolled;
  if a.max_points > 0 and enrolled
     and not exists (select 1 from public.user_roles ur where ur.user_id = s.student_id and ur.role in ('admin', 'instructor')) then
    target := round(a.max_points * _score / a.max_score)::integer;
    select coalesce(sum(points), 0) into net from public.point_transactions where submission_id = _submission;
    delta := target - net;
    if delta <> 0 then
      first_award := not exists (select 1 from public.point_transactions where submission_id = _submission and source_type = 'assignment');
      insert into public.point_transactions (student_id, track_id, points, source_type, source_id, reason, awarded_by, submission_id)
      values (s.student_id, a.track_id, delta,
              case when first_award then 'assignment' else 'assignment_adjustment' end,
              case when first_award then _submission else hid end,
              case when first_award then 'Assignment "' || a.title || '": ' || _score || '/' || a.max_score
                   else 'Grade change on "' || a.title || '": ' || _score || '/' || a.max_score end,
              auth.uid(), _submission);
      update public.grade_history set points_delta = delta where id = hid;
    end if;
  end if;

  perform public.notify_user(s.student_id, 'grade', 'Your submission was evaluated: ' || a.title,
    'Grade ' || _score || '/' || a.max_score || case when fb is not null then '. Feedback is available.' else '' end,
    '/student/assignments/' || a.id);
  if delta <> 0 then
    perform public.notify_user(s.student_id, 'points', case when delta > 0 then 'You received ' || delta || ' points' else 'Your points changed by ' || delta end,
      a.title, null);
  end if;
  return jsonb_build_object('grade_id', g.id, 'changed', true, 'revision', rev, 'points_delta', delta);
end;
$$;

-- 5. Attendance points: skip targets holding an admin or instructor role.
create or replace function public.sync_attendance_points(_attendance uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  a public.attendance_records%rowtype;
  r public.point_rules%rowtype;
  target integer := 0;
  net integer := 0;
  delta integer := 0;
  first_award boolean;
  rid uuid;
  prev uuid;
begin
  select * into a from public.attendance_records where id = _attendance;
  if not found then raise exception 'attendance record not found' using errcode = 'no_data_found'; end if;
  if exists (select 1 from public.user_roles ur where ur.user_id = a.student_id and ur.role in ('admin', 'instructor')) then
    return 0;
  end if;
  select * into r from public.attendance_rule(a.track_id, a.status);
  if r.id is not null then target := r.points; end if;
  select coalesce(sum(points), 0) into net from public.point_transactions where attendance_id = a.id;
  select id into prev from public.point_transactions where attendance_id = a.id order by created_at desc, id desc limit 1;
  delta := target - net;
  if delta = 0 then return 0; end if;
  first_award := not exists (select 1 from public.point_transactions where attendance_id = a.id);
  insert into public.point_transactions (student_id, track_id, rule_id, points, source_type, source_id, reason, awarded_by, attendance_id)
  values (a.student_id, a.track_id, case when target <> 0 then r.id end, delta,
          case when first_award then 'attendance_record' else 'attendance_adjustment' end,
          case when first_award then a.id else prev end,
          case when first_award then 'Attendance: ' || a.status::text
               else 'Attendance changed to ' || a.status::text end,
          auth.uid(), a.id)
  returning id into rid;
  if delta > 0 then
    perform public.notify_user(a.student_id, 'points', 'You received ' || delta || ' points', 'Attendance: ' || a.status::text, '/student/achievements');
  end if;
  return delta;
end;
$$;
