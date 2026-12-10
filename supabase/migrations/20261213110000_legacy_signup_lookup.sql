-- Sign-up page: recognise someone who already applied through the old Google Form.
--
-- The student types their phone number and the page shows which track(s) they applied to and when,
-- so the application is not submitted twice and the track can be picked for them. The lookup is
-- public (there is no session on the sign-up page), so it answers with the track and the form date
-- only: never a name, an email, the answers, or anything else about the person.
--
-- Phone matching is phone_key(), the same rule the confirmation-time claim uses, so what the page
-- shows and what gets claimed always agree.

create or replace function public.legacy_signup_lookup(_phone text)
returns table (track_id uuid, track_title text, submitted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select l.track_id, t.title, l.submitted_at
    from public.legacy_applications l
    join public.tracks t on t.id = l.track_id
   where public.phone_key(_phone) is not null
     and l.claimed_by is null
     and l.phone_keys @> array[public.phone_key(_phone)]
     and t.status = 'published'
   order by l.submitted_at
   limit 20;
$$;
revoke all on function public.legacy_signup_lookup(text) from public;
grant execute on function public.legacy_signup_lookup(text) to anon, authenticated;

comment on function public.legacy_signup_lookup(text) is
  'Sign-up page phone lookup for imported Google Form applications: track and form date only, for unclaimed rows matching phone_key(). No name, email or answers.';

-- When the student rewrites the application questions on the sign-up page, their answers replace
-- the Google Form text for the tracks they picked there. Untouched imports keep the form answers.
-- The answers ride in the sign-up metadata (client-controlled), so they are validated here exactly
-- as apply_signup_applications validates them, and only a complete set replaces anything.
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
begin
  if _uid is null or k is null then return 0; end if;

  select coalesce(u.raw_user_meta_data, '{}'::jsonb) into m from auth.users u where u.id = _uid;
  if m is not null then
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
        if v_answers and r.track_id = any(v_ids) then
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
  'Turns unclaimed imported Google Form applications for this phone into real applications. Answers typed on the sign-up page replace the form text for the tracks picked there; anything else keeps the form answers.';
