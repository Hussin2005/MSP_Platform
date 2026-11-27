-- Phase 8: attendance management, centralized points, global and track leaderboards, badges and the
-- student gamification dashboard. Builds on the Phase 2 tables (attendance_records, point_transactions,
-- point_rules, badges, student_badges) and on the Phase 7 ledger guards.

-- =====================================================================================================
-- 1. Attendance
-- =====================================================================================================

-- A record can only be marked on a session that still exists and is not archived.
create function public.guard_attendance_session()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare st public.session_status;
begin
  select status into st from public.track_sessions where id = new.session_id;
  if st is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if st = 'archived' then
    raise exception 'attendance cannot be recorded on an archived session' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger attendance_records_session before insert or update of session_id on public.attendance_records
  for each row execute function public.guard_attendance_session();

-- Attendance is part of the audit trail: every mark, change and removal is logged.
create trigger audit_attendance_records after insert or update or delete on public.attendance_records
  for each row execute function public.audit_row_change();

-- -----------------------------------------------------------------------------------------------------
-- 1.1 Attendance-linked points. They live in the same append-only ledger as every other award, and the
--     ledger row points at the attendance record so a status change can be compensated exactly once.
-- -----------------------------------------------------------------------------------------------------
alter table public.point_transactions add column attendance_id uuid references public.attendance_records (id) on delete restrict;
create index point_transactions_attendance_idx on public.point_transactions (attendance_id);
-- One first award per attendance record, whatever the rule; later corrections are adjustments.
create unique index point_transactions_attendance_first_key
  on public.point_transactions (attendance_id) where source_type = 'attendance_record';

create or replace function public.guard_attendance_points()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.source_type in ('attendance_record', 'attendance_adjustment')
     and (new.attendance_id is null or new.source_id is null) then
    raise exception 'attendance points are awarded by recording attendance only' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger point_transactions_attendance_guard before insert on public.point_transactions
  for each row execute function public.guard_attendance_points();

-- Points a status is worth: a track's own rule wins over a platform-wide rule with the same code.
create function public.attendance_rule(_track uuid, _status public.attendance_status)
returns public.point_rules language sql stable security definer set search_path = ''
as $$
  select r.* from public.point_rules r
  where r.is_active
    and r.code = case _status
                   when 'present' then 'attendance_present'
                   when 'late' then 'attendance_late'
                   when 'absent' then 'attendance_absent'
                   else 'attendance_excused' end
    and (r.track_id is null or r.track_id = _track)
  order by (r.track_id is not null) desc
  limit 1
$$;

-- Brings the ledger in line with the current attendance status: adds the difference only, never a duplicate.
create function public.sync_attendance_points(_attendance uuid)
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
  select * into r from public.attendance_rule(a.track_id, a.status);
  if r.id is not null then target := r.points; end if;
  select coalesce(sum(points), 0) into net from public.point_transactions where attendance_id = a.id;
  -- An adjustment points at the transaction it corrects, so several corrections of the same
  -- attendance record stay distinguishable under the exactly-once source index.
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

-- Records (or re-records) attendance for a session. _records = [{"student_id","status","note"}].
-- _award_points applies the attendance point rules through the ledger; the app always asks for it.
drop function public.record_attendance(uuid, jsonb);
create function public.record_attendance(_session uuid, _records jsonb, _award_points boolean default true)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  tid uuid := public.track_of_session(_session);
  n integer := 0;
  rec jsonb;
  resp uuid;
  st public.attendance_status;
  rec_id uuid;
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to manage attendance for this track' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(_records) <> 'array' then raise exception '_records must be a JSON array' using errcode = 'invalid_parameter_value'; end if;
  if not public.session_is_active(_session) then
    raise exception 'attendance cannot be recorded on an archived session' using errcode = 'check_violation';
  end if;
  -- responsible instructor: the caller when they are the track's instructor, otherwise the track's earliest-assigned instructor
  if public.is_track_instructor(tid) then
    resp := auth.uid();
  else
    select instructor_id into resp from public.track_instructors where track_id = tid order by created_at limit 1;
  end if;
  for rec in select * from jsonb_array_elements(_records) loop
    begin
      st := (rec ->> 'status')::public.attendance_status;
    exception when others then
      raise exception 'unknown attendance status' using errcode = 'invalid_parameter_value';
    end;
    if rec ->> 'student_id' is null then raise exception 'every record needs a student' using errcode = 'invalid_parameter_value'; end if;
    if char_length(coalesce(rec ->> 'note', '')) > 500 then
      raise exception 'the note is longer than 500 characters' using errcode = 'check_violation';
    end if;
    insert into public.attendance_records (session_id, student_id, status, note, marked_by, instructor_id)
    values (_session, (rec ->> 'student_id')::uuid, st, nullif(btrim(coalesce(rec ->> 'note', '')), ''), auth.uid(), resp)
    on conflict (session_id, student_id)
    do update set status = excluded.status, note = excluded.note, marked_by = excluded.marked_by,
                  instructor_id = excluded.instructor_id, marked_at = now()
    returning id into rec_id;
    if _award_points then perform public.sync_attendance_points(rec_id); end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Roster of one session for staff: every actively enrolled student with their current mark.
