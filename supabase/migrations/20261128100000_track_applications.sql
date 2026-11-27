-- Track Application & Admission System.
-- A student applies to a track; the track's instructors (or an admin) review, optionally schedule an interview,
-- then accept or reject. Acceptance creates/activates the track enrollment in the same transaction.
--   * Evolves the (empty) enrollment_requests table into track_applications. Nothing else is dropped or rewritten.
--   * Safety guard first: aborts on rows it cannot map safely. Users, profiles, roles, tracks, enrollments are untouched.
--   * All writes go through SECURITY DEFINER functions; the tables are read-only for the app roles.
--   * In-app notifications are written by a trigger in the same transaction as the change, so they cannot be lost.

-- 0. Safety guard ----------------------------------------------------------------------------------
do $$
declare n bigint;
begin
  select count(*) into n from public.enrollment_requests where status = 'cancelled';
  if n > 0 then
    raise exception 'track_applications migration aborted: % cancelled enrollment requests exist and have no equivalent status.', n;
  end if;
end $$;

-- 1. Status enum + convert the table ---------------------------------------------------------------
create type public.application_status as enum ('pending', 'interview_scheduled', 'accepted', 'rejected');

do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'enrollment_requests'
  loop execute format('drop policy %I on public.enrollment_requests', p.policyname); end loop;
end $$;
drop trigger audit_enrollment_requests on public.enrollment_requests;
drop index public.enrollment_requests_pending_key;
drop function public.decide_enrollment_request(uuid, boolean, text);
drop function public.cancel_enrollment_request(uuid);

alter table public.enrollment_requests rename to track_applications;
alter table public.track_applications alter column status drop default;
alter table public.track_applications
  alter column status type public.application_status
  using (case status::text when 'pending' then 'pending' when 'approved' then 'accepted' else 'rejected' end)::public.application_status;
alter table public.track_applications alter column status set default 'pending';
drop type public.request_status;

-- Cosmetic: names that still say "enrollment_requests".
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.track_applications'::regclass and conname like 'enrollment\_requests%'
  loop execute format('alter table public.track_applications rename constraint %I to %I', c.conname, replace(c.conname, 'enrollment_requests', 'track_applications')); end loop;
  for c in select indexname from pg_indexes where schemaname = 'public' and tablename = 'track_applications' and indexname like 'enrollment\_requests%'
  loop execute format('alter index public.%I rename to %I', c.indexname, replace(c.indexname, 'enrollment_requests', 'track_applications')); end loop;
end $$;
alter trigger enrollment_requests_set_updated_at on public.track_applications rename to track_applications_set_updated_at;
alter trigger enrollment_requests_check_role on public.track_applications rename to track_applications_check_role;

-- 2. Columns -------------------------------------------------------------------------------------------
alter table public.track_applications rename column message to statement;
update public.track_applications set statement = '(migrated request)' where statement is null or btrim(statement) = '';
alter table public.track_applications
  alter column statement set not null,
  add column interview_at timestamptz,
  add column interview_location text check (interview_location is null or char_length(interview_location) <= 500),
  add constraint track_applications_statement_check check (char_length(btrim(statement)) between 1 and 1000),
  add constraint track_applications_interview_check check (status <> 'interview_scheduled' or interview_at is not null),
  add constraint track_applications_decision_check check ((status in ('accepted', 'rejected')) = (decided_at is not null));
alter table public.track_applications drop constraint if exists enrollment_requests_message_check;

-- One active application per student and track (rejected ones are history and do not block a new application).
create unique index track_applications_active_key on public.track_applications (track_id, student_id)
  where status in ('pending', 'interview_scheduled', 'accepted');
create index track_applications_track_status_idx on public.track_applications (track_id, status);

-- 3. Notes and history ---------------------------------------------------------------------------------
create table public.application_notes (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.track_applications (id) on delete cascade,
  author_id      uuid references public.profiles (id) on delete set null,
  body           text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at     timestamptz not null default now()
);
create index application_notes_app_idx on public.application_notes (application_id, created_at);

