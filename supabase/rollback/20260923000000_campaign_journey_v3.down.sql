-- Down-migration for 20260923000000_campaign_journey_v3.sql (docs/RELEASE-NEXT.md A4(c), §8; design §8 M3).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20260923000000_campaign_journey_v3.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Allowed only while private_backup.journeys_v3 is empty, and only after every deployed
-- Worker has JOURNEY_V3_ENABLED off (anonymous /api/v1/account reports journeyVersions
-- [1]); otherwise every v3 call answers 503 once the RPCs are gone. After the first v3
-- write, fix forward only. Roll back 20261212000000_account_controls first.

do $$ begin
  if pg_catalog.to_regclass('private_backup.journey_shelf') is not null
     or exists (select 1 from pg_catalog.pg_attribute
                 where attrelid = pg_catalog.to_regclass('private_backup.journeys_v3')
                   and attname = 'writer_session' and not attisdropped) then
    raise exception 'Refusing: roll back 20261212000000_account_controls first';
  end if;
  if pg_catalog.to_regclass('private_backup.journeys_v3') is null then
    raise exception 'Refusing: 20260923000000_campaign_journey_v3 is not applied';
  end if;
end $$;

lock table private_backup.journeys_v3 in access exclusive mode;

do $$ begin
  if exists (select 1 from private_backup.journeys_v3) then
    raise exception 'Refusing: private_backup.journeys_v3 is not empty; fix forward instead';
  end if;
end $$;

drop function if exists public.mythseal_backup_v3_read();
drop function if exists public.mythseal_backup_v3_write(bigint, jsonb);
drop function if exists public.mythseal_backup_v3_delete(bigint);
drop function if exists private_backup.mutate_journey_v3(bigint, jsonb);
drop table private_backup.journeys_v3;
drop function if exists private_backup.valid_snapshot_v3(jsonb);

notify pgrst, 'reload schema';
