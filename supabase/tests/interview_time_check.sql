-- The interview email and notice carry the Cairo clock time, not UTC.
-- Everything here is rolled back, so it runs against production without leaving a row.
begin;

do $$
declare
  v_app uuid;
  v_body text;
  v_subject text;
begin
  select a.id into v_app from public.track_applications a
   where a.status = 'pending' order by a.created_at desc limit 1;
  if v_app is null then raise exception 'no pending application to test with'; end if;

  -- 15:00 UTC is 17:00 in Cairo in winter (EET, UTC+2).
  update public.track_applications
     set status = 'interview_scheduled', interview_at = timestamptz '2026-12-26 15:00:00+00'
   where id = v_app;

  select o.subject, o.body into v_subject, v_body
    from public.notification_outbox o
   where o.application_id = v_app and o.kind = 'interview_scheduled'
   order by o.created_at desc limit 1;

  if v_body is null then raise exception 'no interview email was queued'; end if;
  if position('26 Dec 2026, 05:00 PM (Cairo time)' in v_body) = 0 then
    raise exception 'email body does not show the Cairo time: %', v_body; end if;
  if position('UTC' in v_body) > 0 then
    raise exception 'email body still says UTC: %', v_body; end if;
  raise notice 'ok: scheduled email says %', split_part(v_body, E'\n', 1);

  -- Rescheduling formats the same way (27 Dec, 13:30 UTC = 15:30 Cairo).
  update public.track_applications
     set interview_at = timestamptz '2026-12-27 13:30:00+00'
   where id = v_app;

  select o.body into v_body from public.notification_outbox o
   where o.application_id = v_app and o.kind = 'interview_scheduled'
   order by o.created_at desc limit 1;
  if position('27 Dec 2026, 03:30 PM (Cairo time)' in v_body) = 0 then
    raise exception 'rescheduled email body is wrong: %', v_body; end if;
  raise notice 'ok: rescheduled email says %', split_part(v_body, E'\n', 1);

  raise notice 'ok: subject is "%"', v_subject;
end $$;

rollback;