create function public.attendance_roster(_session uuid)
returns table (student_id uuid, full_name text, status public.attendance_status, note text,
               marked_at timestamptz, marked_by uuid, marked_by_name text, points integer)
language plpgsql stable security definer set search_path = ''
as $$
declare tid uuid := public.track_of_session(_session);
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to see attendance for this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.id, p.full_name, a.status, a.note, a.marked_at, a.marked_by, mb.full_name,
           (select coalesce(sum(pt.points), 0)::integer from public.point_transactions pt where pt.attendance_id = a.id)
    from public.track_enrollments te
    join public.profiles p on p.id = te.student_id
    left join public.attendance_records a on a.session_id = _session and a.student_id = te.student_id
    left join public.profiles mb on mb.id = a.marked_by
    where te.track_id = tid and te.status in ('active', 'completed')
    order by p.full_name;
end;
$$;

-- Attendance history of one student (defaults to the caller). Staff may read the students they teach.
create function public.attendance_history(_student uuid default null, _track uuid default null,
                                          _limit integer default 100, _offset integer default 0)
returns table (record_id uuid, track_id uuid, track_title text, session_id uuid, session_title text,
               session_number integer, starts_at timestamptz, status public.attendance_status, note text,
               marked_at timestamptz, marked_by_name text, points integer)
