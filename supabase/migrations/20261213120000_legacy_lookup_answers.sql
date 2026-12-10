-- Sign-up page: the phone lookup now also returns the answers the person sent on the old Google
-- Form, so the application questions arrive filled in and the student edits what they want to
-- change. The owner chose this, knowing the lookup is public.
--
-- The answers are personal text keyed by a phone number, so the function also stops being a free
-- bulk read:
--   * 10 lookups for the same number per 10 minutes;
--   * 120 lookups from the same client IP per 10 minutes;
--   * every attempt is logged, and the log is purged every night.
-- The client IP comes from the headers the platform itself sets (sb-forwarded-for, else
-- cf-connecting-ip, else the last hop of x-forwarded-for). A caller cannot choose those values:
-- a spoofed x-forwarded-for is prepended, so only its last hop is trusted.
--
-- Matching stays phone_key(), the rule the confirmation-time claim uses, so the card, the answers
-- shown and the application that gets claimed always agree.

create table if not exists public.legacy_lookup_log (
  id bigserial primary key,
  ip text,
  phone_key text not null,
  at timestamptz not null default now()
);
create index if not exists legacy_lookup_log_ip_idx on public.legacy_lookup_log (ip, at desc);
create index if not exists legacy_lookup_log_phone_idx on public.legacy_lookup_log (phone_key, at desc);
alter table public.legacy_lookup_log enable row level security;
revoke all on public.legacy_lookup_log from public, anon, authenticated;

-- The return shape changes, so the old function has to go rather than be replaced.
drop function if exists public.legacy_signup_lookup(text);

create function public.legacy_signup_lookup(_phone text)
returns table (
  track_id uuid,
  track_title text,
  submitted_at timestamptz,
  statement text,
  experience text,
  has_prior_activity boolean,
  prior_activity_details text,
  comments text
)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  k text := public.phone_key(_phone);
  h jsonb;
  v_ip text;
  v_attempts integer;
  v_attempts_here integer;
begin
  if k is null then return; end if;

  begin
    h := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    h := '{}'::jsonb;
  end;
  v_ip := nullif(btrim(coalesce(h ->> 'sb-forwarded-for', h ->> 'cf-connecting-ip')), '');
  if v_ip is null then
    select nullif(btrim(hop), '') into v_ip
      from unnest(string_to_array(coalesce(h ->> 'x-forwarded-for', ''), ',')) with ordinality as t(hop, i)
     order by i desc
     limit 1;
  end if;

  insert into public.legacy_lookup_log (ip, phone_key) values (v_ip, k);

  if v_ip is not null then
    select count(*) into v_attempts_here
      from public.legacy_lookup_log l
     where l.ip = v_ip and l.at > now() - interval '10 minutes';
    if v_attempts_here > 120 then
      raise exception 'Too many lookup attempts. Please try again in a few minutes.';
    end if;
  end if;

  select count(*) into v_attempts
    from public.legacy_lookup_log l
   where l.phone_key = k and l.at > now() - interval '10 minutes';
  if v_attempts > 10 then
    raise exception 'Too many lookup attempts. Please try again in a few minutes.';
  end if;

  return query
    select l.track_id, t.title, l.submitted_at, l.statement, l.experience,
           l.has_prior_activity, l.prior_activity_details, l.comments
      from public.legacy_applications l
      join public.tracks t on t.id = l.track_id
     where l.claimed_by is null
       and l.phone_keys @> array[k]
       and t.status = 'published'
     order by l.submitted_at
     limit 20;
end;
$$;
revoke all on function public.legacy_signup_lookup(text) from public;
grant execute on function public.legacy_signup_lookup(text) to anon, authenticated;

comment on function public.legacy_signup_lookup(text) is
  'Sign-up page phone lookup for imported Google Form applications: the track, the form date and the answers sent on the form, for unclaimed rows matching phone_key(). Rate limited per number and per client IP; every attempt is logged in legacy_lookup_log.';

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'legacy-lookup-log-purge';
    perform cron.schedule('legacy-lookup-log-purge', '23 3 * * *',
      $c$delete from public.legacy_lookup_log where at < now() - interval '2 days'$c$);
  end if;
