-- Google Form applicants (before the platform existed) are imported into legacy_applications.
-- When someone completes their profile with the same phone number, their imported application becomes a real
-- track application on their account (original submission time kept, status Pending). No notification flood to instructors/admins.
create or replace function public.phone_key(_p text) returns text language sql immutable set search_path = ''
as $$ select case when length(d) >= 10 then right(d, 10) else null end
       from (select regexp_replace(coalesce(_p, ''), '\D', '', 'g') as d) s $$;

create table public.legacy_applications (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null,
  whatsapp text,
  phone_keys text[] not null default '{}',
  university text,
  academic_year text check (academic_year in ('Year 1','Year 2','Year 3','Year 4','Year 5','Graduate')),
  track_id uuid not null references public.tracks (id) on delete cascade,
  statement text not null,
  experience text,
  has_prior_activity boolean,
  prior_activity_details text,
  comments text,
  submitted_at timestamptz not null,
  claimed_by uuid references public.profiles (id) on delete set null,
  claimed_at timestamptz,
  claimed_application_id uuid references public.track_applications (id) on delete set null,
  created_at timestamptz not null default now()
);
create index legacy_applications_keys_idx on public.legacy_applications using gin (phone_keys);
create index legacy_applications_track_idx on public.legacy_applications (track_id);
alter table public.legacy_applications enable row level security;
revoke all on public.legacy_applications from public, anon, authenticated;

create or replace function public.claim_legacy_applications(_uid uuid, _phone text) returns integer
language plpgsql security definer set search_path = ''
as $$
declare k text := public.phone_key(_phone); r record; new_id uuid; n integer := 0;
begin
  if _uid is null or k is null then return 0; end if;
  perform set_config('app.legacy_claim', 'on', true);
  for r in select * from public.legacy_applications where claimed_by is null and phone_keys @> array[k] order by submitted_at for update loop
    new_id := null;
    if not exists (select 1 from public.track_enrollments where track_id = r.track_id and student_id = _uid and status in ('active','completed')) then
      begin
        insert into public.track_applications (track_id, student_id, statement, experience, has_prior_activity, prior_activity_details, comments, created_at)
        values (r.track_id, _uid, r.statement, r.experience, r.has_prior_activity, r.prior_activity_details, r.comments, r.submitted_at)
        returning id into new_id;
      exception when unique_violation then new_id := null;
      end;
    end if;
    update public.legacy_applications set claimed_by = _uid, claimed_at = now(), claimed_application_id = new_id where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('app.legacy_claim', 'off', true);
  return n;
end;
$$;
revoke all on function public.claim_legacy_applications(uuid, text) from public, anon, authenticated;

