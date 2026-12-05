-- Phase 6 tests: dynamic sessions, optional-session materials, active-enrollment access, guarded deletion, summary.
-- Same conventions as phase5_tests.sql; everything is rolled back.
begin;
create schema tests;
grant usage on schema tests to public;
create table tests.results (n serial, name text, ok boolean, detail text);
grant all on tests.results to public;
grant usage on sequence tests.results_n_seq to public;

create function tests.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u::text, true); execute 'set local role authenticated'; end $$;
create function tests.as_anon() returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', '', true); execute 'set local role anon'; end $$;
create function tests.as_owner() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true); end $$;
create function tests.ok(_name text, _cond boolean) returns void language plpgsql as $$
begin insert into tests.results(name, ok) values (_name, coalesce(_cond, false)); end $$;
create function tests.fails(_name text, _sql text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
    insert into tests.results(name, ok, detail) values (_name, false, 'statement succeeded but should have failed');
  exception when others then
    insert into tests.results(name, ok, detail) values (_name, true, sqlstate);
  end;
end $$;
create function tests.works(_name text, _sql text) returns void language plpgsql as $$
begin
  begin
    execute _sql;
    insert into tests.results(name, ok) values (_name, true);
  exception when others then
    insert into tests.results(name, ok, detail) values (_name, false, sqlstate || ' ' || sqlerrm);
  end;
end $$;
create function tests.count_is(_name text, _sql text, _expected bigint) returns void language plpgsql as $$
declare c bigint;
begin
  execute 'select count(*) from (' || _sql || ') q' into c;
  insert into tests.results(name, ok, detail) values (_name, c = _expected, 'got ' || c || ', expected ' || _expected);
end $$;

create table tests.kv (k text primary key, v text);
grant all on tests.kv to public;
create function tests.app(_k text) returns uuid language sql stable as $$ select v::uuid from tests.kv where k = _k $$;

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','admin@t.test','{}'),
 ('b0000000-0000-0000-0000-000000000001','inst1@t.test','{"full_name":"Inst X"}'),
 ('b0000000-0000-0000-0000-000000000002','inst2@t.test','{"full_name":"Inst Y"}'),
 ('c0000000-0000-0000-0000-000000000001','stu1@t.test','{"full_name":"Active X"}'),
 ('c0000000-0000-0000-0000-000000000002','stu2@t.test','{"full_name":"Active Y"}'),
 ('c0000000-0000-0000-0000-000000000003','stu3@t.test','{"full_name":"Dropped X"}'),
 ('c0000000-0000-0000-0000-000000000004','stu4@t.test','{"full_name":"Completed X"}'),
 ('c0000000-0000-0000-0000-000000000005','stu5@t.test','{"full_name":"Never enrolled"}');
select public.bootstrap_first_admin('admin@t.test');
insert into public.user_roles(user_id, role) values
 ('b0000000-0000-0000-0000-000000000001','instructor'),('b0000000-0000-0000-0000-000000000002','instructor');
delete from public.user_roles where user_id::text like 'b0000000-%' and role = 'student';
insert into public.tracks(id,title,status) values
 ('e0000000-0000-0000-0000-000000000001','Track X','published'),
 ('e0000000-0000-0000-0000-000000000002','Track Y','published');
insert into public.track_instructors(track_id,instructor_id) values
 ('e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),
 ('e0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000002');
insert into public.track_enrollments(track_id,student_id,status) values
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','active'),
 ('e0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000002','active'),
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003','dropped'),
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000004','completed');
insert into public.assignments(id,track_id,title,is_published) values
 ('f0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','HW 1',true);
insert into public.announcements(id,track_id,author_id,title,body,is_published,published_at) values
 ('f1000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','Welcome X','hello',true,now() - interval '1 hour');

-- ---------- dynamic sessions ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor creates 30 sessions without any limit or number', $q$insert into public.track_sessions(track_id,title,description,starts_at,ends_at)
  select 'e0000000-0000-0000-0000-000000000001','S'||g,'d'||g, now() + (g - 3) * interval '1 day', now() + (g - 3) * interval '1 day' + interval '2 hours' from generate_series(1,30) g$q$);
select tests.count_is('track X has 30 sessions', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 30);
select tests.fails('instructor cannot create a session in the other track', $q$insert into public.track_sessions(track_id,title,starts_at) values ('e0000000-0000-0000-0000-000000000002','x',now())$q$);
select tests.fails('a session needs a track', $q$insert into public.track_sessions(title,starts_at) values ('x',now())$q$);
select tests.fails('end must be after start', $q$insert into public.track_sessions(track_id,title,starts_at,ends_at) values ('e0000000-0000-0000-0000-000000000001','x',now(), now() - interval '1 hour')$q$);
select tests.count_is('instructor X sees nothing of track Y', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.works('instructor Y creates a session in Y (numbering is per track)', $q$insert into public.track_sessions(id,track_id,title,starts_at) values ('30000000-0000-0000-0000-000000000099','e0000000-0000-0000-0000-000000000002','Y1',now())$q$);
select tests.count_is('instructor Y sees none of track X sessions', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.as_owner();
select tests.ok('Y numbering starts at 1', (select session_number from public.track_sessions where title='Y1') = 1);

-- ---------- materials: track-level and session-level ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('track-level link material (no session)', $q$insert into public.learning_materials(id,track_id,title,material_type,url,is_published) values ('10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','Syllabus link','external_link','https://example.org/syllabus',true)$q$);
select tests.works('session-level stored PDF', $q$insert into public.learning_materials(id,track_id,session_id,title,material_type,storage_path,file_name,mime_type,size_bytes,is_published)
  select '10000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001',id,'Slides','pdf','e0000000-0000-0000-0000-000000000001/'||id||'/slides.pdf','slides.pdf','application/pdf',1000,true from public.track_sessions where title='S1'$q$);
select tests.works('track-level stored file under general/', $q$insert into public.learning_materials(id,track_id,title,material_type,storage_path,is_published) values ('10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000001','Handbook','word','e0000000-0000-0000-0000-000000000001/general/handbook.docx',true)$q$);
select tests.works('unpublished draft material', $q$insert into public.learning_materials(id,track_id,title,material_type,url,is_published) values ('10000000-0000-0000-0000-000000000004','e0000000-0000-0000-0000-000000000001','Draft','external_link','https://example.org/draft',false)$q$);
select tests.works('YouTube recorded video', $q$insert into public.learning_materials(id,track_id,session_id,title,material_type,url,is_published)
  select '10000000-0000-0000-0000-000000000005','e0000000-0000-0000-0000-000000000001',id,'Recording','youtube','https://youtu.be/abc',true from public.track_sessions where title='S2'$q$);
select tests.works('OneDrive link', $q$insert into public.learning_materials(track_id,title,material_type,url,is_published) values ('e0000000-0000-0000-0000-000000000001','OD','onedrive','https://contoso-my.sharepoint.com/x',true)$q$);
select tests.fails('non-YouTube host rejected for a YouTube material', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','youtube','https://evil.example/watch')$q$);
select tests.fails('look-alike YouTube host rejected', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','youtube','https://youtube.com.evil.example/watch')$q$);
select tests.fails('non-OneDrive host rejected for a OneDrive material', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','onedrive','https://example.org/x')$q$);
select tests.fails('http links rejected', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','external_link','http://example.org')$q$);
select tests.fails('javascript: links rejected', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','external_link','javascript:alert(1)')$q$);
select tests.fails('url and file together rejected', $q$insert into public.learning_materials(track_id,title,material_type,url,storage_path) values ('e0000000-0000-0000-0000-000000000001','x','pdf','https://example.org','e0000000-0000-0000-0000-000000000001/general/a.pdf')$q$);
select tests.fails('neither url nor file rejected', $q$insert into public.learning_materials(track_id,title,material_type) values ('e0000000-0000-0000-0000-000000000001','x','pdf')$q$);
select tests.fails('a link type cannot carry a stored file', $q$insert into public.learning_materials(track_id,title,material_type,storage_path) values ('e0000000-0000-0000-0000-000000000001','x','youtube','e0000000-0000-0000-0000-000000000001/general/a.pdf')$q$);
select tests.fails('file path outside the own track folder rejected', $q$insert into public.learning_materials(track_id,title,material_type,storage_path) values ('e0000000-0000-0000-0000-000000000001','x','pdf','e0000000-0000-0000-0000-000000000002/general/a.pdf')$q$);
select tests.fails('file path with .. rejected', $q$insert into public.learning_materials(track_id,title,material_type,storage_path) values ('e0000000-0000-0000-0000-000000000001','x','pdf','e0000000-0000-0000-0000-000000000001/../a.pdf')$q$);
select tests.fails('file path with wrong depth rejected', $q$insert into public.learning_materials(track_id,title,material_type,storage_path) values ('e0000000-0000-0000-0000-000000000001','x','pdf','e0000000-0000-0000-0000-000000000001/a.pdf')$q$);
select tests.fails('file size over 50 MB rejected', $q$insert into public.learning_materials(track_id,title,material_type,storage_path,size_bytes) values ('e0000000-0000-0000-0000-000000000001','x','pdf','e0000000-0000-0000-0000-000000000001/general/a.pdf',52428801)$q$);
select tests.fails('session of another track rejected', $q$insert into public.learning_materials(track_id,session_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000099','x','external_link','https://example.org')$q$);
select tests.fails('a material cannot be moved to another track', $q$update public.learning_materials set track_id='e0000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001'$q$);
select tests.works('a material can move between session and track level', $q$update public.learning_materials set session_id = null where id='10000000-0000-0000-0000-000000000005'$q$);
select tests.works('...and back into a session', $q$update public.learning_materials set session_id = (select id from public.track_sessions where title='S2') where id='10000000-0000-0000-0000-000000000005'$q$);
select tests.as_owner();
select tests.ok('uploader is recorded from the signed-in user', (select created_by = 'b0000000-0000-0000-0000-000000000001' from public.learning_materials where id='10000000-0000-0000-0000-000000000001'));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('uploader cannot be spoofed (insert is overwritten, not trusted)', $q$select 1/ (case when (select created_by from (insert into public.learning_materials(track_id,title,material_type,url,created_by) values ('e0000000-0000-0000-0000-000000000001','spoof','external_link','https://example.org/s','a0000000-0000-0000-0000-000000000001') returning created_by) i) = 'a0000000-0000-0000-0000-000000000001' then 0 else 1 end)$q$);

-- ---------- access: other instructor, students ----------
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor Y sees no material of X', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.fails('instructor Y cannot add a material to X', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','external_link','https://example.org')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('active student sees 30 sessions of own track', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 30);
select tests.ok('active student sees sessions in number order', (select array_agg(session_number order by session_number) = (select array_agg(g) from generate_series(1,30) g) from public.track_sessions));
select tests.count_is('active student sees published materials only (track-level + session-level)', 'select 1 from public.learning_materials', 5);
select tests.count_is('draft material hidden from the student', $q$select 1 from public.learning_materials where title='Draft'$q$, 0);
select tests.count_is('student sees no session of track Y', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000002'$q$, 0);
select tests.fails('student cannot create a session', $q$insert into public.track_sessions(track_id,title,starts_at) values ('e0000000-0000-0000-0000-000000000001','x',now())$q$);
select tests.fails('student cannot create a material', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000001','x','external_link','https://example.org')$q$);
select tests.fails('student cannot delete a session', $q$select public.delete_session((select id from public.track_sessions where title='S30'))$q$);
select tests.fails('student cannot reorder', $q$select public.reorder_sessions('e0000000-0000-0000-0000-000000000001','{}'::uuid[])$q$);
select tests.count_is('active student sees the track announcement', 'select 1 from public.announcements', 1);
select tests.count_is('active student sees the track assignment', 'select 1 from public.assignments', 1);
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.count_is('student of Y sees nothing of X (sessions)', $q$select 1 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('student of Y sees nothing of X (materials)', $q$select 1 from public.learning_materials where track_id='e0000000-0000-0000-0000-000000000001'$q$, 0);
select tests.count_is('student of Y sees nothing of X (announcements)', 'select 1 from public.announcements', 0);
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('dropped student sees no sessions', 'select 1 from public.track_sessions', 0);
select tests.count_is('dropped student sees no materials', 'select 1 from public.learning_materials', 0);
select tests.count_is('dropped student sees no assignments', 'select 1 from public.assignments', 0);
select tests.count_is('dropped student sees no announcements', 'select 1 from public.announcements', 0);
select tests.fails('dropped student cannot get the summary', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000001')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000004');
select tests.count_is('completed (not active) student sees no private sessions', 'select 1 from public.track_sessions', 0);
select tests.count_is('completed (not active) student sees no materials', 'select 1 from public.learning_materials', 0);
select tests.as_user('c0000000-0000-0000-0000-000000000005');
select tests.count_is('never-enrolled student sees no sessions', 'select 1 from public.track_sessions', 0);
select tests.count_is('never-enrolled student sees no materials', 'select 1 from public.learning_materials', 0);
select tests.fails('never-enrolled student cannot get the summary', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000001')$q$);
select tests.as_anon();
select tests.fails('anon cannot read sessions', 'select * from public.track_sessions');
select tests.fails('anon cannot read materials', 'select * from public.learning_materials');
select tests.fails('anon cannot call the summary', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('anon cannot call delete_session', $q$select public.delete_session('e0000000-0000-0000-0000-000000000001')$q$);

-- ---------- archived session hides its materials from students ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor archives session S2', $q$update public.track_sessions set status='archived' where title='S2'$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student no longer sees the archived session', $q$select 1 from public.track_sessions where title='S2'$q$, 0);
select tests.count_is('student no longer sees materials of the archived session', $q$select 1 from public.learning_materials where title='Recording'$q$, 0);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor unarchives S2', $q$update public.track_sessions set status='active' where title='S2'$q$);

-- ---------- reorder ----------
select tests.works('instructor moves the last session to the front', format($q$select public.reorder_sessions('e0000000-0000-0000-0000-000000000001', %L::uuid[])$q$,
  (select array_agg(id order by (title = 'S30') desc, session_number)::text from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.ok('S30 is now session 1 and numbers stay 1..30', (select session_number from public.track_sessions where title='S30') = 1
  and (select count(distinct session_number) from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001') = 30);

-- ---------- guarded deletion ----------
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.fails('another track instructor cannot delete the session', $q$select public.delete_session((select id from public.track_sessions where title='S1'))$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('a session with materials is refused by default', $q$select public.delete_session((select id from public.track_sessions where title='S1'))$q$);
select tests.fails('invalid option rejected', $q$select public.delete_session((select id from public.track_sessions where title='S1'), 'nuke')$q$);
select tests.works('empty session deletes', $q$select public.delete_session((select id from public.track_sessions where title='S29'))$q$);
select tests.as_owner();
select tests.ok('numbers are consecutive again after the delete (1..29)', (select min(session_number)=1 and max(session_number)=29 and count(*)=29 from public.track_sessions where track_id='e0000000-0000-0000-0000-000000000001'));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('keep: materials move to the track when the session is deleted', $q$select public.delete_session((select id from public.track_sessions where title='S2'), 'keep')$q$);
select tests.as_owner();
select tests.ok('the recording survived at track level', (select session_id is null and track_id='e0000000-0000-0000-0000-000000000001' from public.learning_materials where id='10000000-0000-0000-0000-000000000005'));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.ok('delete: returns the stored file paths to remove', (select count(*) = 1 and bool_and(p like '%/slides.pdf') from unnest(public.delete_session((select id from public.track_sessions where title='S1'), 'delete')) p));
select tests.as_owner();
select tests.count_is('the deleted session materials are gone', $q$select 1 from public.learning_materials where id='10000000-0000-0000-0000-000000000002'$q$, 0);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
-- Phase 8: points are awarded by the attendance rules; this check covers recording only.
select tests.works('instructor records attendance', $q$select public.record_attendance((select id from public.track_sessions where title='S3'), '[{"student_id":"c0000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb, false)$q$);
select tests.fails('a session with attendance cannot be deleted', $q$select public.delete_session((select id from public.track_sessions where title='S3'), 'delete')$q$);
select tests.works('...but can be archived', $q$update public.track_sessions set status='archived' where title='S3'$q$);

-- ---------- learning summary ----------
select tests.works('instructor adds a past session', $q$insert into public.track_sessions(track_id,title,starts_at,ends_at) values ('e0000000-0000-0000-0000-000000000001','Past1', now() - interval '2 days', now() - interval '2 days' + interval '2 hours')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('summary: total counts active sessions only', (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->>'sessions_total')::int = 27);
select tests.ok('summary: student progress counts only attended active sessions (attendance was on archived S3, so 0)', (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->>'sessions_completed')::int = 0);
select tests.ok('summary: student progress percentage follows attendance', (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->>'progress_pct')::int = 0);
select tests.ok('summary: own attendance and assignments', (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->'attendance'->>'present')::int = 1
  and (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->'assignments'->>'total')::int = 1);
select tests.ok('summary lists the instructor', (public.track_learning_summary('e0000000-0000-0000-0000-000000000001')->'instructors'->0->>'name') = 'Inst X');
select tests.fails('active student cannot get the summary of another track', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor can get the summary of own track', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000001')$q$);
select tests.fails('instructor cannot get the summary of another track', $q$select public.track_learning_summary('e0000000-0000-0000-0000-000000000002')$q$);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin manages any track content', $q$insert into public.track_sessions(track_id,title,starts_at) values ('e0000000-0000-0000-0000-000000000002','Admin session', now())$q$);
select tests.works('admin adds a material to any track', $q$insert into public.learning_materials(track_id,title,material_type,url) values ('e0000000-0000-0000-0000-000000000002','AM','external_link','https://example.org/a')$q$);
select tests.as_owner();

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed', f; end if;
end $$;
rollback;
