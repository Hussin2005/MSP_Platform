-- Phase 9: notifications (all required events, preferences), email delivery visibility,
-- admin / instructor / track analytics, and paginated report queries.
--
-- Security model:
--   * Every function is SECURITY DEFINER with a pinned search_path and checks the caller itself
--     (admin, or an instructor assigned to the track). Nothing here can be called by anon.
--   * Instructors only ever see tracks they are assigned to (can_manage_track).
--   * Reports return names and learning data only: no emails, phones or application statements.
--   * Application emails keep working exactly as in Phase 5 (every assigned instructor, admins
--     when nobody is assigned, unique per application/recipient/kind).

-- 1. Notification categories and preferences -------------------------------------------------

create table public.notification_categories (
  category    text primary key,
  label       text not null,
  description text not null,
  is_critical boolean not null default false,
  sort_order  integer not null default 0
);
insert into public.notification_categories (category, label, description, is_critical, sort_order) values
  ('applications', 'Applications', 'New applications, interviews and decisions. Always on.', true, 1),
  ('account',      'Account and security', 'Sign-in, role and account changes. Always on.', true, 2),
  ('enrollments',  'Enrollments', 'Being enrolled in a track, and new students joining your track.', false, 3),
  ('content',      'Sessions and materials', 'New sessions and learning materials.', false, 4),
  ('assignments',  'Assignments', 'New assignments and upcoming deadlines.', false, 5),
  ('grading',      'Grades and feedback', 'Evaluations, grades and instructor feedback.', false, 6),
  ('attendance',   'Attendance', 'When your attendance for a session is recorded or corrected.', false, 7),
  ('rewards',      'Points and badges', 'Points awarded or changed, and badges earned.', false, 8);
alter table public.notification_categories enable row level security;
create policy notification_categories_read on public.notification_categories for select to authenticated using (true);
grant select on public.notification_categories to authenticated;

