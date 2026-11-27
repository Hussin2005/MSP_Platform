# Environment variables and secrets

| Name | Where | Public? | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | frontend build (`.env.local`, Cloudflare Pages build variables) | yes | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | frontend build | yes | publishable key. Never a secret or service-role key |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Supabase Edge Function secrets | **no** | Gmail SMTP sender (2-step verification + app password) |
| `OUTBOX_HOOK_SECRET` | Edge Function secret and Supabase Vault (`send_email_hook_secret`) | **no** | lets the database scheduler call `send-email` |
| `SUPABASE_SERVICE_ROLE_KEY` | injected into Edge Functions by Supabase | **no** | never in the frontend, repo, or build |
| `platform_settings.site_url` | database | yes | base URL used in email links. Set to the production URL at deploy time |

Rules: only the two `VITE_` variables reach the browser. `.env*` files are git-ignored (except `.env.example`). `node scripts/predeploy-check.mjs` fails the build if a secret-looking value is in `dist/` or the repository.
Setting the site URL: `select public.update_platform_setting('site_url', to_jsonb('https://<your-site>'::text));` as an admin session, or `update public.platform_settings set value = to_jsonb('https://<your-site>'::text) where key = 'site_url';` in the SQL editor.
