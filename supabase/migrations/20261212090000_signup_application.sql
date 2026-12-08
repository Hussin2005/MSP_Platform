-- Sign up in one flow: a student picks one or more tracks and answers the application
-- questions once on the sign-up page; the same answers become an application to every
-- track picked.
--
-- The account cannot act until the email is confirmed, so the answers travel in the
-- signup metadata (auth.users.raw_user_meta_data) and the database turns them into real
-- applications the moment the address is confirmed. Until then nothing is written to
-- track_applications, so an unconfirmed account never shows up in a reviewer's list.
--
-- Metadata is client-controlled, so every value is validated here exactly as
-- apply_to_track validates it, and a bad value silently skips that application instead of
-- failing the confirmation.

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

-- 2. Turn the sign-up answers into a profile and one application per chosen track -------
create or replace function public.apply_signup_answers()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  uid uuid := new.id;
  v_phone text := btrim(coalesce(m ->> 'phone', ''));
  v_university text := btrim(coalesce(m ->> 'university', ''));
  v_department text := btrim(coalesce(m ->> 'department', ''));
  v_year text := btrim(coalesce(m ->> 'academic_year', ''));
  v_ids text := coalesce(nullif(btrim(coalesce(m ->> 'track_ids', '')), ''), btrim(coalesce(m ->> 'track_id', '')));
  v_tracks uuid[];
  v_track uuid;
  v_statement text := btrim(coalesce(m ->> 'statement', ''));
  v_experience text := btrim(coalesce(m ->> 'experience', ''));
  v_prior_raw text := lower(btrim(coalesce(m ->> 'has_prior_activity', '')));
  v_has_prior boolean;
  v_details text := btrim(coalesce(m ->> 'prior_activity_details', ''));
  v_comments text := btrim(coalesce(m ->> 'comments', ''));
begin
  -- Students only. Roles are never read from metadata.
  if not exists (select 1 from public.user_roles r where r.user_id = uid and r.role = 'student') then
    return new;
  end if;

  -- 3. Finish the profile from the details the sign-up page collected.
  --    Nothing already filled in is overwritten, and the profile only counts as complete
  --    when every required field is valid, so a bad payload just means the normal
  --    "complete your profile" step.
  if v_phone ~ '^[+0-9 ()-]{7,20}$'
     and char_length(v_university) >= 2
     and v_year in ('Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Graduate') then
    update public.profiles p
       set phone = coalesce(nullif(p.phone, ''), v_phone),
           university = coalesce(nullif(p.university, ''), left(v_university, 200)),
           department = coalesce(nullif(p.department, ''), nullif(left(v_department, 200), '')),
           academic_year = coalesce(nullif(p.academic_year, ''), v_year),
           profile_completed_at = coalesce(p.profile_completed_at, now())
     where p.id = uid;

    -- Imported Google Form applicants keep auto-linking by phone, as they do when the
    -- profile is completed from the profile page.
    perform public.claim_legacy_applications(uid, v_phone);
  end if;

  -- 4. One application per chosen track, when the questions were answered.
  --    Same rule as apply_to_track: no completed profile, no application.
  if v_ids = '' then return new; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.profile_completed_at is not null) then
    return new;
  end if;
  begin
    select array_agg(distinct x::uuid) into v_tracks
      from unnest(string_to_array(v_ids, ',')) as t(x)
     where btrim(x) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  exception when others then
    v_tracks := null;
  end;
  if v_tracks is null then return new; end if;

  if char_length(v_statement) = 0 or char_length(v_statement) > 1000 then return new; end if;
  if char_length(v_experience) = 0 or char_length(v_experience) > 1000 then return new; end if;
  v_has_prior := case v_prior_raw when 'true' then true when 'false' then false else null end;
  if v_has_prior is null then return new; end if;
  if v_has_prior then
    if char_length(v_details) = 0 or char_length(v_details) > 1000 then return new; end if;
  else
    v_details := 'N/A';
  end if;
  if char_length(v_comments) > 1000 then v_comments := ''; end if;

  foreach v_track in array v_tracks loop
    if not exists (select 1 from public.tracks t where t.id = v_track and t.status = 'published') then
      continue;
    end if;
    if exists (select 1 from public.track_enrollments e
                where e.track_id = v_track and e.student_id = uid and e.status in ('active', 'completed')) then
      continue;
    end if;
    -- An application already on record for this track (an imported one claimed above, or one
    -- the student sent earlier) is kept as it is: the answers already on record win.
    if exists (select 1 from public.track_applications a
                where a.track_id = v_track and a.student_id = uid
                  and a.status in ('pending', 'interview_scheduled', 'accepted')) then
      continue;
    end if;

    insert into public.track_applications
      (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments)
    values (v_track, uid, v_statement, v_experience, v_has_prior, v_details, nullif(v_comments, ''))
    on conflict do nothing;
  end loop;

  return new;
exception when others then
  -- The sign-up itself must never fail because of the optional applications.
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
