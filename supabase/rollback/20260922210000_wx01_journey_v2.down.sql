-- Down-migration for 20260922210000_wx01_journey_v2.sql (docs/RELEASE-NEXT.md A4(c), §8; design §8 M3).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20260922210000_wx01_journey_v2.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Allowed only while private_backup.journeys_v2 is empty and no Worker has
-- JOURNEY_V2_ENABLED on. Roll back 20261212000000_account_controls first: its
-- mythseal_backup_formats reads this table.

do $$ begin
  if pg_catalog.to_regprocedure('public.mythseal_backup_formats()') is not null then
    raise exception 'Refusing: roll back 20261212000000_account_controls first';
  end if;
  if pg_catalog.to_regclass('private_backup.journeys_v2') is null then
    raise exception 'Refusing: 20260922210000_wx01_journey_v2 is not applied';
  end if;
end $$;

lock table private_backup.journeys_v2 in access exclusive mode;

do $$ begin
  if exists (select 1 from private_backup.journeys_v2) then
    raise exception 'Refusing: private_backup.journeys_v2 is not empty; fix forward instead';
  end if;
end $$;

drop function if exists public.mythseal_backup_v2_read();
drop function if exists public.mythseal_backup_v2_write(bigint, jsonb);
drop function if exists public.mythseal_backup_v2_delete(bigint);
drop function if exists private_backup.mutate_journey_v2(bigint, jsonb);
drop table private_backup.journeys_v2;
drop function if exists private_backup.valid_snapshot_v2(jsonb);

notify pgrst, 'reload schema';
