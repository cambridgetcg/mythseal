-- Down-migration for 20261210000000_health.sql (design §8 M3).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261210000000_health.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Drops the two health functions; there are no tables. The Worker's health route and the
-- disk watcher then answer 503 (they fail closed). Roll back
-- 20261213000300_db_usage_disk_limit first.

do $$ begin
  if pg_catalog.to_regclass('private_account.db_usage_limit') is not null then
    raise exception 'Refusing: roll back 20261213000300_db_usage_disk_limit first';
  end if;
end $$;

drop function if exists public.mythseal_db_usage();
drop function if exists public.mythseal_health();

notify pgrst, 'reload schema';
