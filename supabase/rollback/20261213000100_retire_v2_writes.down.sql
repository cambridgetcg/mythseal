-- Down-migration for 20261213000100_retire_v2_writes.sql (config check D3).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000100_retire_v2_writes.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Re-grants the v2 write and delete RPCs to authenticated, exactly as
-- 20260922210000_wx01_journey_v2.sql did. Needed only before setting JOURNEY_V2_ENABLED
-- "true" (design: v2 stays off) or before rolling back further.

do $$ begin
  if pg_catalog.to_regprocedure('public.mythseal_backup_v2_write(bigint,jsonb)') is null
     or pg_catalog.to_regprocedure('public.mythseal_backup_v2_delete(bigint)') is null then
    raise exception 'Refusing: the v2 RPCs do not exist; nothing to re-grant';
  end if;
end $$;

revoke all on function public.mythseal_backup_v2_write(bigint, jsonb) from public, anon, authenticated;
revoke all on function public.mythseal_backup_v2_delete(bigint) from public, anon, authenticated;
grant execute on function public.mythseal_backup_v2_write(bigint, jsonb) to authenticated;
grant execute on function public.mythseal_backup_v2_delete(bigint) to authenticated;

notify pgrst, 'reload schema';
