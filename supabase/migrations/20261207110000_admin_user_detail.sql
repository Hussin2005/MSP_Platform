-- Admin user detail: one call returns a user's profile, their track applications,
-- their enrollments and (for instructors) the track(s) they teach. Admin only.
create or replace function public.admin_get_user(_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  select jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'full_name', p.full_name,
    'username', p.username,
    'phone', p.phone,
    'university', p.university,
    'department', p.department,
    'academic_year', p.academic_year,
    'is_active', p.is_active,
    'is_owner', exists (select 1 from public.platform_owner po where po.user_id = u.id),
    'email_confirmed', u.email_confirmed_at is not null,
    'profile_completed_at', p.profile_completed_at,
    'created_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at,
    'roles', coalesce((select jsonb_agg(ur.role order by ur.role) from public.user_roles ur where ur.user_id = u.id), '[]'::jsonb),
    'applications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'track_id', a.track_id, 'track_title', t.title, 'status', a.status,
        'statement', a.statement, 'experience', a.experience, 'has_prior_activity', a.has_prior_activity,
        'prior_activity_details', a.prior_activity_details, 'comments', a.comments,
        'interview_at', a.interview_at, 'interview_location', a.interview_location,
        'decision_note', a.decision_note, 'decided_at', a.decided_at, 'created_at', a.created_at
      ) order by a.created_at desc)
      from public.track_applications a join public.tracks t on t.id = a.track_id
      where a.student_id = u.id), '[]'::jsonb),
    'enrollments', coalesce((
      select jsonb_agg(jsonb_build_object('track_id', e.track_id, 'track_title', t.title, 'status', e.status, 'enrolled_at', e.enrolled_at)
                       order by e.enrolled_at desc)
      from public.track_enrollments e join public.tracks t on t.id = e.track_id
      where e.student_id = u.id), '[]'::jsonb),
    'instructor_tracks', coalesce((
      select jsonb_agg(jsonb_build_object('track_id', ti.track_id, 'track_title', t.title, 'status', t.status, 'assigned_at', ti.created_at)
                       order by ti.created_at)
      from public.track_instructors ti join public.tracks t on t.id = ti.track_id
      where ti.instructor_id = u.id), '[]'::jsonb)
  ) into result
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = _user;
  return result;
end;
$$;
revoke all on function public.admin_get_user(uuid) from public, anon;
grant execute on function public.admin_get_user(uuid) to authenticated;
