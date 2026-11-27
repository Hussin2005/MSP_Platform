-- Email notifications for the application workflow (Phase 5).
-- A queued outbox, drained by the send-email Edge Function over free Gmail SMTP (port 465).
--   * One row per application + recipient + kind: unique, so no duplicate emails.
--   * Retries with backoff, up to 5 attempts; failed rows stay for inspection.
--   * The trigger queues rows in the same transaction as the change, so nothing is lost.
--   * The function authenticates with the service-role key or a hook secret; both live only
--     in function secrets and (for the scheduler) the Supabase Vault - never in this repo.
--   * Links are app paths on the configured site URL and require sign-in. No tokens in emails.

create table public.notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references public.track_applications (id) on delete cascade,
  recipient_id    uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('application_received', 'interview_scheduled', 'application_accepted', 'application_rejected')),
  to_email        text not null,
  subject         text not null check (char_length(subject) between 1 and 300),
  body            text not null check (char_length(body) between 1 and 8000),
  status          text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts        integer not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  constraint notification_outbox_unique unique (application_id, recipient_id, kind)
);
create index notification_outbox_due_idx on public.notification_outbox (status, next_attempt_at) where status in ('pending', 'sending');
create index notification_outbox_app_idx on public.notification_outbox (application_id);
create index notification_outbox_recipient_idx on public.notification_outbox (recipient_id);

alter table public.notification_outbox enable row level security;
-- No policies: only the service role (the Edge Function) reads and writes this table.

comment on table public.notification_outbox is 'Queued application emails, sent by the send-email Edge Function. Unique per application, recipient and kind.';

-- Base URL for links in emails. Admins can change it once the site is deployed:
--   select public.update_platform_setting('site_url', '"https://<pages-url>"');
create or replace function public.app_url(_path text)
returns text language sql stable security definer set search_path = ''
as $$
  select rtrim(coalesce(nullif((select value #>> '{}' from public.platform_settings where key = 'site_url'), ''),
                        'http://localhost:5173'), '/') || _path;
$$;

-- Queue (or re-queue) one email. The upsert keeps it duplicate-free: rescheduling an interview
-- overwrites the queued row instead of adding a second one.
create or replace function public.queue_application_email(_application uuid, _recipient uuid, _kind text, _subject text, _body text)
returns void language plpgsql security definer set search_path = ''
as $$
declare em text;
begin
  select u.email::text into em from auth.users u where u.id = _recipient;
  if em is null or em = '' then return; end if;   -- no address: in-app notification still went out
  insert into public.notification_outbox (application_id, recipient_id, kind, to_email, subject, body)
  values (_application, _recipient, _kind, em, _subject, _body)
  on conflict (application_id, recipient_id, kind) do update
    set to_email = excluded.to_email, subject = excluded.subject, body = excluded.body,
        status = 'pending', attempts = 0, last_error = null, next_attempt_at = now(), sent_at = null;
end;
$$;

-- Extend the application trigger: queue an email next to every in-app notification.
create or replace function public.track_application_after_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare r record; n integer := 0; t text; sname text;
begin
  select title into t from public.tracks where id = new.track_id;
  select coalesce(nullif(full_name, ''), 'A student') into sname from public.profiles where id = new.student_id;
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
$$;

-- The Edge Function claims a due batch atomically, sends it, then resolves each row.
create or replace function public.claim_outbox_batch(_limit integer default 20)
returns setof public.notification_outbox language plpgsql security definer set search_path = ''
as $$
begin
  return query
    update public.notification_outbox o
       set status = 'sending', attempts = o.attempts + 1, next_attempt_at = now() + interval '10 minutes'
     where o.id in (select id from public.notification_outbox
                     where ((status = 'pending' and next_attempt_at <= now())
                         or (status = 'sending' and next_attempt_at <= now()))   -- a crashed send becomes due again
                     order by created_at
                     limit least(greatest(_limit, 1), 100)
                     for update skip locked)
    returning o.*;
end;
$$;

create or replace function public.resolve_outbox_email(_id uuid, _ok boolean, _error text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if _ok then
    update public.notification_outbox
       set status = 'sent', sent_at = now(), last_error = null
     where id = _id;
  else
    update public.notification_outbox
       set status = case when attempts >= 5 then 'failed' else 'pending' end,
           last_error = left(coalesce(_error, 'unknown error'), 1000),
           next_attempt_at = now() + least(attempts, 5) * interval '5 minutes'
     where id = _id;
  end if;
end;
$$;

revoke all on function public.app_url(text), public.queue_application_email(uuid, uuid, text, text, text),
  public.claim_outbox_batch(integer), public.resolve_outbox_email(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_outbox_batch(integer), public.resolve_outbox_email(uuid, boolean, text) to service_role;

-- Scheduler: every minute, ask the send-email Edge Function to drain the queue.
-- The gateway requires a project JWT, so the call carries the anon key as the bearer token and
-- the hook secret as a header the function checks. Both live in the Supabase Vault, read here at
-- run time; they are inserted once by hand (see docs/APPLICATIONS.md), never committed.
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron/pg_net not available (local test database); skipping email scheduler';
    return;
  end if;

  begin
    execute 'create extension if not exists pg_net';
  exception when others then
    raise notice 'could not enable pg_net (%); skipping email scheduler', sqlerrm;
    return;
  end;
  begin
    execute 'create extension if not exists pg_cron with schema pg_catalog';
  exception when others then
    raise notice 'could not enable pg_cron (%); skipping email scheduler', sqlerrm;
    return;
  end;

  if exists (select 1 from cron.job where jobname = 'send-email-outbox') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'send-email-outbox';
  end if;
  perform cron.schedule('send-email-outbox', '* * * * *', $c$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'send_email_function_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'send_email_anon_key'),
        'x-hook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'send_email_hook_secret')),
      body := '{"mode": "process-outbox"}'::jsonb,
      timeout_milliseconds := 30000);
  $c$);
end $$;
