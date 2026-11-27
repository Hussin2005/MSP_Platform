-- Phase 10 hardening, found by the security suite (scripts/e2e/phase10-security.mjs).
--
-- 1. sync_attendance_points() is an internal helper (record_attendance and the attendance triggers call it as the
--    function owner) but it had no caller check and was executable by every signed-in user. It only ever moves the
--    ledger towards what the attendance rules say, so the damage was limited, but a student could trigger point rows
--    and notifications for any attendance id. Only the owner role may run it now.
revoke execute on function public.sync_attendance_points(uuid) from public, anon, authenticated;

-- 2. The Phase 9 tables were created with the default grants, which include TRUNCATE, TRIGGER and REFERENCES for the
--    API roles. PostgREST never exposes those, but least privilege says they should not exist. Revoke them on every
--    public table and stop new tables from getting them.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, trigger, references on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke truncate, trigger, references on tables from anon, authenticated;
