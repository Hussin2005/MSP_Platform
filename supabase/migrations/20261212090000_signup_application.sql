-- Sign up in one flow: a student enters their account details and phone, answers the
-- application questions once, and picks the tracks to apply to, all on the sign-up page.
-- The same answers become an application to every track picked.
--
-- The account cannot act before the email is confirmed, and an application needs a complete
-- profile (the rule apply_to_track enforces). So:
--   * at confirmation the database only stores the phone number from the sign-up page, so the
--     profile page arrives prefilled;
--   * the answers stay in the signup metadata and become real applications the moment the
--     profile is completed, which is the first thing the student does after signing in.
-- Until then nothing is written to track_applications, so an incomplete account never shows up
-- in a reviewer's list.
--
-- Metadata is client-controlled, so every value is validated here exactly as apply_to_track
-- validates it, and a bad value silently skips that application instead of failing anything.

-- 1. Published tracks for the sign-up page (there is no session yet) --------------------
create or replace function public.signup_tracks()
returns table (id uuid, title text, category text, description text)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.category, t.description
    from public.tracks t
   where t.status = 'published'
   order by t.category nulls last, t.title;
$$;
revoke all on function public.signup_tracks() from public;
grant execute on function public.signup_tracks() to anon, authenticated;

comment on function public.signup_tracks() is
  'Published tracks (id, title, category, description) for the public sign-up page. No other track field is exposed.';

