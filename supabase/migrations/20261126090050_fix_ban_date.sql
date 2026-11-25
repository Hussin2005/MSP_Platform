-- GoTrue cannot parse banned_until = 'infinity' (sign-in returned HTTP 500). Use a finite far-future date.
create or replace function public.set_user_active(_user uuid, _active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'admin only' using errcode = 'insufficient_privilege'; end if;
  if _user = auth.uid() and not _active then raise exception 'admins cannot deactivate themselves' using errcode = 'check_violation'; end if;
  update public.profiles set is_active = _active where id = _user;
  if not found then raise exception 'user not found' using errcode = 'no_data_found'; end if;
  update auth.users set banned_until = case when _active then null else now() + interval '100 years' end where id = _user;
end;
$$;
update auth.users set banned_until = now() + interval '100 years' where banned_until = 'infinity';
