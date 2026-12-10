-- The four application answer fields allow 2000 characters instead of 1000.
--
-- Statement was already raised to 2000 and experience sits at 3000 (imported Google Form answers
-- run to 1335 characters, so the ceiling has to stay above the in-app limit). These two were
-- still capped at 1000 by their check constraints, which would have rejected a 2000-character
-- answer from the form:
--   * prior_activity_details
--   * comments
--
-- Two functions also compared the answers against 1000 and dropped anything longer:
--   * apply_signup_applications - the answers the sign-up page stores in the user metadata,
--     copied into real applications when the profile is completed. A longer answer silently
--     produced no application at all.
--   * claim_legacy_applications - the answers copied over when a Google Form applicant claims
--     their imported application. A longer answer was ignored and the form's own answers were
--     used instead.
-- apply_to_track already validated against 2000.
--
-- The in-app limit is 2000: the sign-up page and the student apply dialog cap the four fields and
-- show an x/2000 counter.

-- 1. Check constraints -----------------------------------------------------------------
alter table public.track_applications drop constraint track_applications_prior_activity_details_check;
alter table public.track_applications add constraint track_applications_prior_activity_details_check
  check (prior_activity_details is null or char_length(prior_activity_details) <= 2000);

alter table public.track_applications drop constraint track_applications_comments_check;
alter table public.track_applications add constraint track_applications_comments_check
  check (comments is null or char_length(comments) <= 2000);

-- 2. apply_signup_applications: 1000 -> 2000 --------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_signup_applications(_uid uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  if char_length(v_statement) = 0 or char_length(v_statement) > 2000 then return 0; end if;
  if char_length(v_experience) = 0 or char_length(v_experience) > 2000 then return 0; end if;
  v_has_prior := case v_prior_raw when 'true' then true when 'false' then false else null end;
  if v_has_prior is null then return 0; end if;
  if v_has_prior then
    if char_length(v_details) = 0 or char_length(v_details) > 2000 then return 0; end if;
  else
    v_details := 'N/A';
  end if;
  if char_length(v_comments) > 2000 then v_comments := ''; end if;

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
$function$;


-- 3. claim_legacy_applications: 1000 -> 2000 --------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_legacy_applications(_uid uuid, _phone text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    v_answers := char_length(v_statement) between 1 and 2000
             and char_length(v_experience) between 1 and 2000
             and v_has_prior is not null
             and (not v_has_prior or char_length(v_details) between 1 and 2000)
             and char_length(v_comments) <= 2000;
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
$function$;
