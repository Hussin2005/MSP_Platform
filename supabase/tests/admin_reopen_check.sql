-- Behaviour check for the admin reopen rule. One transaction, rolled back: production data is untouched.
begin;

do $$
declare
  rej record;
  acc record;
  admin_id uuid := (select user_id from public.user_roles where role = 'admin' limit 1);
  inst_id uuid;
  msg text;
  st public.application_status;
  enr public.enrollment_status;
begin
  -- A rejected application with no other row on the same student and track.
  select a.id, a.student_id, a.track_id into rej
    from public.track_applications a
   where a.status = 'rejected'
     and not exists (select 1 from public.track_applications b
                      where b.student_id = a.student_id and b.track_id = a.track_id and b.id <> a.id)
   order by a.created_at desc limit 1;

  -- An instructor of that track, if it has one.
  select instructor_id into inst_id from public.track_instructors where track_id = rej.track_id limit 1;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  if inst_id is not null then
    perform set_config('request.jwt.claim.sub', inst_id::text, true);
    begin
      perform public.set_application_pending(rej.id);
      msg := 'NO ERROR (instructor reopened a decided application)';
    exception when others then
      msg := SQLERRM;
    end;
    raise notice 'CHECK 1 (instructor on a rejected application): %', msg;
  else
    raise notice 'CHECK 1 skipped: the track has no instructor';
  end if;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  begin
    perform public.set_application_pending(rej.id);
    select status into st from public.track_applications where id = rej.id;
    msg := 'reopened, status now ' || st;
  exception when others then
    msg := SQLERRM;
  end;
  raise notice 'CHECK 2 (admin on a rejected application): %', msg;

  -- An accepted application that has an active enrollment.
  select a.id, a.student_id, a.track_id into acc
    from public.track_applications a
    join public.track_enrollments e on e.track_id = a.track_id and e.student_id = a.student_id and e.status = 'active'
   where a.status = 'accepted'
   limit 1;

  if acc is null then
    raise notice 'CHECK 3 skipped: no accepted application with an active enrollment';
  else
    begin
      perform public.set_application_pending(acc.id);
      select status into st from public.track_applications where id = acc.id;
      select status into enr from public.track_enrollments
       where track_id = acc.track_id and student_id = acc.student_id limit 1;
      msg := 'application ' || st || ', enrollment ' || enr;
    exception when others then
      msg := SQLERRM;
    end;
    raise notice 'CHECK 3 (admin on an accepted application): %', msg;
  end if;
end $$;

rollback;
