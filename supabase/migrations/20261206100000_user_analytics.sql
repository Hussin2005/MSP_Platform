-- Admin user analytics: totals, roles, signups over time, profile completion and people per track.
create or replace function public.admin_user_analytics(_days integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  _days := least(greatest(coalesce(_days, 30), 7), 180);
  select jsonb_build_object(
    'total', (select count(*) from public.profiles),
    'active', (select count(*) from public.profiles where is_active),
    'inactive', (select count(*) from public.profiles where not is_active),
    'email_confirmed', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null),
    'profile_completed', (select count(*) from public.profiles where profile_completed_at is not null),
    'by_role', jsonb_build_object(
      'student', (select count(distinct user_id) from public.user_roles where role = 'student'),
      'instructor', (select count(distinct user_id) from public.user_roles where role = 'instructor'),
      'admin', (select count(distinct user_id) from public.user_roles where role = 'admin')),
    'signups', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date::text, 'signups', coalesce(c.n, 0)) order by d.day), '[]'::jsonb)
      from generate_series((now() at time zone 'Africa/Cairo')::date - (_days - 1), (now() at time zone 'Africa/Cairo')::date, interval '1 day') as d(day)
      left join (select (created_at at time zone 'Africa/Cairo')::date as day, count(*) n from public.profiles group by 1) c on c.day = d.day::date),
    'per_track', (select coalesce(jsonb_agg(jsonb_build_object('track_id', t.id, 'title', t.title, 'category', t.category,
        'students', (select count(*) from public.track_enrollments e where e.track_id = t.id and e.status = 'active'),
        'instructors', (select count(*) from public.track_instructors i where i.track_id = t.id))
        order by t.category nulls last, t.title), '[]'::jsonb) from public.tracks t)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_user_analytics(integer) from public, anon;
grant execute on function public.admin_user_analytics(integer) to authenticated;
