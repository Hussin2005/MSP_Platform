-- Phase 2 / migration 1: identity (profiles, user_roles), shared helpers.
-- Roles live ONLY in public.user_roles and are never read from client-supplied data.

create type public.app_role as enum ('admin', 'instructor', 'student');

-- Generic updated_at trigger
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (char_length(full_name) <= 200),
  avatar_url  text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.profiles is 'Display data for each auth user. Email stays in auth.users (not duplicated).';

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.user_roles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.app_role not null,
  granted_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint user_roles_user_role_key unique (user_id, role)
);
create index user_roles_role_idx on public.user_roles (role);
comment on table public.user_roles is 'Role grants. Writable only through admin RPCs (grant_role / revoke_role).';

-- Role helper functions (SECURITY DEFINER so RLS policies can call them without recursion).
create function public.has_role(_role public.app_role)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and ur.role = _role and p.is_active
  );
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.has_role('admin'::public.app_role) $$;

create function public.is_instructor() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.has_role('instructor'::public.app_role) $$;

-- New auth user => profile + 'student' role. The role is hardcoded: signup metadata is never trusted.
create function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 200));
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
