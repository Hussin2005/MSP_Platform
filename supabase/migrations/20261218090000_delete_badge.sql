-- Deleting a badge definition. Admins can delete any badge; an instructor can delete a badge of a
-- track they manage. A badge's awards go with it, because student_badges.badge_id is on delete cascade,
-- so the function returns how many awards it removed.
create function public.delete_badge(_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare cur public.badges%rowtype; removed integer;
begin
  select * into cur from public.badges where id = _id for update;
  if not found then raise exception 'badge not found' using errcode = 'no_data_found'; end if;
  if cur.track_id is null then
    if not public.is_admin() then
      raise exception 'only an admin can delete a platform badge' using errcode = 'insufficient_privilege';
    end if;
  elsif not public.can_manage_track(cur.track_id) then
    raise exception 'not allowed to delete badges of this track' using errcode = 'insufficient_privilege';
  end if;
  select count(*)::integer into removed from public.student_badges where badge_id = _id;
  delete from public.badges where id = _id;
  return removed;
end;
$$;
revoke all on function public.delete_badge(uuid) from public, anon, authenticated;
grant execute on function public.delete_badge(uuid) to authenticated;

-- Badge definitions now leave a trail in the audit log, like tracks and courses do.
create trigger audit_badges after insert or update or delete on public.badges
  for each row execute function public.audit_row_change();

notify pgrst, 'reload schema';
