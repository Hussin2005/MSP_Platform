-- Instructor invitation emails.
-- Until now "Invite an instructor" only inserted a row in instructor_invites: nothing was emailed,
-- so the invited person never heard from the platform (the admin page said "Invitation created").
-- This migration queues an invitation email through the existing outbox + free Gmail SMTP pipeline,
-- so it is sent by the same cron-driven send-email function and shows on the admin Email delivery page.
-- Additive only: no existing row is deleted or rewritten.

-- 1. The outbox now carries either an application email or an invitation email ------------------
alter table public.notification_outbox alter column application_id drop not null;
alter table public.notification_outbox alter column recipient_id drop not null;
alter table public.notification_outbox
  add column invite_id uuid references public.instructor_invites (id) on delete cascade;

alter table public.notification_outbox drop constraint notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('application_received', 'interview_scheduled', 'application_accepted', 'application_rejected',
                  'instructor_invite'));

-- One invitation email per invitation, no matter how many times it is queued.
create unique index notification_outbox_invite_key on public.notification_outbox (invite_id, kind);
create index notification_outbox_invite_idx on public.notification_outbox (invite_id);

-- An application email keeps its application, an invitation email keeps its invitation.
alter table public.notification_outbox add constraint notification_outbox_source_check
  check ((application_id is not null) or (invite_id is not null));

comment on column public.notification_outbox.invite_id is
  'Set on instructor_invite emails; application emails leave it null.';

-- 2. Queue (or re-queue) the invitation email --------------------------------------------------
create or replace function public.queue_invite_email(_invite uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare e text; exp timestamptz;
begin
  select i.email, i.expires_at into e, exp
    from public.instructor_invites i
   where i.id = _invite and i.status = 'pending';
  if e is null then return; end if;   -- revoked, expired-and-revoked or already accepted: no email

  insert into public.notification_outbox (invite_id, kind, to_email, subject, body)
  values (
    _invite, 'instructor_invite', e,
    'You are invited to join MSP Platform as an instructor',
    'Hello,' || E'\n\n' ||
    'You have been invited to join MSP Platform as an instructor.' || E'\n\n' ||
    'Register here: ' || public.app_url('/register') || E'\n\n' ||
    'Use this exact email address when you register: ' || e || E'\n' ||
    'Confirm the email that the platform sends you. Instructor access is granted automatically after that, ' ||
    'so no code or password needs to be shared with anyone.' || E'\n\n' ||
    'If you already have an account, sign in instead: ' || public.app_url('/login') || E'\n\n' ||
    'This invitation is valid until ' || to_char(exp at time zone 'UTC', 'DD Mon YYYY') || ' (UTC).' || E'\n\n' ||
    'MSP Platform')
  on conflict (invite_id, kind) do update
    set to_email = excluded.to_email, subject = excluded.subject, body = excluded.body,
        status = 'pending', attempts = 0, last_error = null, next_attempt_at = now(), sent_at = null;
end;
$$;

-- 3. Creating an invitation now sends it -------------------------------------------------------
create or replace function public.invite_instructor(_email text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare e text := lower(btrim(_email)); inv uuid; uid uuid;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if e is null or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = 'check_violation'; end if;
  update public.instructor_invites set status = 'revoked' where email = e and status = 'pending' and expires_at <= now();
  insert into public.instructor_invites (email, invited_by) values (e, auth.uid()) returning id into inv;
  -- If a confirmed account with this email already exists, promote it right away (no email needed).
  select id into uid from auth.users where lower(email) = e and email_confirmed_at is not null;
  if uid is not null and exists (select 1 from public.profiles where id = uid) then
    if exists (select 1 from public.user_roles where user_id = uid and role = 'admin') then
      raise exception 'that account is an admin' using errcode = 'check_violation';
    end if;
    perform public.apply_instructor_invite(uid, inv);
  end if;
  perform public.queue_invite_email(inv);
  return inv;
end;
$$;

-- 4. An admin can email a pending invitation again (lost, in spam, address typo fixed elsewhere) --
create or replace function public.resend_instructor_invite(_invite uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.instructor_invites where id = _invite and status = 'pending') then
    raise exception 'only a pending invitation can be emailed again' using errcode = 'check_violation';
  end if;
  perform public.queue_invite_email(_invite);
end;
$$;

-- 5. Email delivery page: invitations are labelled and can be retried like any other email ------
create or replace function public.admin_email_deliveries(_status text default null, _limit integer default 25, _offset integer default 0)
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

-- 6. Privileges ---------------------------------------------------------------------------------
revoke all on function public.queue_invite_email(uuid), public.resend_instructor_invite(uuid)
  from public, anon, authenticated;
grant execute on function public.invite_instructor(text), public.resend_instructor_invite(uuid) to authenticated;