exception when others then
  raise notice 'could not schedule the lookup log purge (%)', sqlerrm;
end $$;

-- The answers the page sends are now the ones filled in from the form, edited or not. Only an
-- answer set the student actually changed replaces what the form said; otherwise each imported
-- application keeps its own text, which matters for the few people who applied to two tracks with
-- different answers. A payload without the flag keeps the old behaviour (replace).
create or replace function public.claim_legacy_applications(_uid uuid, _phone text) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  k text := public.phone_key(_phone);
  r record;
  new_id uuid;
  n integer := 0;
  m jsonb;
  v_ids uuid[];
  v_statement text;
  v_experience text;
  v_prior_raw text;
  v_details text;
  v_comments text;
  v_has_prior boolean;
  v_answers boolean := false;
  v_edited boolean := true;
begin
  if _uid is null or k is null then return 0; end if;

  select coalesce(u.raw_user_meta_data, '{}'::jsonb) into m from auth.users u where u.id = _uid;
  if m is not null then
    v_edited := lower(btrim(coalesce(m ->> 'answers_edited', 'true'))) <> 'false';
    v_statement := btrim(coalesce(m ->> 'statement', ''));
    v_experience := btrim(coalesce(m ->> 'experience', ''));
    v_prior_raw := lower(btrim(coalesce(m ->> 'has_prior_activity', '')));
    v_details := btrim(coalesce(m ->> 'prior_activity_details', ''));
    v_comments := btrim(coalesce(m ->> 'comments', ''));
    v_has_prior := case v_prior_raw when 'true' then true when 'false' then false else null end;
    v_answers := char_length(v_statement) between 1 and 1000
             and char_length(v_experience) between 1 and 1000
             and v_has_prior is not null
             and (not v_has_prior or char_length(v_details) between 1 and 1000)
             and char_length(v_comments) <= 1000;
    if v_answers then
      if not v_has_prior then v_details := 'N/A'; end if;
      begin
        select array_agg(distinct x::uuid) into v_ids
          from unnest(string_to_array(coalesce(m ->> 'track_ids', ''), ',')) as t(x)
         where btrim(x) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
      exception when others then
        v_ids := null;
      end;
      -- Without the tracks the answers were written for, there is no safe track to apply them to.
      if v_ids is null then v_answers := false; end if;
    end if;
  end if;

  perform set_config('app.legacy_claim', 'on', true);
  for r in select * from public.legacy_applications where claimed_by is null and phone_keys @> array[k] order by submitted_at for update loop
    new_id := null;
    if not exists (select 1 from public.track_enrollments where track_id = r.track_id and student_id = _uid and status in ('active','completed')) then
      begin
        if v_answers and v_edited and r.track_id = any(v_ids) then
          insert into public.track_applications (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments, created_at)
          values (r.track_id, _uid, v_statement, v_experience, v_has_prior, v_details, nullif(v_comments, ''), r.submitted_at)
          returning id into new_id;
        else
          insert into public.track_applications (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments, created_at)
          values (r.track_id, _uid, r.statement, r.experience, r.has_prior_activity, r.prior_activity_details, r.comments, r.submitted_at)
          returning id into new_id;
        end if;
      exception when unique_violation then new_id := null;
      end;
    end if;
    update public.legacy_applications set claimed_by = _uid, claimed_at = now(), claimed_application_id = new_id where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('app.legacy_claim', 'off', true);
  return n;
end;
$$;
revoke all on function public.claim_legacy_applications(uuid, text) from public, anon, authenticated;

comment on function public.claim_legacy_applications(uuid, text) is
  'Turns unclaimed imported Google Form applications for this phone into real applications. Answers the student changed on the sign-up page (answers_edited) replace the form text for the tracks picked there; otherwise every imported row keeps its own answers.';
