# Email configuration

- Sender: a Gmail account with 2-step verification and an app password, used by the `send-email` Edge Function (SMTP port 465). Free tier, no third party. Gmail limits: about 500 recipients per day. Only application emails are sent (new application, interview, accepted, rejected); everything else is in-app.
- Queue: table `notification_outbox` (one row per application + recipient + kind, so no duplicates). A cron job calls the function every minute; the function claims a batch, sends, and records the result. A failed send is retried with backoff up to 5 attempts, then stays `failed` with the error text.
- Admin page "Email delivery" shows counts and rows (no bodies). Retry works only on a failed row and is safe: it re-queues the same row, never creates a second application or enrolment.
- Links in emails are paths on `platform_settings.site_url` and always require sign-in; the target page applies the normal permissions. No tokens are placed in emails.
- Secrets: see `docs/ENVIRONMENT.md`. Auth emails (confirm, reset) use the SMTP settings in Supabase Auth.
- Do not run test data with the scheduler active: queued rows for fake addresses would really be sent. `run-api-suites.sh` pauses the `send-email-outbox` job while it runs.
