-- Phase 6: dynamic sessions and learning materials inside a Track.
--  * a material belongs to a Track and may optionally belong to one of its Sessions
--  * stored files live in the private "track-materials" bucket under <track_id>/<session_id | general>/<file>
--  * students need an ACTIVE enrollment for any private learning content (sessions, materials, files, assignments, announcements)
--  * deleting a session is guarded (attendance blocks it; materials must be deleted or kept on the track)

-- 1. Materials: optional session, file metadata, strict source rules ------------------------------------------
alter table public.learning_materials alter column session_id drop not null;   -- composite FK (session_id, track_id) only checks non-null sessions
alter table public.learning_materials add column file_name  text check (file_name is null or char_length(file_name) <= 255);
alter table public.learning_materials add column mime_type  text;
alter table public.learning_materials add column size_bytes bigint check (size_bytes is null or (size_bytes >= 0 and size_bytes <= 52428800));
create index learning_materials_track_session_idx on public.learning_materials (track_id, session_id, position);

alter table public.learning_materials drop constraint learning_materials_source_check;
-- exactly one source: an external URL or a stored file
alter table public.learning_materials add constraint learning_materials_source_check
  check ((url is not null) <> (storage_path is not null));
-- links (YouTube, OneDrive, external) can never carry a stored file
alter table public.learning_materials add constraint learning_materials_link_storage_check
  check (material_type not in ('youtube', 'onedrive', 'external_link') or storage_path is null);

create function public.validate_learning_material()
returns trigger language plpgsql set search_path = ''
as $$
declare host text;
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.created_by := auth.uid();                       -- the uploader is never taken from the client
  end if;
  if new.url is not null then
    if new.url !~* '^https://[^/\s]+' then
      raise exception 'links must start with https://' using errcode = 'check_violation';
    end if;
    host := lower(substring(new.url from '^https://([^/:?#\s]+)'));
    if new.material_type = 'youtube'
       and host not in ('youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com') then
      raise exception 'a YouTube material needs a youtube.com or youtu.be link' using errcode = 'check_violation';
    end if;
    if new.material_type = 'onedrive'
       and not (host in ('onedrive.live.com', '1drv.ms', 'sharepoint.com') or host like '%.sharepoint.com' or host like '%.onedrive.com') then
      raise exception 'a OneDrive material needs a OneDrive or SharePoint link' using errcode = 'check_violation';
    end if;
  end if;
  if new.storage_path is not null then
    if split_part(new.storage_path, '/', 1) <> new.track_id::text
       or new.storage_path ~ '(^|/)\.\.(/|$)' or char_length(new.storage_path) > 400
       or array_length(string_to_array(new.storage_path, '/'), 1) <> 3 then
      raise exception 'a stored file must be at <track id>/<session id or general>/<file name>' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger learning_materials_validate before insert or update on public.learning_materials
  for each row execute function public.validate_learning_material();

-- 2. Active-enrollment helpers and policies ---------------------------------------------------------------------
create function public.is_active_in_track(_track uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.track_enrollments te
    where te.track_id = _track and te.student_id = auth.uid() and te.status = 'active');
$$;
create function public.session_is_active(_session uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.track_sessions where id = _session and status = 'active') $$;
revoke execute on function public.is_active_in_track(uuid), public.session_is_active(uuid) from anon, public;
grant execute on function public.is_active_in_track(uuid), public.session_is_active(uuid) to authenticated;

drop policy track_sessions_select on public.track_sessions;
create policy track_sessions_select on public.track_sessions for select to authenticated using (
  public.can_manage_track(track_id) or (status = 'active' and public.is_active_in_track(track_id)));

drop policy learning_materials_select on public.learning_materials;
create policy learning_materials_select on public.learning_materials for select to authenticated using (
  public.can_manage_track(track_id)
  or (is_published and public.is_active_in_track(track_id) and (session_id is null or public.session_is_active(session_id))));

drop policy assignments_select on public.assignments;
create policy assignments_select on public.assignments for select to authenticated using (
  public.can_manage_track(track_id) or (is_published and public.is_active_in_track(track_id)));

drop policy announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated using (
  (track_id is not null and public.can_manage_track(track_id))
  or public.is_admin()
  or (is_published and published_at <= now() and (expires_at is null or expires_at > now())
      and (track_id is null or public.is_active_in_track(track_id))));

