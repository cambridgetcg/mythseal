-- TEST ONLY: 20261213000300_db_usage_disk_limit.sql (config check D1). Rolled back.
begin;

do $$ begin
  if has_table_privilege('anon', 'private_account.db_usage_limit', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'private_account.db_usage_limit', 'SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'db_usage_limit exposed to clients';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private_account.db_usage_limit'::regclass) then
    raise exception 'RLS missing on db_usage_limit';
  end if;
  if not has_function_privilege('anon', 'public.mythseal_db_usage()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_db_usage()', 'EXECUTE') then
    raise exception 'db_usage lost its anon/authenticated grant';
  end if;
  if has_function_privilege('public', 'public.mythseal_db_usage()', 'EXECUTE') then
    raise exception 'db_usage executable by PUBLIC';
  end if;
end $$;

create temporary table d1_expected on commit drop as
select
  pg_database_size(current_database()) as size_bytes,
  least(100, greatest(0, round(pg_database_size(current_database())::numeric * 100 / 8589934592)::integer)) as pro_percent,
  least(100, greatest(0, round(pg_database_size(current_database())::numeric * 100 / 104857600)::integer)) as small_percent;
grant select on d1_expected to anon;

-- 1. No row: the 8 GiB default, unchanged from 20261210000000.
set local role anon;
do $$
declare
  u jsonb := public.mythseal_db_usage();
begin
  if u <> jsonb_build_object('percent', (select pro_percent from d1_expected)) then
    raise exception 'Default basis changed: % vs %', u, (select pro_percent from d1_expected);
  end if;
  if (select count(*) from jsonb_object_keys(u)) <> 1 then
    raise exception 'db_usage must return only the percent: %', u;
  end if;
end $$;
reset role;

-- 2. An owner-set basis is used (smallest allowed basis, so the test database shows a non-zero percent).
insert into private_account.db_usage_limit (disk_bytes, note) values (104857600, 'test basis');
set local role anon;
do $$
declare
  u jsonb := public.mythseal_db_usage();
begin
  -- The insert above can grow the database past a rounding line, so accept the percent measured
  -- before it or the one measured now (the test database sits near 0.5% boundaries of 100 MiB).
  if (u ->> 'percent')::integer not in (
    (select small_percent from d1_expected),
    least(100, greatest(0, round(pg_database_size(current_database())::numeric * 100 / 104857600)::integer))
  ) then
    raise exception 'Owner basis ignored: % vs %', u, (select small_percent from d1_expected);
  end if;
  if (select small_percent from d1_expected) = (select pro_percent from d1_expected) then
    raise exception 'Test cannot tell the two bases apart (database size %)', (select size_bytes from d1_expected);
  end if;
end $$;
reset role;

-- 3. The upsert documented in the migration replaces the single row.
insert into private_account.db_usage_limit (disk_bytes, note) values (524288000, 'Free plan: 500 MB database-size quota')
on conflict (id) do update set disk_bytes = excluded.disk_bytes, note = excluded.note, updated_at = now();
do $$ begin
  if (select count(*) from private_account.db_usage_limit) <> 1
     or (select disk_bytes from private_account.db_usage_limit) <> 524288000 then
    raise exception 'Upsert did not keep exactly one row';
  end if;
end $$;

-- 4. Nonsense bases and a second row are refused.
do $$ begin
  begin
    update private_account.db_usage_limit set disk_bytes = 0;
    raise exception 'Zero basis accepted';
  exception when check_violation then null; end;
  begin
    insert into private_account.db_usage_limit (id, disk_bytes) values (false, 2147483648);
    raise exception 'Second row accepted';
  exception when check_violation then null; end;
end $$;

-- 5. Removing the row returns to the default.
delete from private_account.db_usage_limit;
set local role anon;
do $$ begin
  if (public.mythseal_db_usage() ->> 'percent')::integer <> (select pro_percent from d1_expected) then
    raise exception 'Default basis not restored after delete';
  end if;
end $$;
reset role;

select 'db_usage_disk_limit: owner-set basis, 8 GiB default, percent-only reply, private table' as result;
rollback;
