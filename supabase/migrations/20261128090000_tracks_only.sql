-- Architecture change: remove the Courses concept. A Track is now the only learning unit.
--   Track -> instructors, students, sessions (-> materials, attendance), assignments, points.
-- Strategy (reviewed and approved by the owner):
--   * Never modifies an already-applied migration; this is one new, version-controlled migration.
--   * Safety guard first: aborts if any course-related table holds rows, so real data is never dropped silently.
--     (Users, profiles, roles and auth records are never touched.)
--   * Tables that keep their meaning are altered in place; tables that only existed for courses are dropped.
--   * Every RLS policy, helper function, RPC, index and audit trigger that mentioned courses is replaced.

-- 0. Safety guard ---------------------------------------------------------------------------------
do $$
declare n bigint;
begin
  select (select count(*) from public.courses) + (select count(*) from public.course_instructors)
       + (select count(*) from public.course_enrollments) + (select count(*) from public.enrollment_requests)
       + (select count(*) from public.course_modules) + (select count(*) from public.learning_materials)
       + (select count(*) from public.assignments) + (select count(*) from public.submissions)
       + (select count(*) from public.course_sessions) + (select count(*) from public.attendance_records)
       + (select count(*) from public.point_rules where course_id is not null)
       + (select count(*) from public.point_transactions where course_id is not null)
       + (select count(*) from public.announcements where course_id is not null)
  into n;
  if n > 0 then
    raise exception 'tracks_only migration aborted: % course-related rows exist. Map them to tracks first.', n;
  end if;
end $$;

-- 1. Drop every policy on the affected tables (recreated below against tracks) ---------------------
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in (
             'profiles','tracks','courses','course_instructors','course_enrollments','enrollment_requests',
             'course_modules','learning_materials','assignments','assignment_attachments','submissions',
             'submission_files','submission_feedback','grades','course_sessions','attendance_records',
             'point_rules','point_transactions','student_badges','announcements')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- 2. Tracks: status replaces is_active --------------------------------------------------------------
create type public.track_status as enum ('draft', 'published', 'archived');
alter table public.tracks add column status public.track_status not null default 'draft';
update public.tracks set status = case when is_active then 'published'::public.track_status else 'archived'::public.track_status end;
alter table public.tracks drop column is_active;
create index tracks_status_idx on public.tracks (status);

-- 3. Alter tables that keep their meaning (all were empty, enforced by the guard) -----------------------
-- enrollment_requests: course_id -> track_id
alter table public.enrollment_requests drop column course_id cascade;
alter table public.enrollment_requests add column track_id uuid not null references public.tracks (id) on delete cascade;
create unique index enrollment_requests_pending_key on public.enrollment_requests (track_id, student_id) where status = 'pending';
create index enrollment_requests_track_idx on public.enrollment_requests (track_id);

-- sessions: course_sessions -> track_sessions with a dynamic, reorderable session number
create type public.session_status as enum ('active', 'archived');
alter table public.course_sessions rename to track_sessions;
alter trigger course_sessions_set_updated_at on public.track_sessions rename to track_sessions_set_updated_at;
alter table public.track_sessions rename constraint course_sessions_time_check to track_sessions_time_check;
alter table public.track_sessions drop column course_id cascade;
alter table public.track_sessions add column track_id uuid not null references public.tracks (id) on delete restrict;
alter table public.track_sessions add column session_number integer not null check (session_number > 0);
alter table public.track_sessions add column status public.session_status not null default 'active';
alter table public.track_sessions add constraint track_sessions_id_track_key unique (id, track_id);
alter table public.track_sessions add constraint track_sessions_number_key unique (track_id, session_number) deferrable initially immediate;
create index track_sessions_track_idx on public.track_sessions (track_id, session_number);

-- assignments: belong to a track, optionally linked to one session of that same track
alter table public.assignments drop column course_id cascade;
alter table public.assignments drop column module_id cascade;
alter table public.assignments add column track_id uuid not null references public.tracks (id) on delete restrict;
alter table public.assignments add column session_id uuid;
alter table public.assignments add constraint assignments_id_track_key unique (id, track_id);
alter table public.assignments add constraint assignments_session_fk foreign key (session_id, track_id)
  references public.track_sessions (id, track_id) on delete restrict;   -- the session must belong to the same track
