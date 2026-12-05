-- Account emails on the admin Email delivery page.
--
-- Confirmation, password-reset and email-change emails are sent by Supabase Auth itself over the
-- same free Gmail SMTP, so they never pass through public.notification_outbox and never showed on
-- the Email delivery page. The auth server does record when it last sent each of them, per address
-- (auth.users.confirmation_sent_at / recovery_sent_at / email_change_sent_at), which is what this
-- exposes: one row per address per email type, newest first.
--
-- Read-only over auth.users. Nothing in the auth flow, the templates or the SMTP settings changes,
-- and these rows are never sent or retried from here (Supabase Auth owns them).

create or replace function public.admin_auth_emails(_kind text default null, _limit integer default 25, _offset integer default 0)
returns table (row_key text, kind text, email text, recipient_name text, status text, sent_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _kind is not null and _kind not in ('email_confirmation', 'password_reset', 'email_change') then
    raise exception 'unknown account email type' using errcode = 'check_violation';
  end if;
  return query
    with account_emails as (
      select 'email_confirmation:' || u.id::text as row_key,
             'email_confirmation'::text as kind,
             u.email::text as email,
             p.full_name as recipient_name,
             case when u.email_confirmed_at is not null then 'confirmed' else 'waiting' end::text as status,
             u.confirmation_sent_at as sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.confirmation_sent_at is not null and u.deleted_at is null
      union all
      select 'password_reset:' || u.id::text, 'password_reset', u.email::text, p.full_name, 'sent'::text, u.recovery_sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.recovery_sent_at is not null and u.deleted_at is null
      union all
      select 'email_change:' || u.id::text, 'email_change', u.email::text, p.full_name, 'sent'::text, u.email_change_sent_at
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.email_change_sent_at is not null and u.deleted_at is null
    )
    select a.row_key, a.kind, a.email, a.recipient_name, a.status, a.sent_at, count(*) over ()
      from account_emails a
     where _kind is null or a.kind = _kind
     order by a.sent_at desc
     limit greatest(least(coalesce(_limit, 25), 100), 1) offset greatest(coalesce(_offset, 0), 0);
end;
$$;

-- The three cards above the outbox table stay outbox-only; the account email counts are added
-- next to them so the page can show both pipelines.
create or replace function public.admin_email_summary()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  return (select jsonb_build_object(
            'pending', count(*) filter (where status in ('pending', 'sending')),
            'sent', count(*) filter (where status = 'sent'),
            'failed', count(*) filter (where status = 'failed'),
            'total', count(*))
          from public.notification_outbox)
      || (select jsonb_build_object(
            'authConfirmationSent', count(*) filter (where confirmation_sent_at is not null),
            'authWaiting', count(*) filter (where confirmation_sent_at is not null and email_confirmed_at is null),
            'authConfirmed', count(*) filter (where email_confirmed_at is not null),
            'authResetSent', count(*) filter (where recovery_sent_at is not null))
          from auth.users where deleted_at is null);
end;
$$;

revoke all on function public.admin_auth_emails(text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_auth_emails(text, integer, integer) to authenticated;

comment on function public.admin_auth_emails(text, integer, integer) is
  'Account emails (confirmation, password reset, email change) as the auth server last sent them. Admin only, read-only.';
