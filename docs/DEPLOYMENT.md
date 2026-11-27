# Deployment guide (free tier only)

Architecture: GitHub (source) -> Cloudflare Pages (static frontend, free `*.pages.dev`) -> Supabase (database, auth, storage, edge function). Nothing here needs a paid plan or a custom domain. Do not buy hosting or a domain without the owner's approval.

## Checklist before deploying
1. `npm ci && npm run typecheck && npm test && npm run build`
2. `node scripts/predeploy-check.mjs` (secrets, localhost URLs, headers, auth settings) must print "All pre-deployment checks passed".
3. Live suites on a project with no real data you care about: `scripts/e2e/run-api-suites.sh phase7-api phase8-api phase9-api phase10-security` (re-seeds fixtures, pauses the email scheduler, cleans up after itself).
4. RLS and storage policies: every table in `public` has RLS on; list policies with `select tablename, policyname, cmd from pg_policies where schemaname in ('public','storage') order by 1,2;`. The security suite checks the behaviour.

## Cloudflare Pages
Project name e.g. `msp-platform`, production branch `main`, build command `npm run build`, output directory `dist`, build variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. `public/_redirects` gives the SPA fallback and `public/_headers` the security headers (CSP allows only this Supabase project, YouTube/OneDrive embeds).

## Supabase settings after the first deploy (replace `<site>` with the Pages URL)
- Authentication > URL Configuration: Site URL = `<site>`; Redirect URLs = `<site>/**` (add `http://localhost:5173/**` only for local development).
- `platform_settings.site_url` = `<site>` (email links; see `docs/ENVIRONMENT.md`).
- Authentication > SMTP: Gmail SMTP host `smtp.gmail.com`, port 465 (auth emails). Confirm email sign-up is on.
- Edge Function `send-email` deployed with its secrets; the `send-email-outbox` cron job (every minute) and `assignment-reminders` (every 30 minutes) must be active: `select jobname, active from cron.job;`.

## Database migrations
Apply new files from `supabase/migrations/` in file-name order, each once, inside a transaction when possible:
`psql "<pooler connection string>" -v ON_ERROR_STOP=1 -f supabase/migrations/<file>.sql`
Use the pooler host (`aws-0-eu-west-2.pooler.supabase.com`, port 5432, user `postgres.<project ref>`); the direct host is IPv6 only. Take a backup first (see `docs/BACKUP_RECOVERY.md`).

## Rollback
Frontend: redeploy the previous Pages build (Deployments > Rollback). Database: migrations are forward-only; to undo one, restore the pre-migration backup or write a new corrective migration.

## Known limits
See `docs/TESTING.md` ("Remaining limits").
