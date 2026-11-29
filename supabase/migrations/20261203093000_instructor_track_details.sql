-- Instructors edit the catalog details of their own track: description, requirements and image.
-- Additive: one SECURITY DEFINER function plus three Storage policies on the existing public
-- track-images bucket. Nothing is dropped or rewritten.
-- Title, status, category and staffing stay admin-only: this function cannot touch those columns,
-- and public.tracks keeps its admin-only write policy, so a direct client update is still refused.

create function public.update_track_details(_track uuid, _description text, _requirements text, _image_path text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d text := nullif(btrim(coalesce(_description, '')), '');
  r text := nullif(btrim(coalesce(_requirements, '')), '');
  p text := nullif(btrim(coalesce(_image_path, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = 'insufficient_privilege';
  end if;
  if _track is null or not public.can_manage_track(_track) then
    raise exception 'track not found' using errcode = 'no_data_found';
  end if;
  if char_length(d) > 4000 then
    raise exception 'keep the description under 4000 characters' using errcode = 'check_violation';
  end if;
  if char_length(r) > 2000 then
    raise exception 'keep the requirements under 2000 characters' using errcode = 'check_violation';
  end if;
  -- The image lives under <track_id>/ in the bucket; anything else belongs to another track.
  if p is not null and (char_length(p) > 500 or p not like (_track::text || '/%')) then
    raise exception 'the image must be uploaded to this track''s folder' using errcode = 'check_violation';
  end if;
  update public.tracks
     set description = d,
         requirements = r,
         image_path = p
   where id = _track;
end;
$$;

revoke all on function public.update_track_details(uuid, text, text, text) from public, anon;
grant execute on function public.update_track_details(uuid, text, text, text) to authenticated;

-- Track images: staff of a track may add, replace and remove the image of that track.
-- The path convention is <track_id>/<file name>, so the first folder decides the track.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present (local test database); skipping bucket policies';
    return;
  end if;

  execute $p$create policy track_images_staff_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'track-images' and array_length(storage.foldername(name), 1) >= 1
                and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;
  execute $p$create policy track_images_staff_update on storage.objects for update to authenticated
    using (bucket_id = 'track-images' and array_length(storage.foldername(name), 1) >= 1
           and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;
  execute $p$create policy track_images_staff_delete on storage.objects for delete to authenticated
    using (bucket_id = 'track-images' and array_length(storage.foldername(name), 1) >= 1
           and public.can_manage_track(public.try_uuid((storage.foldername(name))[1])))$p$;
end $$;
