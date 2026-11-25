-- Phase 2 / migration 6: Row Level Security policies and privileges.
-- Default-deny: RLS is on for every table; anon gets nothing; authenticated gets only what the policies allow.

alter table public.profiles               enable row level security;
alter table public.user_roles             enable row level security;
alter table public.tracks                 enable row level security;
alter table public.courses                enable row level security;
alter table public.course_instructors     enable row level security;
alter table public.course_enrollments     enable row level security;
alter table public.enrollment_requests    enable row level security;
alter table public.course_modules         enable row level security;
alter table public.learning_materials     enable row level security;
alter table public.assignments            enable row level security;
alter table public.assignment_attachments enable row level security;
alter table public.submissions            enable row level security;
alter table public.submission_files       enable row level security;
alter table public.submission_feedback    enable row level security;
alter table public.grades                 enable row level security;
alter table public.course_sessions        enable row level security;
alter table public.attendance_records     enable row level security;
alter table public.point_rules            enable row level security;
alter table public.point_transactions     enable row level security;
alter table public.badges                 enable row level security;
alter table public.student_badges         enable row level security;
alter table public.platform_settings      enable row level security;
alter table public.announcements          enable row level security;
alter table public.notifications          enable row level security;
alter table public.audit_logs             enable row level security;

-- Privileges: start from nothing, grant minimum. -------------------------------
revoke all on all tables    in schema public from anon, authenticated, public;
revoke all on all functions in schema public from anon, authenticated, public;
revoke all on all sequences in schema public from anon, authenticated, public;

grant select on all tables in schema public to authenticated;   -- RLS filters rows
-- Direct writes (RLS-checked). Everything else is RPC-only.
grant update (full_name, avatar_url)         on public.profiles to authenticated;
grant insert, update, delete on public.tracks, public.courses, public.course_modules, public.learning_materials,
  public.assignments, public.assignment_attachments, public.course_sessions, public.point_rules, public.badges,
  public.announcements to authenticated;
grant insert, update on public.submissions to authenticated;
grant insert, delete on public.submission_files to authenticated;
grant insert on public.submission_feedback, public.enrollment_requests to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;
-- No direct write at all on: user_roles, course_instructors, course_enrollments, grades, attendance_records,
-- point_transactions, student_badges, platform_settings, audit_logs  (RPC / trigger only).

-- Function execution: helpers + RPCs for signed-in users only; bootstrap and internals are not exposed.
grant execute on function
  public.has_role(public.app_role), public.is_admin(), public.is_instructor(),
  public.is_course_instructor(uuid), public.can_manage_course(uuid), public.is_enrolled(uuid), public.can_access_course(uuid),
  public.instructs_student(uuid), public.studies_with_instructor(uuid),
  public.course_of_assignment(uuid), public.course_of_submission(uuid), public.owns_submission(uuid),
  public.submission_is_graded(uuid), public.assignment_is_published(uuid), public.course_of_session(uuid),
  public.grant_role(uuid, public.app_role), public.revoke_role(uuid, public.app_role), public.set_user_active(uuid, boolean),
  public.enroll_student(uuid, uuid), public.set_enrollment_status(uuid, uuid, public.enrollment_status),
  public.assign_instructor(uuid, uuid), public.decide_enrollment_request(uuid, boolean, text),
  public.cancel_enrollment_request(uuid),
  public.grade_submission(uuid, numeric, text), public.record_attendance(uuid, jsonb),
  public.award_points(uuid, uuid, uuid, integer, text, uuid, text), public.award_badge(uuid, uuid),
  public.update_platform_setting(text, jsonb)
  to authenticated;
revoke all on function public.bootstrap_first_admin(text), public.notify_user(uuid, text, text, text, text) from public, anon, authenticated;

