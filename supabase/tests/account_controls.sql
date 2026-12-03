-- Phase 4 Account Controls SQL verification (sessions, shelf, auto-shelving,
-- older-Worker shelving, 8 MiB shelf budget, formatsWithData, and delete cascade).
begin;

insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  ('de73b050-00b6-4f47-966c-abcd00000021', 'authenticated', 'authenticated', 'controls-a@example.invalid', now(), now()),
  ('de73b050-00b6-4f47-966c-abcd00000022', 'authenticated', 'authenticated', 'controls-b@example.invalid', now(), now());

insert into auth.sessions (id, user_id)
values
  ('11111111-1111-4111-8111-111111111111', 'de73b050-00b6-4f47-966c-abcd00000021'),
  ('22222222-2222-4222-8222-222222222222', 'de73b050-00b6-4f47-966c-abcd00000021'),
  ('33333333-3333-4333-8333-333333333333', 'de73b050-00b6-4f47-966c-abcd00000022');

-- Verify RLS and strict privilege isolation.
do $$ begin
  if has_table_privilege('authenticated', 'private_account.sessions', 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'sessions table exposed'; end if;
  if has_table_privilege('authenticated', 'private_backup.journey_shelf', 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'journey_shelf exposed'; end if;
  if has_function_privilege('anon', 'public.mythseal_session_list()', 'EXECUTE') then raise exception 'session_list exposed to anon'; end if;
  if has_function_privilege('anon', 'public.mythseal_shelf_list()', 'EXECUTE') then raise exception 'shelf_list exposed to anon'; end if;
  if has_function_privilege('anon', 'public.mythseal_backup_formats()', 'EXECUTE') then raise exception 'backup_formats exposed to anon'; end if;
  if not (select relrowsecurity from pg_class where oid = 'private_account.sessions'::regclass) then raise exception 'RLS missing on sessions'; end if;
  if not (select relrowsecurity from pg_class where oid = 'private_backup.journey_shelf'::regclass) then raise exception 'RLS missing on journey_shelf'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000021', true);
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000021","session_id":"11111111-1111-4111-8111-111111111111"}', true);

do $$
declare
  v1_snap jsonb := '{"format":"mythseal.offline-journey","version":1,"profile":{"version":3,"pending":null,"marker":"v1"}}';
  v3_a jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null,"marker":"s1-a"}}';
  v3_b jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null,"marker":"s1-b"}}';
  v3_c jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null,"marker":"s2-c"}}';
  v3_d jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null,"marker":"old-worker"}}';
  res jsonb;
  shelf jsonb;
  put1 jsonb;
  put2 jsonb;
  item jsonb;
  sess jsonb;
