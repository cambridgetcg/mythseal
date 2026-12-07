-- Down-migration for 20261213000000_default_privileges.sql (config check D2).
-- Run only as described in supabase/rollback/README.md, inside ONE transaction:
--   psql "<connection string without password>" -X -v ON_ERROR_STOP=1 --single-transaction \
--     -f supabase/rollback/20261213000000_default_privileges.down.sql
-- This file has no begin/commit of its own. Any refusal below aborts the whole
-- transaction before anything is dropped. Afterwards, mark the version reverted (README).
do $$ begin
  if pg_catalog.now() = pg_catalog.statement_timestamp() then
    raise exception 'Refusing: run this file inside one transaction (psql --single-transaction)';
  end if;
end $$;
set local lock_timeout = '4s';

-- Restores hosted Supabase's auto-expose defaults for objects the migration owner creates
-- in public (as read on staging, 2026-12-04): full rights for anon and authenticated on
-- new tables and sequences, EXECUTE on new functions. Existing objects are unaffected.
-- This re-opens the D2 hazard; it exists so a full rollback can restore the catalogue
-- exactly. There is no other reason to run it.

do $$
declare
  v_role text;
begin
  for v_role in
    select distinct r.rolname
      from pg_catalog.pg_roles r
     where r.rolname in ('postgres', current_user)
  loop
    if not pg_catalog.pg_has_role(current_user, v_role, 'MEMBER') then
      raise exception 'Refusing: % cannot change default privileges for %', current_user, v_role;
    end if;
    execute pg_catalog.format('alter default privileges for role %I in schema public grant all on tables to anon, authenticated', v_role);
    execute pg_catalog.format('alter default privileges for role %I in schema public grant all on sequences to anon, authenticated', v_role);
    execute pg_catalog.format('alter default privileges for role %I in schema public grant execute on functions to anon, authenticated', v_role);
  end loop;
end $$;