-- Policies ------------------------------------------------------------------
-- profiles
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or public.is_admin() or public.instructs_student(id) or public.studies_with_instructor(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_admin on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- user_roles: read-only for clients
create policy user_roles_select on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- tracks
create policy tracks_select on public.tracks for select to authenticated using (is_active or public.is_admin());
create policy tracks_admin_write on public.tracks for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- courses: catalog visible when published (so students can request enrollment); drafts/archived only to members/admin.
create policy courses_select on public.courses for select to authenticated using (
  status = 'published' or public.can_access_course(id));
create policy courses_admin_write on public.courses for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- course_instructors (writes via assign_instructor RPC)
create policy course_instructors_select on public.course_instructors for select to authenticated using (
  instructor_id = auth.uid() or public.can_access_course(course_id));

-- course_enrollments (writes via RPC)
create policy course_enrollments_select on public.course_enrollments for select to authenticated using (
  student_id = auth.uid() or public.can_manage_course(course_id));

-- enrollment_requests: students create their own pending request; admins read all; decisions via RPC
create policy enrollment_requests_select on public.enrollment_requests for select to authenticated using (
  student_id = auth.uid() or public.is_admin());
create policy enrollment_requests_insert on public.enrollment_requests for insert to authenticated with check (
  student_id = auth.uid() and status = 'pending' and decided_by is null and decided_at is null
  and not public.is_enrolled(course_id)
  and exists (select 1 from public.courses c where c.id = course_id and c.status = 'published'));

-- course_modules
create policy course_modules_select on public.course_modules for select to authenticated using (
  public.can_manage_course(course_id) or (is_published and public.is_enrolled(course_id)));
create policy course_modules_write on public.course_modules for all to authenticated
  using (public.can_manage_course(course_id)) with check (public.can_manage_course(course_id));

-- learning_materials
create policy learning_materials_select on public.learning_materials for select to authenticated using (
  public.can_manage_course(course_id) or (is_published and public.is_enrolled(course_id)));
create policy learning_materials_write on public.learning_materials for all to authenticated
  using (public.can_manage_course(course_id)) with check (public.can_manage_course(course_id));

-- assignments
create policy assignments_select on public.assignments for select to authenticated using (
  public.can_manage_course(course_id) or (is_published and public.is_enrolled(course_id)));
create policy assignments_write on public.assignments for all to authenticated
  using (public.can_manage_course(course_id)) with check (public.can_manage_course(course_id));

create policy assignment_attachments_select on public.assignment_attachments for select to authenticated using (
  public.can_manage_course(public.course_of_assignment(assignment_id))
  or (public.assignment_is_published(assignment_id) and public.is_enrolled(public.course_of_assignment(assignment_id))));
create policy assignment_attachments_write on public.assignment_attachments for all to authenticated
  using (public.can_manage_course(public.course_of_assignment(assignment_id)))
  with check (public.can_manage_course(public.course_of_assignment(assignment_id)));

-- submissions: students own rows (rules enforced by trigger); managers read. Grading happens via RPC.
create policy submissions_select on public.submissions for select to authenticated using (
  student_id = auth.uid() or public.can_manage_course(public.course_of_assignment(assignment_id)));
create policy submissions_insert on public.submissions for insert to authenticated with check (student_id = auth.uid());
create policy submissions_update on public.submissions for update to authenticated
  using (student_id = auth.uid()) with check (student_id = auth.uid());

create policy submission_files_select on public.submission_files for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_course(public.course_of_submission(submission_id)));
create policy submission_files_insert on public.submission_files for insert to authenticated with check (
  public.owns_submission(submission_id));
create policy submission_files_delete on public.submission_files for delete to authenticated using (
  public.owns_submission(submission_id));

create policy submission_feedback_select on public.submission_feedback for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_course(public.course_of_submission(submission_id)));
create policy submission_feedback_insert on public.submission_feedback for insert to authenticated with check (
  author_id = auth.uid() and public.can_manage_course(public.course_of_submission(submission_id)));

-- grades (writes via grade_submission RPC)
create policy grades_select on public.grades for select to authenticated using (
  public.owns_submission(submission_id) or public.can_manage_course(public.course_of_submission(submission_id)));

-- sessions & attendance
create policy course_sessions_select on public.course_sessions for select to authenticated using (public.can_access_course(course_id));
create policy course_sessions_write on public.course_sessions for all to authenticated
  using (public.can_manage_course(course_id)) with check (public.can_manage_course(course_id));
create policy attendance_records_select on public.attendance_records for select to authenticated using (
  student_id = auth.uid() or public.can_manage_course(public.course_of_session(session_id)));

-- gamification
create policy point_rules_select on public.point_rules for select to authenticated using (
  public.is_admin() or (is_active and (course_id is null or public.can_access_course(course_id))));
create policy point_rules_admin_write on public.point_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy point_transactions_select on public.point_transactions for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or (course_id is not null and public.is_course_instructor(course_id)));
create policy badges_select on public.badges for select to authenticated using (is_active or public.is_admin());
create policy badges_admin_write on public.badges for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy student_badges_select on public.student_badges for select to authenticated using (
  student_id = auth.uid() or public.is_admin() or public.instructs_student(student_id));

-- platform
create policy platform_settings_admin on public.platform_settings for select to authenticated using (public.is_admin());
create policy announcements_select on public.announcements for select to authenticated using (
  (course_id is not null and public.can_manage_course(course_id))
  or public.is_admin()
  or (is_published and published_at <= now() and (expires_at is null or expires_at > now())
      and (course_id is null or public.is_enrolled(course_id))));
create policy announcements_insert on public.announcements for insert to authenticated with check (
  author_id = auth.uid() and ((course_id is null and public.is_admin()) or (course_id is not null and public.can_manage_course(course_id))));
create policy announcements_update on public.announcements for update to authenticated
  using ((course_id is null and public.is_admin()) or (course_id is not null and public.can_manage_course(course_id)))
  with check ((course_id is null and public.is_admin()) or (course_id is not null and public.can_manage_course(course_id)));
create policy announcements_delete on public.announcements for delete to authenticated using (
  (course_id is null and public.is_admin()) or (course_id is not null and public.can_manage_course(course_id)));
create policy notifications_own_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_own_update on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_own_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
create policy audit_logs_admin_select on public.audit_logs for select to authenticated using (public.is_admin());
