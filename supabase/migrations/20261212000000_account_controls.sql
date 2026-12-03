-- Phase 4 Account Controls: session registry, writer labels, 30-day shelf,
-- cross-session auto-shelving, and backup formats inventory
-- (PLATFORM-AUTH-DESIGN-2026-12.md §4.6, §5.2, §5.3, §5.4).
-- Apply BEFORE deploying a Phase 4 Worker; forward-fix only once in use.

create schema if not exists private_account;
revoke all on schema private_account from public, anon, authenticated;

-- 1. Session registry (display labels only; never authorizes capabilities per I9).
create table if not exists private_account.sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_platform text not null check (display_platform in ('web', 'ios', 'android', 'desktop')),
  device_code text not null check (device_code ~ '^[a-z0-9-]{1,24}$'),
  created_at timestamptz not null default pg_catalog.now(),
  last_seen_at timestamptz not null default pg_catalog.now(),
  revoke_requested_at timestamptz
);

create index if not exists sessions_user_id_idx
  on private_account.sessions (user_id, last_seen_at desc);

revoke all on table private_account.sessions from public, anon, authenticated;
alter table private_account.sessions enable row level security;

-- 2. Writer columns on private_backup.journeys_v3.
alter table private_backup.journeys_v3
  add column if not exists writer_platform text check (writer_platform in ('web', 'ios', 'android', 'desktop')),
  add column if not exists writer_code text check (writer_code ~ '^[a-z0-9-]{1,24}$'),
  add column if not exists writer_session uuid;

-- 3. 30-day journey shelf (8 MiB per-user budget, never evicts early).
create table if not exists private_backup.journey_shelf (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  format smallint not null check (format in (1, 3)),
  snapshot jsonb not null check (
    case format
      when 1 then private_backup.valid_snapshot(snapshot)
      else private_backup.valid_snapshot_v3(snapshot)
    end
  ),
  bytes integer not null check (bytes > 0 and bytes <= 4194304),
  reason text not null check (reason in ('replaced', 'chooser', 'first_sign_in')),
  client_key uuid,
  source_revision bigint,
  writer_code text check (writer_code is null or writer_code ~ '^[a-z0-9-]{1,24}$'),
  shelved_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null default (pg_catalog.now() + interval '30 days'),
  unique (user_id, client_key)
);

create index if not exists journey_shelf_user_expires_idx
  on private_backup.journey_shelf (user_id, expires_at);

revoke all on table private_backup.journey_shelf from public, anon, authenticated;
alter table private_backup.journey_shelf enable row level security;

-- Internal helpers (revoked from public/anon/authenticated).
create or replace function private_backup.current_jwt_session()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_raw text;
begin
  v_raw := coalesce(auth.jwt() ->> 'session_id', '');
  if v_raw ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return v_raw::uuid;
  end if;
  return null;
end;
$$;
revoke all on function private_backup.current_jwt_session() from public, anon, authenticated;

