-- Phase 2 health and disk-usage RPCs (PLATFORM-AUTH-DESIGN-2026-12.md §5.3).
-- Zero personal data; granted to anon so the Worker can probe with the
-- publishable key without holding a player session.

create or replace function public.mythseal_health()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object('ok', true);
$$;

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

revoke all on function public.mythseal_health() from public, anon, authenticated;
revoke all on function public.mythseal_db_usage() from public, anon, authenticated;
grant execute on function public.mythseal_health() to anon, authenticated;
grant execute on function public.mythseal_db_usage() to anon, authenticated;
