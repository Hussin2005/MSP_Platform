-- The rejection email tells the student that track is closed to them, but other tracks are open.
-- Everything runs in one transaction and is rolled back, so production data is not touched.
begin;

do $$
declare
  a record;
  admin_uid text;
  mail text;
  inapp text;
begin
  select id, student_id, track_id into a
    from public.track_applications
   where status in ('pending', 'waiting', 'interview_scheduled')
   limit 1;
  if a is null then
    raise notice 'SKIPPED: no open application to reject';
    return;
  end if;

  select user_id::text into admin_uid from public.user_roles where role = 'admin' limit 1;
  perform set_config('request.jwt.claim.sub', admin_uid, true);
  update public.track_applications
     set status = 'rejected', decision_note = 'Testing the rejection email.'
   where id = a.id;

  select body into mail from public.notification_outbox
   where application_id = a.id and kind = 'application_rejected'
   order by created_at desc limit 1;
  select body into inapp from public.notifications
   where user_id = a.student_id and type = 'application_rejected'
   order by created_at desc limit 1;

  raise notice 'EMAIL: %', mail;
  raise notice 'IN-APP: %', inapp;

  if mail is null then
    raise exception 'no rejection email was queued';
  end if;
  if mail like '%You can apply again%' then
    raise exception 'the email still says "You can apply again"';
  end if;
  if mail not like '%You cannot apply to this track again, but you can apply to other tracks%' then
    raise exception 'the email does not say other tracks are still open';
  end if;
  raise notice 'PASS: rejection email says the track is closed and other tracks are open';
end $$;

rollback;
