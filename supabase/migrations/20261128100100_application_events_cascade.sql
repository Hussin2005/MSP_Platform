-- Application history is append-only, but must not block deleting a user or track (ON DELETE CASCADE removes the
-- parent first, then its history, from inside the foreign-key trigger, so trigger depth is above 1). Direct edits and
-- deletes stay blocked.
create or replace function public.block_application_event_changes()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  -- ON DELETE SET NULL on actor_id (deleting the person) is an update made by the foreign-key trigger; nothing else may change
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and new.actor_id is null
     and new.application_id = old.application_id and new.to_status = old.to_status
     and new.from_status is not distinct from old.from_status and new.note is not distinct from old.note and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'application history is append-only' using errcode = 'insufficient_privilege';
end;
$$;
revoke all on function public.block_application_event_changes() from public, anon, authenticated;
drop trigger application_events_immutable on public.application_events;
create trigger application_events_immutable before update or delete on public.application_events
  for each row execute function public.block_application_event_changes();

-- Same for the application row itself: removing the instructor who decided must not be blocked.
create or replace function public.track_application_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Deleting the decider (ON DELETE SET NULL on decided_by) is made by the foreign-key trigger; nothing else may change.
  if pg_trigger_depth() > 1 and new.decided_by is null and old.decided_by is not null
     and (to_jsonb(new) - 'decided_by' - 'updated_at') = (to_jsonb(old) - 'decided_by' - 'updated_at') then
    return new;
  end if;
  if new.track_id <> old.track_id or new.student_id <> old.student_id or new.statement <> old.statement or new.created_at <> old.created_at then
    raise exception 'application identity and statement cannot be changed' using errcode = 'check_violation';
  end if;
  if old.status in ('accepted', 'rejected') then
    raise exception 'application already decided' using errcode = 'check_violation';
  end if;
  if new.status <> old.status then
    if not ((old.status = 'pending' and new.status in ('interview_scheduled', 'accepted', 'rejected'))
         or (old.status = 'interview_scheduled' and new.status in ('accepted', 'rejected'))) then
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
$$;
