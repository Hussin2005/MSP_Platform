# Application and admission workflow

1. A student completes the profile, then applies to one or more published tracks with a statement (`apply_to_track`). One active application per track; re-applying after a rejection creates a new application and keeps the old one.
2. The database queues an email to every instructor assigned to the track, or to the admins when none is assigned. In-app notifications go out too.
3. An instructor (or admin) may schedule an interview and add notes, then accepts or rejects (`decide_application`). One decision wins, even when two people click at once. A decided application cannot be flipped.
4. Acceptance creates the enrolment in the same transaction and the student gets one acceptance notice. Rejection creates no enrolment.
5. Only enrolled students see sessions, materials, assignments, the leaderboard and attendance of that track.
Admins can also enrol or drop a student directly (`admin_enroll_student`, `admin_drop_enrollment`).
