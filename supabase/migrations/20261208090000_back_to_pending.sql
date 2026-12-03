-- Back to pending: an applicant with a scheduled interview (or waiting) can be returned to pending. The student is not notified.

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
         or (old.status = 'interview_scheduled' and new.status in ('pending', 'waiting', 'accepted', 'rejected'))
         or (old.status = 'waiting' and new.status in ('pending', 'interview_scheduled', 'accepted', 'rejected'))) then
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
    if new.status not in ('waiting', 'pending') then  -- waiting and back-to-pending are internal moves: the student is not notified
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

create function public.set_application_pending(_application uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.track_applications%rowtype;
begin
  select * into r from public.track_applications where id = _application for update;
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled', 'waiting') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  if r.status = 'pending' then return; end if;
  update public.track_applications set status = 'pending', interview_at = null, interview_location = null, decision_note = null where id = _application;
end;
$$;
revoke all on function public.set_application_pending(uuid) from public, anon, authenticated;
grant execute on function public.set_application_pending(uuid) to authenticated;
