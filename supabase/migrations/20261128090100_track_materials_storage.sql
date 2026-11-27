-- Private Storage bucket for session materials. Object path convention: <track_id>/<session_id>/<file name>.
-- Staff of the track (its instructors and admins) upload and manage files; students can download only the
-- published materials of tracks they are enrolled in. The bucket is not public (no anonymous URLs).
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
    'application/zip', 'text/plain', 'image/png', 'image/jpeg', 'video/mp4', 'video/webm'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  execute $p$create policy track_materials_staff_all on storage.objects for all to authenticated
    using (bucket_id = 'track-materials' and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))
    with check (bucket_id = 'track-materials' and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;

  execute $p$create policy track_materials_student_read on storage.objects for select to authenticated
    using (bucket_id = 'track-materials' and exists (
      select 1 from public.learning_materials m
      where m.storage_path = name and m.is_published and public.is_enrolled_in_track(m.track_id)))$p$;
end $$;
