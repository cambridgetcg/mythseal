-- Down-migration for 20261212000000_account_controls.sql (design §8 M5b).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261212000000_account_controls.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Allowed only while the Phase 4 objects are unused (design §5.3 "Rolling these back"):
-- no shelf copy, no session-registry row and no v3 row carrying a writer session or
-- label. Once any exists, fix forward instead. Roll back every newer migration first.
-- Restores the 20260923000000 bodies of mutate_journey_v3 and mythseal_backup_v3_read,
-- so older Workers keep writing v3 exactly as before Phase 4.

do $$ begin
  if pg_catalog.to_regprocedure('public.mythseal_session_end(text)') is not null
     or pg_catalog.to_regclass('private_account.purge_state') is not null
     or pg_catalog.to_regprocedure('private_account.purge_expired_rows(text)') is not null
     or exists (select 1 from pg_catalog.pg_proc
                 where oid = pg_catalog.to_regprocedure('private_backup.mutate_journey_v3(bigint,jsonb)')
                   and prosrc like '%old_session is not null%') then
    raise exception 'Refusing: roll back the 20261213 migrations that use these objects first';
  end if;
  if pg_catalog.to_regclass('private_backup.journey_shelf') is null
     or pg_catalog.to_regclass('private_account.sessions') is null then
    raise exception 'Refusing: 20261212000000_account_controls is not applied';
  end if;
end $$;

lock table private_backup.journey_shelf, private_account.sessions, private_backup.journeys_v3
  in access exclusive mode;

do $$ begin
  if exists (select 1 from private_backup.journey_shelf) then
    raise exception 'Refusing: private_backup.journey_shelf is not empty; fix forward instead';
  end if;
  if exists (select 1 from private_account.sessions) then
    raise exception 'Refusing: private_account.sessions is not empty; fix forward instead';
  end if;
  if exists (select 1 from private_backup.journeys_v3
              where writer_session is not null or writer_platform is not null or writer_code is not null) then
    raise exception 'Refusing: v3 rows already carry writer sessions or labels; fix forward instead';
  end if;
end $$;

create or replace function private_backup.mutate_journey_v3(p_expected_revision bigint, p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  previous_revision bigint;
  result jsonb;
begin
  if actor is null then raise exception using errcode = '42501', message = 'Sign-in required'; end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991 then
    raise exception using errcode = '22023', message = 'Invalid revision';
  end if;
  if p_snapshot is not null and not private_backup.valid_snapshot_v3(p_snapshot) then
    raise exception using errcode = '22023', message = 'Invalid offline snapshot';
  end if;
  -- Serialize even the first insert. Row locks alone cannot lock a missing row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 9232026));
  select j.revision into previous_revision from private_backup.journeys_v3 j where j.user_id = actor for update;
  if coalesce(previous_revision, 0) <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'Cloud revision changed';
  end if;
  insert into private_backup.journeys_v3 as j (user_id, snapshot, revision, updated_at)
    values (actor, p_snapshot, p_expected_revision + 1, pg_catalog.clock_timestamp())
    on conflict (user_id) do update set snapshot = excluded.snapshot,
      revision = excluded.revision, updated_at = excluded.updated_at
    returning pg_catalog.jsonb_build_object('revision', j.revision, 'updatedAt', j.updated_at, 'snapshot', j.snapshot) into result;
  return result;
end
$$;
revoke all on function private_backup.mutate_journey_v3(bigint, jsonb) from public, anon, authenticated;

create or replace function public.mythseal_backup_v3_read()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  result jsonb;
begin
  if actor is null then raise exception using errcode = '42501', message = 'Sign-in required'; end if;
  select pg_catalog.jsonb_build_object('revision', j.revision, 'updatedAt', j.updated_at, 'snapshot', j.snapshot)
    into result from private_backup.journeys_v3 j where j.user_id = actor;
  return result;
end
$$;
revoke all on function public.mythseal_backup_v3_read() from public, anon, authenticated;
grant execute on function public.mythseal_backup_v3_read() to authenticated;

drop function if exists public.mythseal_backup_v3_replace(bigint, jsonb, text, text);
drop function if exists public.mythseal_backup_formats();
drop function if exists public.mythseal_session_touch(text, text);
drop function if exists public.mythseal_session_list();
drop function if exists public.mythseal_session_revoke(uuid);
drop function if exists public.mythseal_shelf_put(smallint, jsonb, uuid, text);
drop function if exists public.mythseal_shelf_list();
drop function if exists public.mythseal_shelf_get(bigint);
drop function if exists public.mythseal_shelf_delete(bigint);
drop function if exists private_backup.purge_expired_shelf(uuid);
drop function if exists private_account.purge_stale_sessions(uuid);
drop function if exists private_backup.current_jwt_session();

drop table private_backup.journey_shelf;
drop table private_account.sessions;
alter table private_backup.journeys_v3
  drop column writer_platform,
  drop column writer_code,
  drop column writer_session;

notify pgrst, 'reload schema';
