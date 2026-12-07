-- Per-environment disk basis for mythseal_db_usage (Supabase configuration check
-- 2026-12-04, finding D1).
--
-- 20261210000000_health.sql divides the database size by a fixed 8 GiB, Pro's disk. On
-- the Free plan (500 MB database-size quota, fixed 2 GB disk that turns read-only at 95%)
-- the percent can never pass about 25%, so the watcher's 50% alert (design §6.6) could
-- never fire. The basis is now an owner setting with the same 8 GiB default, so nothing
-- changes until the owner sets it.
--
-- Owner, per environment, in the SQL editor (counts and sizes only, no player data):
--   Free plan:  insert into private_account.db_usage_limit (disk_bytes, note)
--                 values (524288000, 'Free plan: 500 MB database-size quota')
--               on conflict (id) do update
--                 set disk_bytes = excluded.disk_bytes, note = excluded.note, updated_at = now();
--   Pro plan:   delete from private_account.db_usage_limit;   -- back to the 8 GiB default
-- The read-only probe (supabase/probes/account_catalogue.sql) reports the basis in use.
--
-- The function keeps its signature, its anon/authenticated grants and its reply shape
-- ({"percent": <0..100>}); the basis itself is not returned, so the public route still
-- reveals only the percent (design §5.3).

create schema if not exists private_account;
revoke all on schema private_account from public, anon, authenticated;

create table if not exists private_account.db_usage_limit (
  id boolean primary key default true check (id),
  disk_bytes bigint not null check (disk_bytes between 104857600 and 17592186044416),
  note text check (note is null or pg_catalog.length(note) <= 200),
  updated_at timestamptz not null default pg_catalog.now()
);
comment on table private_account.db_usage_limit is
  'Owner setting: the byte basis mythseal_db_usage() divides by. One row at most; no row means the 8 GiB Pro disk.';

revoke all on table private_account.db_usage_limit from public, anon, authenticated;
alter table private_account.db_usage_limit enable row level security;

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
          (pg_catalog.pg_database_size(pg_catalog.current_database())::numeric * 100)
          / coalesce(
              (select l.disk_bytes from private_account.db_usage_limit l where l.id),
              8589934592
            )
        )::integer
      )
    )
  );
$$;

revoke all on function public.mythseal_db_usage() from public, anon, authenticated;
grant execute on function public.mythseal_db_usage() to anon, authenticated;

notify pgrst, 'reload schema';