create index assignments_track_idx on public.assignments (track_id, due_at);
create index assignments_session_idx on public.assignments (session_id);

-- attendance: Track + Session + Student + responsible instructor
alter table public.attendance_records add column track_id uuid references public.tracks (id) on delete restrict;
alter table public.attendance_records add column instructor_id uuid references public.profiles (id) on delete set null;
update public.attendance_records a set track_id = s.track_id from public.track_sessions s where s.id = a.session_id;
alter table public.attendance_records alter column track_id set not null;
create index attendance_records_track_idx on public.attendance_records (track_id);

-- points, rules and announcements: course_id -> track_id (nullable = platform-wide)
alter table public.point_rules drop column course_id cascade;
alter table public.point_rules add column track_id uuid references public.tracks (id) on delete cascade;
create index point_rules_track_idx on public.point_rules (track_id);
alter table public.point_transactions drop column course_id cascade;
alter table public.point_transactions add column track_id uuid references public.tracks (id) on delete restrict;
create index point_transactions_track_idx on public.point_transactions (track_id);
alter table public.announcements drop column course_id cascade;
alter table public.announcements add column track_id uuid references public.tracks (id) on delete cascade;
create index announcements_track_idx on public.announcements (track_id, published_at desc);

-- 4. Drop course-only tables, helpers, RPCs and types ------------------------------------------------
drop table public.learning_materials;
drop table public.course_modules;
drop table public.course_instructors;
drop table public.course_enrollments;
drop table public.courses;
drop function public.check_course_instructor_role();
drop function public.is_course_instructor(uuid);
drop function public.can_manage_course(uuid);
drop function public.is_enrolled(uuid);
drop function public.can_access_course(uuid);
drop function public.course_of_assignment(uuid);
drop function public.course_of_submission(uuid);
drop function public.course_of_session(uuid);
drop function public.enroll_student(uuid, uuid);
drop function public.set_enrollment_status(uuid, uuid, public.enrollment_status);
drop function public.assign_instructor(uuid, uuid);
drop function public.award_points(uuid, uuid, uuid, integer, text, uuid, text);
drop type public.course_status;
drop type public.material_type;

-- 5. New Track tables --------------------------------------------------------------------------------
-- An instructor teaches exactly one track (unique instructor_id); a track can have several instructors.
create table public.track_instructors (
  id            uuid primary key default gen_random_uuid(),
  track_id      uuid not null references public.tracks (id) on delete cascade,
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by   uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint track_instructors_key unique (track_id, instructor_id),
  constraint track_instructors_one_track_per_instructor unique (instructor_id)
);
create index track_instructors_track_idx on public.track_instructors (track_id);

-- A student can be enrolled in many tracks.
create table public.track_enrollments (
  id          uuid primary key default gen_random_uuid(),
  track_id    uuid not null references public.tracks (id) on delete restrict,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  status      public.enrollment_status not null default 'active',
  enrolled_by uuid references public.profiles (id) on delete set null,
  enrolled_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint track_enrollments_key unique (track_id, student_id)
);
create index track_enrollments_student_idx on public.track_enrollments (student_id, status);
create trigger track_enrollments_set_updated_at before update on public.track_enrollments
  for each row execute function public.set_updated_at();

-- Materials belong to a session (and therefore to exactly one track).
create type public.material_type as enum
  ('pdf', 'powerpoint', 'word', 'video', 'youtube', 'onedrive', 'external_link', 'attachment');
create table public.learning_materials (
  id            uuid primary key default gen_random_uuid(),
  track_id      uuid not null references public.tracks (id) on delete restrict,
  session_id    uuid not null,
  title         text not null check (char_length(title) between 1 and 200),
  description   text,
  material_type public.material_type not null default 'pdf',
  url           text check (url is null or url ~* '^https?://'),
  storage_path  text,
  position      integer not null default 0 check (position >= 0),
  is_published  boolean not null default false,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint learning_materials_source_check check (url is not null or storage_path is not null),
  constraint learning_materials_link_check check (material_type not in ('youtube', 'onedrive', 'external_link') or url is not null),
  constraint learning_materials_session_fk foreign key (session_id, track_id)
    references public.track_sessions (id, track_id) on delete restrict
);
create index learning_materials_session_idx on public.learning_materials (session_id, position);
create index learning_materials_track_idx on public.learning_materials (track_id);
create trigger learning_materials_set_updated_at before update on public.learning_materials
  for each row execute function public.set_updated_at();

