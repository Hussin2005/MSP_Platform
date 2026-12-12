-- Attendance check-in by code or QR, for one session at a time.
--
-- An instructor opens a short-lived code for one session. Students of that track type the code, or scan the QR
-- the instructor shows, and are recorded for that session: present inside the grace period, late after it.
-- One attendance record per student and session as before: a second check-in never duplicates a row and never
-- overwrites a mark the instructor set by hand.
--
-- Chosen values (see docs/ATTENDANCE_CHECKIN.md):
--   * a code lives 30 minutes from the moment it is opened; the instructor can close it sooner, and opening a
--     new code for the same session closes the previous one;
--   * a check-in is late 15 minutes after the session start time (an early check-in is present);
--   * a code only works while the session is open for check-in: from one hour before its start to twelve hours
--     after it, and only on an active (not archived) session.

-- =====================================================================================================
-- 1. The code
-- =====================================================================================================
create table public.session_checkin_codes (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.track_sessions (id) on delete cascade,
  track_id   uuid not null references public.tracks (id) on delete cascade,
  -- 6 characters from a 32-symbol alphabet without I and O, so a code read off a screen is unambiguous.
  code       text not null check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at  timestamptz,
  constraint session_checkin_codes_expiry_check check (expires_at > created_at)
);
-- A live code is unique across the platform, so a typed code can only ever mean one session.
create unique index session_checkin_codes_live_code_key on public.session_checkin_codes (code) where closed_at is null;
-- And one session has at most one live code.
create unique index session_checkin_codes_live_session_key on public.session_checkin_codes (session_id) where closed_at is null;
create index session_checkin_codes_session_idx on public.session_checkin_codes (session_id, created_at desc);

alter table public.session_checkin_codes enable row level security;
-- Only the staff who manage the track can see their codes; students redeem them through checkin_with_code.
create policy session_checkin_codes_select on public.session_checkin_codes for select to authenticated
  using (public.can_manage_track(track_id));
grant select on public.session_checkin_codes to authenticated;

-- Which marks came from a check-in, and when. A record without checked_in_at was set by the staff by hand.
alter table public.attendance_records
  add column checked_in_at timestamptz,
  add column checkin_code_id uuid references public.session_checkin_codes (id) on delete set null;

-- =====================================================================================================
-- 2. Functions
-- =====================================================================================================
-- A fresh code: 6 characters, 32 symbols, uniform (256 is a multiple of 32).
create function public.checkin_code_new()
returns text language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(6);
  out text := '';
  i integer;
begin
  for i in 0..5 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return out;
end;
$$;
revoke execute on function public.checkin_code_new() from anon, public;

