-- Read-only behaviour check for the reapply rule. Everything runs in one transaction and is
-- rolled back, so production data is not touched.
begin;

do $$
declare
  rej record;
  ok record;
  msg text;
begin
  -- A student rejected on a track, with no other application on that same track.
  select a.student_id, a.track_id into rej
    from public.track_applications a
    join public.profiles p on p.id = a.student_id
    join public.tracks t on t.id = a.track_id
   where a.status = 'rejected' and p.is_active and p.profile_completed_at is not null and t.status = 'published'
     and not exists (select 1 from public.track_applications b
                      where b.student_id = a.student_id and b.track_id = a.track_id and b.id <> a.id)
   limit 1;

  if rej is null then
    raise notice 'CHECK 1 skipped: no clean rejected case found';
  else
    perform set_config('request.jwt.claim.sub', rej.student_id::text, true);
    begin
      perform public.apply_to_track(rej.track_id, 'Trying again after a rejection.', 'Some experience.', false, null, null);
      msg := 'NO ERROR (application created)';
    exception when others then
      msg := SQLERRM;
    end;
    raise notice 'CHECK 1 (rejected track, apply again): %', msg;
  end if;

  -- A student with a complete profile and no application on a published track can still apply.
  select p.id as student_id, t.id as track_id into ok
    from public.profiles p
    join public.user_roles r on r.user_id = p.id and r.role = 'student'
    cross join lateral (select id from public.tracks where status = 'published' order by title limit 1) t
   where p.is_active and p.profile_completed_at is not null
     and not exists (select 1 from public.track_applications a where a.student_id = p.id and a.track_id = t.id)
     and not exists (select 1 from public.track_enrollments e where e.student_id = p.id and e.track_id = t.id)
   limit 1;

  if ok is null then
    raise notice 'CHECK 2 skipped: no clean open case found';
  else
    perform set_config('request.jwt.claim.sub', ok.student_id::text, true);
    begin
      perform public.apply_to_track(ok.track_id, 'First application to this track.', 'Some experience.', false, null, null);
      msg := 'application created';
    exception when others then
      msg := SQLERRM;
    end;
    raise notice 'CHECK 2 (clean student, first application): %', msg;
  end if;

  -- And the same clean student is refused once that track has rejected them.
  if ok is not null then
    -- The decision has to come from an instructor or an admin, so switch to an admin for it.
    perform set_config('request.jwt.claim.sub', (select user_id::text from public.user_roles where role = 'admin' limit 1), true);
    update public.track_applications set status = 'rejected', decided_at = now()
     where student_id = ok.student_id and track_id = ok.track_id;
    perform set_config('request.jwt.claim.sub', ok.student_id::text, true);
    begin
      perform public.apply_to_track(ok.track_id, 'Second try after rejection.', 'Some experience.', false, null, null);
      msg := 'NO ERROR (application created)';
    exception when others then
      msg := SQLERRM;
    end;
    raise notice 'CHECK 3 (same student, now rejected): %', msg;
  end if;
end $$;

rollback;
