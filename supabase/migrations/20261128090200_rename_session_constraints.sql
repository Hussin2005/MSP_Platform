-- Cosmetic: drop the last "course" names left on track_sessions after the Tracks-only migration (renaming never changes data).
alter table public.track_sessions rename constraint course_sessions_title_check to track_sessions_title_check;
alter table public.track_sessions rename constraint course_sessions_created_by_fkey to track_sessions_created_by_fkey;
alter table public.track_sessions rename constraint course_sessions_pkey to track_sessions_pkey;
