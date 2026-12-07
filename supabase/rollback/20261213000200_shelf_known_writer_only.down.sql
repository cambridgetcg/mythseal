-- Down-migration for 20261213000200_shelf_known_writer_only.sql (config check M10).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000200_shelf_known_writer_only.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Restores the 20261212000000 body of mutate_journey_v3, which also shelves a copy whose
-- writer session is unknown (NULL). No table is touched.

do $$ begin
  if pg_catalog.to_regclass('private_backup.journey_shelf') is null then
    raise exception 'Refusing: 20261212000000_account_controls objects are missing; nothing to restore';
  end if;
end $$;

create or replace function private_backup.mutate_journey_v3(p_expected_revision bigint, p_snapshot jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  previous_revision bigint;
  old_snapshot jsonb;
  old_session uuid;
  old_writer_code text;
  old_bytes integer;
  used_bytes bigint;
  result jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision >= 9007199254740991 then
    raise exception using errcode = '22023', message = 'Invalid revision';
  end if;
  if p_snapshot is not null and not private_backup.valid_snapshot_v3(p_snapshot) then
    raise exception using errcode = '22023', message = 'Invalid offline snapshot';
  end if;

  -- Same advisory key 9232026 shared with shelf_put.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 9232026));

  select j.revision, j.snapshot, j.writer_session, j.writer_code
    into previous_revision, old_snapshot, old_session, old_writer_code
    from private_backup.journeys_v3 j
   where j.user_id = actor
     for update;

  if coalesce(previous_revision, 0) <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'Cloud revision changed';
  end if;

  -- Cross-session replace shelves the overwritten non-null copy atomically;
  -- routine same-session backups and tombstones (p_snapshot is null) never shelve.
  if old_snapshot is not null and p_snapshot is not null and old_session is distinct from v_session then
    perform private_backup.purge_expired_shelf(actor);
    old_bytes := pg_catalog.octet_length(old_snapshot::text);
    select coalesce(sum(s.bytes), 0)
      into used_bytes
      from private_backup.journey_shelf s
     where s.user_id = actor
       and s.expires_at > pg_catalog.now();
    if used_bytes + old_bytes > 8388608 then
      raise exception using errcode = 'MS409', message = 'Shelf budget exceeded';
    end if;
    insert into private_backup.journey_shelf (
      user_id, format, snapshot, bytes, reason, source_revision, writer_code
    ) values (
      actor, 3, old_snapshot, old_bytes, 'replaced', previous_revision, old_writer_code
    );
  end if;

  -- Clear writer_platform/writer_code here; mythseal_backup_v3_replace sets them
  -- in the same transaction so older Workers leave them null ("an older version").
  insert into private_backup.journeys_v3 as j (
    user_id, snapshot, revision, updated_at, writer_session, writer_platform, writer_code
  ) values (
    actor, p_snapshot, p_expected_revision + 1, pg_catalog.clock_timestamp(), v_session, null, null
  )
  on conflict (user_id) do update
    set snapshot = excluded.snapshot,
        revision = excluded.revision,
        updated_at = excluded.updated_at,
        writer_session = excluded.writer_session,
        writer_platform = null,
        writer_code = null
  returning pg_catalog.jsonb_build_object(
    'revision', j.revision,
    'updatedAt', j.updated_at,
    'snapshot', j.snapshot
  ) into result;

  return result;
end;
$$;
revoke all on function private_backup.mutate_journey_v3(bigint, jsonb) from public, anon, authenticated;
