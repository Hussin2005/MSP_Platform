-- Phase 10 performance fix, found with ~300 students and 2,200 submissions (EXPLAIN ANALYZE as an authenticated student):
-- SELECT policies called can_manage_track(...) once per row for every row the user does not own, and each call ran
-- two more queries (is_admin, is_track_instructor). "My submissions" took 1.5 s, "my enrolments" 330 ms.
-- Fix: compute the tracks the caller manages ONCE per statement (an InitPlan) and test each row with array containment (@>).
-- The visible rows do not change; only how the check is evaluated.

create or replace function public.my_managed_tracks()
returns uuid[] language sql stable security definer set search_path = ''
as $$
  select case
    when public.is_admin() then coalesce((select array_agg(t.id) from public.tracks t), '{}'::uuid[])
    when public.is_instructor() then coalesce((select array_agg(ti.track_id) from public.track_instructors ti where ti.instructor_id = auth.uid()), '{}'::uuid[])
    else '{}'::uuid[]
  end
$$;
revoke execute on function public.my_managed_tracks() from public, anon;
grant execute on function public.my_managed_tracks() to authenticated;

alter policy submissions_select on public.submissions using (
  (student_id = (select auth.uid()) and public.is_active_in_track(public.track_of_assignment(assignment_id)))
  or ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_assignment(assignment_id)]));
alter policy track_enrollments_select on public.track_enrollments using (
  student_id = (select auth.uid()) or (select public.my_managed_tracks()) @> array[track_id]);
alter policy attendance_records_select on public.attendance_records using (
  student_id = (select auth.uid()) or (select public.my_managed_tracks()) @> array[track_id]);
alter policy point_transactions_select on public.point_transactions using (
  student_id = (select auth.uid()) or (select public.is_admin())
  or (track_id is not null and (select public.my_managed_tracks()) @> array[track_id]));
alter policy track_applications_select on public.track_applications using (
  student_id = (select auth.uid()) or (select public.my_managed_tracks()) @> array[track_id]);
alter policy grades_select on public.grades using (
  public.owns_active_submission(submission_id) or ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_submission(submission_id)]));
alter policy submission_feedback_select on public.submission_feedback using (
  public.owns_active_submission(submission_id) or ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_submission(submission_id)]));
alter policy submission_files_select on public.submission_files using (
  public.owns_active_submission(submission_id) or ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_submission(submission_id)]));
alter policy submission_versions_select on public.submission_versions using (
  public.owns_active_submission(submission_id) or ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_submission(submission_id)]));
alter policy grade_history_select on public.grade_history using (
  ((select cardinality(public.my_managed_tracks()) > 0) and (select public.my_managed_tracks()) @> array[public.track_of_submission(submission_id)]));