-- 6. Helper functions (all SECURITY DEFINER, pinned search_path) -----------------------------------------
create function public.is_track_instructor(_track uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_instructor() and exists (
    select 1 from public.track_instructors ti where ti.track_id = _track and ti.instructor_id = auth.uid());
$$;
create function public.can_manage_track(_track uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_admin() or public.is_track_instructor(_track) $$;
create function public.is_enrolled_in_track(_track uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.track_enrollments te
    where te.track_id = _track and te.student_id = auth.uid() and te.status in ('active', 'completed'));
$$;
create function public.can_access_track(_track uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.can_manage_track(_track) or public.is_enrolled_in_track(_track) $$;
create or replace function public.instructs_student(_student uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_instructor() and exists (
    select 1 from public.track_instructors ti
    join public.track_enrollments te on te.track_id = ti.track_id
    where ti.instructor_id = auth.uid() and te.student_id = _student);
$$;
create or replace function public.studies_with_instructor(_instructor uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.track_enrollments te
    join public.track_instructors ti on ti.track_id = te.track_id
    where te.student_id = auth.uid() and te.status in ('active', 'completed') and ti.instructor_id = _instructor);
$$;
create function public.track_of_assignment(_assignment uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select track_id from public.assignments where id = _assignment $$;
create function public.track_of_submission(_submission uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select a.track_id from public.submissions s join public.assignments a on a.id = s.assignment_id where s.id = _submission $$;
create function public.track_of_session(_session uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select track_id from public.track_sessions where id = _session $$;
create function public.try_uuid(_t text)
returns uuid language plpgsql immutable set search_path = ''
as $$ begin return _t::uuid; exception when others then return null; end $$;

-- 7. Triggers ------------------------------------------------------------------------------------------------
create function public.check_track_instructor_role()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles where user_id = new.instructor_id and role = 'instructor') then
    raise exception 'user % does not have the instructor role', new.instructor_id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger track_instructors_check_role before insert or update of instructor_id on public.track_instructors
  for each row execute function public.check_track_instructor_role();
create trigger track_enrollments_check_role before insert or update of student_id on public.track_enrollments
  for each row execute function public.check_enrollment_student_role();

-- A row can never be moved to another track (keeps sessions, materials, assignments and attendance independent per track).
create function public.forbid_track_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.track_id is distinct from old.track_id then
    raise exception 'track_id is immutable' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger track_sessions_track_immutable before update on public.track_sessions for each row execute function public.forbid_track_change();
create trigger assignments_track_immutable before update on public.assignments for each row execute function public.forbid_track_change();
create trigger learning_materials_track_immutable before update on public.learning_materials for each row execute function public.forbid_track_change();

-- Session number defaults to the next free number (sessions are dynamic: there is no maximum).
create function public.set_session_number()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.session_number is null then
    select coalesce(max(session_number), 0) + 1 into new.session_number from public.track_sessions where track_id = new.track_id;
  end if;
  return new;
end;
$$;
-- NOT NULL is checked after BEFORE triggers, so a client may omit session_number.
alter table public.track_sessions alter column session_number drop not null;
create trigger track_sessions_number before insert on public.track_sessions
  for each row execute function public.set_session_number();
create function public.require_session_number()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.session_number is null then raise exception 'session_number is required' using errcode = 'not_null_violation'; end if;
  return new;
end;
$$;
create trigger track_sessions_number_required before insert or update on public.track_sessions
  for each row execute function public.require_session_number();

-- Attendance: track and responsible instructor come from the session / caller, never from the client.
drop trigger attendance_records_enrollment on public.attendance_records;
drop function public.enforce_attendance_enrollment();
create function public.enforce_attendance_enrollment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare tid uuid;
begin
  select track_id into tid from public.track_sessions where id = new.session_id;
  if tid is null or not exists (
    select 1 from public.track_enrollments te
    where te.track_id = tid and te.student_id = new.student_id and te.status in ('active', 'completed')
  ) then
    raise exception 'student is not enrolled in the track of this session' using errcode = 'check_violation';
  end if;
  new.track_id := tid;
  return new;
end;
$$;
create trigger attendance_records_enrollment before insert or update of session_id, student_id on public.attendance_records
  for each row execute function public.enforce_attendance_enrollment();

create or replace function public.enforce_submission_rules()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
begin
  select * into a from public.assignments where id = new.assignment_id;
  if tg_op = 'INSERT' then
    if not a.is_published then
      raise exception 'assignment is not published' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.track_enrollments te
                   where te.track_id = a.track_id and te.student_id = new.student_id and te.status = 'active') then
      raise exception 'student is not actively enrolled in this track' using errcode = 'check_violation';
    end if;
    new.submitted_at := now();
  else
    if new.assignment_id <> old.assignment_id or new.student_id <> old.student_id then
      raise exception 'assignment_id and student_id are immutable' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.grades g where g.submission_id = old.id) then
      raise exception 'submission is already graded and locked' using errcode = 'check_violation';
    end if;
    new.submitted_at := old.submitted_at;
  end if;
  if a.due_at is not null and now() > a.due_at and not a.allow_late then
    raise exception 'deadline passed and late submissions are not allowed' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Audit trail for the new tables
create trigger audit_track_instructors after insert or update or delete on public.track_instructors
  for each row execute function public.audit_row_change();
create trigger audit_track_enrollments after insert or update or delete on public.track_enrollments
  for each row execute function public.audit_row_change();
create trigger audit_track_sessions after insert or update or delete on public.track_sessions
  for each row execute function public.audit_row_change();

-- 8. RPCs ---------------------------------------------------------------------------------------------------
create function public.enroll_student(_track uuid, _student uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare eid uuid;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  insert into public.track_enrollments (track_id, student_id, status, enrolled_by)
  values (_track, _student, 'active', auth.uid())
  on conflict (track_id, student_id) do update set status = 'active', enrolled_by = auth.uid()
  returning id into eid;
  perform public.notify_user(_student, 'enrollment', 'You were enrolled in a track', null, '/tracks/' || _track);
  return eid;
end;
$$;

create function public.set_enrollment_status(_track uuid, _student uuid, _status public.enrollment_status)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  update public.track_enrollments set status = _status where track_id = _track and student_id = _student;
  if not found then raise exception 'enrollment not found' using errcode = 'no_data_found'; end if;
end;
$$;

create function public.assign_instructor(_track uuid, _instructor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from public.track_instructors where instructor_id = _instructor and track_id <> _track) then
    raise exception 'this instructor already teaches another track; unassign them first' using errcode = 'unique_violation';
  end if;
  insert into public.track_instructors (track_id, instructor_id, assigned_by)
  values (_track, _instructor, auth.uid()) on conflict (track_id, instructor_id) do nothing;
end;
$$;

create function public.unassign_instructor(_track uuid, _instructor uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  delete from public.track_instructors where track_id = _track and instructor_id = _instructor;
  if not found then raise exception 'assignment not found' using errcode = 'no_data_found'; end if;
end;
$$;

create or replace function public.decide_enrollment_request(_request uuid, _approve boolean, _note text default null)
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
    insert into public.track_enrollments (track_id, student_id, status, enrolled_by)
    values (r.track_id, r.student_id, 'active', auth.uid())
    on conflict (track_id, student_id) do update set status = 'active', enrolled_by = auth.uid();
  end if;
  perform public.notify_user(r.student_id, 'enrollment_request',
    case when _approve then 'Enrollment request approved' else 'Enrollment request rejected' end, _note,
    '/tracks/' || r.track_id);
end;
$$;

create or replace function public.grade_submission(_submission uuid, _score numeric, _feedback text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  tid uuid := public.track_of_submission(_submission);
  sid uuid;
  gid uuid;
begin
  if tid is null then raise exception 'submission not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to grade this submission' using errcode = 'insufficient_privilege'; end if;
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
create or replace function public.record_attendance(_session uuid, _records jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  tid uuid := public.track_of_session(_session);
  n integer := 0;
  rec jsonb;
  resp uuid;
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to manage attendance for this track' using errcode = 'insufficient_privilege'; end if;
  if jsonb_typeof(_records) <> 'array' then raise exception '_records must be a JSON array' using errcode = 'invalid_parameter_value'; end if;
  -- responsible instructor: the caller when they are the track's instructor, otherwise the track's earliest-assigned instructor
  if public.is_track_instructor(tid) then
    resp := auth.uid();
  else
    select instructor_id into resp from public.track_instructors where track_id = tid order by created_at limit 1;
  end if;
  for rec in select * from jsonb_array_elements(_records) loop
    insert into public.attendance_records (session_id, student_id, status, note, marked_by, instructor_id)
    values (_session, (rec ->> 'student_id')::uuid, (rec ->> 'status')::public.attendance_status, rec ->> 'note', auth.uid(), resp)
    on conflict (session_id, student_id)
    do update set status = excluded.status, note = excluded.note, marked_by = excluded.marked_by,
                  instructor_id = excluded.instructor_id, marked_at = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Points: unified ledger. _track is null for platform-wide awards. Typical source_type values:
-- 'assignment', 'attendance', 'participation', 'achievement', 'manual'.
create function public.award_points(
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
  if _track is not null and not exists (
      select 1 from public.track_enrollments where track_id = _track and student_id = _student and status in ('active','completed')) then
    raise exception 'student is not enrolled in that track' using errcode = 'check_violation';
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
  values (_student, _track, _rule, pts, stype, _source_id, _reason, auth.uid())
  on conflict do nothing
  returning id into tid;
  if tid is null then
    raise exception 'duplicate award for the same source event' using errcode = 'unique_violation';
  end if;
  perform public.notify_user(_student, 'points', 'You received ' || pts || ' points', _reason, null);
  return tid;
end;
$$;

-- Reorder: _ordered must list every session of the track exactly once; numbers become 1..n.
create function public.reorder_sessions(_track uuid, _ordered uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare total integer;
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to manage this track' using errcode = 'insufficient_privilege'; end if;
  select count(*) into total from public.track_sessions where track_id = _track;
  if coalesce(array_length(_ordered, 1), 0) <> total
     or (select count(distinct x) from unnest(_ordered) x) <> total
     or exists (select 1 from unnest(_ordered) x where not exists (select 1 from public.track_sessions s where s.id = x and s.track_id = _track))
  then
    raise exception 'the list must contain every session of this track exactly once' using errcode = 'invalid_parameter_value';
  end if;
  set constraints public.track_sessions_number_key deferred;
  update public.track_sessions s set session_number = o.n
  from unnest(_ordered) with ordinality as o(id, n) where s.id = o.id;
end;
$$;

-- Leaderboards: global (_track null) or per track. Names and totals only.
create function public.leaderboard(_track uuid default null, _limit integer default 50)
returns table (rank bigint, student_id uuid, full_name text, total_points bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if _track is not null and not public.can_access_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    select dense_rank() over (order by t.total desc), t.sid, t.name, t.total
    from (
      select p.id as sid, p.full_name as name, coalesce(sum(pt.points), 0)::bigint as total
      from public.profiles p
      left join public.point_transactions pt on pt.student_id = p.id and (_track is null or pt.track_id = _track)
      where p.is_active
        and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'student')
        and (_track is null or exists (select 1 from public.track_enrollments te where te.track_id = _track and te.student_id = p.id and te.status in ('active','completed')))
      group by p.id, p.full_name
    ) t
    order by 1, t.name
    limit greatest(least(coalesce(_limit, 50), 500), 1);
end;
$$;

-- Track statistics: admins see every track, an instructor sees their own.
create function public.get_track_stats(_track uuid default null)
returns table (track_id uuid, title text, status public.track_status, instructors bigint, students bigint,
               sessions bigint, assignments bigint, submissions bigint, attendance_rate numeric, total_points bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_admin() or public.is_instructor()) then
    raise exception 'not allowed' using errcode = 'insufficient_privilege';
  end if;
  return query
    select t.id, t.title, t.status,
      (select count(*) from public.track_instructors ti where ti.track_id = t.id),
      (select count(*) from public.track_enrollments te where te.track_id = t.id and te.status = 'active'),
      (select count(*) from public.track_sessions s where s.track_id = t.id and s.status = 'active'),
      (select count(*) from public.assignments a where a.track_id = t.id),
      (select count(*) from public.submissions sb join public.assignments a on a.id = sb.assignment_id where a.track_id = t.id),
      (select round(100.0 * count(*) filter (where ar.status in ('present','late')) / nullif(count(*), 0), 1)
         from public.attendance_records ar where ar.track_id = t.id),
      (select coalesce(sum(pt.points), 0)::bigint from public.point_transactions pt where pt.track_id = t.id)
    from public.tracks t
    where (_track is null or t.id = _track) and public.can_manage_track(t.id)
    order by t.title;
end;
$$;

-- 9. RLS policies --------------------------------------------------------------------------------------------
alter table public.track_instructors enable row level security;
alter table public.track_enrollments enable row level security;
alter table public.learning_materials enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or public.is_admin() or public.instructs_student(id) or public.studies_with_instructor(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_admin on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- tracks: published tracks are the catalog (students can request them); drafts/archived only to members/admin.
create policy tracks_select on public.tracks for select to authenticated using (
  status = 'published' or public.can_access_track(id));
create policy tracks_admin_write on public.tracks for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy track_instructors_select on public.track_instructors for select to authenticated using (
  instructor_id = auth.uid() or public.can_access_track(track_id));
create policy track_enrollments_select on public.track_enrollments for select to authenticated using (
  student_id = auth.uid() or public.can_manage_track(track_id));

create policy enrollment_requests_select on public.enrollment_requests for select to authenticated using (
  student_id = auth.uid() or public.is_admin());
create policy enrollment_requests_insert on public.enrollment_requests for insert to authenticated with check (
  student_id = auth.uid() and status = 'pending' and decided_by is null and decided_at is null
  and not public.is_enrolled_in_track(track_id)
  and exists (select 1 from public.tracks t where t.id = track_id and t.status = 'published')
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.profile_completed_at is not null));

-- sessions: staff of the track manage them; enrolled students see non-archived ones
create policy track_sessions_select on public.track_sessions for select to authenticated using (
  public.can_manage_track(track_id) or (status = 'active' and public.is_enrolled_in_track(track_id)));
create policy track_sessions_write on public.track_sessions for all to authenticated
  using (public.can_manage_track(track_id)) with check (public.can_manage_track(track_id));

create policy learning_materials_select on public.learning_materials for select to authenticated using (
  public.can_manage_track(track_id) or (is_published and public.is_enrolled_in_track(track_id)));
create policy learning_materials_write on public.learning_materials for all to authenticated
  using (public.can_manage_track(track_id)) with check (public.can_manage_track(track_id));

create policy assignments_select on public.assignments for select to authenticated using (
  public.can_manage_track(track_id) or (is_published and public.is_enrolled_in_track(track_id)));
create policy assignments_write on public.assignments for all to authenticated
  using (public.can_manage_track(track_id)) with check (public.can_manage_track(track_id));

create policy assignment_attachments_select on public.assignment_attachments for select to authenticated using (
  public.can_manage_track(public.track_of_assignment(assignment_id))
  or (public.assignment_is_published(assignment_id) and public.is_enrolled_in_track(public.track_of_assignment(assignment_id))));
create policy assignment_attachments_write on public.assignment_attachments for all to authenticated
  using (public.can_manage_track(public.track_of_assignment(assignment_id)))
  with check (public.can_manage_track(public.track_of_assignment(assignment_id)));

create policy submissions_select on public.submissions for select to authenticated using (
  student_id = auth.uid() or public.can_manage_track(public.track_of_assignment(assignment_id)));
create policy submissions_insert on public.submissions for insert to authenticated with check (student_id = auth.uid());
create policy submissions_update on public.submissions for update to authenticated
  using (student_id = auth.uid()) with check (student_id = auth.uid());

create policy submission_files_select on public.submission_files for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));
create policy submission_files_insert on public.submission_files for insert to authenticated with check (
  public.owns_submission(submission_id));
create policy submission_files_delete on public.submission_files for delete to authenticated using (
  public.owns_submission(submission_id));

create policy submission_feedback_select on public.submission_feedback for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));
create policy submission_feedback_insert on public.submission_feedback for insert to authenticated with check (
  author_id = auth.uid() and public.can_manage_track(public.track_of_submission(submission_id)));

create policy grades_select on public.grades for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));

create policy attendance_records_select on public.attendance_records for select to authenticated using (
  student_id = auth.uid() or public.can_manage_track(track_id));

create policy point_rules_select on public.point_rules for select to authenticated using (
  public.is_admin() or (is_active and (track_id is null or public.can_access_track(track_id))));
create policy point_rules_admin_write on public.point_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy point_transactions_select on public.point_transactions for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or (track_id is not null and public.is_track_instructor(track_id)));
create policy student_badges_select on public.student_badges for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or public.instructs_student(student_id));

create policy announcements_select on public.announcements for select to authenticated using (
  (track_id is not null and public.can_manage_track(track_id))
  or public.is_admin()
  or (is_published and published_at <= now() and (expires_at is null or expires_at > now())
      and (track_id is null or public.is_enrolled_in_track(track_id))));
create policy announcements_insert on public.announcements for insert to authenticated with check (
  author_id = auth.uid() and ((track_id is null and public.is_admin()) or (track_id is not null and public.can_manage_track(track_id))));
create policy announcements_update on public.announcements for update to authenticated
  using ((track_id is null and public.is_admin()) or (track_id is not null and public.can_manage_track(track_id)))
  with check ((track_id is null and public.is_admin()) or (track_id is not null and public.can_manage_track(track_id)));
create policy announcements_delete on public.announcements for delete to authenticated using (
  (track_id is null and public.is_admin()) or (track_id is not null and public.can_manage_track(track_id)));

-- 10. Privileges (default-deny, then grant the minimum) ----------------------------------------------------------
revoke all on public.track_instructors, public.track_enrollments, public.learning_materials from anon, authenticated, public;
grant select on public.track_instructors, public.track_enrollments to authenticated;   -- writes via RPC only
grant select, insert, update, delete on public.learning_materials to authenticated;     -- RLS-checked
grant select, insert, update, delete on public.track_sessions to authenticated;

revoke all on function
  public.is_track_instructor(uuid), public.can_manage_track(uuid), public.is_enrolled_in_track(uuid), public.can_access_track(uuid),
  public.instructs_student(uuid), public.studies_with_instructor(uuid),
  public.track_of_assignment(uuid), public.track_of_submission(uuid), public.track_of_session(uuid), public.try_uuid(text),
  public.check_track_instructor_role(), public.forbid_track_change(), public.set_session_number(), public.require_session_number(),
  public.enforce_attendance_enrollment(),
  public.enroll_student(uuid, uuid), public.set_enrollment_status(uuid, uuid, public.enrollment_status),
  public.assign_instructor(uuid, uuid), public.unassign_instructor(uuid, uuid),
  public.decide_enrollment_request(uuid, boolean, text), public.grade_submission(uuid, numeric, text),
  public.record_attendance(uuid, jsonb), public.award_points(uuid, uuid, uuid, integer, text, uuid, text),
  public.reorder_sessions(uuid, uuid[]), public.leaderboard(uuid, integer), public.get_track_stats(uuid)
  from public, anon, authenticated;
grant execute on function
  public.is_track_instructor(uuid), public.can_manage_track(uuid), public.is_enrolled_in_track(uuid), public.can_access_track(uuid),
  public.instructs_student(uuid), public.studies_with_instructor(uuid),
  public.track_of_assignment(uuid), public.track_of_submission(uuid), public.track_of_session(uuid), public.try_uuid(text),
  public.enroll_student(uuid, uuid), public.set_enrollment_status(uuid, uuid, public.enrollment_status),
  public.assign_instructor(uuid, uuid), public.unassign_instructor(uuid, uuid),
  public.decide_enrollment_request(uuid, boolean, text), public.grade_submission(uuid, numeric, text),
  public.record_attendance(uuid, jsonb), public.award_points(uuid, uuid, uuid, integer, text, uuid, text),
  public.reorder_sessions(uuid, uuid[]), public.leaderboard(uuid, integer), public.get_track_stats(uuid)
  to authenticated;