create or replace function private_backup.purge_expired_shelf(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private_backup.journey_shelf
   where user_id = p_user_id
     and expires_at <= pg_catalog.now();
$$;
revoke all on function private_backup.purge_expired_shelf(uuid) from public, anon, authenticated;

create or replace function private_account.purge_stale_sessions(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private_account.sessions
   where user_id = p_user_id
     and last_seen_at < pg_catalog.now() - interval '90 days';
$$;
revoke all on function private_account.purge_stale_sessions(uuid) from public, anon, authenticated;

-- 4. Update mutate_journey_v3 IN PLACE (exact same signature so older Workers
--    also trigger cross-session auto-shelving under advisory lock 9232026).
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

-- 5. Update v3 read to include optional writer labels when present (preserving exact
--    legacy JSON keys when writer columns are null).
create or replace function public.mythseal_backup_v3_read()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  rec record;
  result jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  select j.revision, j.updated_at, j.snapshot, j.writer_platform, j.writer_code
    into rec
    from private_backup.journeys_v3 j
   where j.user_id = actor;
  if not found then
    return null;
  end if;
  result := pg_catalog.jsonb_build_object(
    'revision', rec.revision,
    'updatedAt', rec.updated_at,
    'snapshot', rec.snapshot
  );
  if rec.writer_platform is not null then
    result := result || pg_catalog.jsonb_build_object('writerPlatform', rec.writer_platform);
  end if;
  if rec.writer_code is not null then
    result := result || pg_catalog.jsonb_build_object('writerCode', rec.writer_code);
  end if;
  return result;
end;
$$;

-- 6. Writer-labelled v3 replace RPC (used by both web and native Phase 4+ Workers).
create or replace function public.mythseal_backup_v3_replace(
  p_expected_revision bigint,
  p_snapshot jsonb,
  p_writer_platform text,
  p_writer_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  result jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_snapshot is null then
    raise exception using errcode = '22023', message = 'Snapshot required';
  end if;
  if p_writer_platform is null or p_writer_platform not in ('web', 'ios', 'android', 'desktop') then
    raise exception using errcode = '22023', message = 'Invalid writer platform';
  end if;
  if p_writer_code is null or p_writer_code !~ '^[a-z0-9-]{1,24}$' then
    raise exception using errcode = '22023', message = 'Invalid writer code';
  end if;

  result := private_backup.mutate_journey_v3(p_expected_revision, p_snapshot);

  update private_backup.journeys_v3
     set writer_platform = p_writer_platform,
         writer_code = p_writer_code
   where user_id = actor;

  return result || pg_catalog.jsonb_build_object(
    'writerPlatform', p_writer_platform,
    'writerCode', p_writer_code
  );
end;
$$;

-- 7. Formats holding a non-null copy for the caller (format-skew check, §5.4).
create or replace function public.mythseal_backup_formats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  formats integer[] := array[]::integer[];
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if exists (select 1 from private_backup.journeys where user_id = actor and snapshot is not null) then
    formats := pg_catalog.array_append(formats, 1);
  end if;
  if exists (select 1 from private_backup.journeys_v2 where user_id = actor and snapshot is not null) then
    formats := pg_catalog.array_append(formats, 2);
  end if;
  if exists (select 1 from private_backup.journeys_v3 where user_id = actor and snapshot is not null) then
    formats := pg_catalog.array_append(formats, 3);
  end if;
  return pg_catalog.to_jsonb(formats);
end;
$$;

-- 8. Session registry RPCs (own rows only).
create or replace function public.mythseal_session_touch(
  p_platform text,
  p_device_code text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  v_revoked_at timestamptz;
begin
  if actor is null or v_session is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_platform is null or p_platform not in ('web', 'ios', 'android', 'desktop') then
    raise exception using errcode = '22023', message = 'Invalid platform';
  end if;
  if p_device_code is null or p_device_code !~ '^[a-z0-9-]{1,24}$' then
    raise exception using errcode = '22023', message = 'Invalid device code';
  end if;

  perform private_account.purge_stale_sessions(actor);

  insert into private_account.sessions (
    session_id, user_id, display_platform, device_code, created_at, last_seen_at
  ) values (
    v_session, actor, p_platform, p_device_code, pg_catalog.now(), pg_catalog.now()
  )
  on conflict (session_id) do update
    set display_platform = excluded.display_platform,
        device_code = excluded.device_code,
        last_seen_at = pg_catalog.now()
  where private_account.sessions.user_id = actor
  returning revoke_requested_at into v_revoked_at;

  if not found then
    raise exception using errcode = '42501', message = 'Session ownership mismatch';
  end if;

  return pg_catalog.jsonb_build_object('revoked', v_revoked_at is not null);
end;
$$;

create or replace function public.mythseal_session_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_session uuid := private_backup.current_jwt_session();
  v_items jsonb;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;

  perform private_account.purge_stale_sessions(actor);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', s.session_id,
        'platform', s.display_platform,
        'device', s.device_code,
        'createdAt', s.created_at,
        'lastSeenAt', s.last_seen_at,
        'current', (v_session is not null and s.session_id = v_session)
      )
      order by s.last_seen_at desc, s.created_at desc
    ),
    '[]'::jsonb
  )
    into v_items
    from private_account.sessions s
   where s.user_id = actor
     and s.revoke_requested_at is null;

  return pg_catalog.jsonb_build_object('sessions', v_items);
end;
$$;

create or replace function public.mythseal_session_revoke(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_pending boolean := false;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_session_id is null then
    raise exception using errcode = '22023', message = 'Session id required';
  end if;

  perform 1
    from private_account.sessions
   where session_id = p_session_id
     and user_id = actor;
  if not found then
    raise exception using errcode = 'PT404', message = 'Session not found';
  end if;

  begin
    delete from auth.sessions
     where id = p_session_id
       and user_id = actor;
  exception
    when insufficient_privilege or undefined_table then
      v_pending := true;
  end;

  if v_pending then
    update private_account.sessions
       set revoke_requested_at = coalesce(revoke_requested_at, pg_catalog.now())
     where session_id = p_session_id
       and user_id = actor;
  else
    delete from private_account.sessions
     where session_id = p_session_id
       and user_id = actor;
  end if;

  return pg_catalog.jsonb_build_object('revoked', true, 'pending', v_pending);
end;
$$;

-- 9. Shelf RPCs (idempotent on (user_id, client_key), 8 MiB budget under lock 9232026).
create or replace function public.mythseal_shelf_put(
  p_format smallint,
  p_snapshot jsonb,
  p_client_key uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_existing record;
  v_bytes integer;
  v_used bigint;
  v_id bigint;
  v_expires timestamptz;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_format is null or p_format not in (1, 3) then
    raise exception using errcode = '22023', message = 'Unsupported shelf format';
  end if;
  if p_client_key is null then
    raise exception using errcode = '22023', message = 'Client key required';
  end if;
  if p_reason is null or p_reason not in ('chooser', 'first_sign_in') then
    raise exception using errcode = '22023', message = 'Invalid shelf reason';
  end if;
  if p_snapshot is null then
    raise exception using errcode = '22023', message = 'Snapshot required';
  end if;
  if (p_format = 1 and not private_backup.valid_snapshot(p_snapshot))
     or (p_format = 3 and not private_backup.valid_snapshot_v3(p_snapshot)) then
    raise exception using errcode = '22023', message = 'Invalid offline snapshot';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 9232026));
  perform private_backup.purge_expired_shelf(actor);

  -- Idempotent retry on (user_id, client_key).
  select id, expires_at
    into v_existing
    from private_backup.journey_shelf
   where user_id = actor
     and client_key = p_client_key;
  if found then
    return pg_catalog.jsonb_build_object('id', v_existing.id, 'expiresAt', v_existing.expires_at);
  end if;

  v_bytes := pg_catalog.octet_length(p_snapshot::text);
  select coalesce(sum(s.bytes), 0)
    into v_used
    from private_backup.journey_shelf s
   where s.user_id = actor
     and s.expires_at > pg_catalog.now();
  if v_used + v_bytes > 8388608 then
    raise exception using errcode = 'MS409', message = 'Shelf budget exceeded';
  end if;

  insert into private_backup.journey_shelf (
    user_id, format, snapshot, bytes, reason, client_key
  ) values (
    actor, p_format, p_snapshot, v_bytes, p_reason, p_client_key
  )
  returning id, expires_at into v_id, v_expires;

  return pg_catalog.jsonb_build_object('id', v_id, 'expiresAt', v_expires);
end;
$$;

create or replace function public.mythseal_shelf_list()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  v_items jsonb;
  v_used bigint;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;

  perform private_backup.purge_expired_shelf(actor);

  select
    coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', s.id,
          'format', s.format,
          'bytes', s.bytes,
          'reason', s.reason,
          'writerCode', s.writer_code,
          'shelvedAt', s.shelved_at,
          'expiresAt', s.expires_at
        )
        order by s.shelved_at desc, s.id desc
      ),
      '[]'::jsonb
    ),
    coalesce(sum(s.bytes), 0)
    into v_items, v_used
    from private_backup.journey_shelf s
   where s.user_id = actor
     and s.expires_at > pg_catalog.now();

  return pg_catalog.jsonb_build_object('items', v_items, 'used', v_used, 'max', 8388608);
