-- A rejected application closes that track to the student for good.
--
-- Until now a rejection was only history: the unique index on (track_id, student_id) covers the
-- open statuses (pending, interview_scheduled, accepted), so a rejected student could apply to the
-- same track again the next day. The owner saw that happen and asked for it to stop (Dec 21, 2026):
-- once a track has rejected a student, that student cannot apply to that track again.
--
-- Nothing else changes. "Back to pending" on the rejected application still reopens it, so an
-- instructor can reverse a rejection; accepting it still enrolls the student. Waiting is still an
-- open, undecided state and never blocks anything.
--
-- Three places can create an application, and all three now respect the rule:
--   * apply_to_track              - the student's Apply button; it says why it refused.
--   * apply_signup_applications   - the answers collected on the sign-up page, applied to every
--                                   chosen track when the profile is completed; a track that
--                                   rejected the student is skipped, the other tracks still get it.
--   * claim_legacy_applications   - an imported Google Form application claimed at sign-up; it is
--                                   still marked claimed, but it does not reopen a rejected track.
--
-- Note: the live apply_to_track already validated the answers against 2000 characters (the 1000 in
-- 20261204120000_experience_text.sql was raised in production without a matching file). The version
-- below carries the live 2000 limits, so a database built from these files now matches production.

-- 1. apply_to_track: refuse a track that already rejected the student ---------------------
create or replace function public.apply_to_track(_track uuid, _statement text, _experience text, _has_prior_activity boolean, _prior_activity_details text default null, _comments text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); s text := btrim(coalesce(_statement, '')); x text := btrim(coalesce(_experience, '')); d text := btrim(coalesce(_prior_activity_details, '')); c text := btrim(coalesce(_comments, '')); new_id uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and role = 'student') then
    raise exception 'only students can apply' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.profiles p where p.id = uid and p.is_active and p.profile_completed_at is not null) then
    raise exception 'complete your profile before applying' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from public.tracks where id = _track and status = 'published') then
    raise exception 'track not available' using errcode = 'no_data_found'; end if;
  if char_length(s) = 0 or char_length(s) > 2000 then
    raise exception 'a statement of 1 to 2000 characters is required' using errcode = 'check_violation'; end if;
  if char_length(x) = 0 or char_length(x) > 2000 then
    raise exception 'tell us about your experience (1 to 2000 characters)' using errcode = 'check_violation'; end if;
  if _has_prior_activity is null then
    raise exception 'answer whether you have joined a student activity before' using errcode = 'check_violation'; end if;
  if _has_prior_activity then
    if char_length(d) = 0 or char_length(d) > 2000 then
      raise exception 'tell us about your previous student activity (1 to 2000 characters)' using errcode = 'check_violation'; end if;
  else
    d := 'N/A';
  end if;
  if char_length(c) > 2000 then
    raise exception 'comments must be 2000 characters or fewer' using errcode = 'check_violation'; end if;
  if exists (select 1 from public.track_enrollments where track_id = _track and student_id = uid and status in ('active', 'completed')) then
    raise exception 'you are already enrolled in this track' using errcode = 'check_violation'; end if;
  -- A rejection is final for the student: the track cannot be applied to again. An instructor can
  -- still reopen the same application with "Back to pending".
  if exists (select 1 from public.track_applications where track_id = _track and student_id = uid and status = 'rejected') then
    raise exception 'you were not accepted in this track, so you cannot apply to it again' using errcode = 'check_violation'; end if;
  begin
    insert into public.track_applications (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments)
    values (_track, uid, s, x, _has_prior_activity, d, nullif(c, '')) returning id into new_id;
  exception when unique_violation then
    raise exception 'you already have an active application for this track' using errcode = 'unique_violation';
  end;
  return new_id;
end;
$$;
revoke all on function public.apply_to_track(uuid, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.apply_to_track(uuid, text, text, boolean, text, text) to authenticated;

-- 2. apply_signup_applications: skip a track that rejected the student ---------------------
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
    -- A track that already rejected this student stays closed to them (see apply_to_track).
    if exists (select 1 from public.track_applications a
                where a.track_id = v_track and a.student_id = _uid and a.status = 'rejected') then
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

-- 3. claim_legacy_applications: a claimed form application never reopens a rejected track ---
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
    if not exists (select 1 from public.track_enrollments where track_id = r.track_id and student_id = _uid and status in ('active','completed'))
       and not exists (select 1 from public.track_applications where track_id = r.track_id and student_id = _uid and status = 'rejected') then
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
    -- The form response is still marked as claimed: it belongs to this person, it just does not
    -- reopen a track that already rejected them.
    update public.legacy_applications set claimed_by = _uid, claimed_at = now(), claimed_application_id = new_id where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('app.legacy_claim', 'off', true);
  return n;
end;
$function$;
