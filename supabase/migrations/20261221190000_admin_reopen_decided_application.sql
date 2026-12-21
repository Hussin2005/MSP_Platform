-- An administrator can reopen a decided application as pending.
--
-- Since 20261221170000_block_reapply_after_rejection.sql a rejection closes that track to the
-- student for good, and a decision is final: the guard trigger refuses any status change out of
-- accepted or rejected, and set_application_pending refuses a decided application. That left a
-- mistaken rejection with no way back inside the app. The owner asked (Dec 21, 2026) for an
-- administrator to be able to return a decided application to pending.
--
-- What changes:
--   * track_application_guard: accepted/rejected -> pending is allowed when the caller is an
--     administrator. Everything else about a decided application stays frozen.
--   * set_application_pending: instructors keep the button for the open statuses
--     (interview_scheduled, waiting). Reopening a decided application is admin only. Reopening an
--     accepted application also drops the enrollment it created, so a student whose application is
--     open again does not keep access to the track; the student is told, as admin_drop_enrollment
--     already does. A reopened application is pending again, so its history (events and notes) and
--     the student's answers stay as they were, and the decision fields are cleared by the guard.

-- 1. The guard: an administrator may reopen a decided application -------------------------
create or replace function public.track_application_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  -- Deleting the decider (ON DELETE SET NULL on decided_by) is made by the foreign-key trigger; nothing else may change.
  if pg_trigger_depth() > 1 and new.decided_by is null and old.decided_by is not null
     and (to_jsonb(new) - 'decided_by' - 'updated_at') = (to_jsonb(old) - 'decided_by' - 'updated_at') then
    return new;
  end if;
  if new.track_id <> old.track_id or new.student_id <> old.student_id or new.statement <> old.statement or new.created_at <> old.created_at then
    raise exception 'application identity and statement cannot be changed' using errcode = 'check_violation';
  end if;
  -- A decision is final, except that an administrator may reopen the application as pending.
  if old.status in ('accepted', 'rejected') and not (new.status = 'pending' and public.is_admin()) then
    raise exception 'application already decided' using errcode = 'check_violation';
  end if;
  if new.status <> old.status then
    if not ((old.status = 'pending' and new.status in ('interview_scheduled', 'waiting', 'accepted', 'rejected'))
         or (old.status = 'interview_scheduled' and new.status in ('pending', 'waiting', 'accepted', 'rejected'))
         or (old.status = 'waiting' and new.status in ('pending', 'interview_scheduled', 'accepted', 'rejected'))
         or (old.status in ('accepted', 'rejected') and new.status = 'pending' and public.is_admin())) then
      raise exception 'invalid status change % -> %', old.status, new.status using errcode = 'check_violation';
    end if;
  end if;
  if new.status in ('accepted', 'rejected') then
    new.decided_by := auth.uid();
    new.decided_at := now();
    if new.decided_by is null or not public.can_manage_track(new.track_id) then
      raise exception 'only an instructor of this track or an admin can decide' using errcode = 'insufficient_privilege';
    end if;
  else
    new.decided_by := null; new.decided_at := null;
  end if;
  return new;
end;
$function$;

-- 2. set_application_pending: admin only for a decided application -----------------------
create or replace function public.set_application_pending(_application uuid)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare r public.track_applications%rowtype; n integer; v_title text;
begin
  select * into r from public.track_applications where id = _application for update;
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status = 'pending' then return; end if;
  -- Instructors can still take back an interview or a "waiting". Undoing a decision is an
  -- administrator's call.
  if r.status in ('accepted', 'rejected') and not public.is_admin() then
    raise exception 'only an administrator can reopen a decided application' using errcode = 'insufficient_privilege'; end if;
  select coalesce(t.title, 'a track') into v_title from public.tracks t where t.id = r.track_id;
  if r.status = 'accepted' then
    -- The acceptance enrolled the student; an open application must not keep that access.
    update public.track_enrollments set status = 'dropped'
     where track_id = r.track_id and student_id = r.student_id and status = 'active';
    get diagnostics n = row_count;
    if n > 0 then
      perform public.notify_user(r.student_id, 'enrollment_dropped',
        'You were removed from ' || v_title,
        'An administrator reopened your application.', '/student');
    end if;
  end if;
  if r.status in ('accepted', 'rejected') then
    -- The category is generated from the type ('application%' -> applications).
    perform public.notify_user(r.student_id, 'application_reopened', 'Application reopened: ' || v_title,
      'An administrator moved your application back to pending.', '/student/applications');
  end if;
  update public.track_applications
     set status = 'pending', interview_at = null, interview_location = null, decision_note = null
   where id = _application;
end;
$function$;
revoke all on function public.set_application_pending(uuid) from public, anon;
grant execute on function public.set_application_pending(uuid) to authenticated;
