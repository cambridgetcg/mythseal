-- TEST ONLY. This models just the Auth, pgcrypto and Vault surface needed by
-- backup, account-deletion, and account-controls migrations on an isolated
-- vanilla PostgreSQL database. Never apply to hosted Supabase.
do $$ begin
  if current_database() <> 'mythseal_test' then
    raise exception 'Test bootstrap requires database mythseal_test';
  end if;
  if exists (select 1 from pg_namespace where nspname = 'auth') then
    raise exception 'Test bootstrap refuses an existing auth schema';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists vault;
revoke all on schema vault from public, anon, authenticated;
create table vault.decrypted_secrets (
  name text primary key,
  decrypted_secret text not null
);
revoke all on table vault.decrypted_secrets from public, anon, authenticated;
create schema auth;
create table auth.users (
  id uuid primary key,
  aud text,
  role text,
  email text,
  created_at timestamptz,
  updated_at timestamptz
);
create table auth.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function auth.jwt() to authenticated;
-- Model hosted Supabase's default privileges (config check D2, staging pg_default_acl):
-- objects the migration owner creates in public are granted to anon and authenticated
-- automatically. Migrations must still end with no client rights they did not grant.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