end;
$$;

create or replace function public.mythseal_shelf_get(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  rec record;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_id is null or p_id < 1 then
    raise exception using errcode = '22023', message = 'Invalid shelf id';
  end if;

  perform private_backup.purge_expired_shelf(actor);

  select s.id, s.format, s.bytes, s.reason, s.writer_code, s.shelved_at, s.expires_at, s.snapshot
    into rec
    from private_backup.journey_shelf s
   where s.id = p_id
     and s.user_id = actor
     and s.expires_at > pg_catalog.now();
  if not found then
    raise exception using errcode = 'PT404', message = 'Shelved copy not found';
  end if;

  return pg_catalog.jsonb_build_object(
    'id', rec.id,
    'format', rec.format,
    'bytes', rec.bytes,
    'reason', rec.reason,
    'writerCode', rec.writer_code,
    'shelvedAt', rec.shelved_at,
    'expiresAt', rec.expires_at,
    'snapshot', rec.snapshot
  );
end;
$$;

create or replace function public.mythseal_shelf_delete(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'Sign-in required';
  end if;
  if p_id is null or p_id < 1 then
    raise exception using errcode = '22023', message = 'Invalid shelf id';
  end if;

  delete from private_backup.journey_shelf
   where id = p_id
     and user_id = actor;
  if not found then
    raise exception using errcode = 'PT404', message = 'Shelved copy not found';
  end if;

  return pg_catalog.jsonb_build_object('deleted', true);
end;
$$;

-- Lock down execute grants strictly to authenticated (never public or anon).
revoke all on function public.mythseal_backup_v3_read() from public, anon, authenticated;
grant execute on function public.mythseal_backup_v3_read() to authenticated;

revoke all on function public.mythseal_backup_v3_replace(bigint, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.mythseal_backup_v3_replace(bigint, jsonb, text, text) to authenticated;

revoke all on function public.mythseal_backup_formats() from public, anon, authenticated;
grant execute on function public.mythseal_backup_formats() to authenticated;

revoke all on function public.mythseal_session_touch(text, text) from public, anon, authenticated;
grant execute on function public.mythseal_session_touch(text, text) to authenticated;

revoke all on function public.mythseal_session_list() from public, anon, authenticated;
grant execute on function public.mythseal_session_list() to authenticated;

revoke all on function public.mythseal_session_revoke(uuid) from public, anon, authenticated;
grant execute on function public.mythseal_session_revoke(uuid) to authenticated;

revoke all on function public.mythseal_shelf_put(smallint, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.mythseal_shelf_put(smallint, jsonb, uuid, text) to authenticated;

revoke all on function public.mythseal_shelf_list() from public, anon, authenticated;
grant execute on function public.mythseal_shelf_list() to authenticated;

revoke all on function public.mythseal_shelf_get(bigint) from public, anon, authenticated;
grant execute on function public.mythseal_shelf_get(bigint) to authenticated;

revoke all on function public.mythseal_shelf_delete(bigint) from public, anon, authenticated;
grant execute on function public.mythseal_shelf_delete(bigint) to authenticated;

notify pgrst, 'reload schema';