language plpgsql stable security definer set search_path = ''
as $$
declare target uuid := coalesce(_student, auth.uid());
begin
  if target is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if target <> auth.uid() and not (public.is_admin() or public.instructs_student(target)) then
    raise exception 'not allowed to read this student attendance' using errcode = 'insufficient_privilege';
  end if;
  return query
    select a.id, a.track_id, t.title, a.session_id, s.title, s.session_number, s.starts_at, a.status, a.note,
           a.marked_at, mb.full_name,
           (select coalesce(sum(pt.points), 0)::integer from public.point_transactions pt where pt.attendance_id = a.id)
    from public.attendance_records a
    join public.tracks t on t.id = a.track_id
    join public.track_sessions s on s.id = a.session_id
    left join public.profiles mb on mb.id = a.marked_by
    where a.student_id = target and (_track is null or a.track_id = _track)
    order by s.starts_at desc, a.marked_at desc
    limit greatest(least(coalesce(_limit, 100), 500), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- Per-track attendance totals for one student (defaults to the caller).
create function public.attendance_summary(_student uuid default null, _track uuid default null)
returns table (track_id uuid, track_title text, present bigint, late bigint, absent bigint, excused bigint,
               marked bigint, sessions bigint, attendance_rate numeric)
language plpgsql stable security definer set search_path = ''
as $$
declare target uuid := coalesce(_student, auth.uid());
begin
  if target is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if target <> auth.uid() and not (public.is_admin() or public.instructs_student(target)) then
    raise exception 'not allowed to read this student attendance' using errcode = 'insufficient_privilege';
  end if;
  return query
    select t.id, t.title,
      count(a.id) filter (where a.status = 'present')::bigint,
      count(a.id) filter (where a.status = 'late')::bigint,
      count(a.id) filter (where a.status = 'absent')::bigint,
      count(a.id) filter (where a.status = 'excused')::bigint,
      count(a.id)::bigint,
      (select count(*) from public.track_sessions s where s.track_id = t.id and s.status = 'active')::bigint,
      round(100.0 * count(a.id) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1)
    from public.tracks t
    join public.track_enrollments te on te.track_id = t.id and te.student_id = target and te.status in ('active', 'completed')
    left join public.attendance_records a on a.track_id = t.id and a.student_id = target
    where _track is null or t.id = _track
    group by t.id, t.title
    order by t.title;
end;
$$;

-- Attendance totals of one track, for the staff who manage it.
create function public.track_attendance_overview(_track uuid)
returns table (track_id uuid, track_title text, students bigint, sessions bigint, present bigint, late bigint,
               absent bigint, excused bigint, marked bigint, attendance_rate numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select t.id, t.title,
      (select count(*) from public.track_enrollments te where te.track_id = t.id and te.status in ('active', 'completed'))::bigint,
      (select count(*) from public.track_sessions s where s.track_id = t.id and s.status = 'active')::bigint,
      count(a.id) filter (where a.status = 'present')::bigint,
      count(a.id) filter (where a.status = 'late')::bigint,
      count(a.id) filter (where a.status = 'absent')::bigint,
      count(a.id) filter (where a.status = 'excused')::bigint,
      count(a.id)::bigint,
      round(100.0 * count(a.id) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1)
    from public.tracks t
    left join public.attendance_records a on a.track_id = t.id
    where t.id = _track
    group by t.id, t.title;
end;
$$;

-- Every student of a track with their points and attendance totals. Staff of that track only.
create function public.track_students(_track uuid)
returns table (student_id uuid, full_name text, enrollment_status public.enrollment_status,
               points bigint, present bigint, late bigint, absent bigint, excused bigint, marked bigint,
               attendance_rate numeric, last_marked_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.id, p.full_name, te.status,
      (select coalesce(sum(pt.points), 0)::bigint from public.point_transactions pt where pt.student_id = p.id and pt.track_id = _track),
      count(a.id) filter (where a.status = 'present')::bigint,
      count(a.id) filter (where a.status = 'late')::bigint,
      count(a.id) filter (where a.status = 'absent')::bigint,
      count(a.id) filter (where a.status = 'excused')::bigint,
      count(a.id)::bigint,
      round(100.0 * count(a.id) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1),
      max(a.marked_at)
    from public.track_enrollments te
    join public.profiles p on p.id = te.student_id
    left join public.attendance_records a on a.track_id = _track and a.student_id = p.id
    where te.track_id = _track
    group by p.id, p.full_name, te.status
    order by p.full_name;
end;
$$;

-- =====================================================================================================
-- 2. Points: rules, manual awards, reversals
-- =====================================================================================================

-- The same rule code may exist once platform-wide and once per track; a track's own rule wins.
alter table public.point_rules drop constraint point_rules_code_key;
create unique index point_rules_code_scope_key on public.point_rules (code, coalesce(track_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Default attendance rules. The admin can change the values, switch them off or scope them to a track.
insert into public.point_rules (code, name, description, points, track_id, is_active)
select v.code, v.name, v.description, v.points, null, true
from (values
  ('attendance_present', 'Attendance: present', 'Awarded once when a session is marked present.', 5),
  ('attendance_late', 'Attendance: late', 'Awarded once when a session is marked late.', 2)
) as v(code, name, description, points)
where not exists (select 1 from public.point_rules r where r.code = v.code and r.track_id is null);

-- A manual or rule-based award always carries a reason, and only students receive points.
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

-- Rules are defined by an admin only. _track null = platform-wide rule.
create function public.save_point_rule(_id uuid, _code text, _name text, _description text,
                                       _points integer, _track uuid, _is_active boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare rid uuid; cur public.point_rules%rowtype;
begin
  if not public.is_admin() then raise exception 'only an admin can define point rules' using errcode = 'insufficient_privilege'; end if;
  if _code !~ '^[a-z0-9_]{2,60}$' then raise exception 'the code must be lowercase letters, digits or underscores' using errcode = 'invalid_parameter_value'; end if;
  if _name is null or btrim(_name) = '' then raise exception 'the rule needs a name' using errcode = 'invalid_parameter_value'; end if;
  if _points is null or _points = 0 or abs(_points) > 10000 then
    raise exception 'points must be between -10000 and 10000 and not zero' using errcode = 'invalid_parameter_value';
  end if;
  if _track is not null and not exists (select 1 from public.tracks where id = _track) then
    raise exception 'track not found' using errcode = 'no_data_found';
  end if;
  if _id is null then
    insert into public.point_rules (code, name, description, points, track_id, is_active, created_by)
    values (_code, btrim(_name), nullif(btrim(coalesce(_description, '')), ''), _points, _track, coalesce(_is_active, true), auth.uid())
    returning id into rid;
  else
    select * into cur from public.point_rules where id = _id;
    if not found then raise exception 'rule not found' using errcode = 'no_data_found'; end if;
    if cur.code <> _code and exists (select 1 from public.point_transactions where rule_id = _id) then
      raise exception 'the code cannot change after the rule has been used' using errcode = 'check_violation';
    end if;
    if cur.track_id is distinct from _track and exists (select 1 from public.point_transactions where rule_id = _id) then
      raise exception 'the track cannot change after the rule has been used' using errcode = 'check_violation';
    end if;
    update public.point_rules set code = _code, name = btrim(_name),
      description = nullif(btrim(coalesce(_description, '')), ''), points = _points, track_id = _track,
      is_active = coalesce(_is_active, is_active)
    where id = _id returning id into rid;
  end if;
  return rid;
end;
$$;

create function public.set_point_rule_active(_id uuid, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'only an admin can change point rules' using errcode = 'insufficient_privilege'; end if;
  update public.point_rules set is_active = _active where id = _id;
  if not found then raise exception 'rule not found' using errcode = 'no_data_found'; end if;
end;
$$;

-- The ledger is append-only: a wrong manual award is corrected by a compensating entry, never by an edit.
create function public.reverse_point_transaction(_id uuid, _reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare t public.point_transactions%rowtype; rid uuid;
begin
  if not public.is_admin() then raise exception 'only an admin can reverse an award' using errcode = 'insufficient_privilege'; end if;
  if _reason is null or btrim(_reason) = '' then raise exception 'a reason is required' using errcode = 'invalid_parameter_value'; end if;
  select * into t from public.point_transactions where id = _id;
  if not found then raise exception 'award not found' using errcode = 'no_data_found'; end if;
  if t.source_type in ('assignment', 'assignment_adjustment') then
    raise exception 'assignment points change by re-evaluating the submission' using errcode = 'check_violation';
  end if;
  if t.source_type in ('attendance_record', 'attendance_adjustment') then
    raise exception 'attendance points change by re-recording the attendance' using errcode = 'check_violation';
  end if;
  if t.source_type = 'reversal' then raise exception 'a reversal cannot be reversed' using errcode = 'check_violation'; end if;
  insert into public.point_transactions (student_id, track_id, points, source_type, source_id, reason, awarded_by)
  values (t.student_id, t.track_id, -t.points, 'reversal', t.id, btrim(_reason), auth.uid())
  returning id into rid;
  perform public.notify_user(t.student_id, 'points', 'Your points changed by ' || (-t.points), btrim(_reason), '/student/achievements');
  return rid;
end;
$$;

-- =====================================================================================================
-- 3. Leaderboards
-- =====================================================================================================

-- Global (_track null) ranks every active student by the sum of all their transactions.
-- A track leaderboard ranks the students enrolled in that track by the points earned in that track only,
-- so a student enrolled in several tracks appears once per track with that track's points and is never
-- counted twice. Only the display name and the total are exposed.
drop function public.leaderboard(uuid, integer);
create function public.leaderboard(_track uuid default null, _limit integer default 50, _offset integer default 0)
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

-- The caller's own standing, global or in one track.
create function public.my_rank(_track uuid default null)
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

-- =====================================================================================================
-- 4. Badges
-- =====================================================================================================

alter table public.badges add column track_id uuid references public.tracks (id) on delete cascade;
alter table public.badges add column criteria text;
alter table public.badges add column is_repeatable boolean not null default false;
alter table public.badges add column created_by uuid references public.profiles (id) on delete set null;
create index badges_track_idx on public.badges (track_id);

alter table public.student_badges add column note text;
-- Copy of the badge's repeatable flag, so "once per student" is a hard index for non-repeatable badges.
alter table public.student_badges add column repeatable boolean not null default false;
alter table public.student_badges drop constraint student_badges_key;
create unique index student_badges_once_key on public.student_badges (student_id, badge_id) where repeatable = false;

create function public.set_badge_repeatable()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select is_repeatable into new.repeatable from public.badges where id = new.badge_id;
  new.repeatable := coalesce(new.repeatable, false);
  return new;
end;
$$;
create trigger student_badges_repeatable before insert on public.student_badges
  for each row execute function public.set_badge_repeatable();

-- A platform-wide badge is awarded by an admin or by an instructor of that student; a track badge only by
-- staff of that track, to a student enrolled in it.
drop function public.award_badge(uuid, uuid);
create function public.award_badge(_student uuid, _badge uuid, _note text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare b public.badges%rowtype; bid uuid;
begin
  select * into b from public.badges where id = _badge;
  if not found then raise exception 'badge not found' using errcode = 'no_data_found'; end if;
  if not b.is_active then raise exception 'badge is not active' using errcode = 'check_violation'; end if;
  if b.track_id is not null then
    if not public.can_manage_track(b.track_id) then raise exception 'not allowed to award badges of this track' using errcode = 'insufficient_privilege'; end if;
    if not exists (select 1 from public.track_enrollments te
                   where te.track_id = b.track_id and te.student_id = _student and te.status in ('active', 'completed')) then
      raise exception 'student is not enrolled in this track' using errcode = 'check_violation';
    end if;
  else
    if not (public.is_admin() or public.instructs_student(_student)) then
      raise exception 'not allowed to award badges' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if char_length(coalesce(_note, '')) > 500 then raise exception 'the note is longer than 500 characters' using errcode = 'check_violation'; end if;
  insert into public.student_badges (student_id, badge_id, awarded_by, note)
  values (_student, _badge, auth.uid(), nullif(btrim(coalesce(_note, '')), ''))
  returning id into bid;
  perform public.notify_user(_student, 'badge', 'You earned a new badge: ' || b.name, b.description, '/student/achievements');
  return bid;
end;
$$;

create function public.revoke_badge(_award uuid, _reason text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare sb public.student_badges%rowtype; b public.badges%rowtype;
begin
  select * into sb from public.student_badges where id = _award;
  if not found then raise exception 'award not found' using errcode = 'no_data_found'; end if;
  select * into b from public.badges where id = sb.badge_id;
  if b.track_id is not null then
    if not public.can_manage_track(b.track_id) then raise exception 'not allowed to revoke badges of this track' using errcode = 'insufficient_privilege'; end if;
  elsif not (public.is_admin() or public.instructs_student(sb.student_id)) then
    raise exception 'not allowed to revoke badges' using errcode = 'insufficient_privilege';
  end if;
  delete from public.student_badges where id = _award;
end;
$$;

-- Badge definitions: admins anywhere, instructors only inside their own track.
create function public.save_badge(_id uuid, _code text, _name text, _description text, _icon text,
                                  _criteria text, _track uuid, _is_active boolean, _is_repeatable boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare bid uuid; cur public.badges%rowtype;
begin
  if _track is null then
    if not public.is_admin() then raise exception 'only an admin can define platform badges' using errcode = 'insufficient_privilege'; end if;
  elsif not public.can_manage_track(_track) then
    raise exception 'not allowed to define badges of this track' using errcode = 'insufficient_privilege';
  end if;
  if _code !~ '^[a-z0-9_]{2,60}$' then raise exception 'the code must be lowercase letters, digits or underscores' using errcode = 'invalid_parameter_value'; end if;
  if _name is null or btrim(_name) = '' then raise exception 'the badge needs a name' using errcode = 'invalid_parameter_value'; end if;
  if char_length(coalesce(_icon, '')) > 16 then raise exception 'the icon is too long' using errcode = 'invalid_parameter_value'; end if;
  if _id is null then
    insert into public.badges (code, name, description, icon, criteria, track_id, is_active, is_repeatable, created_by)
    values (_code, btrim(_name), nullif(btrim(coalesce(_description, '')), ''), nullif(btrim(coalesce(_icon, '')), ''),
            nullif(btrim(coalesce(_criteria, '')), ''), _track, coalesce(_is_active, true), coalesce(_is_repeatable, false), auth.uid())
    returning id into bid;
  else
    select * into cur from public.badges where id = _id;
    if not found then raise exception 'badge not found' using errcode = 'no_data_found'; end if;
    if cur.track_id is not null and not public.can_manage_track(cur.track_id) then
      raise exception 'not allowed to change badges of this track' using errcode = 'insufficient_privilege';
    end if;
    if cur.track_id is distinct from _track and exists (select 1 from public.student_badges where badge_id = _id) then
      raise exception 'the track cannot change after the badge was awarded' using errcode = 'check_violation';
    end if;
    update public.badges set code = _code, name = btrim(_name),
      description = nullif(btrim(coalesce(_description, '')), ''), icon = nullif(btrim(coalesce(_icon, '')), ''),
      criteria = nullif(btrim(coalesce(_criteria, '')), ''), track_id = _track,
      is_active = coalesce(_is_active, is_active), is_repeatable = coalesce(_is_repeatable, is_repeatable)
    where id = _id returning id into bid;
  end if;
  return bid;
end;
$$;

-- =====================================================================================================
-- 5. Student gamification dashboard
-- =====================================================================================================

create function public.student_gamification(_student uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  target uuid := coalesce(_student, auth.uid());
  result jsonb;
  my_total bigint;
  grank bigint;
  gcount bigint;
begin
  if target is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if target <> auth.uid() and not (public.is_admin() or public.instructs_student(target)) then
    raise exception 'not allowed to read this student dashboard' using errcode = 'insufficient_privilege';
  end if;
  select coalesce(sum(points), 0)::bigint into my_total from public.point_transactions where student_id = target;
  -- global standing: dense rank over every active student's total
  with totals as (
    select p.id as sid, coalesce(sum(pt.points), 0)::bigint as total
    from public.profiles p
    left join public.point_transactions pt on pt.student_id = p.id
    where p.is_active and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
    group by p.id
  )
  select coalesce((select 1 + count(distinct x.total) from totals x
                    where x.total > coalesce((select total from totals where sid = target), 0)), 0),
         (select count(*) from totals)
    into grank, gcount;

  select jsonb_build_object(
    'student_id', target,
    'full_name', (select full_name from public.profiles where id = target),
    'total_points', my_total,
    'global', jsonb_build_object('rank', coalesce(grank, 0), 'total_students', coalesce(gcount, 0), 'points', my_total),
    'attendance', coalesce((
      select jsonb_build_object(
        'present', count(*) filter (where a.status = 'present'),
        'late', count(*) filter (where a.status = 'late'),
        'absent', count(*) filter (where a.status = 'absent'),
        'excused', count(*) filter (where a.status = 'excused'),
        'marked', count(a.id),
        'rate', round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1))
      from public.attendance_records a where a.student_id = target), '{}'::jsonb),
    'tracks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'track_id', t.id, 'title', t.title,
        'points', coalesce((select sum(pt.points) from public.point_transactions pt where pt.student_id = target and pt.track_id = t.id), 0),
        'rank', coalesce((
          select 1 + count(distinct other.total) from (
            select pt.student_id, sum(pt.points) as total
            from public.point_transactions pt
            join public.track_enrollments te2 on te2.student_id = pt.student_id and te2.track_id = t.id and te2.status in ('active','completed')
            where pt.track_id = t.id group by pt.student_id) other
          where other.total > coalesce((select sum(pt2.points) from public.point_transactions pt2 where pt2.student_id = target and pt2.track_id = t.id), 0)), 0),
        'total_students', (select count(*) from public.track_enrollments te3 where te3.track_id = t.id and te3.status in ('active','completed')),
        'attendance', coalesce((
          select jsonb_build_object(
            'present', count(*) filter (where a.status = 'present'),
            'late', count(*) filter (where a.status = 'late'),
            'absent', count(*) filter (where a.status = 'absent'),
            'excused', count(*) filter (where a.status = 'excused'),
            'marked', count(a.id),
            'rate', round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(a.id), 0), 1))
          from public.attendance_records a where a.student_id = target and a.track_id = t.id), '{}'::jsonb)
      ) order by t.title)
      from public.tracks t
      join public.track_enrollments te on te.track_id = t.id
      where te.student_id = target and te.status in ('active', 'completed')), '[]'::jsonb),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'award_id', sb.id, 'badge_id', b.id, 'name', b.name, 'description', b.description, 'icon', b.icon,
        'criteria', b.criteria, 'track_id', b.track_id, 'track_title', t.title,
        'awarded_at', sb.awarded_at, 'note', sb.note, 'repeatable', b.is_repeatable)
        order by sb.awarded_at desc)
      from public.student_badges sb
      join public.badges b on b.id = sb.badge_id
      left join public.tracks t on t.id = b.track_id
      where sb.student_id = target), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'points', x.points, 'source_type', x.source_type, 'reason', x.reason,
        'track_id', x.track_id, 'track_title', t.title, 'created_at', x.created_at)
        order by x.created_at desc)
      from (select * from public.point_transactions where student_id = target order by created_at desc limit 10) x
      left join public.tracks t on t.id = x.track_id), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- =====================================================================================================
