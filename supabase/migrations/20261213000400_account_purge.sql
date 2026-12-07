-- Global retention purge (account code review 2026-12-04 C5; Supabase configuration check
-- 2026-12-04 D6).
--
-- Expired shelf copies and idle session-registry rows were purged only when the same
-- player used the shelf or the device list again, and nothing purged old deletion
-- receipts. privacy.html promises a 30-day shelf; design §6.9 sets 90 days for idle
-- session rows and 2 years for receipts. This adds one purge for every player:
--
--   private_account.purge_expired_rows(p_source)  owner and pg_cron; returns counts only
--   public.mythseal_purge_expired()               signed-in callers only (authenticated);
--                                                 runs at most once an hour and returns
--                                                 only {"ran": true|false}
--   private_account.schedule_account_purge()      schedules the daily pg_cron job, only if
--                                                 pg_cron is enabled; otherwise a no-op
--
-- Three ways the purge runs; any one is enough:
--
-- 1. pg_cron. Preloaded on hosted projects but not enabled (config check D6), and this
--    migration does not enable it. The owner enables it on staging first (Dashboard >
--    Integrations > Cron, or
--      create extension pg_cron with schema pg_catalog;
--      grant usage on schema cron to postgres;
--      grant all privileges on all tables in schema cron to postgres;)
--    then runs: select private_account.schedule_account_purge();
--    A cron job runs only while the project is active (not paused).
-- 2. The apex Worker, best effort. When the owner sets ACCOUNT_PURGE_ENABLED = "true"
--    (with ACCOUNT_CONTROLS_ENABLED = "true") after applying this migration, GET
--    /api/v1/account for a signed-in player calls mythseal_purge_expired() with that
--    player's token after the reply (ctx.waitUntil), at most once per 15 minutes per
--    Worker isolate. Without that flag the Worker never calls it, so a database without
--    this migration is never asked for it.
-- 3. The owner by hand, e.g. monthly: select private_account.purge_expired_rows('owner');
--
-- private_account.purge_state shows the last run, its caller kind and its counts
-- (supabase/probes/account_catalogue.sql reports it).

create index if not exists journey_shelf_expires_idx
  on private_backup.journey_shelf (expires_at);
create index if not exists sessions_last_seen_idx
  on private_account.sessions (last_seen_at);
create index if not exists deletion_receipts_completed_idx
  on private_account.deletion_receipts (completed_at);

create table if not exists private_account.purge_state (
  id boolean primary key default true check (id),
  last_run_at timestamptz not null,
  last_source text not null check (last_source in ('cron', 'worker', 'owner')),
  last_counts jsonb not null
);
comment on table private_account.purge_state is
  'Last global retention purge: time, caller kind and row counts only. One row at most.';
revoke all on table private_account.purge_state from public, anon, authenticated;
alter table private_account.purge_state enable row level security;

create or replace function private_account.purge_expired_rows(p_source text default 'owner')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_shelf integer;
  v_sessions integer;
  v_receipts integer;
  v_counts jsonb;
begin
  if p_source is null or p_source not in ('cron', 'worker', 'owner') then
    raise exception using errcode = '22023', message = 'Invalid purge source';
  end if;

  -- One global purge at a time (two-key form: separate from the per-user backup locks).
  perform pg_catalog.pg_advisory_xact_lock(9242026, 1);

  delete from private_backup.journey_shelf
   where expires_at <= v_now;
  get diagnostics v_shelf = row_count;

  delete from private_account.sessions
   where last_seen_at < v_now - interval '90 days';
  get diagnostics v_sessions = row_count;

  delete from private_account.deletion_receipts
   where completed_at < v_now - interval '2 years';
  get diagnostics v_receipts = row_count;

  v_counts := pg_catalog.jsonb_build_object(
    'shelf', v_shelf,
    'sessions', v_sessions,
    'receipts', v_receipts
  );

  insert into private_account.purge_state (id, last_run_at, last_source, last_counts)
  values (true, v_now, p_source, v_counts)
  on conflict (id) do update
    set last_run_at = excluded.last_run_at,
        last_source = excluded.last_source,
        last_counts = excluded.last_counts;

  return v_counts || pg_catalog.jsonb_build_object('ranAt', v_now);
end;
$$;
revoke all on function private_account.purge_expired_rows(text) from public, anon, authenticated;

create or replace function public.mythseal_purge_expired()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last timestamptz;
begin
  -- Never queue behind a running purge, and run at most once an hour whoever calls.
  if not pg_catalog.pg_try_advisory_xact_lock(9242026, 1) then
    return pg_catalog.jsonb_build_object('ran', false);
  end if;
  select s.last_run_at into v_last from private_account.purge_state s where s.id;
  if v_last is not null and v_last > pg_catalog.now() - interval '1 hour' then
    return pg_catalog.jsonb_build_object('ran', false);
  end if;
  perform private_account.purge_expired_rows('worker');
  return pg_catalog.jsonb_build_object('ran', true);
end;
$$;
revoke all on function public.mythseal_purge_expired() from public, anon, authenticated;
-- Signed-in callers only: the Worker calls it with a player's token. Not anon, so the
-- public publishable key alone cannot reach a security-definer function that deletes rows.
grant execute on function public.mythseal_purge_expired() to authenticated;

-- Security definer so the job is recorded under the function owner (the migration owner),
-- never under a temporary login role that ran the migration.
create or replace function private_account.schedule_account_purge()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.to_regprocedure('cron.schedule(text,text,text)') is null then
    return pg_catalog.jsonb_build_object('scheduled', false, 'reason', 'pg_cron is not enabled');
  end if;
  -- Same job name replaces an existing schedule. The job runs as the function owner.
  execute 'select cron.schedule($1, $2, $3)'
    using 'mythseal-account-purge', '17 3 * * *', 'select private_account.purge_expired_rows(''cron'')';
  return pg_catalog.jsonb_build_object('scheduled', true, 'job', 'mythseal-account-purge', 'schedule', '17 3 * * *');
end;
$$;
revoke all on function private_account.schedule_account_purge() from public, anon, authenticated;

-- Best effort: a pg_cron permission problem must not block the rest of the push. The probe
-- (supabase/probes/account_catalogue.sql) reports whether the job exists.
do $$
declare
  v_result jsonb;
begin
  v_result := private_account.schedule_account_purge();
  raise notice 'mythseal account purge schedule: %', v_result;
exception
  when others then
    raise warning 'mythseal account purge was not scheduled (%); fix pg_cron access, then run: select private_account.schedule_account_purge();', sqlerrm;
end $$;

notify pgrst, 'reload schema';
