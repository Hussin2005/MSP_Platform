#!/bin/bash
# Re-seeds the E2E fixtures before each live API suite so every suite starts from the same state, then cleans up.
# Needs: psql on PATH with PG* env set for the pooler, SUPABASE_URL, SUPABASE_ANON_KEY. Only ever run against a project with no real users you care about:
# cleanup.sql deletes only rows whose ids/emails are E2E fixtures.
set -u
cd "$(dirname "$0")/../.."
PSQL="${PSQL:-psql}"
SINCE="$(date -u -d '-30 minutes' +%Y-%m-%dT%H:%M:%SZ)"
# The email scheduler would really send the queued application emails to the fake @msp-e2e.test addresses: pause it while testing.
$PSQL -X -q -c "select cron.alter_job(jobid, active := false) from cron.job where jobname = 'send-email-outbox'" >/dev/null 2>&1
reset() { $PSQL -X -q -v since="$SINCE" -f scripts/e2e/cleanup.sql >/dev/null 2>&1; $PSQL -X -q -f scripts/e2e/seed.sql -f scripts/e2e/seed7.sql -f scripts/e2e/seed8.sql >/dev/null 2>&1; }
for s in "$@"; do
  reset
  echo "=== $s"; timeout 300 node "scripts/e2e/$s.mjs" 2>&1 | grep -v '^PASS' | tail -60 | cut -c1-300
done
$PSQL -X -q -v since="$SINCE" -f scripts/e2e/cleanup.sql >/dev/null 2>&1
$PSQL -X -q -c "delete from public.notification_outbox where to_email like '%@msp-e2e.test'" >/dev/null 2>&1
$PSQL -X -q -c "select cron.alter_job(jobid, active := true) from cron.job where jobname = 'send-email-outbox'" >/dev/null 2>&1
