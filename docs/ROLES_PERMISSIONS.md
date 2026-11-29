# Roles and permissions

Roles: `admin`, `instructor`, `student` (table `user_roles`). New sign-ups are students. Instructors are invited by an admin. An instructor teaches exactly one track (database rule); a track can have several instructors.

| Action | Student | Instructor (own track) | Admin |
|---|---|---|---|
| Browse published tracks, apply | yes | - | yes |
| See own applications | yes | applications of own track | all |
| Decide applications, interview notes | no | yes | yes |
| Enrol / drop students, assign instructors | no | no | yes |
| Track description, requirements, image | read in the catalog | edit own track (title, category, status and staffing stay admin-only) | all |
| Sessions, materials, assignments | read when enrolled (published only) | create/edit | all |
| Submit assignments | when enrolled, before deadline | - | - |
| Grade, feedback | read own | yes | yes |
| Record attendance | read own | yes | yes |
| Points | read own | rule-based via attendance and grades; manual only if the admin raises the limit (default 0 = off) | all, plus reversals |
| Badges | read own | no (manual award by admin) | yes |
| Leaderboard | own enrolled tracks | own track | all |
| Analytics, reports, email delivery | no | own track | all |
| Users, roles, platform settings | no | no | yes |

All of this is enforced in the database (RLS, security-definer functions, storage policies), not only in the UI. The security suite `scripts/e2e/phase10-security.mjs` tests the denials with real sessions.
