-- Phase 7: assignments, submissions and evaluation.
--  * an assignment belongs to a Track and may optionally belong to one of its Sessions
--  * students submit through submit_assignment() only (file, text and/or https link); every rule is checked in the database
--  * instructors and admins evaluate through evaluate_submission() only; grades, feedback and points cannot be written directly
--  * grades are separate from gamification points; every grade change is kept in grade_history
--  * points go through one ledger path and are awarded exactly once per submission (later grade changes add a compensating row)
--  * files live in the private "assignment-files" bucket: <track>/<assignment>/instructions/<file> and
--    <track>/<assignment>/submissions/<student>/<file>

create type public.assignment_status as enum ('draft', 'published', 'closed', 'archived');
create type public.evaluation_status as enum ('submitted', 'evaluated');

-- 1. Assignments ------------------------------------------------------------------------------------------------
alter table public.assignments add column instructions text check (instructions is null or char_length(instructions) <= 20000);
alter table public.assignments add column starts_at timestamptz;
alter table public.assignments add column max_points integer not null default 0 check (max_points between 0 and 10000);
alter table public.assignments add column status public.assignment_status not null default 'draft';
alter table public.assignments add column submission_types text[] not null default array['file', 'text', 'link'];
alter table public.assignments add column allowed_extensions text[] not null default array['pdf', 'doc', 'docx', 'ppt', 'pptx', 'zip', 'txt', 'png', 'jpg', 'jpeg'];
alter table public.assignments add column allow_resubmission boolean not null default true;
alter table public.assignments add column published_at timestamptz;
alter table public.assignments add constraint assignments_types_check
  check (cardinality(submission_types) >= 1 and submission_types <@ array['file', 'text', 'link']);
