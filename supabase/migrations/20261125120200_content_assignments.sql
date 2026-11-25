-- Phase 2 / migration 3: modules, learning materials, assignments, submissions, grades.

create type public.material_type as enum ('document', 'video', 'recording', 'link', 'file');

create table public.course_modules (
  id           uuid primary key default gen_random_uuid(),
  course_id    uuid not null references public.courses (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  position     integer not null default 0 check (position >= 0),
  is_published boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint course_modules_id_course_key unique (id, course_id)
);
create index course_modules_course_idx on public.course_modules (course_id, position);
create trigger course_modules_set_updated_at before update on public.course_modules
  for each row execute function public.set_updated_at();

create table public.learning_materials (
  id            uuid primary key default gen_random_uuid(),
  course_id     uuid not null references public.courses (id) on delete cascade,
  module_id     uuid,
  title         text not null check (char_length(title) between 1 and 200),
  description   text,
  material_type public.material_type not null default 'document',
  url           text,
  storage_path  text,
  position      integer not null default 0 check (position >= 0),
  is_published  boolean not null default false,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint learning_materials_source_check check (url is not null or storage_path is not null),
  -- module must belong to the same course
  constraint learning_materials_module_fk foreign key (module_id, course_id)
    references public.course_modules (id, course_id) on delete cascade
);
create index learning_materials_course_idx on public.learning_materials (course_id, position);
create index learning_materials_module_idx on public.learning_materials (module_id);
create trigger learning_materials_set_updated_at before update on public.learning_materials
  for each row execute function public.set_updated_at();

create table public.assignments (
  id           uuid primary key default gen_random_uuid(),
  course_id    uuid not null references public.courses (id) on delete restrict,
  module_id    uuid,
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  due_at       timestamptz,
  max_score    numeric(6,2) not null default 100 check (max_score > 0),
  allow_late   boolean not null default false,
  is_published boolean not null default false,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint assignments_id_course_key unique (id, course_id),
  constraint assignments_module_fk foreign key (module_id, course_id)
    references public.course_modules (id, course_id)
);
create index assignments_course_idx on public.assignments (course_id, due_at);
create index assignments_module_idx on public.assignments (module_id);
create trigger assignments_set_updated_at before update on public.assignments
  for each row execute function public.set_updated_at();

create table public.assignment_attachments (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  file_name     text not null,
  storage_path  text not null,
  mime_type     text,
  size_bytes    bigint check (size_bytes is null or size_bytes >= 0),
  created_at    timestamptz not null default now()
);
create index assignment_attachments_assignment_idx on public.assignment_attachments (assignment_id);

create table public.submissions (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete restrict,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  body          text,
  submitted_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint submissions_key unique (assignment_id, student_id)  -- one submission per student per assignment
);
create index submissions_student_idx on public.submissions (student_id);
create trigger submissions_set_updated_at before update on public.submissions
  for each row execute function public.set_updated_at();

create table public.submission_files (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  file_name     text not null,
  storage_path  text not null,
  mime_type     text,
  size_bytes    bigint check (size_bytes is null or size_bytes >= 0),
  created_at    timestamptz not null default now()
);
create index submission_files_submission_idx on public.submission_files (submission_id);

create table public.submission_feedback (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  author_id     uuid references public.profiles (id) on delete set null,
  body          text not null check (char_length(body) between 1 and 5000),
  created_at    timestamptz not null default now()
);
create index submission_feedback_submission_idx on public.submission_feedback (submission_id);

create table public.grades (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submissions (id) on delete cascade,
  score         numeric(6,2) not null check (score >= 0),
  graded_by     uuid references public.profiles (id) on delete set null,
  graded_at     timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger grades_set_updated_at before update on public.grades
  for each row execute function public.set_updated_at();

-- Lookup helpers (SECURITY DEFINER) used by policies and triggers.
create function public.course_of_assignment(_assignment uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select course_id from public.assignments where id = _assignment $$;

create function public.course_of_submission(_submission uuid)
returns uuid language sql stable security definer set search_path = ''
as $$ select a.course_id from public.submissions s join public.assignments a on a.id = s.assignment_id where s.id = _submission $$;

create function public.owns_submission(_submission uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.submissions where id = _submission and student_id = auth.uid()) $$;

create function public.submission_is_graded(_submission uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.grades where submission_id = _submission) $$;

create function public.assignment_is_published(_assignment uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce((select is_published from public.assignments where id = _assignment), false) $$;

-- Submission rules: student must be enrolled, assignment published, deadline respected, no edits after grading.
create function public.enforce_submission_rules()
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
    if not exists (select 1 from public.course_enrollments ce
                   where ce.course_id = a.course_id and ce.student_id = new.student_id and ce.status = 'active') then
      raise exception 'student is not actively enrolled in this course' using errcode = 'check_violation';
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
create trigger submissions_enforce_rules before insert or update on public.submissions
  for each row execute function public.enforce_submission_rules();

create function public.enforce_grade_bounds()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  m numeric;
begin
  select a.max_score into m
  from public.submissions s join public.assignments a on a.id = s.assignment_id
  where s.id = new.submission_id;
  if new.score > m then
    raise exception 'score % exceeds max_score %', new.score, m using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger grades_enforce_bounds before insert or update of score on public.grades
  for each row execute function public.enforce_grade_bounds();

-- Files cannot change after grading.
create function public.lock_submission_files()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  sid uuid := coalesce(new.submission_id, old.submission_id);
begin
  if exists (select 1 from public.grades g where g.submission_id = sid) then
    raise exception 'submission is already graded and locked' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger submission_files_lock before insert or update or delete on public.submission_files
  for each row execute function public.lock_submission_files();
