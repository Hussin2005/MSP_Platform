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
| Leaderboard | every published track's board, plus the board of any track they belong to (display name, track and points only) | same as a student | all |
| Analytics, reports, email delivery | no | own track | all |
| Users, roles, platform settings | no | no | yes |
| Deactivate an account, change its role | no | no | yes, except the platform owner account |
| Delete an account permanently | no | no | platform owner only (the first admin account, recorded in `platform_owner`) |

All of this is enforced in the database (RLS, security-definer functions, storage policies), not only in the UI. The security suite `scripts/e2e/phase10-security.mjs` tests the denials with real sessions.

## Account deletion (platform owner only)

The platform owner is the first admin account, recorded in the `platform_owner` table (no client
access; transferring ownership is a deliberate manual change to that table, never an app action).
Only the owner sees a Delete action on the Users page, and only after typing the account's email
into the confirmation dialog does `delete_user_account` run. The function refuses every other
caller, including other admins, and refuses to delete the owner account itself.

Deleting an account removes the auth user, profile, roles, applications, enrollments,
submissions, attendance, badges, notifications and the student's own point-ledger rows (the one
audited exception to the append-only ledger). Content the user created for the platform (tracks,
sessions, materials, announcements) stays, with its creator/actor columns set to null. A
`DELETE_ACCOUNT` row in `audit_logs` survives the deletion. Deactivation (`set_user_active`)
remains the reversible option for ordinary admins.

## The owner account is protected

No admin can deactivate the platform owner account or change its roles, including the owner
themselves: losing it would leave the platform with no account that can delete users. The rule is
enforced in `set_user_active` and `set_user_role`, and again by BEFORE triggers on `profiles`
(`is_active`) and `user_roles` so no other path can do it either, such as the older `grant_role` /
`revoke_role` functions or a direct client write. On the Users page the owner row is labelled
"Platform owner", its role dropdown is disabled and its actions cell reads "Protected" instead of
offering Deactivate. A direct database connection (a maintenance fix by the database owner) is not
blocked, so ownership can still be repaired deliberately.
