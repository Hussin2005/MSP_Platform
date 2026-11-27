-- Phase 7 tests: assignments, submissions, evaluation, grade history, exactly-once points, notifications, RLS and Storage policies.
-- Same conventions as phase6_tests.sql; everything is rolled back.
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
 ('c0000000-0000-0000-0000-000000000005','stu5@t.test','{"full_name":"Never enrolled"}'),
 ('c0000000-0000-0000-0000-000000000006','stu6@t.test','{"full_name":"Second Active X"}');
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
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000004','completed'),
 ('e0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000006','active');
insert into public.track_sessions(id,track_id,title,starts_at) values
 ('30000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','SX1',now()),
 ('30000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000002','SY1',now());
-- a file that "was uploaded" for the replacement test (storage rows are created as the owner, policies are tested separately)

-- ---------- assignment creation (instructor of track X) ----------
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor creates a full track-level assignment (no session)', $q$insert into public.assignments(id,track_id,title,description,instructions,starts_at,due_at,max_score,max_points,submission_types,allowed_extensions,status)
  values ('a1000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','Essay','About X','Write 500 words', now() - interval '1 day', now() + interval '3 days', 10, 20, array['file','text','link'], array['pdf','docx','zip'], 'draft')$q$);
select tests.works('assignment linked to a session of its own track', $q$insert into public.assignments(id,track_id,session_id,title,max_score,max_points,status) values ('a1000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','Session HW',10,0,'draft')$q$);
select tests.fails('assignment cannot point at a session of another track', $q$insert into public.assignments(track_id,session_id,title) values ('e0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','x')$q$);
select tests.fails('instructor cannot create an assignment in another track', $q$insert into public.assignments(track_id,title) values ('e0000000-0000-0000-0000-000000000002','x')$q$);
select tests.fails('start date must be before the deadline', $q$insert into public.assignments(track_id,title,starts_at,due_at) values ('e0000000-0000-0000-0000-000000000001','x', now() + interval '2 days', now() + interval '1 day')$q$);
select tests.fails('maximum grade must be positive', $q$insert into public.assignments(track_id,title,max_score) values ('e0000000-0000-0000-0000-000000000001','x',0)$q$);
select tests.fails('at least one submission format is required', $q$insert into public.assignments(track_id,title,submission_types) values ('e0000000-0000-0000-0000-000000000001','x','{}')$q$);
select tests.fails('unknown submission format rejected', $q$insert into public.assignments(track_id,title,submission_types) values ('e0000000-0000-0000-0000-000000000001','x',array['video'])$q$);
select tests.fails('executables are not an allowed extension', $q$insert into public.assignments(track_id,title,allowed_extensions) values ('e0000000-0000-0000-0000-000000000001','x',array['exe'])$q$);
select tests.fails('instructor cannot exceed the platform points ceiling', $q$insert into public.assignments(track_id,title,max_points) values ('e0000000-0000-0000-0000-000000000001','x',101)$q$);
select tests.ok('created_by is the signed-in instructor', (select created_by from public.assignments where id='a1000000-0000-0000-0000-000000000001') = 'b0000000-0000-0000-0000-000000000001');
select tests.fails('an assignment cannot be moved to another track', $q$update public.assignments set track_id='e0000000-0000-0000-0000-000000000002' where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor Y sees no assignment of track X', 'select 1 from public.assignments where track_id=''e0000000-0000-0000-0000-000000000001''', 0);
select tests.fails('instructor Y cannot publish an assignment of track X', $q$select 1 / (case when (with u as (update public.assignments set status='published' where id='a1000000-0000-0000-0000-000000000001' returning 1) select count(*) from u) = 0 then 0 else 1 end)$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('student sees no draft assignment', 'select 1 from public.assignments', 0);
select tests.fails('student cannot create an assignment', $q$insert into public.assignments(track_id,title) values ('e0000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_owner();
select tests.count_is('no notification before publishing', $q$select 1 from public.notifications where type='assignment'$q$, 0);

-- publish
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor publishes the assignment', $q$update public.assignments set status='published' where id in ('a1000000-0000-0000-0000-000000000001','a1000000-0000-0000-0000-000000000002')$q$);
select tests.as_owner();
select tests.ok('published_at is set and is_published follows status', (select published_at is not null and is_published from public.assignments where id='a1000000-0000-0000-0000-000000000001'));
select tests.count_is('active students of the track are notified (2 assignments x 2 students)', $q$select 1 from public.notifications where type='assignment'$q$, 4);
select tests.count_is('dropped, completed, other-track and never-enrolled students are not notified', $q$select 1 from public.notifications where type='assignment' and user_id in ('c0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000005')$q$, 0);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('re-saving a published assignment does not notify again', $q$update public.assignments set instructions='Write 600 words' where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.as_owner();
select tests.count_is('no duplicate publish notifications', $q$select 1 from public.notifications where type='assignment'$q$, 4);

-- instructor attachment rows
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('instructor attaches a file in the instructions folder', $q$insert into public.assignment_attachments(assignment_id,file_name,storage_path,mime_type,size_bytes) values ('a1000000-0000-0000-0000-000000000001','brief.pdf','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/instructions/brief.pdf','application/pdf',100)$q$);
select tests.fails('attachment path in another track folder rejected', $q$insert into public.assignment_attachments(assignment_id,file_name,storage_path) values ('a1000000-0000-0000-0000-000000000001','x.pdf','e0000000-0000-0000-0000-000000000002/a1000000-0000-0000-0000-000000000001/instructions/x.pdf')$q$);
select tests.fails('attachment cannot point into the submissions folder', $q$insert into public.assignment_attachments(assignment_id,file_name,storage_path) values ('a1000000-0000-0000-0000-000000000001','x.pdf','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/x.pdf')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('enrolled student sees the attachment of a published assignment', 'select 1 from public.assignment_attachments', 1);
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('dropped student sees no assignments', 'select 1 from public.assignments', 0);
select tests.count_is('dropped student sees no attachments', 'select 1 from public.assignment_attachments', 0);
select tests.as_user('c0000000-0000-0000-0000-000000000005');
select tests.count_is('never-enrolled student sees no assignments', 'select 1 from public.assignments', 0);
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.count_is('student of another track sees no assignment of X', 'select 1 from public.assignments', 0);
select tests.as_anon();
select tests.fails('anonymous cannot read assignments', 'select 1 from public.assignments');
select tests.fails('anonymous cannot submit', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_owner();

-- ---------- submissions ----------
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('active student sees both published assignments', 'select 1 from public.assignments', 2);
select tests.fails('empty submission rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', '  ', null, '[]')$q$);
select tests.fails('http link rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, 'http://example.org/x')$q$);
select tests.fails('javascript link rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, 'javascript:alert(1)')$q$);
select tests.fails('disallowed extension rejected (.exe)', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"a.exe","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/a.exe","size_bytes":10}]')$q$);
select tests.fails('extension not in this assignment list rejected (.png)', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"a.png","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/a.png","size_bytes":10}]')$q$);
select tests.fails('file over 25 MB rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"a.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/a.pdf","size_bytes":30000000}]')$q$);
select tests.fails('file in another student folder rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"a.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000006/a.pdf","size_bytes":10}]')$q$);
select tests.fails('file for another assignment rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"a.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000002/submissions/c0000000-0000-0000-0000-000000000001/a.pdf","size_bytes":10}]')$q$);
select tests.fails('file that was never uploaded rejected', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', null, null, '[{"file_name":"ghost.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/ghost.pdf","size_bytes":10}]')$q$);
select tests.fails('direct insert into submissions is not allowed', $q$insert into public.submissions(assignment_id,student_id,body) values ('a1000000-0000-0000-0000-000000000001', auth.uid(), 'x')$q$);
select tests.fails('direct insert into submission_files is not allowed', $q$insert into public.submission_files(submission_id,file_name,storage_path) values (gen_random_uuid(),'a','b')$q$);
select tests.as_owner();
insert into storage.objects(bucket_id, name) values
 ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/report.pdf'),
 ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/report2.pdf');
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.works('student submits text + link + uploaded PDF', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', 'My essay', 'https://example.org/repo', '[{"file_name":"report.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/report.pdf","mime_type":"application/pdf","size_bytes":1000}]')$q$);
select tests.count_is('student sees own submission only', 'select 1 from public.submissions', 1);
select tests.ok('submission is version 1, submitted, not late', (select version = 1 and evaluation_status = 'submitted' and not is_late and body = 'My essay' and link_url = 'https://example.org/repo' from public.submissions));
select tests.count_is('file recorded against version 1', 'select 1 from public.submission_files where version = 1', 1);
select tests.fails('the same stored file cannot be submitted twice', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', 'again', null, '[{"file_name":"report.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/report.pdf","size_bytes":1000}]')$q$);
select tests.works('student replaces the submission before the deadline (version 2)', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001', 'My better essay', null, '[{"file_name":"report2.pdf","storage_path":"e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/report2.pdf","size_bytes":2000}]')$q$);
select tests.ok('still one row, now version 2', (select count(*) = 1 and max(version) = 2 and max(body) = 'My better essay' from public.submissions));
select tests.count_is('both versions are kept in the history', 'select 1 from public.submission_versions', 2);
select tests.fails('student cannot edit the submission row directly', $q$update public.submissions set body = 'direct' where student_id = auth.uid()$q$);
select tests.fails('student cannot delete a submission', $q$delete from public.submissions where student_id = auth.uid()$q$);
select tests.fails('student cannot write a grade', $q$insert into public.grades(submission_id,score) select id, 10 from public.submissions$q$);
select tests.fails('student cannot write feedback', $q$insert into public.submission_feedback(submission_id,author_id,body) select id, auth.uid(), 'great' from public.submissions$q$);
select tests.fails('student cannot call evaluate_submission', format($q$select public.evaluate_submission(%L, 10, 'x')$q$, (select id from public.submissions)));
select tests.fails('student cannot award themselves assignment points', format($q$insert into public.point_transactions(student_id,points,source_type,source_id,submission_id) values (auth.uid(), 50, 'assignment', %L, %L)$q$, (select id from public.submissions), (select id from public.submissions)));
select tests.fails('student cannot read grade history', 'select 1 from public.grade_history limit 1 offset 0 for update');
select tests.as_user('c0000000-0000-0000-0000-000000000006');
select tests.count_is('another student cannot see this submission', 'select 1 from public.submissions', 0);
select tests.count_is('another student cannot see its versions or files', 'select 1 from public.submission_versions union all select 1 from public.submission_files', 0);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.count_is('instructor X sees the submission', 'select 1 from public.submissions', 1);
select tests.count_is('instructor X sees both versions', 'select 1 from public.submission_versions', 2);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor Y sees no submission of track X', 'select 1 from public.submissions', 0);
select tests.as_owner();
select tests.count_is('the instructor was notified once about the first submission', $q$select 1 from public.notifications where type='submission' and user_id='b0000000-0000-0000-0000-000000000001'$q$, 1);

-- state rules
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.fails('dropped student cannot submit', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000004');
select tests.fails('completed (not active) student cannot submit', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000005');
select tests.fails('never-enrolled student cannot submit', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.fails('student of another track cannot submit', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','x')$q$);
select tests.as_owner();
insert into public.assignments(id,track_id,title,max_score,status,due_at,allow_late,submission_types,allow_resubmission,starts_at) values
 ('a1000000-0000-0000-0000-000000000010','e0000000-0000-0000-0000-000000000001','Past strict',10,'published', now() - interval '1 hour', false, '{text}', true, null),
 ('a1000000-0000-0000-0000-000000000011','e0000000-0000-0000-0000-000000000001','Past late ok',10,'published', now() - interval '1 hour', true, '{text}', true, null),
 ('a1000000-0000-0000-0000-000000000012','e0000000-0000-0000-0000-000000000001','Closed',10,'closed', null, false, '{text}', true, null),
 ('a1000000-0000-0000-0000-000000000013','e0000000-0000-0000-0000-000000000001','Future start',10,'published', now() + interval '5 days', false, '{text}', true, now() + interval '1 day'),
 ('a1000000-0000-0000-0000-000000000014','e0000000-0000-0000-0000-000000000001','No resubmit',10,'published', now() + interval '5 days', false, '{text}', false, null),
 ('a1000000-0000-0000-0000-000000000015','e0000000-0000-0000-0000-000000000001','Text only',10,'published', null, false, '{text}', true, null),
 ('a1000000-0000-0000-0000-000000000016','e0000000-0000-0000-0000-000000000001','Draft HW',10,'draft', null, false, '{text}', true, null),
 ('a1000000-0000-0000-0000-000000000017','e0000000-0000-0000-0000-000000000001','Archived',10,'archived', null, false, '{text}', true, null);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('deadline passed and late not allowed', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000010','x')$q$);
select tests.works('late submission allowed when the assignment allows it', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000011','late work')$q$);
select tests.ok('late submission is flagged late', (select is_late from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000011'));
select tests.fails('closed assignment rejects submissions', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000012','x')$q$);
select tests.fails('assignment that has not started rejects submissions', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000013','x')$q$);
select tests.fails('draft assignment cannot be submitted to', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000016','x')$q$);
select tests.fails('archived assignment cannot be submitted to', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000017','x')$q$);
select tests.fails('text-only assignment rejects a link', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000015',null,'https://example.org')$q$);
select tests.fails('text-only assignment rejects files', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000015',null,null,'[{"file_name":"a.pdf","storage_path":"x","size_bytes":1}]')$q$);
select tests.works('first submission to a no-resubmit assignment', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000014','one chance')$q$);
select tests.fails('replacing is refused when the assignment does not allow it', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000014','second try')$q$);
select tests.count_is('student sees the closed assignment but not draft or archived', 'select 1 from public.assignments where id in (''a1000000-0000-0000-0000-000000000012'',''a1000000-0000-0000-0000-000000000016'',''a1000000-0000-0000-0000-000000000017'')', 1);
select tests.as_owner();

-- ---------- evaluation and points ----------
select tests.as_user('c0000000-0000-0000-0000-000000000006');
select tests.fails('student cannot evaluate', format($q$select public.evaluate_submission(%L, 5, null)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.fails('instructor of another track cannot evaluate', format($q$select public.evaluate_submission(%L, 5, null)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('grade above the maximum rejected', format($q$select public.evaluate_submission(%L, 10.5, 'x')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.fails('negative grade rejected', format($q$select public.evaluate_submission(%L, -1, 'x')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.fails('unknown submission rejected', $q$select public.evaluate_submission(gen_random_uuid(), 5, 'x')$q$);
select tests.fails('instructor cannot insert a grade directly', $q$insert into public.grades(submission_id,score) select id, 10 from public.submissions$q$);
select tests.fails('instructor cannot write point transactions directly', format($q$insert into public.point_transactions(student_id,points,source_type,source_id,submission_id) values ('c0000000-0000-0000-0000-000000000001', 5, 'assignment', %L, %L)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001'), (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.fails('manual award cannot use the reserved assignment source', format($q$select public.award_points('c0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001',null,5,'assignment',%L,'x')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.works('instructor evaluates: 8/10 with feedback', format($q$select public.evaluate_submission(%L, 8, 'Good structure')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
-- max_points 20, max_score 10, score 8 -> 16 points
select tests.ok('submission is marked evaluated', (select evaluation_status = 'evaluated' and evaluated_at is not null from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001'));
select tests.ok('grade stored separately from points', (select score = 8 from public.grades) and (select sum(points) = 16 from public.point_transactions where student_id='c0000000-0000-0000-0000-000000000001'));
select tests.count_is('exactly one point transaction after the first evaluation', 'select 1 from public.point_transactions where submission_id is not null', 1);
select tests.ok('point transaction records source and reason', (select source_type = 'assignment' and reason like 'Assignment "Essay"%' and awarded_by = 'b0000000-0000-0000-0000-000000000001' from public.point_transactions where submission_id is not null));
select tests.count_is('student notified of the evaluation and the points', $q$select 1 from public.notifications where user_id='c0000000-0000-0000-0000-000000000001' and type in ('grade','points')$q$, 2);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('repeating the same evaluation is harmless', format($q$select public.evaluate_submission(%L, 8, null)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.works('...even many times', format($q$select public.evaluate_submission(%L, 8, null) from generate_series(1,5)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.count_is('still exactly one point transaction', 'select 1 from public.point_transactions where submission_id is not null', 1);
select tests.count_is('no duplicate grade history', 'select 1 from public.grade_history', 1);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('grade raised to 10/10', format($q$select public.evaluate_submission(%L, 10, 'Excellent after review')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.ok('points follow the grade through one adjustment (+4, total 20)', (select sum(points) = 20 and count(*) = 2 from public.point_transactions where submission_id is not null));
select tests.ok('adjustment is its own ledger row', (select count(*) = 1 from public.point_transactions where source_type = 'assignment_adjustment' and points = 4));
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.works('grade lowered to 5/10', format($q$select public.evaluate_submission(%L, 5, null)$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.ok('lowering adds a compensating row (-10, total 10)', (select sum(points) = 10 and count(*) = 3 from public.point_transactions where submission_id is not null));
select tests.ok('grade history keeps every change with previous score and who graded', (select count(*) = 3 and min(revision) = 1 and max(revision) = 3 and bool_and(graded_by = 'b0000000-0000-0000-0000-000000000001') from public.grade_history));
select tests.ok('history rows record previous scores and point deltas', (select array_agg(previous_score order by revision) = array[null, 8, 10]::numeric[] and array_agg(points_delta order by revision) = array[16, 4, -10] from public.grade_history));
select tests.ok('leaderboard total equals the ledger', (select total_points from public.student_point_totals where student_id = 'c0000000-0000-0000-0000-000000000001') = 10);
select tests.fails('ledger rows cannot be edited', $q$update public.point_transactions set points = 999$q$);
select tests.fails('ledger rows cannot be deleted', $q$delete from public.point_transactions$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.ok('student sees own grade and feedback', (select score = 5 from public.grades) and (select count(*) = 2 from public.submission_feedback));
select tests.fails('student cannot change the grade', $q$update public.grades set score = 10$q$);
select tests.fails('student cannot change feedback', $q$update public.submission_feedback set body = 'edited'$q$);
select tests.fails('student cannot delete feedback', $q$delete from public.submission_feedback$q$);
select tests.fails('an evaluated submission is locked against replacement', $q$select public.submit_assignment('a1000000-0000-0000-0000-000000000001','late tweak')$q$);
select tests.count_is('student sees own point history for the assignment', 'select 1 from public.point_transactions', 3);
select tests.as_user('c0000000-0000-0000-0000-000000000006');
select tests.count_is('another student sees no grades and no feedback', 'select 1 from public.grades union all select 1 from public.submission_feedback', 0);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.ok('instructor sees the grade history', (select count(*) = 3 from public.grade_history));
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('other instructor sees no grades or history', 'select 1 from public.grades union all select 1 from public.grade_history', 0);
select tests.as_user('a0000000-0000-0000-0000-000000000001');
select tests.works('admin can evaluate (regrade 7/10)', format($q$select public.evaluate_submission(%L, 7, 'Admin review')$q$, (select id from public.submissions where assignment_id='a1000000-0000-0000-0000-000000000001')));
select tests.as_owner();
select tests.ok('admin regrade adjusts points once (14 total)', (select sum(points) = 14 from public.point_transactions where submission_id is not null));

-- integrity of a graded assignment
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.fails('maximum grade cannot change after grading', $q$update public.assignments set max_score = 20 where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.fails('maximum points cannot change after grading', $q$update public.assignments set max_points = 40 where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.fails('an assignment with submissions cannot go back to draft', $q$update public.assignments set status='draft' where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.fails('a published assignment cannot be deleted', $q$delete from public.assignments where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.works('instructor can delete a draft without submissions', $q$delete from public.assignments where id='a1000000-0000-0000-0000-000000000016'$q$);
select tests.works('instructor closes the assignment', $q$update public.assignments set status='closed' where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.works('instructor archives the assignment', $q$update public.assignments set status='archived' where id='a1000000-0000-0000-0000-000000000001'$q$);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('archived assignment is hidden from the student', 'select 1 from public.assignments where id=''a1000000-0000-0000-0000-000000000001''', 0);
select tests.count_is('...but the student still sees their own grade', 'select 1 from public.grades', 1);
select tests.as_owner();
-- a dropped student loses access to their own work
update public.track_enrollments set status = 'dropped' where student_id = 'c0000000-0000-0000-0000-000000000001';
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('dropped student sees no submissions', 'select 1 from public.submissions', 0);
select tests.count_is('dropped student sees no grades, feedback or files', 'select 1 from public.grades union all select 1 from public.submission_feedback union all select 1 from public.submission_files', 0);
select tests.as_owner();
update public.track_enrollments set status = 'active' where student_id = 'c0000000-0000-0000-0000-000000000001';

