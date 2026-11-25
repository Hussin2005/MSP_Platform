-- Phase 4: only active students with a completed profile may request enrollment (enforced in the database).
drop policy enrollment_requests_insert on public.enrollment_requests;
create policy enrollment_requests_insert on public.enrollment_requests for insert to authenticated with check (
  student_id = auth.uid() and status = 'pending' and decided_by is null and decided_at is null
  and not public.is_enrolled(course_id)
  and exists (select 1 from public.courses c where c.id = course_id and c.status = 'published')
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active and p.profile_completed_at is not null));
