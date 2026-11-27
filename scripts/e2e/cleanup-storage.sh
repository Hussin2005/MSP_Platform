#!/bin/bash
# Removes E2E test files from the private assignment bucket. Submitted files are intentionally undeletable by users,
# so a temporary admin-only delete policy is created for the duration of the clean-up and dropped again.
set -e
psql -X -q -d postgres -c "create policy e2e_tmp_cleanup on storage.objects for delete to authenticated using (bucket_id='assignment-files' and name like 'e2e10000-%' and public.is_admin())"
trap 'psql -X -q -d postgres -c "drop policy if exists e2e_tmp_cleanup on storage.objects"' EXIT
SUPABASE_URL=https://shxgwqkpizjavchlsgmn.supabase.co SUPABASE_ANON_KEY=sb_publishable_pkkXsY34jQ9F86FABMc8Hw_xyxjHPQe node scripts/e2e/cleanup-storage.mjs