alter table public.assignments add constraint assignments_extensions_check
  check (allowed_extensions <@ array['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'txt', 'zip', 'png', 'jpg', 'jpeg']);
alter table public.assignments add constraint assignments_dates_check check (starts_at is null or due_at is null or starts_at < due_at);
alter table public.assignments add constraint assignments_title_len check (char_length(title) between 1 and 200);
update public.assignments set status = case when is_published then 'published'::public.assignment_status else 'draft'::public.assignment_status end,
  published_at = case when is_published then created_at end;
create index assignments_track_status_idx on public.assignments (track_id, status);

-- The platform-wide ceiling for the points an instructor may attach to one assignment (admins can change it).
insert into public.platform_settings (key, value) values ('assignment_points_max', '100'::jsonb) on conflict (key) do nothing;

-- is_published stays as the "students may see it" flag, derived from status (published and closed are visible).
create function public.enforce_assignment_rules()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare cap integer; best numeric;
begin
  -- legacy flag: setting is_published directly still works and is translated into a status
  if tg_op = 'INSERT' then
    if new.is_published and new.status = 'draft' then new.status := 'published'; end if;
  elsif new.is_published is distinct from old.is_published and new.status = old.status then
    new.status := case when new.is_published then 'published'::public.assignment_status else 'draft'::public.assignment_status end;
  end if;
  new.is_published := new.status in ('published', 'closed');
  if new.is_published and new.published_at is null then new.published_at := now(); end if;
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
  else
    new.created_by := old.created_by;
    new.published_at := coalesce(old.published_at, new.published_at);
    if new.status = 'draft' and old.status <> 'draft' and exists (select 1 from public.submissions where assignment_id = old.id) then
      raise exception 'an assignment with submissions cannot go back to draft. Close or archive it instead' using errcode = 'check_violation';
    end if;
    if (new.max_score is distinct from old.max_score or new.max_points is distinct from old.max_points)
       and exists (select 1 from public.grades g join public.submissions s on s.id = g.submission_id where s.assignment_id = old.id) then
      raise exception 'the maximum grade and points cannot change after submissions have been graded' using errcode = 'check_violation';
    end if;
  end if;
  if new.max_points > 0 and auth.uid() is not null and not public.is_admin() then
    select coalesce((value #>> '{}')::integer, 0) into cap from public.platform_settings where key = 'assignment_points_max';
    if new.max_points > coalesce(cap, 0) then
      raise exception 'max points above the platform limit for instructors (%)', coalesce(cap, 0) using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end;
$$;
create trigger assignments_enforce_rules before insert or update on public.assignments
  for each row execute function public.enforce_assignment_rules();

-- Students of the track are told once, when the assignment is first published.
create function public.notify_assignment_published()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.published_at is not null and (tg_op = 'INSERT' or old.published_at is null) then
    insert into public.notifications (user_id, type, title, body, link)
    select te.student_id, 'assignment', 'New assignment: ' || new.title,
           case when new.due_at is not null then 'Deadline: ' || to_char(new.due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC' end,
           '/student/assignments/' || new.id
    from public.track_enrollments te where te.track_id = new.track_id and te.status = 'active';
  end if;
  return null;
end;
$$;
create trigger assignments_notify_published after insert or update on public.assignments
  for each row execute function public.notify_assignment_published();

-- Only drafts (which cannot have submissions) may be deleted; everything else is closed or archived.
create function public.block_assignment_delete()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.status <> 'draft' then raise exception 'only a draft assignment can be deleted. Archive it instead' using errcode = 'check_violation'; end if;
  return old;
end;
$$;
create trigger assignments_block_delete before delete on public.assignments for each row execute function public.block_assignment_delete();

-- Instructor attachments: stored under <track>/<assignment>/instructions/
alter table public.assignment_attachments add constraint assignment_attachments_size check (size_bytes is null or size_bytes <= 26214400);
create function public.validate_assignment_attachment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare a public.assignments%rowtype;
begin
  select * into a from public.assignments where id = new.assignment_id;
  if split_part(new.storage_path, '/', 1) <> a.track_id::text or split_part(new.storage_path, '/', 2) <> a.id::text
     or split_part(new.storage_path, '/', 3) <> 'instructions' or array_length(string_to_array(new.storage_path, '/'), 1) <> 4
     or new.storage_path ~ '(^|/)\.\.(/|$)' or char_length(new.storage_path) > 400 then
    raise exception 'an attachment must be stored at <track id>/<assignment id>/instructions/<file name>' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger assignment_attachments_validate before insert or update on public.assignment_attachments
  for each row execute function public.validate_assignment_attachment();

-- 2. Submissions ------------------------------------------------------------------------------------------------
alter table public.submissions add column link_url text check (link_url is null or (char_length(link_url) <= 2000 and link_url ~* '^https://[^/\s]+'));
alter table public.submissions add column version integer not null default 1 check (version >= 1);
alter table public.submissions add column evaluation_status public.evaluation_status not null default 'submitted';
alter table public.submissions add column evaluated_at timestamptz;
alter table public.submissions add column is_late boolean not null default false;
alter table public.submissions add constraint submissions_body_len check (body is null or char_length(body) <= 20000);
update public.submissions s set evaluation_status = 'evaluated', evaluated_at = g.graded_at
  from public.grades g where g.submission_id = s.id;
create index submissions_assignment_idx on public.submissions (assignment_id, evaluation_status);

alter table public.submission_files add column version integer not null default 1;

-- Every submitted version is kept (the files column is a snapshot of that version's files).
create table public.submission_versions (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  version       integer not null,
  body          text,
  link_url      text,
  files         jsonb not null default '[]'::jsonb,
  is_late       boolean not null default false,
  submitted_at  timestamptz not null default now(),
  constraint submission_versions_key unique (submission_id, version)
);
insert into public.submission_versions (submission_id, version, body, submitted_at)
  select id, 1, body, submitted_at from public.submissions;

-- Auditable grading history. One row per change of the score or per new feedback.
create table public.grade_history (
  id             uuid primary key default gen_random_uuid(),
  submission_id  uuid not null references public.submissions (id) on delete cascade,
  revision       integer not null,
  score          numeric(6,2) not null,
  previous_score numeric(6,2),
  feedback       text,
  graded_by      uuid references public.profiles (id) on delete set null,
  graded_at      timestamptz not null default now(),
  points_delta   integer not null default 0,
  constraint grade_history_key unique (submission_id, revision)
);
create index grade_history_submission_idx on public.grade_history (submission_id);
create index grade_history_graded_by_idx on public.grade_history (graded_by);
insert into public.grade_history (submission_id, revision, score, graded_by, graded_at)
  select submission_id, 1, score, graded_by, graded_at from public.grades;

create table public.assignment_reminders (
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  sent_at       timestamptz not null default now(),
  primary key (assignment_id, student_id)
);

create index assignment_reminders_student_idx on public.assignment_reminders (student_id);

-- Points earned by a submission are traceable to it.
alter table public.point_transactions add column submission_id uuid references public.submissions (id) on delete restrict;
create index point_transactions_submission_idx on public.point_transactions (submission_id);
-- 'assignment' / 'assignment_adjustment' rows can only be written by evaluate_submission (it always sets the submission).
create function public.guard_assignment_points()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.source_type in ('assignment', 'assignment_adjustment') and (new.submission_id is null or new.source_id is null) then
    raise exception 'assignment points are awarded by grading a submission only' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger point_transactions_assignment_guard before insert on public.point_transactions
  for each row execute function public.guard_assignment_points();

-- 3. Helpers and rule trigger -----------------------------------------------------------------------------------
create function public.owns_active_submission(_submission uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.submissions s join public.assignments a on a.id = s.assignment_id
    where s.id = _submission and s.student_id = auth.uid() and public.is_active_in_track(a.track_id))
$$;

-- Used by the Storage policy: may the signed-in student upload a submission file for this assignment right now?
create function public.can_upload_submission(_track uuid, _assignment uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.assignments a
    where a.id = _assignment and a.track_id = _track and a.status = 'published'
      and public.is_active_in_track(a.track_id)
      and (a.starts_at is null or a.starts_at <= now())
      and (a.due_at is null or a.due_at >= now() or a.allow_late)
      and 'file' = any (a.submission_types))
$$;

-- Defence in depth for any write that reaches the table. The normal path is submit_assignment().
create or replace function public.enforce_submission_rules()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  a public.assignments%rowtype;
  changed boolean;
begin
  select * into a from public.assignments where id = new.assignment_id;
  if tg_op = 'INSERT' then
    changed := true;
    if a.status <> 'published' then raise exception 'assignment is not open for submissions' using errcode = 'check_violation'; end if;
    if not exists (select 1 from public.track_enrollments te
                   where te.track_id = a.track_id and te.student_id = new.student_id and te.status = 'active') then
      raise exception 'student is not actively enrolled in this track' using errcode = 'check_violation';
    end if;
  else
    if new.assignment_id <> old.assignment_id or new.student_id <> old.student_id then
      raise exception 'assignment_id and student_id are immutable' using errcode = 'check_violation';
    end if;
    changed := (new.body, new.link_url, new.version) is distinct from (old.body, old.link_url, old.version);
    if changed then
      if exists (select 1 from public.grades g where g.submission_id = old.id) then
        raise exception 'submission is already graded and locked' using errcode = 'check_violation';
      end if;
      if a.status <> 'published' then raise exception 'assignment is not open for submissions' using errcode = 'check_violation'; end if;
    end if;
  end if;
  if changed then
    if a.starts_at is not null and now() < a.starts_at then
      raise exception 'this assignment is not open yet' using errcode = 'check_violation';
    end if;
    new.is_late := a.due_at is not null and now() > a.due_at;
    if new.is_late and not a.allow_late then
      raise exception 'deadline passed and late submissions are not allowed' using errcode = 'check_violation';
    end if;
    new.submitted_at := now();
  else
    new.submitted_at := old.submitted_at;
  end if;
  return new;
end;
$$;

-- 4. Student submission -----------------------------------------------------------------------------------------
-- _files = [{"file_name": "...", "storage_path": "...", "mime_type": "...", "size_bytes": 123}]
create function public.submit_assignment(_assignment uuid, _body text default null, _link text default null, _files jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  a public.assignments%rowtype;
  s public.submissions%rowtype;
  v_body text := nullif(btrim(coalesce(_body, '')), '');
  v_link text := nullif(btrim(coalesce(_link, '')), '');
  f jsonb; ext text; fname text; fpath text; fsize bigint; fmime text;
  nfiles integer := 0;
  late boolean;
  ver integer;
  sid uuid;
  student_name text;
  present boolean;
begin
  if uid is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  select * into a from public.assignments where id = _assignment;
  if not found or not a.is_published then raise exception 'assignment not found' using errcode = 'no_data_found'; end if;
  if not public.is_active_in_track(a.track_id) then
    raise exception 'you need an active enrollment in this track to submit' using errcode = 'insufficient_privilege';
  end if;
  if a.status <> 'published' then raise exception 'this assignment is closed for submissions' using errcode = 'check_violation'; end if;
  if a.starts_at is not null and now() < a.starts_at then raise exception 'this assignment is not open yet' using errcode = 'check_violation'; end if;
  late := a.due_at is not null and now() > a.due_at;
  if late and not a.allow_late then raise exception 'the deadline has passed' using errcode = 'check_violation'; end if;

  if _files is null or jsonb_typeof(_files) <> 'array' then raise exception '_files must be a JSON array' using errcode = 'invalid_parameter_value'; end if;
  nfiles := jsonb_array_length(_files);
  if nfiles > 10 then raise exception 'at most 10 files per submission' using errcode = 'check_violation'; end if;
  if v_body is null and v_link is null and nfiles = 0 then raise exception 'add a file, some text or a link to submit' using errcode = 'check_violation'; end if;
  if v_body is not null and not ('text' = any (a.submission_types)) then raise exception 'text answers are not accepted for this assignment' using errcode = 'check_violation'; end if;
  if v_link is not null and not ('link' = any (a.submission_types)) then raise exception 'links are not accepted for this assignment' using errcode = 'check_violation'; end if;
  if nfiles > 0 and not ('file' = any (a.submission_types)) then raise exception 'files are not accepted for this assignment' using errcode = 'check_violation'; end if;
  if v_body is not null and char_length(v_body) > 20000 then raise exception 'the text answer is too long (20000 characters at most)' using errcode = 'check_violation'; end if;
  if v_link is not null and (char_length(v_link) > 2000 or v_link !~* '^https://[^/\s]+') then raise exception 'the link must start with https://' using errcode = 'check_violation'; end if;

  for f in select * from jsonb_array_elements(_files) loop
    fname := f ->> 'file_name'; fpath := f ->> 'storage_path'; fsize := (f ->> 'size_bytes')::bigint; fmime := f ->> 'mime_type';
    if fname is null or fpath is null or fsize is null or char_length(fname) > 255 then
      raise exception 'each file needs file_name, storage_path and size_bytes' using errcode = 'invalid_parameter_value';
    end if;
    ext := lower(substring(fname from '\.([^.]+)$'));
    if ext is null or not (ext = any (a.allowed_extensions)) then
      raise exception 'file type .% is not allowed here (allowed: %)', coalesce(ext, '(none)'), array_to_string(a.allowed_extensions, ', ') using errcode = 'check_violation';
    end if;
    if fsize <= 0 or fsize > 26214400 then raise exception 'each file must be between 1 byte and 25 MB' using errcode = 'check_violation'; end if;
    if split_part(fpath, '/', 1) <> a.track_id::text or split_part(fpath, '/', 2) <> a.id::text or split_part(fpath, '/', 3) <> 'submissions'
       or split_part(fpath, '/', 4) <> uid::text or array_length(string_to_array(fpath, '/'), 1) <> 5
       or fpath ~ '(^|/)\.\.(/|$)' or char_length(fpath) > 400 then
      raise exception 'a submission file must be stored in your own folder for this assignment' using errcode = 'check_violation';
    end if;
    if to_regclass('storage.objects') is not null then
      execute 'select exists (select 1 from storage.objects where bucket_id = ''assignment-files'' and name = $1)' into present using fpath;
      if not present then raise exception 'the file % was not uploaded', fname using errcode = 'check_violation'; end if;
    end if;
    if exists (select 1 from public.submission_files where storage_path = fpath) then
      raise exception 'that file is already part of a submission' using errcode = 'unique_violation';
    end if;
  end loop;

  select * into s from public.submissions where assignment_id = _assignment and student_id = uid for update;
  if found then
    if not a.allow_resubmission then raise exception 'this assignment does not allow replacing a submission' using errcode = 'check_violation'; end if;
    if s.evaluation_status = 'evaluated' or exists (select 1 from public.grades g where g.submission_id = s.id) then
      raise exception 'your submission was already evaluated and is locked' using errcode = 'check_violation';
    end if;
    ver := s.version + 1;
    update public.submissions set body = v_body, link_url = v_link, version = ver where id = s.id returning * into s;
    sid := s.id;
  else
    ver := 1;
    insert into public.submissions (assignment_id, student_id, body, link_url, version)
      values (_assignment, uid, v_body, v_link, 1) returning * into s;
    sid := s.id;
  end if;

  insert into public.submission_versions (submission_id, version, body, link_url, files, is_late, submitted_at)
    values (sid, ver, v_body, v_link, _files, s.is_late, s.submitted_at);
  for f in select * from jsonb_array_elements(_files) loop
    insert into public.submission_files (submission_id, file_name, storage_path, mime_type, size_bytes, version)
      values (sid, f ->> 'file_name', f ->> 'storage_path', f ->> 'mime_type', (f ->> 'size_bytes')::bigint, ver);
  end loop;

  if ver = 1 then
    select full_name into student_name from public.profiles where id = uid;
    insert into public.notifications (user_id, type, title, body, link)
      select ti.instructor_id, 'submission', 'New submission: ' || a.title, coalesce(nullif(student_name, ''), 'A student') || ' submitted their work' || case when s.is_late then ' (late)' else '' end,
             '/instructor/assignments/' || a.id
      from public.track_instructors ti where ti.track_id = a.track_id;
  end if;
  return jsonb_build_object('submission_id', sid, 'version', ver, 'is_late', s.is_late);
end;
$$;

-- 5. Evaluation -------------------------------------------------------------------------------------------------
-- Records (or changes) the grade and feedback of a submission and keeps the points consistent:
--   target points = round(max_points * score / max_score); the student's net points for this submission are moved to the target.
--   The first award uses source ('assignment', submission id), which the unique ledger index allows only once.
--   Later grade changes add one ('assignment_adjustment', history id) row for the difference, so nothing is awarded twice.
create function public.evaluate_submission(_submission uuid, _score numeric, _feedback text default null)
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
  if a.max_points > 0 and enrolled then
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

-- Compatibility wrapper kept for callers of the Phase 2 function name.
create or replace function public.grade_submission(_submission uuid, _score numeric, _feedback text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare r jsonb := public.evaluate_submission(_submission, _score, _feedback);
begin
  return (r ->> 'grade_id')::uuid;
end;
$$;

-- 6. Deadline reminders -----------------------------------------------------------------------------------------
-- Notifies each active student, once per assignment, who has not submitted and whose deadline is within 24 hours.
create function public.send_assignment_reminders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare n integer := 0; r record;
begin
  for r in
    select a.id, a.title, a.due_at, te.student_id
    from public.assignments a
    join public.track_enrollments te on te.track_id = a.track_id and te.status = 'active'
    where a.status = 'published' and a.due_at is not null and a.due_at > now() and a.due_at <= now() + interval '24 hours'
      and (a.starts_at is null or a.starts_at <= now())
      and not exists (select 1 from public.submissions s where s.assignment_id = a.id and s.student_id = te.student_id)
      and not exists (select 1 from public.assignment_reminders ar where ar.assignment_id = a.id and ar.student_id = te.student_id)
  loop
    insert into public.assignment_reminders (assignment_id, student_id) values (r.id, r.student_id) on conflict do nothing;
    if found then
      perform public.notify_user(r.student_id, 'deadline', 'Deadline soon: ' || r.title,
        'Due ' || to_char(r.due_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', '/student/assignments/' || r.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

do $$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception when others then
    raise notice 'pg_cron not available (%); call public.send_assignment_reminders() from another scheduler', sqlerrm;
    return;
  end;
  if exists (select 1 from cron.job where jobname = 'assignment-reminders') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'assignment-reminders';
  end if;
  perform cron.schedule('assignment-reminders', '*/30 * * * *', 'select public.send_assignment_reminders()');
end $$;

-- 7. RLS: students need an ACTIVE enrollment for everything about their own work ---------------------------------
drop policy submissions_select on public.submissions;
create policy submissions_select on public.submissions for select to authenticated using (
  (student_id = auth.uid() and public.is_active_in_track(public.track_of_assignment(assignment_id)))
  or public.can_manage_track(public.track_of_assignment(assignment_id)));
drop policy submissions_insert on public.submissions;
drop policy submissions_update on public.submissions;

drop policy submission_files_select on public.submission_files;
create policy submission_files_select on public.submission_files for select to authenticated using (
  public.owns_active_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));
drop policy submission_files_insert on public.submission_files;
drop policy submission_files_delete on public.submission_files;

drop policy submission_feedback_select on public.submission_feedback;
create policy submission_feedback_select on public.submission_feedback for select to authenticated using (
  public.owns_active_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));
drop policy submission_feedback_insert on public.submission_feedback;

drop policy grades_select on public.grades;
create policy grades_select on public.grades for select to authenticated using (
  public.owns_active_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));

drop policy assignment_attachments_select on public.assignment_attachments;
create policy assignment_attachments_select on public.assignment_attachments for select to authenticated using (
  public.can_manage_track(public.track_of_assignment(assignment_id))
  or (public.assignment_is_published(assignment_id) and public.is_active_in_track(public.track_of_assignment(assignment_id))));

alter table public.submission_versions enable row level security;
create policy submission_versions_select on public.submission_versions for select to authenticated using (
  public.owns_active_submission(submission_id) or public.can_manage_track(public.track_of_submission(submission_id)));
alter table public.grade_history enable row level security;
create policy grade_history_select on public.grade_history for select to authenticated using (
  public.can_manage_track(public.track_of_submission(submission_id)));
alter table public.assignment_reminders enable row level security;   -- no policy: internal table

-- 8. Privileges: submissions, files, feedback, grades and points are written by functions only -----------------
revoke all on public.submission_versions, public.grade_history, public.assignment_reminders from anon, authenticated, public;
grant select on public.submission_versions, public.grade_history to authenticated;
revoke insert, update, delete on public.submissions, public.submission_files, public.submission_feedback, public.grades from authenticated, anon;
grant select on public.submissions, public.submission_files, public.submission_feedback, public.grades to authenticated;

revoke execute on function
  public.enforce_assignment_rules(), public.notify_assignment_published(), public.block_assignment_delete(), public.validate_assignment_attachment(),
  public.guard_assignment_points(), public.owns_active_submission(uuid), public.can_upload_submission(uuid, uuid),
  public.submit_assignment(uuid, text, text, jsonb), public.evaluate_submission(uuid, numeric, text), public.send_assignment_reminders()
  from public, anon, authenticated;
grant execute on function
  public.owns_active_submission(uuid), public.can_upload_submission(uuid, uuid),
  public.submit_assignment(uuid, text, text, jsonb), public.evaluate_submission(uuid, numeric, text)
  to authenticated;
grant execute on function public.send_assignment_reminders() to service_role;

-- 9. Storage: private bucket, independent of any frontend visibility --------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; skipping bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('assignment-files', 'assignment-files', false, 26214400, array[
    'application/pdf',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip', 'text/plain', 'text/csv', 'image/png', 'image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists assignment_files_read on storage.objects;
  drop policy if exists assignment_files_staff_write on storage.objects;
  drop policy if exists assignment_files_staff_update on storage.objects;
  drop policy if exists assignment_files_staff_delete on storage.objects;
  drop policy if exists assignment_files_student_upload on storage.objects;
  drop policy if exists assignment_files_student_delete_orphan on storage.objects;

  -- read: staff of the track; enrolled students for published instructor attachments; students for their own folder
  execute $p$create policy assignment_files_read on storage.objects for select to authenticated
    using (bucket_id = 'assignment-files' and (
      public.can_manage_track(public.try_uuid((storage.foldername(name))[1]))
      or ((storage.foldername(name))[3] = 'instructions' and exists (
            select 1 from public.assignment_attachments aa join public.assignments a on a.id = aa.assignment_id
            where aa.storage_path = name and a.is_published and public.is_active_in_track(a.track_id)))
      or ((storage.foldername(name))[3] = 'submissions' and (storage.foldername(name))[4] = auth.uid()::text
          and public.is_active_in_track(public.try_uuid((storage.foldername(name))[1])))))$p$;

  -- staff upload and manage instructor attachments only
  execute $p$create policy assignment_files_staff_write on storage.objects for insert to authenticated
    with check (bucket_id = 'assignment-files' and (storage.foldername(name))[3] = 'instructions'
      and array_length(storage.foldername(name), 1) = 3
      and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;
  execute $p$create policy assignment_files_staff_update on storage.objects for update to authenticated
    using (bucket_id = 'assignment-files' and (storage.foldername(name))[3] = 'instructions'
      and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;
  execute $p$create policy assignment_files_staff_delete on storage.objects for delete to authenticated
    using (bucket_id = 'assignment-files' and (storage.foldername(name))[3] = 'instructions'
      and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;

  -- a student uploads into <track>/<assignment>/submissions/<own id>/ while the assignment accepts files
  execute $p$create policy assignment_files_student_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'assignment-files' and (storage.foldername(name))[3] = 'submissions'
      and array_length(storage.foldername(name), 1) = 4
      and (storage.foldername(name))[4] = auth.uid()::text
      and public.can_upload_submission(public.try_uuid((storage.foldername(name))[1]), public.try_uuid((storage.foldername(name))[2])))$p$;

  -- a student may remove only an upload that never became part of a submission (cleanup after a failed submit)
  execute $p$create policy assignment_files_student_delete_orphan on storage.objects for delete to authenticated
    using (bucket_id = 'assignment-files' and (storage.foldername(name))[3] = 'submissions'
      and (storage.foldername(name))[4] = auth.uid()::text
      and not exists (select 1 from public.submission_files sf where sf.storage_path = name))$p$;
end $$;

-- 10. Deleting a submission (or its student's account) must be able to remove its files even when graded ---------
create or replace function public.lock_submission_files()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  sid uuid := coalesce(new.submission_id, old.submission_id);
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.submissions s where s.id = sid) then
    return old;   -- the submission itself is being deleted (cascade)
  end if;
  if exists (select 1 from public.grades g where g.submission_id = sid) then
    raise exception 'submission is already graded and locked' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.block_assignment_delete()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.tracks t where t.id = old.track_id) then return old; end if;   -- the track is being deleted (cascade)
  if old.status <> 'draft' then raise exception 'only a draft assignment can be deleted. Archive it instead' using errcode = 'check_violation'; end if;
  return old;
end;
$$;