-- Maps a notification type to its category. Unknown types fall into "account" (critical), so a new
-- kind of notification can never be silently switched off by a preference.
create function public.notification_category(_type text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when _type like 'application%' then 'applications'
    when _type = 'enrollment' then 'enrollments'
    when _type in ('session', 'material') then 'content'
    when _type in ('assignment', 'deadline') then 'assignments'
    when _type in ('grade', 'feedback') then 'grading'
    when _type = 'attendance' then 'attendance'
    when _type in ('points', 'badge') then 'rewards'
    else 'account'
  end
$$;

alter table public.notifications add column category text generated always as (public.notification_category(type)) stored;
create index notifications_user_category_idx on public.notifications (user_id, category, created_at desc);

create table public.notification_preferences (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  category   text not null references public.notification_categories (category),
  in_app     boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);
alter table public.notification_preferences enable row level security;
create policy notification_preferences_own_select on public.notification_preferences for select to authenticated using (user_id = auth.uid());
-- No insert/update/delete grant: preferences change only through set_notification_preference().
grant select on public.notification_preferences to authenticated;

create function public.my_notification_preferences()
returns table (category text, label text, description text, is_critical boolean, in_app boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  return query
    select c.category, c.label, c.description, c.is_critical, (c.is_critical or coalesce(p.in_app, true))
    from public.notification_categories c
    left join public.notification_preferences p on p.category = c.category and p.user_id = auth.uid()
    order by c.sort_order;
end;
$$;

create function public.set_notification_preference(_category text, _enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare crit boolean;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  select is_critical into crit from public.notification_categories where category = _category;
  if not found then raise exception 'unknown notification category' using errcode = 'check_violation'; end if;
  if crit and not _enabled then
    raise exception 'application and security notifications cannot be turned off' using errcode = 'check_violation';
  end if;
  insert into public.notification_preferences (user_id, category, in_app) values (auth.uid(), _category, _enabled)
  on conflict (user_id, category) do update set in_app = excluded.in_app, updated_at = now();
end;
$$;

-- Every notification goes through this check, including the ones inserted directly by older triggers.
create function public.notifications_apply_preferences()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.notification_preferences p
    join public.notification_categories c on c.category = p.category
    where p.user_id = new.user_id and p.category = public.notification_category(new.type)
      and not p.in_app and not c.is_critical) then
    return null;   -- the user turned this category off
  end if;
  return new;
end;
$$;
create trigger notifications_preferences before insert on public.notifications
  for each row execute function public.notifications_apply_preferences();

create function public.unread_notification_count()
returns bigint language sql stable security definer set search_path = ''
as $$ select count(*) from public.notifications where user_id = auth.uid() and read_at is null $$;

-- 2. Notifications for the remaining events -----------------------------------------------------

-- New track enrollment: the student (unless an accepted application already told them) and the track's instructors.
create function public.notify_enrollment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare t text; sname text; r record;
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return null; end if;
  select title into t from public.tracks where id = new.track_id;
  select coalesce(nullif(full_name, ''), 'A student') into sname from public.profiles where id = new.student_id;
  if not exists (select 1 from public.track_applications a where a.track_id = new.track_id and a.student_id = new.student_id and a.status = 'accepted') then
    perform public.notify_user(new.student_id, 'enrollment', 'You are enrolled in ' || t, 'You now have access to the track.', '/student/tracks/' || new.track_id);
  end if;
  for r in select instructor_id as uid from public.track_instructors where track_id = new.track_id loop
    perform public.notify_user(r.uid, 'enrollment', 'New student in ' || t, sname || ' is now enrolled.', '/analytics/tracks/' || new.track_id);
  end loop;
  return null;
end;
$$;
create trigger track_enrollments_notify after insert or update of status on public.track_enrollments
  for each row execute function public.notify_enrollment();

-- New session published (sessions are visible to enrolled students as soon as they are active).
create function public.notify_session_published()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    insert into public.notifications (user_id, type, title, body, link)
    select te.student_id, 'session', 'New session: ' || new.title,
           'Session ' || new.session_number || case when new.starts_at is not null then ', ' || to_char(new.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC' else '' end,
           '/student/tracks/' || new.track_id
    from public.track_enrollments te where te.track_id = new.track_id and te.status = 'active';
  end if;
  return null;
end;
$$;
create trigger track_sessions_notify after insert or update of status on public.track_sessions
  for each row execute function public.notify_session_published();

-- New learning material (only published material, and only for sessions that are still active).
create function public.notify_material_published()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.is_published and (tg_op = 'INSERT' or not old.is_published)
     and (new.session_id is null or public.session_is_active_internal(new.session_id)) then
    insert into public.notifications (user_id, type, title, body, link)
    select te.student_id, 'material', 'New material: ' || new.title, null, '/student/tracks/' || new.track_id
    from public.track_enrollments te where te.track_id = new.track_id and te.status = 'active';
  end if;
  return null;
end;
$$;
-- session_is_active() depends on the caller; the trigger needs the plain check.
create function public.session_is_active_internal(_session uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.track_sessions s where s.id = _session and s.status = 'active') $$;
create trigger learning_materials_notify after insert or update of is_published on public.learning_materials
  for each row execute function public.notify_material_published();

-- Attendance recorded or corrected.
create function public.notify_attendance_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare s record;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  select title, session_number into s from public.track_sessions where id = new.session_id;
  perform public.notify_user(new.student_id, 'attendance',
    case when tg_op = 'INSERT' then 'Attendance recorded: ' else 'Attendance updated: ' end ||
      case new.status when 'present' then 'present' when 'late' then 'late' when 'absent' then 'absent' else 'excused' end,
    'Session ' || s.session_number || ': ' || s.title, '/student/attendance');
  return null;
end;
$$;
create trigger attendance_records_notify after insert or update of status on public.attendance_records
  for each row execute function public.notify_attendance_change();

-- 3. Email delivery visibility (admin only; the outbox itself stays closed to everyone) ----------------

create index if not exists notification_outbox_status_idx on public.notification_outbox (status, created_at desc);

create function public.admin_email_summary()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return (select jsonb_build_object(
    'pending', count(*) filter (where status in ('pending', 'sending')),
    'sent', count(*) filter (where status = 'sent'),
    'failed', count(*) filter (where status = 'failed'),
    'total', count(*)) from public.notification_outbox);
end;
$$;

create function public.admin_email_deliveries(_status text default null, _limit integer default 25, _offset integer default 0)
returns table (id uuid, kind text, recipient_name text, to_email text, subject text, status text, attempts integer,
               last_error text, created_at timestamptz, sent_at timestamptz, application_id uuid, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select o.id, o.kind, p.full_name, o.to_email, o.subject, o.status, o.attempts, o.last_error, o.created_at, o.sent_at,
           o.application_id, count(*) over ()
    from public.notification_outbox o left join public.profiles p on p.id = o.recipient_id
    where _status is null or o.status = _status
    order by o.created_at desc
    limit greatest(least(coalesce(_limit, 25), 100), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- A failed email can be queued again by an admin. The unique key keeps it a single row.
create function public.admin_retry_email(_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  update public.notification_outbox set status = 'pending', attempts = 0, last_error = null, next_attempt_at = now()
   where id = _id and status = 'failed';
  if not found then raise exception 'only a failed email can be retried' using errcode = 'check_violation'; end if;
end;
$$;

-- 4. Indexes for the analytics queries ---------------------------------------------------------------

create index if not exists track_applications_track_created_idx on public.track_applications (track_id, created_at);
create index if not exists track_applications_created_idx on public.track_applications (created_at);
create index if not exists track_enrollments_track_status_idx on public.track_enrollments (track_id, status);
create index if not exists attendance_records_track_status_idx on public.attendance_records (track_id, status);
create index if not exists user_roles_role_idx on public.user_roles (role);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);
create index if not exists submissions_submitted_idx on public.submissions (submitted_at);

-- 5. Admin analytics ----------------------------------------------------------------------------------

create function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object(
    'students', (select count(distinct user_id) from public.user_roles where role = 'student'),
    'instructors', (select count(distinct user_id) from public.user_roles where role = 'instructor'),
    'active_tracks', (select count(*) from public.tracks where status = 'published'),
    'total_tracks', (select count(*) from public.tracks),
    'applications', (select jsonb_build_object('total', count(*),
        'pending', count(*) filter (where status = 'pending'),
        'interview_scheduled', count(*) filter (where status = 'interview_scheduled'),
        'accepted', count(*) filter (where status = 'accepted'),
        'rejected', count(*) filter (where status = 'rejected')) from public.track_applications),
    'active_enrollments', (select count(*) from public.track_enrollments where status = 'active'),
    'enrolled_students', (select count(distinct student_id) from public.track_enrollments where status = 'active'),
    'attendance', (select jsonb_build_object('marked', count(*),
        'present', count(*) filter (where status = 'present'), 'late', count(*) filter (where status = 'late'),
        'absent', count(*) filter (where status = 'absent'), 'excused', count(*) filter (where status = 'excused'),
        'rate', round(100.0 * count(*) filter (where status in ('present', 'late')) / nullif(count(*), 0), 1)) from public.attendance_records),
    'assignments', (select jsonb_build_object('published', count(*) filter (where is_published), 'total', count(*)) from public.assignments),
    'submissions', (select jsonb_build_object('total', count(*),
        'evaluated', count(*) filter (where evaluation_status = 'evaluated'),
        'late', count(*) filter (where is_late)) from public.submissions),
    'points_total', (select coalesce(sum(points), 0) from public.point_transactions),
    'activity_7d', jsonb_build_object(
        'applications', (select count(*) from public.track_applications where created_at >= now() - interval '7 days'),
        'enrollments', (select count(*) from public.track_enrollments where enrolled_at >= now() - interval '7 days'),
        'submissions', (select count(*) from public.submissions where submitted_at >= now() - interval '7 days'),
        'attendance', (select count(*) from public.attendance_records where marked_at >= now() - interval '7 days')),
    'email', (select jsonb_build_object('pending', count(*) filter (where status in ('pending', 'sending')),
        'sent', count(*) filter (where status = 'sent'), 'failed', count(*) filter (where status = 'failed'))
        from public.notification_outbox));
end;
$$;

create function public.admin_enrollment_distribution()
returns table (track_id uuid, title text, status public.track_status, active bigint, completed bigint, dropped bigint, applications bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select t.id, t.title, t.status,
      (select count(*) from public.track_enrollments e where e.track_id = t.id and e.status = 'active'),
      (select count(*) from public.track_enrollments e where e.track_id = t.id and e.status = 'completed'),
      (select count(*) from public.track_enrollments e where e.track_id = t.id and e.status = 'dropped'),
      (select count(*) from public.track_applications a where a.track_id = t.id)
    from public.tracks t order by t.title;
end;
$$;

-- General platform activity from the audit log: who did what, no row contents.
create function public.admin_activity(_limit integer default 20, _offset integer default 0)
returns table (id uuid, action text, table_name text, actor_name text, created_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return query
    select l.id, l.action, l.table_name, p.full_name, l.created_at, count(*) over ()
    from public.audit_logs l left join public.profiles p on p.id = l.actor_id
    where l.table_name in ('tracks', 'track_applications', 'track_enrollments', 'track_instructors', 'track_sessions',
                           'attendance_records', 'grades', 'student_badges', 'user_roles', 'point_transactions')
    order by l.created_at desc
    limit greatest(least(coalesce(_limit, 20), 100), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- 6. Track analytics (admin: any track; instructor: assigned tracks only) ---------------------------------

-- Applications per day. Platform-wide (_track null) is admin only.
create function public.application_trend(_track uuid default null, _days integer default 30)
returns table (day date, applied bigint, accepted bigint, rejected bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare d integer := greatest(least(coalesce(_days, 30), 365), 7); today date := (now() at time zone 'UTC')::date;
begin
  if _track is null then
    if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  elsif not public.can_manage_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    with days as (select g::date as day from generate_series(today - (d - 1), today, interval '1 day') g),
    applied as (select (a.created_at at time zone 'UTC')::date as day, count(*) as n from public.track_applications a
                where a.created_at >= (today - (d - 1))::timestamptz and (_track is null or a.track_id = _track) group by 1),
    decided as (select (a.decided_at at time zone 'UTC')::date as day,
                       count(*) filter (where a.status = 'accepted') as acc, count(*) filter (where a.status = 'rejected') as rej
                from public.track_applications a
                where a.decided_at >= (today - (d - 1))::timestamptz and (_track is null or a.track_id = _track) group by 1)
    select days.day, coalesce(applied.n, 0), coalesce(decided.acc, 0), coalesce(decided.rej, 0)
    from days left join applied on applied.day = days.day left join decided on decided.day = days.day
    order by days.day;
end;
$$;

-- One row per track the caller can manage, computed with set-based aggregates (no per-track queries).
create function public.track_analytics_list()
returns table (track_id uuid, title text, status public.track_status, applicants bigint, pending bigint, accepted bigint, rejected bigint,
               active_students bigint, sessions bigint, attendance_rate numeric, published_assignments bigint,
               expected_submissions bigint, submissions bigint, evaluated bigint, completion_rate numeric, points_total bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (public.is_admin() or public.is_instructor()) then raise exception 'not allowed' using errcode = 'insufficient_privilege'; end if;
  return query
    with t as (
      select tr.id, tr.title, tr.status from public.tracks tr
      where public.is_admin() or exists (select 1 from public.track_instructors ti where ti.track_id = tr.id and ti.instructor_id = auth.uid())),
    ap as (
      select a.track_id, count(*) as total, count(*) filter (where a.status in ('pending', 'interview_scheduled')) as pend,
             count(*) filter (where a.status = 'accepted') as acc, count(*) filter (where a.status = 'rejected') as rej
      from public.track_applications a join t on t.id = a.track_id group by a.track_id),
    en as (
      select e.track_id, count(*) as active from public.track_enrollments e join t on t.id = e.track_id where e.status = 'active' group by e.track_id),
    se as (
      select s.track_id, count(*) as n from public.track_sessions s join t on t.id = s.track_id where s.status = 'active' group by s.track_id),
    att as (
      select r.track_id, round(100.0 * count(*) filter (where r.status in ('present', 'late')) / nullif(count(*), 0), 1) as rate
      from public.attendance_records r join t on t.id = r.track_id group by r.track_id),
    asg as (
      select a.track_id, count(*) as pub from public.assignments a join t on t.id = a.track_id where a.is_published group by a.track_id),
    sub as (
      select a.track_id, count(*) as submitted, count(*) filter (where s.evaluation_status = 'evaluated') as evaluated
      from public.submissions s join public.assignments a on a.id = s.assignment_id join t on t.id = a.track_id
      where a.is_published and exists (select 1 from public.track_enrollments te where te.track_id = a.track_id and te.student_id = s.student_id and te.status = 'active')
      group by a.track_id),
    pts as (
      select p.track_id, sum(p.points)::bigint as total from public.point_transactions p join t on t.id = p.track_id group by p.track_id)
    select t.id, t.title, t.status,
      coalesce(ap.total, 0), coalesce(ap.pend, 0), coalesce(ap.acc, 0), coalesce(ap.rej, 0),
      coalesce(en.active, 0), coalesce(se.n, 0), att.rate, coalesce(asg.pub, 0),
      coalesce(asg.pub, 0) * coalesce(en.active, 0), coalesce(sub.submitted, 0), coalesce(sub.evaluated, 0),
      round(100.0 * least(coalesce(sub.submitted, 0), coalesce(asg.pub, 0) * coalesce(en.active, 0)) / nullif(coalesce(asg.pub, 0) * coalesce(en.active, 0), 0), 1),
      coalesce(pts.total, 0)
    from t left join ap on ap.track_id = t.id left join en on en.track_id = t.id left join se on se.track_id = t.id
         left join att on att.track_id = t.id left join asg on asg.track_id = t.id left join sub on sub.track_id = t.id
         left join pts on pts.track_id = t.id
    order by t.title;
end;
$$;

-- Full overview of one track.
create function public.track_analytics(_track uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare active integer; pub integer; sub integer; ev integer;
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  select count(*) into active from public.track_enrollments where track_id = _track and status = 'active';
  select count(*) into pub from public.assignments where track_id = _track and is_published;
  select count(*), count(*) filter (where s.evaluation_status = 'evaluated') into sub, ev
    from public.submissions s join public.assignments a on a.id = s.assignment_id
    where a.track_id = _track and a.is_published
      and exists (select 1 from public.track_enrollments te where te.track_id = _track and te.student_id = s.student_id and te.status = 'active');
  return jsonb_build_object(
    'track', (select jsonb_build_object('id', t.id, 'title', t.title, 'status', t.status) from public.tracks t where t.id = _track),
    'applicants', (select jsonb_build_object('total', count(*),
        'pending', count(*) filter (where status = 'pending'),
        'interview_scheduled', count(*) filter (where status = 'interview_scheduled'),
        'accepted', count(*) filter (where status = 'accepted'),
        'rejected', count(*) filter (where status = 'rejected')) from public.track_applications where track_id = _track),
    'enrollments', (select jsonb_build_object('active', count(*) filter (where status = 'active'),
        'completed', count(*) filter (where status = 'completed'), 'dropped', count(*) filter (where status = 'dropped'),
        'accepted_students', count(*) filter (where status in ('active', 'completed'))) from public.track_enrollments where track_id = _track),
    'sessions', (select jsonb_build_object('count', count(*), 'held', count(*) filter (where coalesce(ends_at, starts_at) < now()))
        from public.track_sessions where track_id = _track and status = 'active'),
    'attendance', (select jsonb_build_object('marked', count(*),
        'present', count(*) filter (where status = 'present'), 'late', count(*) filter (where status = 'late'),
        'absent', count(*) filter (where status = 'absent'), 'excused', count(*) filter (where status = 'excused'),
        'rate', round(100.0 * count(*) filter (where status in ('present', 'late')) / nullif(count(*), 0), 1))
        from public.attendance_records where track_id = _track),
    'session_attendance', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.session_number, 'title', s.title,
        'starts_at', s.starts_at, 'marked', coalesce(x.marked, 0), 'present', coalesce(x.present, 0), 'late', coalesce(x.late, 0),
        'absent', coalesce(x.absent, 0), 'excused', coalesce(x.excused, 0)) order by s.session_number), '[]'::jsonb)
        from public.track_sessions s
        left join lateral (select count(*) as marked, count(*) filter (where r.status = 'present') as present,
              count(*) filter (where r.status = 'late') as late, count(*) filter (where r.status = 'absent') as absent,
              count(*) filter (where r.status = 'excused') as excused
            from public.attendance_records r where r.session_id = s.id) x on true
        where s.track_id = _track and s.status = 'active'),
    'assignments', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'status', a.status, 'due_at', a.due_at,
        'expected', active, 'submitted', coalesce(x.submitted, 0), 'evaluated', coalesce(x.evaluated, 0), 'late', coalesce(x.late, 0))
        order by a.due_at nulls last, a.created_at), '[]'::jsonb)
        from public.assignments a
        left join lateral (select count(*) as submitted, count(*) filter (where s.evaluation_status = 'evaluated') as evaluated,
              count(*) filter (where s.is_late) as late
            from public.submissions s
            where s.assignment_id = a.id
              and exists (select 1 from public.track_enrollments te where te.track_id = _track and te.student_id = s.student_id and te.status = 'active')) x on true
        where a.track_id = _track and a.is_published),
    'completion', jsonb_build_object('published_assignments', pub, 'expected', pub * active, 'submitted', sub, 'evaluated', ev,
        'pending_evaluation', sub - ev,
        'rate', round(100.0 * least(sub, pub * active) / nullif(pub * active, 0), 1),
        'evaluation_rate', round(100.0 * ev / nullif(sub, 0), 1)),
    'points_total', (select coalesce(sum(points), 0) from public.point_transactions where track_id = _track));
end;
$$;

-- 7. Reports: paginated, manager-only, names and learning data only -------------------------------------

create function public.report_applications(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (student_name text, status text, applied_at timestamptz, decided_at timestamptz, interview_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.full_name, a.status::text, a.created_at, a.decided_at, a.interview_at, count(*) over ()
    from public.track_applications a join public.profiles p on p.id = a.student_id
    where a.track_id = _track order by a.created_at, a.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_attendance(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (session_number integer, session_title text, session_date timestamptz, student_name text, status text, note text, marked_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select s.session_number, s.title, s.starts_at, p.full_name, r.status::text, r.note, r.marked_at, count(*) over ()
    from public.attendance_records r
    join public.track_sessions s on s.id = r.session_id
    join public.profiles p on p.id = r.student_id
    where r.track_id = _track order by s.session_number, p.full_name, r.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_submissions(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (assignment_title text, student_name text, submitted_at timestamptz, is_late boolean, evaluation_status text, score numeric, max_score numeric, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.can_manage_track(_track) then raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select a.title, p.full_name, s.submitted_at, s.is_late, s.evaluation_status::text, g.score, a.max_score, count(*) over ()
    from public.submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.profiles p on p.id = s.student_id
    left join public.grades g on g.submission_id = s.id
    where a.track_id = _track and a.is_published order by a.title, p.full_name, s.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

create function public.report_students(_track uuid, _limit integer default 500, _offset integer default 0)
returns table (student_name text, enrollment text, points bigint, present bigint, late bigint, absent bigint, excused bigint, attendance_rate numeric, total_count bigint)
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
    select p.full_name, te.status::text, coalesce(pts.total, 0), coalesce(att.present, 0), coalesce(att.late, 0),
           coalesce(att.absent, 0), coalesce(att.excused, 0), att.rate, count(*) over ()
    from public.track_enrollments te join public.profiles p on p.id = te.student_id
    left join pts on pts.student_id = te.student_id left join att on att.student_id = te.student_id
    where te.track_id = _track order by p.full_name, te.id
    limit greatest(least(coalesce(_limit, 500), 1000), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- 8. Grants ------------------------------------------------------------------------------------------------

revoke all on function
  public.my_notification_preferences(), public.set_notification_preference(text, boolean),
  public.unread_notification_count(), public.notifications_apply_preferences(), public.notify_enrollment(),
  public.notify_session_published(), public.notify_material_published(), public.session_is_active_internal(uuid),
  public.notify_attendance_change(),
  public.admin_email_summary(), public.admin_email_deliveries(text, integer, integer), public.admin_retry_email(uuid),
  public.admin_overview(), public.admin_enrollment_distribution(), public.admin_activity(integer, integer),
  public.application_trend(uuid, integer), public.track_analytics_list(), public.track_analytics(uuid),
  public.report_applications(uuid, integer, integer), public.report_attendance(uuid, integer, integer),
  public.report_submissions(uuid, integer, integer), public.report_students(uuid, integer, integer)
  from public, anon, authenticated;

grant execute on function
  public.my_notification_preferences(), public.set_notification_preference(text, boolean), public.unread_notification_count(),
  public.admin_email_summary(), public.admin_email_deliveries(text, integer, integer), public.admin_retry_email(uuid),
  public.admin_overview(), public.admin_enrollment_distribution(), public.admin_activity(integer, integer),
  public.application_trend(uuid, integer), public.track_analytics_list(), public.track_analytics(uuid),
  public.report_applications(uuid, integer, integer), public.report_attendance(uuid, integer, integer),
  public.report_submissions(uuid, integer, integer), public.report_students(uuid, integer, integer)
  to authenticated;
