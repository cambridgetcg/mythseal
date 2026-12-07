-- Down-migration for 20261213000400_account_purge.sql (review C5, config check D6).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000400_account_purge.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Removes the global purge, its pg_cron job (if any), its state row table and its
-- indexes. Refuses while private_account.purge_state holds a row (run times and counts
-- only); to proceed, first run in the same transaction:
--   delete from private_account.purge_state;
-- After this, expired shelf copies and idle sessions are again purged only per player.
-- Turn ACCOUNT_PURGE_ENABLED off on the Worker first; otherwise its best-effort call
-- fails quietly until it is turned off.

do $$ begin
  if pg_catalog.to_regclass('private_account.purge_state') is not null then
    execute 'lock table private_account.purge_state in access exclusive mode';
    if exists (select 1 from private_account.purge_state) then
      raise exception 'Refusing: private_account.purge_state is not empty (delete its row first)';
    end if;
  end if;
end $$;

do $$ begin
  if pg_catalog.to_regclass('cron.job') is not null
     and pg_catalog.to_regprocedure('cron.unschedule(text)') is not null then
    if exists (select 1 from cron.job where jobname = 'mythseal-account-purge') then
      perform cron.unschedule('mythseal-account-purge');
    end if;
  end if;
end $$;

drop function if exists public.mythseal_purge_expired();
drop function if exists private_account.schedule_account_purge();
drop function if exists private_account.purge_expired_rows(text);
drop table if exists private_account.purge_state;
drop index if exists private_backup.journey_shelf_expires_idx;
drop index if exists private_account.sessions_last_seen_idx;
drop index if exists private_account.deletion_receipts_completed_idx;

notify pgrst, 'reload schema';