create table public.application_events (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.track_applications (id) on delete cascade,
  actor_id       uuid references public.profiles (id) on delete set null,
  from_status    public.application_status,
  to_status      public.application_status not null,
  note           text,
  created_at     timestamptz not null default now()
);
create index application_events_app_idx on public.application_events (application_id, created_at);
create trigger application_events_immutable before update or delete on public.application_events
  for each row execute function public.block_ledger_changes();

-- 4. Guard + side effects ------------------------------------------------------------------------------
create function public.track_application_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.track_id <> old.track_id or new.student_id <> old.student_id or new.statement <> old.statement or new.created_at <> old.created_at then
    raise exception 'application identity and statement cannot be changed' using errcode = 'check_violation';
  end if;
  if old.status in ('accepted', 'rejected') then
    raise exception 'application already decided' using errcode = 'check_violation';
  end if;
  if new.status <> old.status then
    if not ((old.status = 'pending' and new.status in ('interview_scheduled', 'accepted', 'rejected'))
         or (old.status = 'interview_scheduled' and new.status in ('accepted', 'rejected'))) then
      raise exception 'invalid status change % -> %', old.status, new.status using errcode = 'check_violation';
    end if;
  end if;
  if new.status in ('accepted', 'rejected') then
    new.decided_by := auth.uid();
    new.decided_at := now();
    if new.decided_by is null or not public.can_manage_track(new.track_id) then
      raise exception 'only an instructor of this track or an admin can decide' using errcode = 'insufficient_privilege';
    end if;
  else
    new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end;
$$;
create trigger track_applications_guard before update on public.track_applications
  for each row execute function public.track_application_guard();

create function public.track_application_after_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare r record; n integer := 0; t text; sname text;
begin
  select title into t from public.tracks where id = new.track_id;
  select coalesce(nullif(full_name, ''), 'A student') into sname from public.profiles where id = new.student_id;
  if tg_op = 'INSERT' then
    insert into public.application_events (application_id, actor_id, from_status, to_status) values (new.id, new.student_id, null, new.status);
    for r in select instructor_id as uid from public.track_instructors where track_id = new.track_id loop
      perform public.notify_user(r.uid, 'application_received', 'New application: ' || t, sname || ' applied to ' || t || '.', '/instructor/applications/' || new.id);
      n := n + 1;
    end loop;
    if n = 0 then  -- nobody teaches this track yet: tell the admins
      for r in select user_id as uid from public.user_roles where role = 'admin' loop
        perform public.notify_user(r.uid, 'application_received', 'New application (no instructor assigned): ' || t, sname || ' applied to ' || t || '.', '/admin/applications/' || new.id);
      end loop;
    end if;
    return new;
  end if;

  if new.status <> old.status then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, new.decision_note);
    if new.status = 'accepted' then
      -- exactly once: unique (track_id, student_id); a dropped enrollment is re-activated
      insert into public.track_enrollments (track_id, student_id, status, enrolled_by)
      values (new.track_id, new.student_id, 'active', new.decided_by)
      on conflict (track_id, student_id) do update set status = 'active', enrolled_by = new.decided_by
        where public.track_enrollments.status = 'dropped';
    end if;
    perform public.notify_user(new.student_id, 'application_' || new.status::text,
      case new.status when 'accepted' then 'Application accepted: ' || t
                      when 'rejected' then 'Application update: ' || t
                      else 'Interview scheduled: ' || t end,
      case new.status when 'accepted' then 'You now have access to ' || t || '.'
                      when 'rejected' then coalesce(new.decision_note, 'Your application was not accepted.')
                      else 'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' end,
      '/student/applications');
  elsif new.interview_at is distinct from old.interview_at or new.interview_location is distinct from old.interview_location then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, 'interview rescheduled');
    perform public.notify_user(new.student_id, 'application_interview_scheduled', 'Interview updated: ' || t,
      'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.', '/student/applications');
  end if;
  return new;
end;
$$;
create trigger track_applications_after_insert after insert on public.track_applications
  for each row execute function public.track_application_after_change();
create trigger track_applications_after_update after update on public.track_applications
  for each row execute function public.track_application_after_change();
create trigger audit_track_applications after update on public.track_applications
  for each row execute function public.audit_row_change();

