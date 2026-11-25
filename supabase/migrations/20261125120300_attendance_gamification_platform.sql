-- Phase 2 / migration 4: attendance, gamification, platform tables.

create type public.attendance_status as enum ('present', 'absent', 'late', 'excused');

create table public.course_sessions (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid not null references public.courses (id) on delete restrict,
  title         text not null check (char_length(title) between 1 and 200),
  description   text,
  starts_at     timestamptz not null,
  ends_at       timestamptz,
  recording_url text,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint course_sessions_time_check check (ends_at is null or ends_at > starts_at)
);
create index course_sessions_course_idx on public.course_sessions (course_id, starts_at);
create trigger course_sessions_set_updated_at before update on public.course_sessions
  for each row execute function public.set_updated_at();

create table public.attendance_records (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.course_sessions (id) on delete restrict,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  status      public.attendance_status not null,
  note        text,
  marked_by   uuid references public.profiles (id) on delete set null,
  marked_at   timestamptz not null default now(),
  constraint attendance_records_key unique (session_id, student_id)  -- one record per student and session
);
create index attendance_records_student_idx on public.attendance_records (student_id);

create function public.course_of_session(_session uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select course_id from public.course_sessions where id = _session $$;

create function public.enforce_attendance_enrollment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.course_sessions s
    join public.course_enrollments ce on ce.course_id = s.course_id
    where s.id = new.session_id and ce.student_id = new.student_id and ce.status in ('active','completed')
  ) then
    raise exception 'student is not enrolled in the course of this session' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger attendance_records_enrollment before insert or update of session_id, student_id on public.attendance_records
  for each row execute function public.enforce_attendance_enrollment();

-- Gamification -------------------------------------------------------------
create table public.point_rules (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z0-9_]{2,60}$'),
  name        text not null,
  description text,
  points      integer not null check (points <> 0 and abs(points) <= 10000),
  course_id   uuid references public.courses (id) on delete cascade,  -- null = platform-wide
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index point_rules_course_idx on public.point_rules (course_id);
create trigger point_rules_set_updated_at before update on public.point_rules
  for each row execute function public.set_updated_at();

-- Append-only ledger. A student's total is SUM(points) (view student_point_totals), never stored.
create table public.point_transactions (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles (id) on delete restrict,
  course_id   uuid references public.courses (id) on delete restrict,
  rule_id     uuid references public.point_rules (id) on delete set null,
  points      integer not null check (points <> 0),
  source_type text not null check (char_length(source_type) between 1 and 60),
  source_id   uuid,
  reason      text,
  awarded_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint point_transactions_source_pair check ((source_id is null) or (source_type <> ''))
);
-- Same source event can award the same rule to the same student only once.
create unique index point_transactions_source_key
  on public.point_transactions (student_id, source_type, source_id, coalesce(rule_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where source_id is not null;
create index point_transactions_student_idx on public.point_transactions (student_id, created_at desc);
create index point_transactions_course_idx on public.point_transactions (course_id);
create index point_transactions_rule_idx on public.point_transactions (rule_id);

create function public.block_ledger_changes()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'point_transactions is append-only; add a compensating transaction instead' using errcode = 'insufficient_privilege';
end;
$$;
create trigger point_transactions_immutable before update or delete on public.point_transactions
  for each row execute function public.block_ledger_changes();

create view public.student_point_totals with (security_invoker = true) as
  select student_id, sum(points)::bigint as total_points, count(*)::bigint as transactions
  from public.point_transactions group by student_id;

create table public.badges (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[a-z0-9_]{2,60}$'),
  name        text not null,
  description text,
  icon        text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger badges_set_updated_at before update on public.badges
  for each row execute function public.set_updated_at();

create table public.student_badges (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  badge_id   uuid not null references public.badges (id) on delete cascade,
  awarded_by uuid references public.profiles (id) on delete set null,
  awarded_at timestamptz not null default now(),
  constraint student_badges_key unique (student_id, badge_id)
);
create index student_badges_badge_idx on public.student_badges (badge_id);

-- Platform ----------------------------------------------------------------
create table public.platform_settings (
  key        text primary key check (key ~ '^[a-z0-9_]{2,80}$'),
  value      jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
-- 0 = instructors may only award points through point_rules; admins can raise it.
insert into public.platform_settings (key, value) values ('instructor_manual_points_max', '0'::jsonb);

create table public.announcements (
  id           uuid primary key default gen_random_uuid(),
  course_id    uuid references public.courses (id) on delete cascade,  -- null = platform-wide
  author_id    uuid references public.profiles (id) on delete set null,
  title        text not null check (char_length(title) between 1 and 200),
  body         text not null,
  is_published boolean not null default true,
  published_at timestamptz not null default now(),
  expires_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index announcements_course_idx on public.announcements (course_id, published_at desc);
create trigger announcements_set_updated_at before update on public.announcements
  for each row execute function public.set_updated_at();

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.audit_logs (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid,   -- no FK on purpose: history must survive user deletion
  action     text not null,
  table_name text not null,
  record_id  uuid,
  old_data   jsonb,
  new_data   jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_table_idx on public.audit_logs (table_name, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id);

create function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  rid uuid;
begin
  rid := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'))::uuid;
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), tg_op, tg_table_name, rid,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;

create trigger audit_user_roles after insert or update or delete on public.user_roles
  for each row execute function public.audit_row_change();
create trigger audit_course_instructors after insert or update or delete on public.course_instructors
  for each row execute function public.audit_row_change();
create trigger audit_course_enrollments after insert or update or delete on public.course_enrollments
  for each row execute function public.audit_row_change();
create trigger audit_enrollment_requests after update on public.enrollment_requests
  for each row execute function public.audit_row_change();
create trigger audit_grades after insert or update or delete on public.grades
  for each row execute function public.audit_row_change();
create trigger audit_point_transactions after insert on public.point_transactions
  for each row execute function public.audit_row_change();
create trigger audit_student_badges after insert or delete on public.student_badges
  for each row execute function public.audit_row_change();
create trigger audit_courses after insert or update or delete on public.courses
  for each row execute function public.audit_row_change();
create trigger audit_tracks after insert or update or delete on public.tracks
  for each row execute function public.audit_row_change();
create trigger audit_platform_settings after insert or update or delete on public.platform_settings
  for each row execute function public.audit_row_change();
create trigger audit_profiles_active after update of is_active on public.profiles
  for each row when (old.is_active is distinct from new.is_active) execute function public.audit_row_change();
