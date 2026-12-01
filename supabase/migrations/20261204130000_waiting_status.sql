-- Waiting application status (must be committed before it can be used).
alter type public.application_status add value if not exists 'waiting' after 'interview_scheduled';