-- 5. RPCs -----------------------------------------------------------------------------------------------
create function public.apply_to_track(_track uuid, _statement text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); s text := btrim(coalesce(_statement, '')); new_id uuid;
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
  if exists (select 1 from public.track_enrollments where track_id = _track and student_id = uid and status in ('active', 'completed')) then
    raise exception 'you are already enrolled in this track' using errcode = 'check_violation'; end if;
  begin
    insert into public.track_applications (track_id, student_id, statement) values (_track, uid, s) returning id into new_id;
  exception when unique_violation then
    raise exception 'you already have an active application for this track' using errcode = 'unique_violation';
  end;
  return new_id;
end;
$$;

create function public.schedule_interview(_application uuid, _at timestamptz, _location text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  if _at is null or _at < now() - interval '5 minutes' then
    raise exception 'interview time must be in the future' using errcode = 'check_violation'; end if;
  update public.track_applications
     set status = 'interview_scheduled', interview_at = _at, interview_location = nullif(left(btrim(coalesce(_location, '')), 500), '')
   where id = _application;
end;
$$;

create function public.decide_application(_application uuid, _accept boolean, _note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;   -- serializes concurrent deciders
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  update public.track_applications
     set status = case when _accept then 'accepted'::public.application_status else 'rejected'::public.application_status end,
         decision_note = nullif(left(btrim(coalesce(_note, '')), 2000), '')
   where id = _application;
end;
$$;

create function public.add_application_note(_application uuid, _body text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare tid uuid; nid uuid;
begin
  select track_id into tid from public.track_applications where id = _application;
  if tid is null or not public.can_manage_track(tid) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  insert into public.application_notes (application_id, author_id, body) values (_application, auth.uid(), _body) returning id into nid;
  return nid;
end;
$$;

-- Reviewer view: application + student details, only for tracks the caller manages (admins: all).
create function public.list_applications(_track uuid default null, _status public.application_status default null, _id uuid default null)
returns table (id uuid, track_id uuid, track_title text, student_id uuid, student_name text, student_email text, student_phone text,
               university text, department text, statement text, status public.application_status, interview_at timestamptz,
               interview_location text, decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.track_id, t.title, a.student_id, p.full_name, u.email::text, p.phone, p.university, p.department, a.statement, a.status,
         a.interview_at, a.interview_location, a.decided_by, d.full_name, a.decided_at, a.decision_note, a.created_at
  from public.track_applications a
  join public.tracks t on t.id = a.track_id
  join public.profiles p on p.id = a.student_id
  join auth.users u on u.id = a.student_id
  left join public.profiles d on d.id = a.decided_by
  where public.can_manage_track(a.track_id)
    and (_track is null or a.track_id = _track) and (_status is null or a.status = _status) and (_id is null or a.id = _id)
  order by a.created_at desc;
$$;

create function public.track_of_application(_application uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select track_id from public.track_applications where id = _application $$;

-- 6. RLS and privileges -----------------------------------------------------------------------------------
alter table public.track_applications enable row level security;
alter table public.application_notes enable row level security;
alter table public.application_events enable row level security;

create policy track_applications_select on public.track_applications for select to authenticated using (
  student_id = auth.uid() or public.can_manage_track(track_id));
create policy application_notes_select on public.application_notes for select to authenticated using (
  public.can_manage_track(public.track_of_application(application_id)));
create policy application_events_select on public.application_events for select to authenticated using (
  public.can_manage_track(public.track_of_application(application_id)));

revoke all on public.track_applications, public.application_notes, public.application_events from anon, authenticated, public;
grant select on public.track_applications, public.application_notes, public.application_events to authenticated;   -- writes via RPC only

revoke all on function
  public.track_application_guard(), public.track_application_after_change(),
  public.apply_to_track(uuid, text), public.schedule_interview(uuid, timestamptz, text), public.decide_application(uuid, boolean, text),
  public.add_application_note(uuid, text), public.track_of_application(uuid),
  public.list_applications(uuid, public.application_status, uuid)
  from public, anon, authenticated;
grant execute on function
  public.apply_to_track(uuid, text), public.schedule_interview(uuid, timestamptz, text), public.decide_application(uuid, boolean, text),
  public.add_application_note(uuid, text), public.track_of_application(uuid),
  public.list_applications(uuid, public.application_status, uuid)
  to authenticated;
