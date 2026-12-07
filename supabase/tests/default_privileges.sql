-- TEST ONLY: 20261213000000_default_privileges.sql (config check D2), plus a catalogue-wide
-- guard over every account object. bootstrap.sql models hosted Supabase's auto-expose
-- defaults for objects created in public. Rolled back.
begin;

-- 1. Catalogue-wide guard (runs over whatever the migrations created, so a future migration
--    that forgets a revoke fails here, not on the hosted project).
do $$
declare
  rec record;
begin
  -- Every function in public: pinned search_path, no PUBLIC execute, anon only on the allowlist.
  for rec in
    select p.oid, p.oid::regprocedure::text as sig, p.proname, p.proconfig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
  loop
    if rec.proconfig is null or not ('search_path=""' = any (rec.proconfig)) then
      raise exception '% does not pin search_path', rec.sig;
    end if;
    if has_function_privilege('public', rec.oid, 'EXECUTE') then
      raise exception '% is executable by PUBLIC', rec.sig;
    end if;
    if has_function_privilege('anon', rec.oid, 'EXECUTE')
       and rec.proname not in ('mythseal_health', 'mythseal_db_usage', 'mythseal_deletion_status', 'mythseal_purge_expired') then
      raise exception '% is executable by anon', rec.sig;
    end if;
  end loop;

  -- No table, view or sequence in public is reachable by clients.
  for rec in
    select c.oid, c.oid::regclass::text as rel, c.relkind
      from pg_class c
     where c.relnamespace = 'public'::regnamespace
       and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  loop
    if (rec.relkind = 'S' and (has_sequence_privilege('anon', rec.oid, 'USAGE,SELECT,UPDATE')
                               or has_sequence_privilege('authenticated', rec.oid, 'USAGE,SELECT,UPDATE')))
       or (rec.relkind <> 'S' and (has_table_privilege('anon', rec.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                                   or has_table_privilege('authenticated', rec.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))) then
      raise exception '% in public is reachable by clients', rec.rel;
    end if;
  end loop;

  -- Private account schemas: no client usage, every table with RLS and no client rights,
  -- no function callable by clients or PUBLIC.
  for rec in select n.oid, n.nspname from pg_namespace n where n.nspname in ('private_backup', 'private_account') loop
    if has_schema_privilege('anon', rec.oid, 'USAGE') or has_schema_privilege('authenticated', rec.oid, 'USAGE') then
      raise exception 'Schema % usable by clients', rec.nspname;
    end if;
  end loop;
  for rec in
    select c.oid, c.oid::regclass::text as rel, c.relkind, c.relrowsecurity
      from pg_class c
     where c.relnamespace in ('private_backup'::regnamespace, 'private_account'::regnamespace)
       and c.relkind in ('r', 'p', 'S')
  loop
    if rec.relkind <> 'S' and not rec.relrowsecurity then
      raise exception 'RLS is off on %', rec.rel;
    end if;
    if (rec.relkind = 'S' and (has_sequence_privilege('anon', rec.oid, 'USAGE,SELECT,UPDATE')
                               or has_sequence_privilege('authenticated', rec.oid, 'USAGE,SELECT,UPDATE')))
       or (rec.relkind <> 'S' and (has_table_privilege('anon', rec.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                                   or has_table_privilege('authenticated', rec.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))) then
      raise exception '% is reachable by clients', rec.rel;
    end if;
  end loop;
  for rec in
    select p.oid, p.oid::regprocedure::text as sig
      from pg_proc p
     where p.pronamespace in ('private_backup'::regnamespace, 'private_account'::regnamespace)
  loop
    if has_function_privilege('public', rec.oid, 'EXECUTE')
       or has_function_privilege('anon', rec.oid, 'EXECUTE')
       or has_function_privilege('authenticated', rec.oid, 'EXECUTE') then
      raise exception '% is callable by clients', rec.sig;
    end if;
  end loop;
end $$;

-- 2. The hosted auto-expose defaults for public are gone.
do $$
declare
  v_owner oid := (select oid from pg_roles where rolname = current_user);
begin
  if exists (
    select 1
      from pg_default_acl d
      cross join lateral aclexplode(d.defaclacl) a
     where d.defaclrole = v_owner
       and d.defaclnamespace = 'public'::regnamespace
       and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
  ) then
    raise exception 'public default privileges still grant to anon/authenticated';
  end if;
end $$;

-- 3. New objects in public get no explicit client grants.
create table public.d2_probe_table (id integer primary key);
create sequence public.d2_probe_sequence;
create function public.d2_probe_function() returns integer language sql as $$ select 1 $$;

do $$ begin
  if has_table_privilege('anon', 'public.d2_probe_table', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     or has_table_privilege('authenticated', 'public.d2_probe_table', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
    raise exception 'New public table exposed to clients';
  end if;
  if has_sequence_privilege('anon', 'public.d2_probe_sequence', 'USAGE,SELECT,UPDATE')
     or has_sequence_privilege('authenticated', 'public.d2_probe_sequence', 'USAGE,SELECT,UPDATE') then
    raise exception 'New public sequence exposed to clients';
  end if;
  if exists (
    select 1
      from pg_proc p
      cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     where p.oid = 'public.d2_probe_function()'::regprocedure
       and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
  ) then
    raise exception 'New public function carries explicit anon/authenticated grants';
  end if;
end $$;

-- The standard migration pattern (revoke from public, grant to one role) leaves exactly that role.
revoke all on function public.d2_probe_function() from public, anon, authenticated;
grant execute on function public.d2_probe_function() to authenticated;
do $$ begin
  if has_function_privilege('anon', 'public.d2_probe_function()', 'EXECUTE') then
    raise exception 'Revoked function still executable by anon';
  end if;
  if not has_function_privilege('authenticated', 'public.d2_probe_function()', 'EXECUTE') then
    raise exception 'Explicit grant on a new function did not apply';
  end if;
end $$;

-- 4. Explicit grants made by earlier migrations are unchanged.
do $$ begin
  if not has_function_privilege('anon', 'public.mythseal_health()', 'EXECUTE')
     or not has_function_privilege('anon', 'public.mythseal_db_usage()', 'EXECUTE')
     or not has_function_privilege('anon', 'public.mythseal_deletion_status(text)', 'EXECUTE') then
    raise exception 'Anon grants on health/db_usage/deletion_status were lost';
  end if;
  if not has_function_privilege('authenticated', 'public.mythseal_backup_write(bigint,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_backup_v3_write(bigint,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_backup_v3_replace(bigint,jsonb,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mythseal_shelf_list()', 'EXECUTE') then
    raise exception 'Authenticated backup/shelf grants were lost';
  end if;
end $$;

select 'default_privileges: no auto-exposure in public; every account object holds only its explicit grants' as result;
rollback;
