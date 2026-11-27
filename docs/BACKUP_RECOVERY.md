# Backup and recovery

The Supabase free tier does NOT include automatic restorable backups or point-in-time recovery. Make your own.

## Database backup (do before every migration and weekly)
```
pg_dump "<pooler connection string>" --no-owner --no-privileges --schema=public --format=custom -f msp-public-$(date +%F).dump
pg_dump "<pooler connection string>" --data-only --schema=auth --table=auth.users --table=auth.identities -f msp-auth-$(date +%F).sql
```
Store the files outside the repository (they hold personal data). Keep at least the last 4 weekly copies.

## Storage backup
Buckets `track-materials` and `assignment-files` are private. Download with the Storage API using an admin session or the dashboard; `track-images` is public content. Keep the bucket structure `<track id>/...`.

## Restore
1. New project or the same project after the damage is understood.
2. Apply all migrations (`supabase/migrations/`) to an empty database, or `pg_restore --clean --if-exists -d "<connection string>" msp-public-<date>.dump`.
3. Restore `auth.users` and `auth.identities` before profile-dependent data if users were lost.
4. Re-upload storage objects; re-create Edge Function secrets, Vault secrets and the cron jobs.
5. Set `site_url`, Auth URL settings and run `scripts/predeploy-check.mjs` and the live suites on a copy.

## Test the plan
Restore a dump into a scratch Supabase project once before relying on it.
