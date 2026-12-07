-- TEST ONLY: 20261213000200_shelf_known_writer_only.sql (config check M10). Rolled back.
-- A v3 row saved before writer sessions were recorded (writer_session NULL) must not be
-- shelved by the next save; a known, different writer session still shelves.
begin;
insert into auth.users (id, aud, role, email, created_at, updated_at)
values ('de73b050-00b6-4f47-966c-abcd00000041', 'authenticated', 'authenticated', 'm10@example.invalid', now(), now());
insert into auth.sessions (id, user_id)
values
  ('41414141-4141-4141-8141-414141414141', 'de73b050-00b6-4f47-966c-abcd00000041'),
  ('42424242-4242-4242-8242-424242424242', 'de73b050-00b6-4f47-966c-abcd00000041');

-- A pre-20261212 v3 save: the row exists with writer_session NULL.
insert into private_backup.journeys_v3 (user_id, snapshot, revision, updated_at)
values (
  'de73b050-00b6-4f47-966c-abcd00000041',
  '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null,"marker":"legacy"}}',
  1,
  now()
);

do $$ begin
  if (select writer_session from private_backup.journeys_v3 where user_id = 'de73b050-00b6-4f47-966c-abcd00000041') is not null then
    raise exception 'Fixture should model a legacy row with no writer session';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'de73b050-00b6-4f47-966c-abcd00000041', true);
select set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000041","session_id":"41414141-4141-4141-8141-414141414141"}', true);

-- 1. The first save over a legacy row through an older Worker (v3_write) does not shelve.
do $$
declare
  base jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null}}';
  res jsonb;
  shelf jsonb;
begin
  res := public.mythseal_backup_v3_write(1, jsonb_set(base, '{profile,marker}', '"s1-first"'));
  if res ->> 'revision' <> '2' then raise exception 'Legacy overwrite failed: %', res; end if;
  shelf := public.mythseal_shelf_list();
  if jsonb_array_length(shelf -> 'items') <> 0 then
    raise exception 'Unknown-writer copy was shelved: %', shelf;
  end if;
end $$;

-- Model a second legacy row for the Phase 4 path.
reset role;
update private_backup.journeys_v3 set writer_session = null, writer_platform = null, writer_code = null
 where user_id = 'de73b050-00b6-4f47-966c-abcd00000041';
set local role authenticated;

do $$
declare
  base jsonb := '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null}}';
  res jsonb;
  shelf jsonb;
begin
  -- 2. The Phase 4 writer-labelled replace over a legacy row does not shelve either.
  perform public.mythseal_backup_v3_replace(2, jsonb_set(base, '{profile,marker}', '"s1-replace"'), 'web', 'safari-mac');
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 0 then
    raise exception 'Replace over an unknown writer shelved a copy';
  end if;

  -- 3. Same known session: no shelf.
  perform public.mythseal_backup_v3_replace(3, jsonb_set(base, '{profile,marker}', '"s1-again"'), 'web', 'safari-mac');
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 0 then
    raise exception 'Same-session save shelved a copy';
  end if;

  -- 4. A different known session still shelves the previous copy, labelled with its writer.
  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000041","session_id":"42424242-4242-4242-8242-424242424242"}', true);
  perform public.mythseal_backup_v3_replace(4, jsonb_set(base, '{profile,marker}', '"s2"'), 'ios', 'iphone');
  shelf := public.mythseal_shelf_list();
  if jsonb_array_length(shelf -> 'items') <> 1 then
    raise exception 'Cross-session save did not shelve: %', shelf;
  end if;
  res := public.mythseal_shelf_get((shelf #>> '{items,0,id}')::bigint);
  if res #>> '{snapshot,profile,marker}' <> 's1-again' or res ->> 'writerCode' <> 'safari-mac' or res ->> 'reason' <> 'replaced' then
    raise exception 'Unexpected shelved copy: %', res;
  end if;

  -- 5. A write without a session claim still shelves a copy from a known session.
  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000041"}', true);
  perform public.mythseal_backup_v3_write(5, jsonb_set(base, '{profile,marker}', '"no-session"'));
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 2 then
    raise exception 'Session-less overwrite of a known writer did not shelve';
  end if;

  -- 6. Tombstones never shelve.
  perform set_config('request.jwt.claims', '{"sub":"de73b050-00b6-4f47-966c-abcd00000041","session_id":"41414141-4141-4141-8141-414141414141"}', true);
  perform public.mythseal_backup_v3_delete(6);
  if jsonb_array_length(public.mythseal_shelf_list() -> 'items') <> 2 then
    raise exception 'Tombstone shelved a copy';
  end if;
end $$;
reset role;

select 'shelf_known_writer_only: legacy NULL-writer rows never shelve; known cross-session saves still do' as result;
rollback;