-- Opens a code for one session and closes the session's previous code. Staff of the track only.
create function public.open_checkin_code(_session uuid, _minutes integer default 30)
returns table (code_id uuid, code text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  tid uuid := public.track_of_session(_session);
  tries integer := 0;
  fresh text;
  cid uuid;
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then
    raise exception 'not allowed to open a check-in code for this track' using errcode = 'insufficient_privilege';
  end if;
  if not public.session_is_active(_session) then
    raise exception 'an archived session cannot be opened for check-in' using errcode = 'check_violation';
  end if;
  if _minutes is null or _minutes < 5 or _minutes > 240 then
    raise exception 'a code lives between 5 and 240 minutes' using errcode = 'invalid_parameter_value';
  end if;
  update public.session_checkin_codes c set closed_at = now()
   where c.session_id = _session and c.closed_at is null;
  loop
    tries := tries + 1;
    fresh := public.checkin_code_new();
    begin
      insert into public.session_checkin_codes (session_id, track_id, code, created_by, expires_at)
      values (_session, tid, fresh, auth.uid(), now() + make_interval(mins => _minutes))
      returning id into cid;
      exit;
    exception when unique_violation then
      if tries >= 20 then raise; end if;
    end;
  end loop;
  return query select c.id, c.code, c.expires_at from public.session_checkin_codes c where c.id = cid;
end;
$$;

-- Closes the session's live code now. Returns how many codes were closed.
create function public.close_checkin_code(_session uuid)
returns integer language plpgsql volatile security definer set search_path = ''
as $$
declare
  tid uuid := public.track_of_session(_session);
  n integer;
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then
    raise exception 'not allowed to close the check-in code of this track' using errcode = 'insufficient_privilege';
  end if;
  update public.session_checkin_codes c set closed_at = now()
   where c.session_id = _session and c.closed_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The session's live code, if it has one. Staff of the track only.
create function public.current_checkin_code(_session uuid)
returns table (code_id uuid, code text, created_at timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare tid uuid := public.track_of_session(_session);
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then
    raise exception 'not allowed to read the check-in code of this track' using errcode = 'insufficient_privilege';
  end if;
  return query
    select c.id, c.code, c.created_at, c.expires_at
    from public.session_checkin_codes c
    where c.session_id = _session and c.closed_at is null and c.expires_at > now();
end;
$$;

-- A student redeems a code for themselves. Returns the recorded status and whether a record already existed.
create function public.checkin_with_code(_code text)
returns table (status public.attendance_status, session_id uuid, session_title text, session_number integer,
               starts_at timestamptz, track_title text, already boolean)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  c public.session_checkin_codes%rowtype;
  s public.track_sessions%rowtype;
  t public.tracks%rowtype;
  existing public.attendance_records%rowtype;
  st public.attendance_status;
  rid uuid;
  resp uuid;
  norm text := upper(btrim(coalesce(_code, '')));
begin
  if me is null then raise exception 'not signed in' using errcode = 'insufficient_privilege'; end if;
  if norm !~ '^[A-HJ-NP-Z2-9]{6}$' then
    raise exception 'That code does not look right. Type the 6 characters shown by your instructor.' using errcode = 'invalid_parameter_value';
  end if;
  select * into c from public.session_checkin_codes cc
   where cc.code = norm and cc.closed_at is null and cc.expires_at > now()
   for update;
  if c.id is null then
    raise exception 'That code is not open. Ask your instructor for the current code.' using errcode = 'invalid_parameter_value';
  end if;
  select * into s from public.track_sessions where id = c.session_id;
  select * into t from public.tracks where id = s.track_id;
  if s.status <> 'active' then
    raise exception 'This session is closed for check-in.' using errcode = 'check_violation';
  end if;
  if now() < s.starts_at - interval '1 hour' or now() > s.starts_at + interval '12 hours' then
    raise exception 'This session is not open for check-in.' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.track_enrollments te
                  where te.track_id = s.track_id and te.student_id = me and te.status in ('active', 'completed')) then
    raise exception 'You are not enrolled in this track.' using errcode = 'insufficient_privilege';
  end if;
  select * into existing from public.attendance_records a where a.session_id = s.id and a.student_id = me;
  if existing.id is not null then
    -- Already recorded, by this student earlier or by the staff by hand: keep that record untouched.
    return query select existing.status, s.id, s.title, s.session_number, s.starts_at, t.title, true;
    return;
  end if;
  st := case when now() <= s.starts_at + interval '15 minutes' then 'present'::public.attendance_status
             else 'late'::public.attendance_status end;
  select ti.instructor_id into resp from public.track_instructors ti
   where ti.track_id = s.track_id order by ti.created_at limit 1;
  insert into public.attendance_records (session_id, student_id, status, marked_by, track_id, instructor_id, checked_in_at, checkin_code_id)
  values (s.id, me, st, me, s.track_id, resp, now(), c.id)
  returning id into rid;
  perform public.sync_attendance_points(rid);
  return query select st, s.id, s.title, s.session_number, s.starts_at, t.title, false;
end;
$$;

-- =====================================================================================================
-- 3. The roster now says which marks came from a check-in
-- =====================================================================================================
drop function public.attendance_roster(uuid);
create function public.attendance_roster(_session uuid)
returns table (student_id uuid, full_name text, status public.attendance_status, note text,
               marked_at timestamptz, marked_by uuid, marked_by_name text, points integer, checked_in_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare tid uuid := public.track_of_session(_session);
begin
  if tid is null then raise exception 'session not found' using errcode = 'no_data_found'; end if;
  if not public.can_manage_track(tid) then raise exception 'not allowed to see attendance for this track' using errcode = 'insufficient_privilege'; end if;
  return query
    select p.id, coalesce(nullif(p.username, ''), p.full_name), a.status, a.note, a.marked_at, a.marked_by, coalesce(nullif(mb.username, ''), mb.full_name),
           (select coalesce(sum(pt.points), 0)::integer from public.point_transactions pt where pt.attendance_id = a.id),
           a.checked_in_at
    from public.track_enrollments te
    join public.profiles p on p.id = te.student_id
    left join public.attendance_records a on a.session_id = _session and a.student_id = te.student_id
    left join public.profiles mb on mb.id = a.marked_by
    where te.track_id = tid and te.status in ('active', 'completed')
    order by coalesce(nullif(p.username, ''), p.full_name);
end;
$$;

-- =====================================================================================================
-- 4. Grants
-- =====================================================================================================
revoke execute on function public.open_checkin_code(uuid, integer) from anon, public;
revoke execute on function public.close_checkin_code(uuid) from anon, public;
revoke execute on function public.current_checkin_code(uuid) from anon, public;
revoke execute on function public.checkin_with_code(text) from anon, public;
grant execute on function public.open_checkin_code(uuid, integer) to authenticated;
grant execute on function public.close_checkin_code(uuid) to authenticated;
grant execute on function public.current_checkin_code(uuid) to authenticated;
grant execute on function public.checkin_with_code(text) to authenticated;
grant execute on function public.attendance_roster(uuid) to authenticated;
