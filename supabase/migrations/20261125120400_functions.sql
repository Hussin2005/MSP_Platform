-- Phase 2 / migration 5: secure RPCs for sensitive operations.
-- All run as SECURITY DEFINER with a pinned search_path and check the caller via auth.uid(); each is one transaction.

create function public.notify_user(_user uuid, _type text, _title text, _body text default null, _link text default null)
returns void language sql security definer set search_path = ''
as $$ insert into public.notifications (user_id, type, title, body, link) values (_user, _type, _title, _body, _link) $$;

-- Roles -------------------------------------------------------------------
create function public.grant_role(_user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  insert into public.user_roles (user_id, role, granted_by) values (_user, _role, auth.uid())
  on conflict (user_id, role) do nothing;
end;
$$;

create function public.revoke_role(_user uuid, _role public.app_role)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _role = 'admin' and (select count(*) from public.user_roles where role = 'admin') <= 1 then
    raise exception 'cannot remove the last admin' using errcode = 'check_violation';
  end if;
  delete from public.user_roles where user_id = _user and role = _role;
end;
$$;

create function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _user = auth.uid() and not _active then raise exception 'admins cannot deactivate themselves' using errcode = 'check_violation'; end if;
  update public.profiles set is_active = _active where id = _user;
end;
$$;

-- One-time bootstrap of the first admin. NOT callable by app users (only the database owner / service role).
create function public.bootstrap_first_admin(_email text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid;
begin
  if exists (select 1 from public.user_roles where role = 'admin') then
    raise exception 'an admin already exists' using errcode = 'check_violation';
  end if;
  select id into uid from auth.users where lower(email) = lower(_email);
  if uid is null then raise exception 'no auth user with that email'; end if;
  insert into public.user_roles (user_id, role) values (uid, 'admin') on conflict do nothing;
  return uid;
end;
$$;

-- Enrollment --------------------------------------------------------------
create function public.enroll_student(_course uuid, _student uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare eid uuid;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  insert into public.course_enrollments (course_id, student_id, status, enrolled_by)
  values (_course, _student, 'active', auth.uid())
  on conflict (course_id, student_id) do update set status = 'active', enrolled_by = auth.uid()
  returning id into eid;
  perform public.notify_user(_student, 'enrollment', 'You were enrolled in a course', null, '/courses/' || _course);
  return eid;
end;
$$;

create function public.set_enrollment_status(_course uuid, _student uuid, _status public.enrollment_status)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  update public.course_enrollments set status = _status where course_id = _course and student_id = _student;
  if not found then raise exception 'enrollment not found' using errcode = 'no_data_found'; end if;
end;
$$;

create function public.assign_instructor(_course uuid, _instructor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  insert into public.course_instructors (course_id, instructor_id, assigned_by)
  values (_course, _instructor, auth.uid()) on conflict (course_id, instructor_id) do nothing;
end;
$$;

create function public.decide_enrollment_request(_request uuid, _approve boolean, _note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.enrollment_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  select * into r from public.enrollment_requests where id = _request for update;
  if not found then raise exception 'request not found' using errcode = 'no_data_found'; end if;
  if r.status <> 'pending' then raise exception 'request already decided' using errcode = 'check_violation'; end if;
  update public.enrollment_requests
    set status = case when _approve then 'approved'::public.request_status else 'rejected'::public.request_status end,
        decided_by = auth.uid(), decided_at = now(), decision_note = _note
    where id = _request;
  if _approve then
    insert into public.course_enrollments (course_id, student_id, status, enrolled_by)
    values (r.course_id, r.student_id, 'active', auth.uid())
    on conflict (course_id, student_id) do update set status = 'active', enrolled_by = auth.uid();
  end if;
  perform public.notify_user(r.student_id, 'enrollment_request',
    case when _approve then 'Enrollment request approved' else 'Enrollment request rejected' end, _note,
    '/courses/' || r.course_id);
end;
$$;

-- Students may only cancel their own pending request (everything else goes through decide_enrollment_request).
create function public.cancel_enrollment_request(_request uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.enrollment_requests set status = 'cancelled'
  where id = _request and student_id = auth.uid() and status = 'pending';
  if not found then raise exception 'no pending request of yours with that id' using errcode = 'no_data_found'; end if;
end;
$$;

-- Grading -----------------------------------------------------------------
create function public.grade_submission(_submission uuid, _score numeric, _feedback text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  cid uuid := public.course_of_submission(_submission);
  sid uuid;
  gid uuid;
begin
  if cid is null then raise exception 'submission not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_course(cid) then raise exception 'not allowed to grade this submission' using errcode = 'insufficient_privilege'; end if;
  insert into public.grades (submission_id, score, graded_by) values (_submission, _score, auth.uid())
  on conflict (submission_id) do update set score = excluded.score, graded_by = excluded.graded_by, graded_at = now()
  returning id into gid;
  if _feedback is not null and length(trim(_feedback)) > 0 then
    insert into public.submission_feedback (submission_id, author_id, body) values (_submission, auth.uid(), _feedback);
  end if;
  select student_id into sid from public.submissions where id = _submission;
  perform public.notify_user(sid, 'grade', 'Your submission was graded', null, '/submissions/' || _submission);
  return gid;
end;
$$;

-- Attendance: _records = [{"student_id": "...", "status": "present|absent|late|excused", "note": "..."}]
create function public.record_attendance(_session uuid, _records jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  cid uuid := public.course_of_session(_session);
  n integer := 0;
  rec jsonb;
begin
  if cid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_course(cid) then raise exception 'not allowed to manage attendance for this course' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(_records) <> 'array' then raise exception '_records must be a JSON array' using errcode = 'invalid_parameter_value'; end if;
  for rec in select * from jsonb_array_elements(_records) loop
    insert into public.attendance_records (session_id, student_id, status, note, marked_by)
    values (_session, (rec ->> 'student_id')::uuid, (rec ->> 'status')::public.attendance_status, rec ->> 'note', auth.uid())
    on conflict (session_id, student_id)
    do update set status = excluded.status, note = excluded.note, marked_by = excluded.marked_by, marked_at = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Points ------------------------------------------------------------------
-- Rule-based award: points come from the rule; _source_type/_source_id are mandatory (dedupe key).
-- Manual award (no rule): admins any non-zero amount; instructors only up to settings.instructor_manual_points_max (default 0).
create function public.award_points(
  _student uuid, _course uuid, _rule uuid, _points integer,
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
  if not (public.is_admin() or (_course is not null and public.is_course_instructor(_course))) then
    raise exception 'not allowed to award points' using errcode = 'insufficient_privilege';
  end if;
  if _course is not null and not exists (
      select 1 from public.course_enrollments where course_id = _course and student_id = _student and status in ('active','completed')) then
    raise exception 'student is not enrolled in that course' using errcode = 'check_violation';
  end if;
  if _rule is not null then
    select * into r from public.point_rules where id = _rule and is_active;
    if not found then raise exception 'rule not found or inactive' using errcode = 'no_data_found'; end if;
    if r.course_id is not null and r.course_id is distinct from _course then
      raise exception 'rule belongs to another course' using errcode = 'check_violation';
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
  insert into public.point_transactions (student_id, course_id, rule_id, points, source_type, source_id, reason, awarded_by)
  values (_student, _course, _rule, pts, stype, _source_id, _reason, auth.uid())
  on conflict do nothing
  returning id into tid;
  if tid is null then
    raise exception 'duplicate award for the same source event' using errcode = 'unique_violation';
  end if;
  perform public.notify_user(_student, 'points', 'You received ' || pts || ' points', _reason, null);
  return tid;
end;
$$;

create function public.award_badge(_student uuid, _badge uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare bid uuid;
begin
  if not (public.is_admin() or public.instructs_student(_student)) then
    raise exception 'not allowed to award badges' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.badges where id = _badge and is_active) then
    raise exception 'badge not found or inactive' using errcode = 'no_data_found';
  end if;
  insert into public.student_badges (student_id, badge_id, awarded_by) values (_student, _badge, auth.uid())
  returning id into bid;   -- unique(student_id, badge_id) rejects duplicates
  perform public.notify_user(_student, 'badge', 'You earned a new badge', null, null);
  return bid;
end;
$$;

create function public.update_platform_setting(_key text, _value jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  insert into public.platform_settings (key, value, updated_by) values (_key, _value, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
