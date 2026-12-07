-- Reports, two changes the admin asked for:
--   1. Every report carries the student's phone number, so the exported sheet is enough to call people.
--      Numbers are shown exactly as the student typed them, same as the application page instructors see.
--   2. An admin can export one report for every track at once. That sheet starts with a Track column and
--      otherwise keeps the columns of the single-track report.
-- The all-tracks functions are admin-only inside the database (is_admin()); the single-track functions keep the
-- can_manage_track() check, so an instructor still exports only their own track and never gets a Track column.
-- No emails and no application text in any of them.

-- 1. Single-track reports gain a phone column ---------------------------------------------------------------

drop function if exists public.report_attendance(uuid, integer, integer);

create function public.report_attendance(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (session_number integer, session_title text, session_date timestamptz, student_name text, phone text, status text, note text, marked_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select s.session_number, s.title, s.starts_at, p.full_name, p.phone, r.status::text, r.note, r.marked_at, count(*) over ()
    from public.attendance_records r
    join public.track_sessions s on s.id = r.session_id
    join public.profiles p on p.id = r.student_id
    where r.track_id = _track order by s.session_number, p.full_name, r.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

drop function if exists public.report_submissions(uuid, integer, integer);

create function public.report_submissions(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (assignment_title text, student_name text, phone text, submitted_at timestamptz, is_late boolean, evaluation_status text, score numeric, max_score numeric, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select a.title, p.full_name, p.phone, s.submitted_at, s.is_late, s.evaluation_status::text, g.score, a.max_score, count(*) over ()
    from public.submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.profiles p on p.id = s.student_id
    left join public.grades g on g.submission_id = s.id
    where a.track_id = _track and a.is_published order by a.title, p.full_name, s.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

drop function if exists public.report_students(uuid, integer, integer);

create function public.report_students(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (student_name text, phone text, enrollment text, points bigint, present bigint, late bigint, absent bigint, excused bigint, attendance_rate numeric, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    with pts as (select pt.student_id, sum(pt.points)::bigint as total from public.point_transactions pt where pt.track_id = _track group by pt.student_id),
    att as (select r.student_id, count(*) filter (where r.status = 'present') as present, count(*) filter (where r.status = 'late') as late,
                   count(*) filter (where r.status = 'absent') as absent, count(*) filter (where r.status = 'excused') as excused,
                   round(100.0 * count(*) filter (where r.status in ('present', 'late')) / nullif(count(*), 0), 1) as rate
            from public.attendance_records r where r.track_id = _track group by r.student_id)
    select p.full_name, p.phone, te.status::text, coalesce(pts.total, 0), coalesce(att.present, 0), coalesce(att.late, 0),
           coalesce(att.absent, 0), coalesce(att.excused, 0), att.rate, count(*) over ()
    from public.track_enrollments te join public.profiles p on p.id = te.student_id
    left join pts on pts.student_id = te.student_id left join att on att.student_id = te.student_id
    where te.track_id = _track order by p.full_name, te.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- 2. All-tracks reports, admin only --------------------------------------------------------------------------

create function public.report_all_applications(_limit integer default 500, _offset integer default 0)
returns table (track_title text, student_name text, phone text, status text, applied_at timestamptz, interview_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'only an admin can export every track' using errcode = 'insufficient_privilege'; end if;
  return query
    select t.title, p.full_name, p.phone, a.status::text, a.created_at, a.interview_at, count(*) over ()
    from public.track_applications a
    join public.tracks t on t.id = a.track_id
    join public.profiles p on p.id = a.student_id
    order by t.title, a.created_at, a.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_all_attendance(_limit integer default 500, _offset integer default 0)
returns table (track_title text, session_number integer, session_title text, session_date timestamptz, student_name text, phone text, status text, note text, marked_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'only an admin can export every track' using errcode = 'insufficient_privilege'; end if;
  return query
    select t.title, s.session_number, s.title, s.starts_at, p.full_name, p.phone, r.status::text, r.note, r.marked_at, count(*) over ()
    from public.attendance_records r
    join public.track_sessions s on s.id = r.session_id
    join public.tracks t on t.id = r.track_id
    join public.profiles p on p.id = r.student_id
    order by t.title, s.session_number, p.full_name, r.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_all_submissions(_limit integer default 500, _offset integer default 0)
returns table (track_title text, assignment_title text, student_name text, phone text, submitted_at timestamptz, is_late boolean, evaluation_status text, score numeric, max_score numeric, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'only an admin can export every track' using errcode = 'insufficient_privilege'; end if;
  return query
    select t.title, a.title, p.full_name, p.phone, s.submitted_at, s.is_late, s.evaluation_status::text, g.score, a.max_score, count(*) over ()
    from public.submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.tracks t on t.id = a.track_id
    join public.profiles p on p.id = s.student_id
    left join public.grades g on g.submission_id = s.id
    where a.is_published
    order by t.title, a.title, p.full_name, s.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_all_students(_limit integer default 500, _offset integer default 0)
returns table (track_title text, student_name text, phone text, enrollment text, points bigint, present bigint, late bigint, absent bigint, excused bigint, attendance_rate numeric, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'only an admin can export every track' using errcode = 'insufficient_privilege'; end if;
  return query
    with pts as (select pt.track_id, pt.student_id, sum(pt.points)::bigint as total from public.point_transactions pt group by pt.track_id, pt.student_id),
    att as (select r.track_id, r.student_id, count(*) filter (where r.status = 'present') as present, count(*) filter (where r.status = 'late') as late,
                   count(*) filter (where r.status = 'absent') as absent, count(*) filter (where r.status = 'excused') as excused,
                   round(100.0 * count(*) filter (where r.status in ('present', 'late')) / nullif(count(*), 0), 1) as rate
            from public.attendance_records r group by r.track_id, r.student_id)
    select t.title, p.full_name, p.phone, te.status::text, coalesce(pts.total, 0), coalesce(att.present, 0), coalesce(att.late, 0),
           coalesce(att.absent, 0), coalesce(att.excused, 0), att.rate, count(*) over ()
    from public.track_enrollments te
    join public.tracks t on t.id = te.track_id
    join public.profiles p on p.id = te.student_id
    left join pts on pts.track_id = te.track_id and pts.student_id = te.student_id
    left join att on att.track_id = te.track_id and att.student_id = te.student_id
    order by t.title, p.full_name, te.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- 3. Grants --------------------------------------------------------------------------------------------------

revoke all on function
  public.report_attendance(uuid, integer, integer), public.report_submissions(uuid, integer, integer),
  public.report_students(uuid, integer, integer),
  public.report_all_applications(integer, integer), public.report_all_attendance(integer, integer),
  public.report_all_submissions(integer, integer), public.report_all_students(integer, integer)
  from public, anon, authenticated;

grant execute on function
  public.report_attendance(uuid, integer, integer), public.report_submissions(uuid, integer, integer),
  public.report_students(uuid, integer, integer),
  public.report_all_applications(integer, integer), public.report_all_attendance(integer, integer),
  public.report_all_submissions(integer, integer), public.report_all_students(integer, integer)
  to authenticated;
