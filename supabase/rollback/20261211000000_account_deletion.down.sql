-- Down-migration for 20261211000000_account_deletion.sql (design §8 M5a).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261211000000_account_deletion.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Allowed only while no deletion receipt exists (design §8 M5a); afterwards fix forward:
-- receipts are the 2-year record. Roll back every newer migration first. The Vault
-- secret mythseal_rpc_proof_key is not created by the migration and is left alone; the
-- Worker must have deletion off (no RPC_PROOF_KEY) before this runs.

do $$ begin
  if pg_catalog.to_regclass('private_account.purge_state') is not null
     or pg_catalog.to_regprocedure('private_account.purge_expired_rows(text)') is not null then
    raise exception 'Refusing: roll back 20261213000400_account_purge first';
  end if;
  if pg_catalog.to_regclass('private_account.deletion_receipts') is null then
    raise exception 'Refusing: 20261211000000_account_deletion is not applied';
  end if;
end $$;

lock table private_account.deletion_receipts in access exclusive mode;

do $$ begin
  if exists (select 1 from private_account.deletion_receipts) then
    raise exception 'Refusing: private_account.deletion_receipts is not empty; fix forward instead';
  end if;
end $$;

drop function if exists public.mythseal_account_delete(text, text);
drop function if exists public.mythseal_deletion_status(text);
drop function if exists private_account.verified_proof(text);
drop function if exists private_account.verified_proof_at(text, bigint);
drop table private_account.deletion_receipts;

-- The schema goes only if nothing else lives in it (20261212 and 20261213 objects
-- must have been rolled back already).
do $$ begin
  if not exists (select 1 from pg_catalog.pg_class where relnamespace = 'private_account'::regnamespace)
     and not exists (select 1 from pg_catalog.pg_proc where pronamespace = 'private_account'::regnamespace)
     and not exists (select 1 from pg_catalog.pg_type where typnamespace = 'private_account'::regnamespace) then
    execute 'drop schema private_account';
  end if;
end $$;

notify pgrst, 'reload schema';
