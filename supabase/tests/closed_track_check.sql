-- Closed tracks: the catalog keeps them, applications to them are refused.
-- Everything here is rolled back, so it can run against production without leaving a row.
begin;

do $$
declare
  v_student uuid;
  v_closed uuid;
  v_open uuid;
begin
  select p.id into v_student from public.profiles p
   where exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'student')
     and p.profile_completed_at is not null and p.is_active
   order by p.username nulls last limit 1;
  if v_student is null then raise exception 'no completed student to test with'; end if;

  insert into public.tracks (title, category, status) values ('ZZ closed check', 'OC', 'closed') returning id into v_closed;
  insert into public.tracks (title, category, status) values ('ZZ open check', 'OC', 'published') returning id into v_open;

  perform set_config('request.jwt.claim.sub', v_student::text, true);

  if not exists (select 1 from public.catalog_tracks() c where c.id = v_closed and c.status = 'closed') then
    raise exception 'closed track missing from catalog_tracks()';
  end if;
  raise notice 'ok: the closed track is in catalog_tracks() with its status';

  if not exists (select 1 from public.signup_tracks() s where s.id = v_closed and s.status = 'closed') then
    raise exception 'closed track missing from signup_tracks()';
  end if;
  raise notice 'ok: the closed track is in signup_tracks() with its status';

  begin
    perform public.apply_to_track(v_closed, 'why I want it', 'my experience', false, null, null);
    raise exception 'a closed track accepted an application';
  exception when check_violation then
    if sqlerrm not like '%closed%' then raise; end if;
    raise notice 'ok: applying is refused - %', sqlerrm;
  end;

  perform public.apply_to_track(v_open, 'why I want it', 'my experience', false, null, null);
  raise notice 'ok: a published track still takes an application';
end $$;

rollback;
