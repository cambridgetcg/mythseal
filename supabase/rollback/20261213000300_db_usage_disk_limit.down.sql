-- Down-migration for 20261213000300_db_usage_disk_limit.sql (config check D1).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000300_db_usage_disk_limit.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Restores the fixed 8 GiB basis and drops the owner setting. Refuses while the setting
-- row exists; to proceed, first run in the same transaction:
--   delete from private_account.db_usage_limit;

do $$ begin
  if pg_catalog.to_regclass('private_account.db_usage_limit') is not null then
    execute 'lock table private_account.db_usage_limit in access exclusive mode';
    if exists (select 1 from private_account.db_usage_limit) then
      raise exception 'Refusing: private_account.db_usage_limit is not empty (delete its row first)';
    end if;
  end if;
end $$;

create or replace function public.mythseal_db_usage()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'percent',
    least(
      100,
      greatest(
        0,
        pg_catalog.round(
          (pg_catalog.pg_database_size(pg_catalog.current_database())::numeric * 100) / 8589934592
        )::integer
      )
    )
  );
$$;
revoke all on function public.mythseal_db_usage() from public, anon, authenticated;
grant execute on function public.mythseal_db_usage() to anon, authenticated;

drop table if exists private_account.db_usage_limit;

notify pgrst, 'reload schema';