-- ---------- reminders ----------
insert into public.assignments(id,track_id,title,max_score,status,due_at) values
 ('a1000000-0000-0000-0000-000000000020','e0000000-0000-0000-0000-000000000001','Due tomorrow',10,'published', now() + interval '10 hours'),
 ('a1000000-0000-0000-0000-000000000021','e0000000-0000-0000-0000-000000000001','Due next week',10,'published', now() + interval '7 days');
delete from public.notifications where type = 'assignment';
select tests.ok('reminders go to active students who have not submitted (2 students)', public.send_assignment_reminders() = 2);
select tests.ok('running the reminder job again sends nothing new', public.send_assignment_reminders() = 0);
select tests.count_is('only the near deadline produced reminders', $q$select 1 from public.notifications where type='deadline' and title like '%Due tomorrow%'$q$, 2);
select tests.count_is('no reminder for the other-track, dropped or completed students', $q$select 1 from public.notifications where type='deadline' and user_id in ('c0000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000003','c0000000-0000-0000-0000-000000000004')$q$, 0);
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot run the reminder job', $q$select public.send_assignment_reminders()$q$);
select tests.as_owner();

-- ---------- Storage policies ----------
select tests.as_user('c0000000-0000-0000-0000-000000000006');
select tests.works('student uploads into own submission folder of an open assignment', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000020/submissions/c0000000-0000-0000-0000-000000000006/own.pdf')$q$);
select tests.fails('student cannot upload into another student folder', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000020/submissions/c0000000-0000-0000-0000-000000000001/x.pdf')$q$);
select tests.fails('student cannot upload into the instructions folder', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000020/instructions/x.pdf')$q$);
select tests.fails('student cannot upload to a closed assignment', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000012/submissions/c0000000-0000-0000-0000-000000000006/x.pdf')$q$);
select tests.fails('student cannot upload to a text-only assignment', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000015/submissions/c0000000-0000-0000-0000-000000000006/x.pdf')$q$);
select tests.fails('student cannot upload after the deadline', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000010/submissions/c0000000-0000-0000-0000-000000000006/x.pdf')$q$);
select tests.fails('student cannot upload with a path that points at another track', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000002/a1000000-0000-0000-0000-000000000020/submissions/c0000000-0000-0000-0000-000000000006/x.pdf')$q$);
select tests.count_is('student sees own uploaded file', $q$select 1 from storage.objects where name like '%/c0000000-0000-0000-0000-000000000006/%'$q$, 1);
select tests.count_is('student cannot see another student file', $q$select 1 from storage.objects where name like '%/c0000000-0000-0000-0000-000000000001/%'$q$, 0);
select tests.works('student can remove their own orphan upload', $q$delete from storage.objects where name like '%/c0000000-0000-0000-0000-000000000006/own.pdf'$q$);
select tests.count_is('...and it is gone', $q$select 1 from storage.objects where name like '%/c0000000-0000-0000-0000-000000000006/%'$q$, 0);
select tests.as_owner();
insert into storage.objects(bucket_id, name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/instructions/brief.pdf');
select tests.as_user('c0000000-0000-0000-0000-000000000001');
delete from storage.objects where name like '%/report.pdf';
select tests.count_is('student cannot delete a file that belongs to a submission (row stays)', $q$select 1 from storage.objects where name like '%/report.pdf'$q$, 1);
select tests.as_owner();
update public.assignments set status = 'published' where id = 'a1000000-0000-0000-0000-000000000001';
select tests.as_user('c0000000-0000-0000-0000-000000000001');
select tests.count_is('enrolled student reads own submission files and the published instructions file', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 3);
delete from storage.objects where name like '%/brief.pdf';
select tests.count_is('student cannot delete an instructions file (row stays)', $q$select 1 from storage.objects where name like '%/brief.pdf'$q$, 1);
select tests.as_user('c0000000-0000-0000-0000-000000000002');
select tests.count_is('student of another track reads nothing', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 0);
select tests.as_user('c0000000-0000-0000-0000-000000000005');
select tests.count_is('never-enrolled student reads nothing', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 0);
select tests.as_user('c0000000-0000-0000-0000-000000000003');
select tests.count_is('dropped student reads nothing', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 0);
select tests.as_anon();
select tests.fails('anonymous cannot read private files', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000001');
select tests.count_is('instructor X reads every file of the track', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 3);
select tests.works('instructor X uploads an instruction attachment', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000002/instructions/rubric.pdf')$q$);
select tests.fails('instructor X cannot upload into another track folder', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000002/a1000000-0000-0000-0000-000000000002/instructions/x.pdf')$q$);
select tests.fails('instructor cannot plant files in a student folder', $q$insert into storage.objects(bucket_id,name) values ('assignment-files','e0000000-0000-0000-0000-000000000001/a1000000-0000-0000-0000-000000000001/submissions/c0000000-0000-0000-0000-000000000001/planted.pdf')$q$);
select tests.as_user('b0000000-0000-0000-0000-000000000002');
select tests.count_is('instructor Y reads no files of track X', $q$select 1 from storage.objects where bucket_id='assignment-files'$q$, 0);
select tests.as_owner();
select tests.ok('the bucket is private with a 25 MB limit and an allow-list', (select not public and file_size_limit = 26214400 and 'text/html' <> all (allowed_mime_types) and 'application/pdf' = any (allowed_mime_types) from storage.buckets where id = 'assignment-files'));

-- ---------- cascade deletes ----------
select tests.as_owner();
do $$ declare a record; sid uuid; begin
  select x.id as aid, x.track_id, e.student_id into a from public.assignments x join public.track_enrollments e on e.track_id = x.track_id
   where e.status = 'active' and x.status = 'published' and (x.starts_at is null or x.starts_at <= now()) and (x.due_at is null or x.due_at > now() or x.allow_late) and not exists (select 1 from public.submissions s where s.assignment_id = x.id and s.student_id = e.student_id) limit 1;
  insert into public.submissions (assignment_id, student_id, body) values (a.aid, a.student_id, 'cascade fixture') returning id into sid;
  insert into public.submission_files (submission_id, file_name, storage_path, version) values (sid, 'c.pdf', a.track_id || '/' || a.aid || '/submissions/' || a.student_id || '/c.pdf', 1);
  insert into public.grades (submission_id, score) values (sid, 1);
  create temp table cascade_fixture as select sid;
end $$;
select tests.works('a graded submission (with files and grade, no points) can be deleted by cascade', $q$delete from public.submissions where id = (select sid from cascade_fixture)$q$);
select tests.ok('its files were removed with it', not exists (select 1 from public.submission_files f where f.submission_id = (select sid from cascade_fixture)));
select tests.fails('a submission that earned points cannot be deleted (ledger is append-only)', $q$delete from public.submissions where id in (select submission_id from public.point_transactions where submission_id is not null limit 1)$q$);

-- ---------- schema-level ----------
select tests.ok('RLS enabled on every public table', (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) = 0);
select tests.ok('anon has no table privileges on the new tables', not exists (select 1 from information_schema.role_table_grants where grantee='anon' and table_schema='public' and table_name in ('submission_versions','grade_history','assignment_reminders')));

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed: %', f, (select string_agg(name || ' [' || coalesce(detail,'') || ']', E'\n') from tests.results where not ok); end if;
end $$;
rollback;
