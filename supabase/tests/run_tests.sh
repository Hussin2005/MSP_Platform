#!/usr/bin/env bash
# Local test run against a scratch Postgres (not Supabase). Usage: PGHOST=/path PGUSER=postgres ./run_tests.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -X -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists msp_test" -c "create database msp_test"
$P -d msp_test -f supabase/tests/00_local_supabase_stub.sql
for f in supabase/migrations/*.sql; do $P -d msp_test -f "$f"; done
$P -d msp_test -f supabase/tests/security_tests.sql
$P -d msp_test -f supabase/tests/auth_tests.sql
$P -d msp_test -f supabase/tests/application_tests.sql
$P -d msp_test -f supabase/tests/phase5_tests.sql
$P -d msp_test -f supabase/tests/phase6_tests.sql
$P -d msp_test -f supabase/tests/phase7_tests.sql
$P -d msp_test -f supabase/tests/phase8_tests.sql
$P -d msp_test -f supabase/tests/auth_email_tests.sql
