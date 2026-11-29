-- The invitation email linked to plain /register, so an invited instructor landed on a page headed
-- "Create your student account" and only became an instructor after confirming. The link now marks
-- the invitation, and the registration page says instructor registration for that link.
-- Additive only: one function replaced, no row deleted or rewritten. Invitations already sent keep
-- their old link (the page still works, just with the student wording); "Resend email" sends the new one.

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
    'Register here: ' || public.app_url('/register?invite=instructor') || E'\n\n' ||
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

revoke all on function public.queue_invite_email(uuid) from public, anon, authenticated;
