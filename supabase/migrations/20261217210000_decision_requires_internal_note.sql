-- Accepting or rejecting an application now requires a staff-only note.
--
-- The note is stored in public.application_notes, the same internal notes the review page lists:
-- only that track's instructors and admins can read them, a student never can. It is not the
-- student-facing decision note (_note), which stays optional and is unchanged.
--
-- The rule is enforced here as well as in the review page, so no client or SQL path can decide
-- an application without writing one.

drop function if exists public.decide_application(uuid, boolean, text);

create function public.decide_application(_application uuid, _accept boolean, _note text default null, _internal_note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare r public.track_applications%rowtype; body text;
begin
  select * into r from public.track_applications where id = _application for update;   -- serializes concurrent deciders
  if not found or not public.can_manage_track(r.track_id) then
    raise exception 'application not found' using errcode = 'no_data_found'; end if;
  if r.status not in ('pending', 'interview_scheduled', 'waiting') then
    raise exception 'application already decided' using errcode = 'check_violation'; end if;
  body := left(btrim(coalesce(_internal_note, '')), 2000);
  if body = '' then
    raise exception 'write an interview note before accepting or rejecting this application' using errcode = 'check_violation'; end if;
  update public.track_applications
     set status = case when _accept then 'accepted'::public.application_status else 'rejected'::public.application_status end,
         decision_note = nullif(left(btrim(coalesce(_note, '')), 2000), '')
   where id = _application;
  if body <> '' then
    insert into public.application_notes (application_id, author_id, body) values (_application, auth.uid(), body);
  end if;
end;
$$;
revoke all on function public.decide_application(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.decide_application(uuid, boolean, text, text) to authenticated;

notify pgrst, 'reload schema';
