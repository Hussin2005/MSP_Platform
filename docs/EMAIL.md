# Email configuration

- Sender: a Gmail account with 2-step verification and an app password, used by the `send-email` Edge Function (SMTP port 465). Free tier, no third party. Gmail limits: about 500 recipients per day. Only application emails are sent (new application, interview, accepted, rejected); everything else is in-app.
- Queue: table `notification_outbox` (one row per application + recipient + kind, so no duplicates). A cron job calls the function every minute; the function claims a batch, sends, and records the result. A failed send is retried with backoff up to 5 attempts, then stays `failed` with the error text.
- Admin page "Email delivery" shows counts and rows (no bodies). Retry works only on a failed row and is safe: it re-queues the same row, never creates a second application or enrolment.
- Links in emails are paths on `platform_settings.site_url` and always require sign-in; the target page applies the normal permissions. No tokens are placed in emails.
- Secrets: see `docs/ENVIRONMENT.md`. Auth emails (confirm, reset) use the SMTP settings in Supabase Auth.
- Resending a confirmation email (`/resend-confirmation`, `auth.resend({ type: 'signup' })`) reuses the "Confirm signup" template below, so it also goes through `/auth/confirm`. Nothing custom is sent.
- Auth email templates do not link to a verify URL. "Reset password" and "Confirm signup" link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password` and `...&type=signup&next=/login`. Mail scanners open every link in an email before the recipient does, and a direct verify link would spend the one-time token first; `/auth/confirm` spends it only when a person presses the button. `{{ .SiteURL }}` must be the deployed URL, or the links point at localhost.
- Do not run test data with the scheduler active: queued rows for fake addresses would really be sent. `run-api-suites.sh` pauses the `send-email-outbox` job while it runs.
