-- Academic year on the profile. Existing profiles stay null (not collected) until the user edits them.
alter table public.profiles add column academic_year text
  check (academic_year is null or academic_year in ('Year 1','Year 2','Year 3','Year 4','Year 5','Graduate'));

drop function public.complete_profile(text, text, text, text, text);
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
end;
$$;
revoke all on function public.complete_profile(text, text, text, text, text, text) from public, anon;
grant execute on function public.complete_profile(text, text, text, text, text, text) to authenticated;

drop function public.list_applications(uuid, public.application_status, uuid);
create function public.list_applications(_track uuid default null, _status public.application_status default null, _id uuid default null)
returns table (id uuid, track_id uuid, track_title text, student_id uuid, student_name text, student_email text, student_phone text,
               university text, department text, statement text, status public.application_status, interview_at timestamptz,
               interview_location text, decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text, created_at timestamptz,
               has_prior_activity boolean, prior_activity_details text, comments text, academic_year text)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.track_id, t.title, a.student_id, coalesce(nullif(p.username, ''), p.full_name), u.email::text, p.phone, p.university, p.department, a.statement, a.status,
         a.interview_at, a.interview_location, a.decided_by, coalesce(nullif(d.username, ''), d.full_name), a.decided_at, a.decision_note, a.created_at,
         a.has_prior_activity, a.prior_activity_details, a.comments, p.academic_year
  from public.track_applications a
  join public.tracks t on t.id = a.track_id
  join public.profiles p on p.id = a.student_id
  join auth.users u on u.id = a.student_id
  left join public.profiles d on d.id = a.decided_by
  where public.can_manage_track(a.track_id)
    and (_track is null or a.track_id = _track) and (_status is null or a.status = _status) and (_id is null or a.id = _id)
  order by a.created_at desc;
$$;
revoke all on function public.list_applications(uuid, public.application_status, uuid) from public, anon, authenticated;
grant execute on function public.list_applications(uuid, public.application_status, uuid) to authenticated;
