-- Phase 8 tests: attendance, attendance points, points rules and reversals, global and track leaderboards,
-- badges and the student gamification dashboard. Same conventions as phase7_tests.sql; everything is rolled back.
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

-- ---------- fixtures ----------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a8000000-0000-0000-0000-000000000001','admin8@t.test','{"full_name":"Admin Eight"}'),
 ('b8000000-0000-0000-0000-000000000001','inst8a@t.test','{"full_name":"Inst Eight A"}'),
 ('b8000000-0000-0000-0000-000000000002','inst8b@t.test','{"full_name":"Inst Eight B"}'),
 ('c8000000-0000-0000-0000-000000000001','stu8a@t.test','{"full_name":"Amina Student"}'),
 ('c8000000-0000-0000-0000-000000000002','stu8b@t.test','{"full_name":"Bassem Student"}'),
 ('c8000000-0000-0000-0000-000000000003','stu8c@t.test','{"full_name":"Camil Student"}'),
 ('c8000000-0000-0000-0000-000000000004','stu8d@t.test','{"full_name":"Dalia Dropped"}'),
 ('c8000000-0000-0000-0000-000000000005','stu8e@t.test','{"full_name":"Emad Never"}'),
 ('c8000000-0000-0000-0000-000000000006','stu8f@t.test','{"full_name":"Fady Completed"}');
select public.bootstrap_first_admin('admin8@t.test');
delete from public.user_roles where user_id = 'a8000000-0000-0000-0000-000000000001' and role = 'student';
insert into public.user_roles(user_id, role) values
 ('b8000000-0000-0000-0000-000000000001','instructor'),('b8000000-0000-0000-0000-000000000002','instructor');
delete from public.user_roles where user_id::text like 'b8000000-%' and role = 'student';
insert into public.tracks(id,title,status) values
 ('e8000000-0000-0000-0000-000000000001','Track Eight X','published'),
 ('e8000000-0000-0000-0000-000000000002','Track Eight Y','published');
insert into public.track_instructors(track_id,instructor_id) values
 ('e8000000-0000-0000-0000-000000000001','b8000000-0000-0000-0000-000000000001'),
 ('e8000000-0000-0000-0000-000000000002','b8000000-0000-0000-0000-000000000002');
insert into public.track_enrollments(track_id,student_id,status) values
 ('e8000000-0000-0000-0000-000000000001','c8000000-0000-0000-0000-000000000001','active'),
 ('e8000000-0000-0000-0000-000000000002','c8000000-0000-0000-0000-000000000002','active'),
 ('e8000000-0000-0000-0000-000000000001','c8000000-0000-0000-0000-000000000003','active'),
 ('e8000000-0000-0000-0000-000000000002','c8000000-0000-0000-0000-000000000003','active'),
 ('e8000000-0000-0000-0000-000000000001','c8000000-0000-0000-0000-000000000004','dropped'),
 ('e8000000-0000-0000-0000-000000000001','c8000000-0000-0000-0000-000000000006','completed');
insert into public.track_sessions(id,track_id,title,session_number,starts_at) values
 ('38000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001','SX1',1,now() - interval '10 days'),
 ('38000000-0000-0000-0000-000000000002','e8000000-0000-0000-0000-000000000001','SX2',2,now() - interval '8 days'),
 ('38000000-0000-0000-0000-000000000003','e8000000-0000-0000-0000-000000000002','SY1',1,now() - interval '9 days'),
 ('38000000-0000-0000-0000-000000000004','e8000000-0000-0000-0000-000000000001','SX4',3,now() - interval '6 days'),
 ('38000000-0000-0000-0000-000000000005','e8000000-0000-0000-0000-000000000001','SX5',4,now() - interval '4 days'),
 ('38000000-0000-0000-0000-000000000006','e8000000-0000-0000-0000-000000000001','SX6',5,now() - interval '2 days'),
 ('38000000-0000-0000-0000-000000000007','e8000000-0000-0000-0000-000000000001','SX7 archived',6,now() - interval '1 day');
update public.track_sessions set status = 'archived' where id = '38000000-0000-0000-0000-000000000007';

