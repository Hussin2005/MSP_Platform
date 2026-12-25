-- The rejection email points the student at the other tracks instead of saying "You can apply again."
--
-- Since 20261221170000_block_reapply_after_rejection.sql a rejection closes that track to the
-- student for good, so the old closing line promised something the platform refuses. The owner
-- asked for the same sentence with only that line changed, and without spelling out the refusal,
-- so it now reads "You can apply to other tracks." Only the rejected branch changes; every other
-- notice keeps the wording from 20261225210000_interview_time_cairo.sql.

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
                      else 'Your interview is set for ' || to_char(new.interview_at at time zone 'Africa/Cairo', 'DD Mon YYYY, HH12:MI AM') || ' (Cairo time).' end,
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
                                  E'\nYou can apply to other tracks.'
             else 'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'Africa/Cairo', 'DD Mon YYYY, HH12:MI AM') || ' (Cairo time).' ||
                  coalesce(E'\nWhere: ' || new.interview_location, '') end
      || E'\n\nSee your applications: ' || public.app_url('/student/applications'));
    end if;
  elsif new.interview_at is distinct from old.interview_at or new.interview_location is distinct from old.interview_location then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, 'interview rescheduled');
    perform public.notify_user(new.student_id, 'application_interview_scheduled', 'Interview updated: ' || t,
      'Your interview is set for ' || to_char(new.interview_at at time zone 'Africa/Cairo', 'DD Mon YYYY, HH12:MI AM') || ' (Cairo time).', '/student/applications');
    perform public.queue_application_email(new.id, new.student_id, 'interview_scheduled',
      'Interview updated: ' || t,
      'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'Africa/Cairo', 'DD Mon YYYY, HH12:MI AM') || ' (Cairo time).' ||
      coalesce(E'\nWhere: ' || new.interview_location, '') ||
      E'\n\nSee your applications: ' || public.app_url('/student/applications'));
  end if;
  return new;
end;
$function$

