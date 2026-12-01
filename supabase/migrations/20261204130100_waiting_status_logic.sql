-- Waiting: an instructor who is unsure about an applicant can defer them and decide (or schedule an interview) later.

CREATE OR REPLACE FUNCTION public.track_application_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Deleting the decider (ON DELETE SET NULL on decided_by) is made by the foreign-key trigger; nothing else may change.
  if pg_trigger_depth() > 1 and new.decided_by is null and old.decided_by is not null
     and (to_jsonb(new) - 'decided_by' - 'updated_at') = (to_jsonb(old) - 'decided_by' - 'updated_at') then
    return new;
  end if;
  if new.track_id <> old.track_id or new.student_id <> old.student_id or new.statement <> old.statement or new.created_at <> old.created_at then
    raise exception 'application identity and statement cannot be changed' using errcode = 'check_violation';
  end if;
  if old.status in ('accepted', 'rejected') then
    raise exception 'application already decided' using errcode = 'check_violation';
  end if;
  if new.status <> old.status then
    if not ((old.status = 'pending' and new.status in ('interview_scheduled', 'waiting', 'accepted', 'rejected'))
         or (old.status = 'interview_scheduled' and new.status in ('waiting', 'accepted', 'rejected'))
         or (old.status = 'waiting' and new.status in ('interview_scheduled', 'accepted', 'rejected'))) then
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
$function$;

CREATE OR REPLACE FUNCTION public.track_application_after_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; n integer := 0; t text; sname text;
begin
  select title into t from public.tracks where id = new.track_id;
  select coalesce(coalesce(nullif(username, ''), nullif(full_name, '')), 'A student') into sname from public.profiles where id = new.student_id;
  if tg_op = 'INSERT' then
    insert into public.application_events (application_id, actor_id, from_status, to_status) values (new.id, new.student_id, null, new.status);
    for r in select instructor_id as uid from public.track_instructors where track_id = new.track_id loop
      perform public.notify_user(r.uid, 'application_received', 'New application: ' || t, sname || ' applied to ' || t || '.', '/instructor/applications/' || new.id);
      perform public.queue_application_email(new.id, r.uid, 'application_received',
        'New application: ' || t,
        sname || ' applied to ' || t || '.' || E'\n\nReview the application: ' || public.app_url('/instructor/applications/' || new.id));
      n := n + 1;
    end loop;
    if n = 0 then  -- nobody teaches this track yet: tell the admins
      for r in select user_id as uid from public.user_roles where role = 'admin' loop
        perform public.notify_user(r.uid, 'application_received', 'New application (no instructor assigned): ' || t, sname || ' applied to ' || t || '.', '/admin/applications/' || new.id);
        perform public.queue_application_email(new.id, r.uid, 'application_received',
          'New application (no instructor assigned): ' || t,
          sname || ' applied to ' || t || ' and no instructor is assigned yet.' || E'\n\nReview the application: ' || public.app_url('/admin/applications/' || new.id));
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
    if new.status <> 'waiting' then  -- waiting is an internal deferral: the student is not notified
    perform public.notify_user(new.student_id, 'application_' || new.status::text,
      case new.status when 'accepted' then 'Application accepted: ' || t
                      when 'rejected' then 'Application update: ' || t
                      else 'Interview scheduled: ' || t end,
      case new.status when 'accepted' then 'You now have access to ' || t || '.'
                      when 'rejected' then coalesce(new.decision_note, 'Your application was not accepted.')
                      else 'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' end,
      '/student/applications');
    perform public.queue_application_email(new.id, new.student_id,
      case new.status when 'accepted' then 'application_accepted'
                      when 'rejected' then 'application_rejected'
                      else 'interview_scheduled' end,
      case new.status when 'accepted' then 'Application accepted: ' || t
                      when 'rejected' then 'Application update: ' || t
                      else 'Interview scheduled: ' || t end,
      case new.status
             when 'accepted' then 'Good news: you were accepted to ' || t || '. You now have access to the track.'
             when 'rejected' then 'Your application to ' || t || ' was not accepted.' ||
                                  coalesce(E'\nNote from the team: ' || new.decision_note, '') ||
                                  E'\nYou can apply again.'
             else 'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' ||
                  coalesce(E'\nWhere: ' || new.interview_location, '') end
      || E'\n\nSee your applications: ' || public.app_url('/student/applications'));
    end if;
  elsif new.interview_at is distinct from old.interview_at or new.interview_location is distinct from old.interview_location then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, 'interview rescheduled');
    perform public.notify_user(new.student_id, 'application_interview_scheduled', 'Interview updated: ' || t,
      'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.', '/student/applications');
    perform public.queue_application_email(new.id, new.student_id, 'interview_scheduled',
      'Interview updated: ' || t,
      'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' ||
      coalesce(E'\nWhere: ' || new.interview_location, '') ||
      E'\n\nSee your applications: ' || public.app_url('/student/applications'));
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.schedule_interview(_application uuid, _at timestamp with time zone, _location text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled', 'waiting') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  if _at is null or _at < now() - interval '5 minutes' then
    raise exception 'interview time must be in the future' using errcode = 'check_violation'; end if;
  update public.track_applications
     set status = 'interview_scheduled', interview_at = _at, interview_location = nullif(left(btrim(coalesce(_location, '')), 500), '')
   where id = _application;
end;
$function$;

CREATE OR REPLACE FUNCTION public.decide_application(_application uuid, _accept boolean, _note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;   -- serializes concurrent deciders
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled', 'waiting') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  update public.track_applications
     set status = case when _accept then 'accepted'::public.application_status else 'rejected'::public.application_status end,
         decision_note = nullif(left(btrim(coalesce(_note, '')), 2000), '')
   where id = _application;
end;
$function$;

create function public.set_application_waiting(_application uuid, _note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled', 'waiting') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  if r.status = 'waiting' then return; end if;
  update public.track_applications set status = 'waiting', decision_note = nullif(left(btrim(coalesce(_note, '')), 2000), '') where id = _application;
end;
$$;
revoke all on function public.set_application_waiting(uuid, text) from public, anon, authenticated;
grant execute on function public.set_application_waiting(uuid, text) to authenticated;

drop index public.track_applications_active_key;
create unique index track_applications_active_key on public.track_applications (track_id, student_id)
  where status in ('pending', 'interview_scheduled', 'waiting', 'accepted');

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'waiting', count(*) filter (where status = 'waiting'),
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
$function$;

CREATE OR REPLACE FUNCTION public.track_analytics_list()
 RETURNS TABLE(track_id uuid, title text, status track_status, applicants bigint, pending bigint, accepted bigint, rejected bigint, active_students bigint, sessions bigint, attendance_rate numeric, published_assignments bigint, expected_submissions bigint, submissions bigint, evaluated bigint, completion_rate numeric, points_total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not (public.is_admin() or public.is_instructor()) then raise exception 'not allowed' using errcode = 'insufficient_privilege'; end if;
  return query
    with t as (
      select tr.id, tr.title, tr.status from public.tracks tr
      where public.is_admin() or exists (select 1 from public.track_instructors ti where ti.track_id = tr.id and ti.instructor_id = auth.uid())),
    ap as (
      select a.track_id, count(*) as total, count(*) filter (where a.status in ('pending', 'interview_scheduled', 'waiting')) as pend,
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
$function$;

CREATE OR REPLACE FUNCTION public.track_analytics(_track uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'waiting', count(*) filter (where status = 'waiting'),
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
$function$;
