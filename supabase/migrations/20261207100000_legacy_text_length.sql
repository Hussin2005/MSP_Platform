-- Imported Google Form answers can be longer than the 1000 chars the in-app form allows (max seen: 1348).
-- Raise the DB limit for statement/experience to 3000 so claiming a legacy application at profile completion never fails.
-- The in-app form keeps its own 1000 limit.
alter table public.track_applications drop constraint track_applications_experience_check;
alter table public.track_applications add constraint track_applications_experience_check check (experience is null or char_length(experience) <= 3000);
alter table public.track_applications drop constraint track_applications_message_check;
alter table public.track_applications add constraint track_applications_message_check check (statement is null or char_length(statement) <= 3000);
alter table public.track_applications drop constraint track_applications_statement_check;
alter table public.track_applications add constraint track_applications_statement_check check (char_length(btrim(statement)) >= 1 and char_length(btrim(statement)) <= 3000);