-- 6. Privileges and policies
-- =====================================================================================================

-- Definitions are managed through the functions above only; direct writes are gone for clients.
revoke insert, update, delete on public.badges from authenticated, anon;
revoke insert, update, delete on public.point_rules from authenticated, anon;

-- An admin views attendance platform-wide, not only in tracks they manage.
drop policy attendance_records_select on public.attendance_records;
create policy attendance_records_select on public.attendance_records for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or public.can_manage_track(track_id));

-- Staff of a track see the badges defined for it; everyone sees the platform-wide ones.
drop policy badges_select on public.badges;
create policy badges_select on public.badges for select to authenticated using (
  is_admin() or (track_id is not null and public.can_manage_track(track_id)) or (is_active and (track_id is null or public.can_access_track(track_id)))
);

-- A student sees their own awards; staff see the awards of the students they teach.
drop policy student_badges_select on public.student_badges;
create policy student_badges_select on public.student_badges for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or public.instructs_student(student_id)
);

revoke all on function
  public.guard_attendance_session(), public.guard_attendance_points(), public.set_badge_repeatable(),
  public.sync_attendance_points(uuid), public.attendance_rule(uuid, public.attendance_status),
  public.award_points(uuid, uuid, uuid, integer, text, uuid, text), public.save_point_rule(uuid, text, text, text, integer, uuid, boolean),
  public.set_point_rule_active(uuid, boolean), public.reverse_point_transaction(uuid, text),
  public.save_badge(uuid, text, text, text, text, text, uuid, boolean, boolean)