-- 2. The sign-up answers -> one application per chosen track ----------------------------
--    Called when the profile is completed (and right after confirmation, for an account that
--    already had a complete profile). Safe to call more than once: a track that already has an
--    active application is left alone.
create or replace function public.apply_signup_applications(_uid uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  m jsonb;
  v_ids text;
  v_tracks uuid[];
  v_track uuid;
  v_statement text;
  v_experience text;
  v_prior_raw text;
  v_has_prior boolean;
  v_details text;
  v_comments text;
  v_created integer := 0;
begin
  if _uid is null then return 0; end if;
  -- Students only. Roles are never read from metadata.
  if not exists (select 1 from public.user_roles r where r.user_id = _uid and r.role = 'student') then
    return 0;
  end if;
  -- Same rule as apply_to_track: no completed profile, no application.
  if not exists (select 1 from public.profiles p where p.id = _uid and p.profile_completed_at is not null) then
    return 0;
  end if;

  select coalesce(u.raw_user_meta_data, '{}'::jsonb) into m from auth.users u where u.id = _uid;
  if m is null then return 0; end if;

  v_ids := coalesce(nullif(btrim(coalesce(m ->> 'track_ids', '')), ''), btrim(coalesce(m ->> 'track_id', '')));
  if v_ids = '' then return 0; end if;
  begin
    select array_agg(distinct x::uuid) into v_tracks
      from unnest(string_to_array(v_ids, ',')) as t(x)
     where btrim(x) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  exception when others then
    return 0;
  end;
  if v_tracks is null then return 0; end if;

  v_statement := btrim(coalesce(m ->> 'statement', ''));
  v_experience := btrim(coalesce(m ->> 'experience', ''));
  v_prior_raw := lower(btrim(coalesce(m ->> 'has_prior_activity', '')));
  v_details := btrim(coalesce(m ->> 'prior_activity_details', ''));
  v_comments := btrim(coalesce(m ->> 'comments', ''));

  if char_length(v_statement) = 0 or char_length(v_statement) > 1000 then return 0; end if;
  if char_length(v_experience) = 0 or char_length(v_experience) > 1000 then return 0; end if;
  v_has_prior := case v_prior_raw when 'true' then true when 'false' then false else null end;
  if v_has_prior is null then return 0; end if;
  if v_has_prior then
    if char_length(v_details) = 0 or char_length(v_details) > 1000 then return 0; end if;
  else
    v_details := 'N/A';
  end if;
  if char_length(v_comments) > 1000 then v_comments := ''; end if;

  foreach v_track in array v_tracks loop
    if not exists (select 1 from public.tracks t where t.id = v_track and t.status = 'published') then
      continue;
    end if;
    if exists (select 1 from public.track_enrollments e
                where e.track_id = v_track and e.student_id = _uid and e.status in ('active', 'completed')) then
      continue;
    end if;
    -- An application already on record for this track (an imported one, or one sent earlier)
    -- is kept as it is: the answers already on record win.
    if exists (select 1 from public.track_applications a
                where a.track_id = v_track and a.student_id = _uid
                  and a.status in ('pending', 'interview_scheduled', 'accepted')) then
      continue;
    end if;

    insert into public.track_applications
      (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments)
    values (v_track, _uid, v_statement, v_experience, v_has_prior, v_details, nullif(v_comments, ''))
    on conflict do nothing;
    v_created := v_created + 1;
  end loop;

  return v_created;
exception when others then
  -- Never let a sign-up detail break the profile step.
  return 0;
end;
$$;
revoke all on function public.apply_signup_applications(uuid) from public, anon, authenticated;

-- 3. At confirmation: keep the phone from the sign-up page, and apply the answers if the
--    profile is somehow already complete.
create or replace function public.apply_signup_answers()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := btrim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
begin
  if v_phone ~ '^[+0-9 ()-]{7,20}$' then
    update public.profiles p
       set phone = coalesce(nullif(p.phone, ''), v_phone)
     where p.id = new.id;
  end if;
  perform public.apply_signup_applications(new.id);
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.apply_signup_answers() from public, anon, authenticated;

-- Confirmed later (the normal case with email confirmation on).
drop trigger if exists on_auth_user_signup_confirmed on auth.users;
create trigger on_auth_user_signup_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.apply_signup_answers();

-- Already confirmed at signup (email confirmation switched off).
drop trigger if exists on_auth_user_signup_created on auth.users;
create trigger on_auth_user_signup_created
  after insert on auth.users
  for each row
  when (new.email_confirmed_at is not null)
  execute function public.apply_signup_answers();

-- 4. Completing the profile applies the answers collected at sign-up --------------------
--    Same body as before, with the sign-up applications applied at the end (after imported
--    Google Form applications are claimed, so an imported one for the same track wins).
create or replace function public.complete_profile(_full_name text, _phone text, _university text, _department text default null, _username text default null, _academic_year text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  u text := lower(btrim(coalesce(_username, '')));
  y text := nullif(btrim(coalesce(_academic_year, '')), '');
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if char_length(btrim(coalesce(_full_name, ''))) < 2 then raise exception 'full name is required' using errcode = 'check_violation'; end if;
  if _phone is null or _phone !~ '^[+0-9 ()-]{7,20}$' then raise exception 'a valid phone number is required' using errcode = 'check_violation'; end if;
  if char_length(btrim(coalesce(_university, ''))) < 2 then raise exception 'university is required' using errcode = 'check_violation'; end if;
  if y is not null and y not in ('Year 1','Year 2','Year 3','Year 4','Year 5','Graduate') then
    raise exception 'academic year is not valid' using errcode = 'check_violation';
  end if;
  if y is null then  -- imported Google Form applicant: fall back to the year they gave in the form
    select la.academic_year into y from public.legacy_applications la where la.claimed_by is null and la.phone_keys && array[public.phone_key(_phone)] order by la.submitted_at desc limit 1;
  end if;
  if y is null and not exists (select 1 from public.profiles where id = auth.uid() and profile_completed_at is not null) then
    raise exception 'academic year is required' using errcode = 'check_violation';
  end if;
  if u = '' then
    if not exists (select 1 from public.profiles where id = auth.uid() and username is not null) then
      raise exception 'a username is required' using errcode = 'check_violation';
    end if;
  elsif u !~ '^[a-z0-9._]{3,30}$' then
    raise exception 'username must be 3 to 30 characters: letters, numbers, dots and underscores' using errcode = 'check_violation';
  end if;
  begin
    update public.profiles
       set full_name = left(btrim(_full_name), 200),
           phone = btrim(_phone),
           university = left(btrim(_university), 200),
           department = nullif(left(btrim(coalesce(_department, '')), 200), ''),
           academic_year = coalesce(y, academic_year),
           username = coalesce(nullif(u, ''), username),
           profile_completed_at = coalesce(profile_completed_at, now())
     where id = auth.uid();
  exception when unique_violation then
    raise exception 'that username is already taken' using errcode = 'unique_violation';
  end;
  perform public.claim_legacy_applications(auth.uid(), _phone);
  perform public.apply_signup_applications(auth.uid());
end;
$$;
revoke all on function public.complete_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text, text) to authenticated;