-- 3. Guarded session deletion -----------------------------------------------------------------------------------
-- _materials: 'refuse' (default) fails if the session has materials; 'delete' deletes them; 'keep' moves them to the track.
-- Returns the stored file paths of deleted materials so the app can remove the files from Storage afterwards.
create function public.delete_session(_session uuid, _materials text default 'refuse')
returns text[] language plpgsql security definer set search_path = ''
as $$
declare tid uuid; paths text[] := '{}'; n integer;
begin
  select track_id into tid from public.track_sessions where id = _session;
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to manage this track' using errcode = 'insufficient_privilege'; end if;
  if _materials not in ('refuse', 'delete', 'keep') then raise exception 'invalid option' using errcode = 'invalid_parameter_value'; end if;
  if exists (select 1 from public.attendance_records where session_id = _session) then
    raise exception 'this session has attendance records, so it cannot be deleted. Archive it instead' using errcode = 'foreign_key_violation';
  end if;
  select count(*) into n from public.learning_materials where session_id = _session;
  if n > 0 then
    if _materials = 'refuse' then
      raise exception 'this session has % material(s). Delete them or keep them on the track first', n using errcode = 'foreign_key_violation';
    elsif _materials = 'keep' then
      update public.learning_materials set session_id = null where session_id = _session;
    else
      select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}') into paths
        from public.learning_materials where session_id = _session;
      delete from public.learning_materials where session_id = _session;
    end if;
  end if;
  delete from public.track_sessions where id = _session;
  -- keep numbers consecutive (1..n) after the removal
  set constraints public.track_sessions_number_key deferred;
  update public.track_sessions s set session_number = r.n
    from (select id, row_number() over (order by session_number) n from public.track_sessions where track_id = tid) r
    where s.id = r.id and s.session_number <> r.n;
  return paths;
end;
$$;

-- 4. Track learning summary (student dashboard and staff overview) ---------------------------------------
-- A session counts as completed when its end (or its start, with no end) is in the past. Progress = completed / active sessions.
create function public.track_learning_summary(_track uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare staff boolean; total integer; done integer; att jsonb; asg jsonb;
begin
  staff := public.can_manage_track(_track);
  if not staff and not public.is_active_in_track(_track) then
    raise exception 'not allowed to see this track' using errcode = 'insufficient_privilege';
  end if;
  select count(*), count(*) filter (where coalesce(ends_at, starts_at) < now())
    into total, done from public.track_sessions where track_id = _track and status = 'active';
  if not staff then
    select jsonb_build_object(
      'present', count(*) filter (where status = 'present'), 'late', count(*) filter (where status = 'late'),
      'absent', count(*) filter (where status = 'absent'), 'excused', count(*) filter (where status = 'excused'),
      'marked', count(*)) into att
      from public.attendance_records where track_id = _track and student_id = auth.uid();
    select jsonb_build_object(
      'total', count(*),
      'submitted', count(*) filter (where exists (select 1 from public.submissions s where s.assignment_id = a.id and s.student_id = auth.uid())))
      into asg from public.assignments a where a.track_id = _track and a.is_published;
  end if;
  return jsonb_build_object(
    'sessions_total', total, 'sessions_completed', done,
    'progress_pct', case when total = 0 then 0 else round(100.0 * done / total)::int end,
    'attendance', att, 'assignments', asg,
    'instructors', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb)
                    from public.track_instructors ti join public.profiles p on p.id = ti.instructor_id where ti.track_id = _track));
end;
$$;
revoke execute on function public.delete_session(uuid, text), public.track_learning_summary(uuid) from anon, public;
grant execute on function public.delete_session(uuid, text), public.track_learning_summary(uuid) to authenticated;

-- 5. Storage: private bucket, independent of any frontend visibility -------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present (local test database); skipping bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('track-materials', 'track-materials', false, 52428800, array[
    'application/pdf',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'video/mp4', 'video/webm'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists track_materials_student_read on storage.objects;
  execute $p$create policy track_materials_student_read on storage.objects for select to authenticated
    using (bucket_id = 'track-materials' and exists (
      select 1 from public.learning_materials m
      where m.storage_path = name and m.is_published and public.is_active_in_track(m.track_id)
        and (m.session_id is null or public.session_is_active(m.session_id))))$p$;
end $$;