from public, anon;

revoke all on function
  public.record_attendance(uuid, jsonb, boolean), public.attendance_roster(uuid),
  public.attendance_history(uuid, uuid, integer, integer), public.attendance_summary(uuid, uuid),
  public.track_attendance_overview(uuid),
  public.track_students(uuid), public.leaderboard(uuid, integer, integer), public.my_rank(uuid),
  public.award_badge(uuid, uuid, text), public.revoke_badge(uuid, text), public.student_gamification(uuid)
from public, anon;

grant execute on function
  public.record_attendance(uuid, jsonb, boolean), public.attendance_roster(uuid),
  public.attendance_history(uuid, uuid, integer, integer), public.attendance_summary(uuid, uuid),
  public.track_attendance_overview(uuid),
  public.track_students(uuid), public.leaderboard(uuid, integer, integer), public.my_rank(uuid),
  public.award_points(uuid, uuid, uuid, integer, text, uuid, text), public.award_badge(uuid, uuid, text),
  public.revoke_badge(uuid, text), public.student_gamification(uuid),
  public.save_point_rule(uuid, text, text, text, integer, uuid, boolean), public.set_point_rule_active(uuid, boolean),
  public.reverse_point_transaction(uuid, text), public.save_badge(uuid, text, text, text, text, text, uuid, boolean, boolean)
to authenticated;
