-- Phase 2 / migration 2: tracks, courses, instructors, enrollments, enrollment requests.

create type public.course_status as enum ('draft', 'published', 'archived');
create type public.enrollment_status as enum ('active', 'completed', 'dropped');
create type public.request_status as enum ('pending', 'approved', 'rejected', 'cancelled');

create table public.tracks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 200),
  description text,
  is_active   boolean not null default true,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index tracks_title_key on public.tracks (lower(title));
create trigger tracks_set_updated_at before update on public.tracks
  for each row execute function public.set_updated_at();

create table public.courses (
  id          uuid primary key default gen_random_uuid(),
  track_id    uuid not null references public.tracks (id) on delete restrict,
  title       text not null check (char_length(title) between 1 and 200),
  description text,
  status      public.course_status not null default 'draft',
  starts_on   date,
  ends_on     date,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint courses_dates_check check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index courses_track_title_key on public.courses (track_id, lower(title));
create index courses_status_idx on public.courses (status);
create trigger courses_set_updated_at before update on public.courses
  for each row execute function public.set_updated_at();

create table public.course_instructors (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid not null references public.courses (id) on delete cascade,
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  assigned_by   uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint course_instructors_key unique (course_id, instructor_id)
);
create index course_instructors_instructor_idx on public.course_instructors (instructor_id);

create table public.course_enrollments (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete restrict,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  status      public.enrollment_status not null default 'active',
  enrolled_by uuid references public.profiles (id) on delete set null,
  enrolled_at timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint course_enrollments_key unique (course_id, student_id)  -- no duplicate enrollments
);
create index course_enrollments_student_idx on public.course_enrollments (student_id, status);
create trigger course_enrollments_set_updated_at before update on public.course_enrollments
  for each row execute function public.set_updated_at();

create table public.enrollment_requests (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  status      public.request_status not null default 'pending',
  message     text check (message is null or char_length(message) <= 1000),
  decided_by  uuid references public.profiles (id) on delete set null,
  decided_at  timestamptz,
  decision_note text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- Only one open request per student and course.
create unique index enrollment_requests_pending_key
  on public.enrollment_requests (course_id, student_id) where status = 'pending';
create index enrollment_requests_student_idx on public.enrollment_requests (student_id);
create index enrollment_requests_status_idx on public.enrollment_requests (status, created_at);
create trigger enrollment_requests_set_updated_at before update on public.enrollment_requests
  for each row execute function public.set_updated_at();

-- Membership helpers (SECURITY DEFINER, used by RLS policies).
create function public.is_course_instructor(_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_instructor() and exists (
    select 1 from public.course_instructors ci
    where ci.course_id = _course and ci.instructor_id = auth.uid());
$$;

create function public.can_manage_course(_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_admin() or public.is_course_instructor(_course) $$;

create function public.is_enrolled(_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.course_enrollments ce
    where ce.course_id = _course and ce.student_id = auth.uid()
      and ce.status in ('active', 'completed'));
$$;

-- Course members can see course content: enrolled students and managers.
create function public.can_access_course(_course uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select public.can_manage_course(_course) or public.is_enrolled(_course) $$;

create function public.instructs_student(_student uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_instructor() and exists (
    select 1
    from public.course_instructors ci
    join public.course_enrollments ce on ce.course_id = ci.course_id
    where ci.instructor_id = auth.uid() and ce.student_id = _student);
$$;

create function public.studies_with_instructor(_instructor uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.course_enrollments ce
    join public.course_instructors ci on ci.course_id = ce.course_id
    where ce.student_id = auth.uid() and ce.status in ('active','completed')
      and ci.instructor_id = _instructor);
$$;

-- Integrity: only real instructors can be assigned, only real students enrolled.
create function public.check_course_instructor_role()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles where user_id = new.instructor_id and role = 'instructor') then
    raise exception 'user % does not have the instructor role', new.instructor_id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger course_instructors_check_role before insert or update of instructor_id on public.course_instructors
  for each row execute function public.check_course_instructor_role();

create function public.check_enrollment_student_role()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.user_roles where user_id = new.student_id and role = 'student') then
    raise exception 'user % does not have the student role', new.student_id using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger course_enrollments_check_role before insert or update of student_id on public.course_enrollments
  for each row execute function public.check_enrollment_student_role();
create trigger enrollment_requests_check_role before insert on public.enrollment_requests
  for each row execute function public.check_enrollment_student_role();
