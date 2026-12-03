-- STAGING ONLY — NEVER apply to production.
-- Sits intentionally outside supabase/migrations/ so `supabase db push` can
-- never carry this allowlist gate into production (PLATFORM-AUTH-DESIGN-2026-12.md §6.1a).
--
-- Owner setup on mythseal-staging:
--   1. Apply this file via staging SQL editor or `psql --db-url` (never to production).
--   2. Enable Auth -> Hooks -> Before User Created -> `staging_gate.before_user_created`.
--   3. Insert tester addresses directly in staging's SQL editor (never commit emails to git):
--        insert into staging_gate.allowed_emails (email, note) values ('tester@example.com', 'founder');

create schema if not exists staging_gate;
revoke all on schema staging_gate from public, anon, authenticated;

create table if not exists staging_gate.allowed_emails (
  email text primary key
    check (email = lower(btrim(email)) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  added_at timestamptz not null default pg_catalog.now(),
  note text
);

revoke all on table staging_gate.allowed_emails from public, anon, authenticated;
alter table staging_gate.allowed_emails enable row level security;

create or replace function staging_gate.allowed_email(address text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from staging_gate.allowed_emails
     where email = lower(btrim(coalesce(address, '')))
  );
$$;

revoke all on function staging_gate.allowed_email(text) from public, anon, authenticated;

-- Supabase Auth Before User Created hook (executable by supabase_auth_admin only).
-- Returns '{}' to allow allowlisted addresses or a 403 error object to block sign-ups.
create or replace function staging_gate.before_user_created(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  v_email := lower(btrim(coalesce(event #>> '{user,email}', '')));
  if v_email <> '' and staging_gate.allowed_email(v_email) then
    return '{}'::jsonb;
  end if;

  return pg_catalog.jsonb_build_object(
    'error',
    pg_catalog.jsonb_build_object(
      'http_code', 403,
      'message', 'Sign-ups on staging are restricted to allowlisted testers.'
    )
  );
end;
$$;

revoke all on function staging_gate.before_user_created(jsonb) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant usage on schema staging_gate to supabase_auth_admin';
    execute 'grant execute on function staging_gate.before_user_created(jsonb) to supabase_auth_admin';
  end if;
end $$;