-- Reviewers (admin, or instructor of the track) see imported applications whose owner has not signed up yet.
create function public.list_legacy_applications(_track uuid default null)
returns table (id uuid, track_id uuid, track_title text, full_name text, phone text, university text, academic_year text, statement text,
               experience text, has_prior_activity boolean, prior_activity_details text, comments text, submitted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.track_id, t.title, l.full_name, l.phone, l.university, l.academic_year, l.statement, l.experience, l.has_prior_activity,
         l.prior_activity_details, l.comments, l.submitted_at
  from public.legacy_applications l join public.tracks t on t.id = l.track_id
  where l.claimed_by is null and public.can_manage_track(l.track_id) and (_track is null or l.track_id = _track)
  order by l.submitted_at;
$$;
revoke all on function public.list_legacy_applications(uuid) from public, anon;
grant execute on function public.list_legacy_applications(uuid) to authenticated;

-- Imported applications must not notify instructors/admins one by one (see guard in the trigger).
CREATE OR REPLACE FUNCTION public.track_application_after_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; n integer := 0; t text; sname text;
begin
  select title into t from public.tracks where id = new.track_id;
  select coalesce(coalesce(nullif(username, ''), nullif(full_name, '')), 'A student') into sname from public.profiles where id = new.student_id;
  if tg_op = 'INSERT' then
    insert into public.application_events (application_id, actor_id, from_status, to_status) values (new.id, new.student_id, null, new.status);
    if coalesce(current_setting('app.legacy_claim', true), '') = 'on' then return new; end if;  -- imported Google Form application: no instructor/admin notification flood
    for r in select instructor_id as uid from public.track_instructors where track_id = new.track_id loop
      perform public.notify_user(r.uid, 'application_received', 'New application: ' || t, sname || ' applied to ' || t || '.', '/instructor/applications/' || new.id);
      perform public.queue_application_email(new.id, r.uid, 'application_received',
        'New application: ' || t,
        sname || ' applied to ' || t || '.' || E'\n\nReview the application: ' || public.app_url('/instructor/applications/' || new.id));
      n := n + 1;
    end loop;
    if n = 0 then  -- nobody teaches this track yet: tell the admins
      for r in select user_id as uid from public.user_roles where role = 'admin' loop
        perform public.notify_user(r.uid, 'application_received', 'New application (no instructor assigned): ' || t, sname || ' applied to ' || t || '.', '/admin/applications/' || new.id);
        perform public.queue_application_email(new.id, r.uid, 'application_received',
          'New application (no instructor assigned): ' || t,
          sname || ' applied to ' || t || ' and no instructor is assigned yet.' || E'\n\nReview the application: ' || public.app_url('/admin/applications/' || new.id));
      end loop;
    end if;
    return new;
  end if;

  if new.status <> old.status then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, new.decision_note);
    if new.status = 'accepted' then
      -- exactly once: unique (track_id, student_id); a dropped enrollment is re-activated
      insert into public.track_enrollments (track_id, student_id, status, enrolled_by)
      values (new.track_id, new.student_id, 'active', new.decided_by)
      on conflict (track_id, student_id) do update set status = 'active', enrolled_by = new.decided_by
        where public.track_enrollments.status = 'dropped';
    end if;
    if new.status <> 'waiting' then  -- waiting is an internal deferral: the student is not notified
    perform public.notify_user(new.student_id, 'application_' || new.status::text,
      case new.status when 'accepted' then 'Application accepted: ' || t
                      when 'rejected' then 'Application update: ' || t
                      else 'Interview scheduled: ' || t end,
      case new.status when 'accepted' then 'You now have access to ' || t || '.'
                      when 'rejected' then coalesce(new.decision_note, 'Your application was not accepted.')
                      else 'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' end,
      '/student/applications');
    perform public.queue_application_email(new.id, new.student_id,
      case new.status when 'accepted' then 'application_accepted'
                      when 'rejected' then 'application_rejected'
                      else 'interview_scheduled' end,
      case new.status when 'accepted' then 'Application accepted: ' || t
                      when 'rejected' then 'Application update: ' || t
                      else 'Interview scheduled: ' || t end,
      case new.status
             when 'accepted' then 'Good news: you were accepted to ' || t || '. You now have access to the track.'
             when 'rejected' then 'Your application to ' || t || ' was not accepted.' ||
                                  coalesce(E'\nNote from the team: ' || new.decision_note, '') ||
                                  E'\nYou can apply again.'
             else 'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' ||
                  coalesce(E'\nWhere: ' || new.interview_location, '') end
      || E'\n\nSee your applications: ' || public.app_url('/student/applications'));
    end if;
  elsif new.interview_at is distinct from old.interview_at or new.interview_location is distinct from old.interview_location then
    insert into public.application_events (application_id, actor_id, from_status, to_status, note) values (new.id, auth.uid(), old.status, new.status, 'interview rescheduled');
    perform public.notify_user(new.student_id, 'application_interview_scheduled', 'Interview updated: ' || t,
      'Your interview is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.', '/student/applications');
    perform public.queue_application_email(new.id, new.student_id, 'interview_scheduled',
      'Interview updated: ' || t,
      'Your interview for ' || t || ' is set for ' || to_char(new.interview_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.' ||
      coalesce(E'\nWhere: ' || new.interview_location, '') ||
      E'\n\nSee your applications: ' || public.app_url('/student/applications'));
  end if;
  return new;
end;
$function$;

drop function public.complete_profile(text, text, text, text, text, text);
create function public.complete_profile(_full_name text, _phone text, _university text, _department text default null, _username text default null, _academic_year text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  u text := lower(btrim(coalesce(_username, '')));
  y text := nullif(btrim(coalesce(_academic_year, '')), '');
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = 'insufficient_privilege'; end if;
  if char_length(btrim(coalesce(_full_name, ''))) < 2 then raise exception 'full name is required' using errcode = 'check_violation'; end if;
  if _phone is null or _phone !~ '^[+0-9 ()-]{7,20}$' then raise exception 'a valid phone number is required' using errcode = 'check_violation'; end if;
  if char_length(btrim(coalesce(_university, ''))) < 2 then raise exception 'university is required' using errcode = 'check_violation'; end if;
  if y is not null and y not in ('Year 1','Year 2','Year 3','Year 4','Year 5','Graduate') then
    raise exception 'academic year is not valid' using errcode = 'check_violation';
  end if;
  if y is null then  -- imported Google Form applicant: fall back to the year they gave in the form
    select la.academic_year into y from public.legacy_applications la where la.claimed_by is null and la.phone_keys && array[public.phone_key(_phone)] order by la.submitted_at desc limit 1;
  end if;
  if y is null and not exists (select 1 from public.profiles where id = auth.uid() and profile_completed_at is not null) then
    raise exception 'academic year is required' using errcode = 'check_violation';
  end if;
  if u = '' then
    if not exists (select 1 from public.profiles where id = auth.uid() and username is not null) then
      raise exception 'a username is required' using errcode = 'check_violation';
    end if;
  elsif u !~ '^[a-z0-9._]{3,30}$' then
    raise exception 'username must be 3 to 30 characters: letters, numbers, dots and underscores' using errcode = 'check_violation';
  end if;
  begin
    update public.profiles
       set full_name = left(btrim(_full_name), 200),
           phone = btrim(_phone),
           university = left(btrim(_university), 200),
           department = nullif(left(btrim(coalesce(_department, '')), 200), ''),
           academic_year = coalesce(y, academic_year),
           username = coalesce(nullif(u, ''), username),
           profile_completed_at = coalesce(profile_completed_at, now())
     where id = auth.uid();
  exception when unique_violation then
    raise exception 'that username is already taken' using errcode = 'unique_violation';
  end;
  perform public.claim_legacy_applications(auth.uid(), _phone);
end;
$$;
revoke all on function public.complete_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text, text) to authenticated;


revoke all on function public.complete_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text, text) to authenticated;
