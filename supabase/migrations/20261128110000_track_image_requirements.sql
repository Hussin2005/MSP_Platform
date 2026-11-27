-- Track image and requirements (Phase 5).
-- A track can have an image (public Storage bucket) and a requirements text.
-- Both are optional. The image is catalog/marketing content, so the bucket is public;
-- only admins can upload, change or delete files.
alter table public.tracks
  add column requirements text check (requirements is null or char_length(requirements) <= 2000),
  add column image_path  text check (image_path is null or char_length(image_path) <= 500);

comment on column public.tracks.requirements is 'What a student needs to join, shown in the catalog. Plain text, up to 2000 chars.';
comment on column public.tracks.image_path is 'Object path inside the track-images bucket. Set only through the admin track form.';

-- Public bucket for track images. Object path convention: <track_id>/<file name>.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present (local test database); skipping bucket setup';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('track-images', 'track-images', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  execute $p$create policy track_images_admin_all on storage.objects for all to authenticated
    using (bucket_id = 'track-images' and public.is_admin())
    with check (bucket_id = 'track-images' and public.is_admin())$p$;
end $$;

-- Catalog RPC: published tracks with their requirements, image and instructor names.
-- SECURITY DEFINER so a student can see the instructor names of published tracks without
-- widening the track_instructors / profiles policies.
create or replace function public.catalog_tracks()
returns table (id uuid, title text, description text, requirements text, image_path text, instructors jsonb)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.description, t.requirements, t.image_path,
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', nullif(p.full_name, '')) order by p.full_name)
                   from public.track_instructors ti
                   join public.profiles p on p.id = ti.instructor_id
                   where ti.track_id = t.id), '[]'::jsonb)
    from public.tracks t
   where t.status = 'published'
   order by t.title;
$$;

revoke all on function public.catalog_tracks() from public, anon;
grant execute on function public.catalog_tracks() to authenticated;