-- ---------- attendance recording ----------
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('instructor records attendance for the session',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"},{"student_id":"c8000000-0000-0000-0000-000000000003","status":"late","note":"joined 10 minutes late"}]'::jsonb)$q$);
select tests.as_owner();
select tests.count_is('one record per student and session', 'select 1 from public.attendance_records', 2);
select tests.ok('the record carries the track and the responsible instructor',
  (select bool_and(track_id = 'e8000000-0000-0000-0000-000000000001' and instructor_id = 'b8000000-0000-0000-0000-000000000001' and marked_by = 'b8000000-0000-0000-0000-000000000001') from public.attendance_records));
select tests.ok('the note is stored', (select note from public.attendance_records where student_id = 'c8000000-0000-0000-0000-000000000003') = 'joined 10 minutes late');
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.ok('a completed student is still on the roster', exists (select 1 from public.attendance_roster('38000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000006'));
select tests.fails('a student of another track cannot be marked',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000002","status":"present"}]'::jsonb)$q$);
select tests.fails('a dropped student cannot be marked',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000004","status":"present"}]'::jsonb)$q$);
select tests.fails('an unknown status is rejected',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"sleeping"}]'::jsonb)$q$);
select tests.fails('a note longer than 500 characters is rejected',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', jsonb_build_array(jsonb_build_object('student_id','c8000000-0000-0000-0000-000000000001','status','present','note', repeat('x', 501))))$q$);
select tests.fails('attendance cannot be recorded on an archived session',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000007', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.fails('a bad row rolls back the whole call',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000002', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"},{"student_id":"c8000000-0000-0000-0000-000000000002","status":"present"}]'::jsonb)$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000002');
select tests.fails('another track instructor cannot record attendance',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot record attendance',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.fails('a student cannot insert an attendance row directly',
  $q$insert into public.attendance_records(session_id, student_id, status) values ('38000000-0000-0000-0000-000000000002','c8000000-0000-0000-0000-000000000001','present')$q$);
select tests.fails('a student cannot change their own status',
  $q$update public.attendance_records set status = 'present' where student_id = 'c8000000-0000-0000-0000-000000000001'$q$);
select tests.as_owner();
select tests.count_is('the failed calls left no extra record', 'select 1 from public.attendance_records', 2);

-- ---------- attendance points ----------
select tests.ok('present awards the platform rule (5)',
  (select coalesce(sum(points), 0) = 5 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.ok('late awards the late rule (2)',
  (select coalesce(sum(points), 0) = 2 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000003'));
select tests.ok('the ledger row points at the attendance record',
  (select bool_and(attendance_id is not null and source_id = attendance_id) from public.point_transactions where source_type = 'attendance_record'));
select tests.ok('the reason names the status',
  (select bool_and(reason like 'Attendance:%') from public.point_transactions where source_type = 'attendance_record'));

select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('re-recording the same status is allowed',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_owner();
select tests.count_is('re-recording awards nothing new', $q$select 1 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'$q$, 1);
select tests.count_is('re-recording does not duplicate the attendance row', $q$select 1 from public.attendance_records where student_id = 'c8000000-0000-0000-0000-000000000001' and session_id = '38000000-0000-0000-0000-000000000001'$q$, 1);

select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('changing present to absent is allowed',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"absent"}]'::jsonb)$q$);
select tests.as_owner();
select tests.ok('the correction brings the attendance total to zero',
  (select coalesce(sum(points), 0) = 0 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.ok('the correction is a separate adjustment row',
  (select count(*) = 2 and count(*) filter (where source_type = 'attendance_adjustment') = 1
   from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('changing back to present is allowed',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000001', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_owner();
select tests.ok('the total is back to the rule value',
  (select coalesce(sum(points), 0) = 5 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.count_is('there is still only one first award for that record', $q$select 1 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001' and source_type = 'attendance_record'$q$, 1);
select tests.fails('a second first award for the same record is rejected by the index',
  $q$insert into public.point_transactions(student_id, track_id, points, source_type, source_id, attendance_id)
     select student_id, track_id, 5, 'attendance_record', id, id from public.attendance_records where student_id = 'c8000000-0000-0000-0000-000000000001'$q$);
select tests.fails('an attendance row that earned points cannot be deleted',
  $q$delete from public.attendance_records where student_id = 'c8000000-0000-0000-0000-000000000001'$q$);

select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('a record can be taken without awarding points',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000002', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb, false)$q$);
select tests.as_owner();
select tests.ok('no points were awarded for it',
  (select coalesce(sum(points), 0) = 5 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));

-- a track rule wins over the platform rule with the same code
select tests.as_owner();
insert into public.point_rules(code,name,points,track_id,is_active) values ('attendance_present','Track X present',9,'e8000000-0000-0000-0000-000000000001',true);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('attendance recorded with the track rule in place',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000004', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_owner();
select tests.ok('the track rule (9) is used, not the platform rule (5)',
  (select points = 9 from public.point_transactions where source_type = 'attendance_record' and source_id = (select id from public.attendance_records where session_id = '38000000-0000-0000-0000-000000000004')));
select tests.ok('the attendance total is now 14',
  (select coalesce(sum(points), 0) = 14 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));

select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin switches the track rule off',
  $q$select public.set_point_rule_active((select id from public.point_rules where code = 'attendance_present' and track_id = 'e8000000-0000-0000-0000-000000000001'), false)$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('attendance after the track rule is off',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000005', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_owner();
select tests.ok('the platform rule (5) applies again',
  (select points = 5 from public.point_transactions where source_type = 'attendance_record' and source_id = (select id from public.attendance_records where session_id = '38000000-0000-0000-0000-000000000005')));
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin switches the platform rule off',
  $q$select public.set_point_rule_active((select id from public.point_rules where code = 'attendance_present' and track_id is null), false)$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('attendance with no active rule',
  $q$select public.record_attendance('38000000-0000-0000-0000-000000000006', '[{"student_id":"c8000000-0000-0000-0000-000000000001","status":"present"}]'::jsonb)$q$);
select tests.as_owner();
select tests.ok('no rule means no points', (select coalesce(sum(points), 0) = 19 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin switches the platform rule back on',
  $q$select public.set_point_rule_active((select id from public.point_rules where code = 'attendance_present' and track_id is null), true)$q$);

-- ---------- attendance views ----------
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.count_is('the roster lists every enrolled student', $q$select 1 from public.attendance_roster('38000000-0000-0000-0000-000000000001')$q$, 3);
select tests.ok('the roster shows the mark already recorded',
  (select status = 'present' from public.attendance_roster('38000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.ok('the roster shows the points the record earned',
  (select points = 5 from public.attendance_roster('38000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.count_is('the track overview counts the marks', $q$select 1 from public.track_attendance_overview('e8000000-0000-0000-0000-000000000001')$q$, 1);
select tests.ok('the track overview reports the rate',
  (select attendance_rate is not null and present = 5 and late = 1 from public.track_attendance_overview('e8000000-0000-0000-0000-000000000001')));
select tests.count_is('track students lists everyone with points', $q$select 1 from public.track_students('e8000000-0000-0000-0000-000000000001')$q$, 4);
select tests.ok('track students shows the student points',
  (select points = 19 from public.track_students('e8000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.as_user('b8000000-0000-0000-0000-000000000002');
select tests.fails('another track instructor cannot read the roster', $q$select * from public.attendance_roster('38000000-0000-0000-0000-000000000001')$q$);
select tests.fails('another track instructor cannot read track students', $q$select * from public.track_students('e8000000-0000-0000-0000-000000000001')$q$);
select tests.fails('another track instructor cannot read the track overview', $q$select * from public.track_attendance_overview('e8000000-0000-0000-0000-000000000001')$q$);
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot read the roster', $q$select * from public.attendance_roster('38000000-0000-0000-0000-000000000001')$q$);
select tests.count_is('a student reads their own history', $q$select 1 from public.attendance_history()$q$, 5);
select tests.fails('a student cannot read another student history', $q$select * from public.attendance_history('c8000000-0000-0000-0000-000000000003')$q$);
select tests.count_is('a student summary covers their tracks', $q$select 1 from public.attendance_summary()$q$, 1);
select tests.ok('the student summary counts the marks',
  (select present = 5 and marked = 5 from public.attendance_summary()));
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.count_is('staff read a student history', $q$select 1 from public.attendance_history('c8000000-0000-0000-0000-000000000001')$q$, 5);
select tests.count_is('staff read a student summary', $q$select 1 from public.attendance_summary('c8000000-0000-0000-0000-000000000001')$q$, 1);
select tests.as_user('b8000000-0000-0000-0000-000000000002');
select tests.fails('staff of another track cannot read that history', $q$select * from public.attendance_history('c8000000-0000-0000-0000-000000000001')$q$);
select tests.as_anon();
select tests.fails('anonymous cannot read attendance', $q$select * from public.attendance_history()$q$);

-- ---------- points: manual awards, limits, reversals ----------
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.fails('an award without a reason is rejected',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001',null,5,'manual',null,null)$q$);
select tests.fails('an instructor cannot award beyond the manual limit (0 by default)',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001',null,5,'manual',null,'Helped at the workshop')$q$);
select tests.fails('an instructor cannot award in another track',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000002','e8000000-0000-0000-0000-000000000002',null,5,'manual',null,'x')$q$);
select tests.fails('points cannot be given to a non-student',
  $q$select public.award_points('b8000000-0000-0000-0000-000000000002',null,null,5,'manual',null,'x')$q$);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin raises the instructor manual limit',
  $q$select public.update_platform_setting('instructor_manual_points_max','10'::jsonb)$q$);
select tests.works('an admin awards a manual bonus',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000002','e8000000-0000-0000-0000-000000000002',null,30,'manual',null,'Best project of the month')$q$);
select tests.works('an admin awards platform-wide points',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000003',null,null,7,'manual',null,'Community contribution')$q$);
select tests.works('an admin awards track points to the second track',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000003','e8000000-0000-0000-0000-000000000002',null,3,'manual',null,'Track Y activity')$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('an instructor awards within the raised limit',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001',null,10,'manual',null,'Presented at the meetup')$q$);
select tests.fails('an instructor cannot exceed the raised limit',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001',null,11,'manual',null,'x')$q$);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('a rule-based award with a source event',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000002','e8000000-0000-0000-0000-000000000002',(select id from public.point_rules where code='attendance_present' and track_id is null),null,'workshop','90000000-0000-0000-0000-000000000001','Workshop attended')$q$);
select tests.fails('the same rule and source cannot be awarded twice',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000002','e8000000-0000-0000-0000-000000000002',(select id from public.point_rules where code='attendance_present' and track_id is null),null,'workshop','90000000-0000-0000-0000-000000000001','Workshop attended')$q$);
select tests.works('an admin reverses a manual award',
  $q$select public.reverse_point_transaction((select id from public.point_transactions where student_id='c8000000-0000-0000-0000-000000000001' and reason = 'Presented at the meetup'),'Wrong student')$q$);
select tests.ok('the reversal cancels the award exactly',
  (select coalesce(sum(points), 0) = 19 from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.fails('the same award cannot be reversed twice',
  $q$select public.reverse_point_transaction((select id from public.point_transactions where source_type = 'reversal' limit 1),'again')$q$);
select tests.fails('an attendance award cannot be reversed by hand',
  $q$select public.reverse_point_transaction((select id from public.point_transactions where source_type = 'attendance_record' limit 1),'x')$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.fails('an instructor cannot reverse an award', $q$select public.reverse_point_transaction((select id from public.point_transactions limit 1),'x')$q$);
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot award themselves points',
  $q$select public.award_points('c8000000-0000-0000-0000-000000000001','e8000000-0000-0000-0000-000000000001',null,100,'manual',null,'x')$q$);
select tests.fails('a student cannot insert a ledger row',
  $q$insert into public.point_transactions(student_id, points, source_type) values ('c8000000-0000-0000-0000-000000000001', 100, 'manual')$q$);
select tests.fails('a student cannot change a ledger row', $q$update public.point_transactions set points = 1000 where student_id = 'c8000000-0000-0000-0000-000000000001'$q$);
select tests.fails('a student cannot delete a ledger row', $q$delete from public.point_transactions where student_id = 'c8000000-0000-0000-0000-000000000001'$q$);
select tests.fails('a student cannot create a point rule',
  $q$select public.save_point_rule(null,'bonus','Bonus',null,50,null,true)$q$);
select tests.count_is('a student sees only their own transactions', $q$select 1 from public.point_transactions$q$, 7);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.fails('an instructor cannot define a point rule',
  $q$select public.save_point_rule(null,'bonus','Bonus',null,50,null,true)$q$);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin defines a point rule',
  $q$select public.save_point_rule(null,'community_bonus','Community bonus','For community work',15,null,true)$q$);
select tests.fails('a rule code must be a slug',
  $q$select public.save_point_rule(null,'Bad Code','x',null,5,null,true)$q$);
select tests.fails('a rule cannot be worth zero points',
  $q$select public.save_point_rule(null,'zero_rule','x',null,0,null,true)$q$);
select tests.fails('a rule code cannot change after it was used',
  $q$select public.save_point_rule((select id from public.point_rules where code='attendance_present' and track_id is null),'attendance_present_v2','x',null,5,null,true)$q$);
select tests.works('an admin changes a rule value',
  $q$select public.save_point_rule((select id from public.point_rules where code='community_bonus'),'community_bonus','Community bonus','For community work',20,null,true)$q$);
select tests.ok('the new value is stored', (select points = 20 from public.point_rules where code = 'community_bonus'));
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot switch a rule on or off',
  $q$select public.set_point_rule_active((select id from public.point_rules where code='community_bonus'), false)$q$);
select tests.as_owner();

-- ---------- leaderboards ----------
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.count_is('the global leaderboard lists every active student', $q$select 1 from public.leaderboard()$q$, 6);
select tests.ok('the global total of the caller is 19',
  (select total_points = 19 from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.ok('the leaderboard marks the caller',
  (select is_me from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.ok('the global ranking orders by total (35, 19, 12, 0...)',
  (select rank = 1 and total_points = 35 from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000002')
  and (select rank = 2 from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000001')
  and (select rank = 3 and total_points = 12 from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000003'));
select tests.ok('the track leaderboard counts only that track points',
  (select total_points = 19 and rank = 1 from public.leaderboard('e8000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000001'));
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.ok('a multi-track student appears in each track with that track points',
  (select total_points = 2 from public.leaderboard('e8000000-0000-0000-0000-000000000001') where student_id = 'c8000000-0000-0000-0000-000000000003')
  and (select total_points = 3 from public.leaderboard('e8000000-0000-0000-0000-000000000002') where student_id = 'c8000000-0000-0000-0000-000000000003'));
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.ok('the global total is the sum, never double counted',
  (select total_points = 12 from public.leaderboard() where student_id = 'c8000000-0000-0000-0000-000000000003'));
select tests.count_is('a page returns the requested size', $q$select 1 from public.leaderboard(null, 2, 0)$q$, 2);
select tests.ok('the page reports the full count for pagination',
  (select bool_and(total_count = 6) from public.leaderboard(null, 2, 0)));
select tests.ok('the second page continues the ranking',
  (select min(rank) >= 2 from public.leaderboard(null, 2, 2)));
select tests.ok('ties share a rank',
  (select count(distinct rank) = 4 from public.leaderboard()));
select tests.ok('my_rank returns the caller standing',
  (select rank = 2 and total_points = 19 and total_students = 6 from public.my_rank()));
select tests.ok('my_rank works for one track',
  (select rank = 1 and total_points = 19 from public.my_rank('e8000000-0000-0000-0000-000000000001')));
select tests.fails('a student cannot read a track they are not in',
  $q$select * from public.leaderboard('e8000000-0000-0000-0000-000000000002')$q$);
select tests.ok('the leaderboard returns names and totals only',
  (select proargnames from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'leaderboard')
  @> array['rank','student_id','full_name','total_points','is_me','total_count']);
select tests.as_user('b8000000-0000-0000-0000-000000000002');
select tests.count_is('staff read the leaderboard of their own track', $q$select 1 from public.leaderboard('e8000000-0000-0000-0000-000000000002')$q$, 2);
select tests.as_anon();
select tests.fails('anonymous cannot read the leaderboard', $q$select * from public.leaderboard()$q$);
select tests.fails('anonymous cannot read my_rank', $q$select * from public.my_rank()$q$);

-- ---------- badges ----------
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin defines a platform badge',
  $q$select public.save_badge(null,'rising_star','Rising star','Showed outstanding progress','⭐','Top 3 of the cohort',null,true,false)$q$);
select tests.works('an admin defines a repeatable badge',
  $q$select public.save_badge(null,'workshop_attendee','Workshop attendee','Attended a workshop','🎓','One award per workshop',null,true,true)$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.works('an instructor defines a badge for their own track',
  $q$select public.save_badge(null,'track_helper','Track helper','Helped classmates','🤝','Nominated by the instructor','e8000000-0000-0000-0000-000000000001',true,false)$q$);
select tests.fails('an instructor cannot define a platform badge',
  $q$select public.save_badge(null,'platform_badge','x',null,null,null,null,true,false)$q$);
select tests.fails('an instructor cannot define a badge for another track',
  $q$select public.save_badge(null,'other_badge','x',null,null,null,'e8000000-0000-0000-0000-000000000002',true,false)$q$);
select tests.works('an instructor awards a track badge to their student',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000003',(select id from public.badges where code='track_helper'))$q$);
select tests.fails('the same non-repeatable badge cannot be awarded twice',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000003',(select id from public.badges where code='track_helper'))$q$);
select tests.fails('a track badge cannot go to a student of another track',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000002',(select id from public.badges where code='track_helper'))$q$);
select tests.fails('an instructor cannot award a platform badge to a student they do not teach',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000002',(select id from public.badges where code='rising_star'))$q$);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.works('an admin awards a platform badge',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000001',(select id from public.badges where code='rising_star'))$q$);
select tests.works('a repeatable badge can be awarded again',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000001',(select id from public.badges where code='workshop_attendee'))$q$);
select tests.works('and a third time',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000001',(select id from public.badges where code='workshop_attendee'))$q$);
select tests.count_is('the repeatable badge is stored twice', $q$select 1 from public.student_badges where student_id='c8000000-0000-0000-0000-000000000001' and badge_id = (select id from public.badges where code='workshop_attendee')$q$, 2);
select tests.as_owner();
select tests.count_is('the student was notified of every award', $q$select 1 from public.notifications where user_id='c8000000-0000-0000-0000-000000000001' and type='badge'$q$, 3);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.fails('a badge cannot move to another track once awarded',
  $q$select public.save_badge((select id from public.badges where code='track_helper'),'track_helper','Track helper','Helped classmates','🤝','Nominated','e8000000-0000-0000-0000-000000000002',true,false)$q$);
select tests.works('an admin revokes an award',
  $q$select public.revoke_badge((select id from public.student_badges where student_id='c8000000-0000-0000-0000-000000000001' and badge_id = (select id from public.badges where code='workshop_attendee') limit 1),'Recorded twice by mistake')$q$);
select tests.count_is('the revoked award is gone', $q$select 1 from public.student_badges where student_id='c8000000-0000-0000-0000-000000000001' and badge_id = (select id from public.badges where code='workshop_attendee')$q$, 1);
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.fails('a student cannot award a badge to themselves',
  $q$select public.award_badge('c8000000-0000-0000-0000-000000000001',(select id from public.badges where code='rising_star'))$q$);
select tests.fails('a student cannot insert an award row',
  $q$insert into public.student_badges(student_id,badge_id) values ('c8000000-0000-0000-0000-000000000001',(select id from public.badges where code='rising_star'))$q$);
select tests.fails('a student cannot define a badge', $q$insert into public.badges(code,name) values ('sneaky','x')$q$);
select tests.fails('a student cannot revoke an award', $q$select public.revoke_badge((select id from public.student_badges limit 1))$q$);
select tests.count_is('a student sees their own awards', $q$select 1 from public.student_badges$q$, 2);
select tests.as_user('c8000000-0000-0000-0000-000000000002');
select tests.count_is('another student sees no awards', $q$select 1 from public.student_badges$q$, 0);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.count_is('an instructor sees the awards of their students', $q$select 1 from public.student_badges$q$, 3);

-- ---------- gamification dashboard ----------
select tests.as_user('c8000000-0000-0000-0000-000000000001');
select tests.ok('the dashboard reports the total points',
  (public.student_gamification() ->> 'total_points')::int = 19);
select tests.ok('the dashboard reports the global rank',
  (public.student_gamification() -> 'global' ->> 'rank')::int = 2);
select tests.ok('the dashboard reports the track points and rank',
  (public.student_gamification() -> 'tracks' -> 0 ->> 'points')::int = 19
  and (public.student_gamification() -> 'tracks' -> 0 ->> 'rank')::int = 1);
select tests.ok('the dashboard reports the attendance summary',
  (public.student_gamification() -> 'attendance' ->> 'present')::int = 5
  and (public.student_gamification() -> 'attendance' ->> 'marked')::int = 5);
select tests.ok('the dashboard lists the earned badges',
  jsonb_array_length(public.student_gamification() -> 'badges') = 2);
select tests.ok('the dashboard lists recent transactions',
  jsonb_array_length(public.student_gamification() -> 'recent') = 7);
select tests.fails('a student cannot read another dashboard', $q$select public.student_gamification('c8000000-0000-0000-0000-000000000003')$q$);
select tests.as_user('b8000000-0000-0000-0000-000000000001');
select tests.ok('an instructor reads the dashboard of their student',
  (public.student_gamification('c8000000-0000-0000-0000-000000000001') ->> 'total_points')::int = 19);
select tests.as_user('b8000000-0000-0000-0000-000000000002');
select tests.fails('another instructor cannot read it', $q$select public.student_gamification('c8000000-0000-0000-0000-000000000001')$q$);
select tests.as_user('a8000000-0000-0000-0000-000000000001');
select tests.ok('an admin reads any dashboard',
  (public.student_gamification('c8000000-0000-0000-0000-000000000003') ->> 'total_points')::int = 12);
select tests.as_anon();
select tests.fails('anonymous cannot read a dashboard', $q$select public.student_gamification()$q$);

-- ---------- schema level ----------
select tests.as_owner();
select tests.ok('RLS is enabled on every public table', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) = 0);
select tests.ok('anon cannot call the new functions', not exists (
  select 1 from unnest(array['record_attendance(uuid,jsonb,boolean)','attendance_roster(uuid)','attendance_history(uuid,uuid,integer,integer)',
    'attendance_summary(uuid,uuid)','track_students(uuid)','track_attendance_overview(uuid)','leaderboard(uuid,integer,integer)',
    'my_rank(uuid)','award_points(uuid,uuid,uuid,integer,text,uuid,text)','award_badge(uuid,uuid,text)','revoke_badge(uuid,text)',
    'student_gamification(uuid)','save_badge(uuid,text,text,text,text,text,uuid,boolean,boolean)','save_point_rule(uuid,text,text,text,integer,uuid,boolean)',
    'reverse_point_transaction(uuid,text)']) f
  where has_function_privilege('anon', 'public.' || f, 'execute')));
select tests.ok('badges and point rules have no direct write grant for clients', not exists (
  select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
    and table_name in ('badges','point_rules') and privilege_type in ('INSERT','UPDATE','DELETE')));
select tests.ok('the ledger is still append-only for clients', not exists (
  select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
    and table_name = 'point_transactions' and privilege_type in ('INSERT','UPDATE','DELETE')));

-- ---------- report ----------
select n, case when ok then 'PASS' else 'FAIL' end as result, name, coalesce(detail,'') as detail from tests.results order by n;
do $$ declare f int; t int; begin
  select count(*) filter (where not ok), count(*) into f, t from tests.results;
  raise notice 'TOTAL % tests, % failed', t, f;
  if f > 0 then raise exception '% test(s) failed: %', f, (select string_agg(name || ' [' || coalesce(detail,'') || ']', E'\n') from tests.results where not ok); end if;
end $$;
rollback;
