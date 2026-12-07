-- Default privileges for future objects in public (Supabase configuration check
-- 2026-12-04, finding D2).
--
-- On hosted Supabase, pg_default_acl grants anon and authenticated full rights on every
-- new table, sequence and function that `postgres` creates in `public`. The
-- `auto_expose_new_tables = false` line in supabase/config.toml only affects the local
-- stack, and the SQL tests run on plain PostgreSQL, which has no such grants. A future
-- migration that forgot a revoke on a new public table would therefore be readable and
-- writable through PostgREST on staging and production while every local test passed.
--
-- This removes those per-schema grants for the migration owner (`postgres`, which owns
-- every account object on staging) and for the role running this file, if different.
-- Hosted projects then behave like the plain PostgreSQL the tests use:
--   * new public tables and sequences carry no client rights until a migration grants them;
--   * new functions keep PostgreSQL's built-in PUBLIC EXECUTE, which every migration here
--     revokes explicitly, and supabase/tests/default_privileges.sql now fails CI for any
--     public function still executable by PUBLIC, or any public table, sequence or private
--     object reachable by anon or authenticated.
-- Not done here: revoking the global PUBLIC EXECUTE default. That default is not
-- per-schema, so it would also strip EXECUTE from helper functions that the quarantined
-- Trading Post SQL relies on through PUBLIC; it needs explicit grants there first.
--
-- Existing objects and their explicit grants are untouched. Objects created by platform
-- roles (supabase_admin and others) are not affected; `postgres` cannot alter their
-- defaults. Idempotent. Rollback: supabase/rollback/.

do $$
declare
  v_role text;
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    raise exception 'Default-privileges migration expects the Supabase anon and authenticated roles';
  end if;

  for v_role in
    select distinct r.rolname
      from pg_catalog.pg_roles r
     where r.rolname in ('postgres', current_user)
  loop
    if not pg_catalog.pg_has_role(current_user, v_role, 'MEMBER') then
      raise exception 'Role % cannot change default privileges for %; run migrations as the project owner', current_user, v_role;
    end if;
    execute pg_catalog.format('alter default privileges for role %I in schema public revoke all on tables from anon, authenticated', v_role);
    execute pg_catalog.format('alter default privileges for role %I in schema public revoke all on sequences from anon, authenticated', v_role);
    execute pg_catalog.format('alter default privileges for role %I in schema public revoke all on functions from anon, authenticated', v_role);
  end loop;
end $$;
