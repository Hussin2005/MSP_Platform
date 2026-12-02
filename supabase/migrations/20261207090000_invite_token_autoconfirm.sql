-- Invited instructors were asked to confirm their email a second time after registering from the
-- invitation link. The old link carried no secret, so it could not prove anything: anyone could type an
-- invited address on the public page. Now every invitation has its own secret token inside the emailed
-- link. Registering with that link and that address confirms the email in the same step (the person
-- demonstrably received the email). Public student registration is unchanged.
-- Additive: one column, one function replaced, one function added. Invitations already sent keep working
-- the old way (confirm by email); "Resend email" sends a link with the token.

alter table public.instructor_invites
  add column token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

-- The token is a secret: not readable through the API, not even by admins.
revoke select on public.instructor_invites from authenticated;
grant select (id, email, status, invited_by, accepted_by, accepted_at, expires_at, created_at)
  on public.instructor_invites to authenticated;

create or replace function public.queue_invite_email(_invite uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare e text; exp timestamptz; tok text;
begin
  select i.email, i.expires_at, i.token into e, exp, tok
    from public.instructor_invites i
   where i.id = _invite and i.status = 'pending';
  if e is null then return; end if;

  insert into public.notification_outbox (invite_id, kind, to_email, subject, body)
  values (
    _invite, 'instructor_invite', e,
    'You are invited to join MSP Platform as an instructor',
    'Hello,' || E'\n\n' ||
    'You have been invited to join MSP Platform as an instructor.' || E'\n\n' ||
    'Register here: ' || public.app_url('/register?invite=instructor&token=' || tok) || E'\n\n' ||
    'Use this exact email address when you register: ' || e || E'\n' ||
    'Your email is verified by this invitation, so you can sign in right after registering. ' ||
    'Instructor access is granted automatically.' || E'\n\n' ||
    'Please do not forward this email: the link is personal to you.' || E'\n\n' ||
    'If you already have an account, sign in instead: ' || public.app_url('/login') || E'\n\n' ||
    'This invitation is valid until ' || to_char(exp at time zone 'UTC', 'DD Mon YYYY') || ' (UTC).' || E'\n\n' ||
    'MSP Platform')
  on conflict (invite_id, kind) do update
    set to_email = excluded.to_email, subject = excluded.subject, body = excluded.body,
        status = 'pending', attempts = 0, last_error = null, next_attempt_at = now(), sent_at = null;
end;
$$;
revoke all on function public.queue_invite_email(uuid) from public, anon, authenticated;

-- Called by the registration page right after sign-up, with the token from the emailed link.
-- Confirms only a brand-new (last 15 minutes), still-unconfirmed account with exactly the invited address.
-- The existing claim trigger then grants the instructor role. Returns false (and changes nothing) otherwise.
create or replace function public.confirm_invited_signup(_email text, _token text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare inv public.instructor_invites; n int;
begin
  if _email is null or _token is null or length(_token) < 32 then return false; end if;
  select * into inv from public.instructor_invites
   where email = lower(btrim(_email)) and token = _token and status = 'pending' and expires_at > now() limit 1;
  if inv.id is null then return false; end if;
  update auth.users set email_confirmed_at = now()
   where lower(email) = inv.email and email_confirmed_at is null and created_at > now() - interval '15 minutes';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
revoke all on function public.confirm_invited_signup(text, text) from public;
grant execute on function public.confirm_invited_signup(text, text) to anon, authenticated;