begin
  -- 1. Empty formats list initially; grows to [1, 3] after writes.
  if public.mythseal_backup_formats() <> '[]'::jsonb then raise exception 'Expected empty formats'; end if;
  perform public.mythseal_backup_write(0, v1_snap);
  res := public.mythseal_backup_v3_replace(0, v3_a, 'ios', 'iphone');
  if res ->> 'writerPlatform' <> 'ios' or res ->> 'writerCode' <> 'iphone' then
    raise exception 'Writer labels missing on replace: %', res;
  end if;
  if public.mythseal_backup_formats() <> '[1, 3]'::jsonb then
    raise exception 'Expected formats [1, 3], got %', public.mythseal_backup_formats();
  end if;

  -- 2. Routine backup from the SAME session does NOT shelve.
  perform public.mythseal_backup_v3_replace(1, v3_b, 'ios', 'iphone');
  shelf := public.mythseal_shelf_list();
  if jsonb_array_length(shelf -> 'items') <> 0 then
    raise exception 'Same-session backup should not shelve: %', shelf;
  end if;

  -- 3. Touch session 1, then switch to session 2 and replace -> MUST shelve s1-b atomically!
  res := public.mythseal_session_touch('ios', 'iphone');
  if res ->> 'revoked' <> 'false' then raise exception 'Fresh session marked revoked'; end if;

  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000021","session_id":"22222222-2222-4222-8222-222222222222"}', true);
  perform public.mythseal_session_touch('web', 'safari-mac');
  perform public.mythseal_backup_v3_replace(2, v3_c, 'web', 'safari-mac');

  shelf := public.mythseal_shelf_list();
  if jsonb_array_length(shelf -> 'items') <> 1 then
    raise exception 'Cross-session replace did not shelve old copy: %', shelf;
  end if;
  item := public.mythseal_shelf_get((shelf #>> '{items,0,id}')::bigint);
  if item #>> '{snapshot,profile,marker}' <> 's1-b' or item ->> 'writerCode' <> 'iphone' or item ->> 'reason' <> 'replaced' then
    raise exception 'Unexpected shelved copy: %', item;
  end if;

  -- 4. Older Worker (no session_id claim, calls mythseal_backup_v3_write) STILL shelves s2-c and clears writer labels!
  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000021"}', true);
  perform public.mythseal_backup_v3_write(3, v3_d);
  shelf := public.mythseal_shelf_list();
  if jsonb_array_length(shelf -> 'items') <> 2 then
    raise exception 'Older Worker write did not shelve previous session copy: %', shelf;
  end if;
  res := public.mythseal_backup_v3_read();
  if res ? 'writerPlatform' or res ? 'writerCode' then
    raise exception 'Older Worker write must clear writer labels: %', res;
  end if;

  -- 5. Tombstone (delete) NEVER shelves.
  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000021","session_id":"22222222-2222-4222-8222-222222222222"}', true);
  perform public.mythseal_backup_v3_delete(4);
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 2 then
    raise exception 'Tombstone unexpectedly added a shelf row';
  end if;

  -- 6. Idempotent shelf_put on (user_id, client_key) + format 1 support.
  put1 := public.mythseal_shelf_put(1::smallint, v1_snap, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'chooser');
  put2 := public.mythseal_shelf_put(1::smallint, v1_snap, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'chooser');
  if put1 ->> 'id' <> put2 ->> 'id' then
    raise exception 'Retried shelf_put created duplicate row: % vs %', put1, put2;
  end if;
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 3 then
    raise exception 'Expected 3 shelf items after idempotent put';
  end if;

  -- 7. Delete one shelf item cleanly.
  res := public.mythseal_shelf_delete((put1 ->> 'id')::bigint);
  if res ->> 'deleted' <> 'true' then raise exception 'shelf_delete failed'; end if;
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 2 then
    raise exception 'Expected 2 shelf items after delete';
  end if;

  -- 8. Session list shows both sessions, marking session 2 as current; revoke removes session 1 from auth.sessions!
  sess := public.mythseal_session_list();
  if jsonb_array_length(sess -> 'sessions') <> 2 then
    raise exception 'Expected 2 sessions, got %', sess;
  end if;
  res := public.mythseal_session_revoke('11111111-1111-4111-8111-111111111111'::uuid);
  if res ->> 'revoked' <> 'true' or res ->> 'pending' <> 'false' then
    raise exception 'Expected immediate revoke, got %', res;
  end if;
  if jsonb_array_length(public.mythseal_session_list() -> 'sessions') <> 1 then
    raise exception 'Revoked session still listed';
  end if;

  -- 9. Cross-account isolation: user A cannot revoke user B's session.
  begin
    perform public.mythseal_session_revoke('33333333-3333-4333-8333-333333333333'::uuid);
    raise exception 'Cross-account session revoke accepted';
  exception when sqlstate 'PT404' then null; end;

  -- 10. 8 MiB shelf budget enforced without evicting existing copies (raises MS409).
  perform public.mythseal_shelf_put(
    3::smallint,
    jsonb_set(v3_a, '{profile,pad}', to_jsonb(repeat('a', 3500000))),
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid,
    'chooser'
  );
  perform public.mythseal_shelf_put(
    3::smallint,
    jsonb_set(v3_a, '{profile,pad}', to_jsonb(repeat('b', 3500000))),
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'::uuid,
    'chooser'
  );
  begin
    perform public.mythseal_shelf_put(
      3::smallint,
      jsonb_set(v3_a, '{profile,pad}', to_jsonb(repeat('c', 2000000))),
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'::uuid,
      'chooser'
    );
    raise exception 'Shelf budget overflow was accepted';
  exception when sqlstate 'MS409' then null; end;
end $$;

-- 11. Deleting auth.users cascades private_account.sessions and private_backup.journey_shelf!
reset role;
do $$
declare
  v_count integer;
begin
  -- Verify session 1 was actually deleted from auth.sessions by revoke above.
  select count(*) into v_count from auth.sessions where id = '11111111-1111-4111-8111-111111111111';
  if v_count <> 0 then raise exception 'auth.sessions row was not deleted on revoke'; end if;

  delete from auth.users where id = 'de73b050-00b6-4f47-966c-abcd00000021';
  select count(*) into v_count from private_account.sessions where user_id = 'de73b050-00b6-4f47-966c-abcd00000021';
  if v_count <> 0 then raise exception 'sessions did not cascade on auth.users delete'; end if;
  select count(*) into v_count from private_backup.journey_shelf where user_id = 'de73b050-00b6-4f47-966c-abcd00000021';
  if v_count <> 0 then raise exception 'journey_shelf did not cascade on auth.users delete'; end if;
end $$;

select 'account_controls: sessions, revoke, shelf, 8 MiB budget, cross-session & older-Worker shelving, formatsWithData, and cascade passed' as result;
rollback;
