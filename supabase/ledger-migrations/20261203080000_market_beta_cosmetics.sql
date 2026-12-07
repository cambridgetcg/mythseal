-- Ring 2 Web T0 Market Beta Cosmetics & Closed-Beta Allowlist
-- Extends Trader Profiles (game_ledger.accounts) with equipped Playmat & Card Sleeve IDs
-- matching Mythseal v0.6.2 cultural materials, and adds an RLS-protected closed-beta allowlist table.

alter table game_ledger.accounts
  add column if not exists playmat_id text not null default 'default'
    check (playmat_id ~ '^[a-z0-9][a-z0-9_-]{0,47}$'),
  add column if not exists sleeve_id text not null default 'default'
    check (sleeve_id ~ '^[a-z0-9][a-z0-9_-]{0,47}$');

create table if not exists game_ledger.market_beta_allowlist (
  account_id uuid primary key references game_ledger.accounts(player_id) on delete cascade,
  cohort text not null default 'beta-wave-1' check (length(cohort) between 1 and 48),
  invite_code text check (invite_code is null or length(invite_code) between 4 and 48),
  enabled boolean not null default true,
  granted_at timestamptz not null default pg_catalog.now(),
  revoked_at timestamptz
);

create index if not exists market_beta_allowlist_enabled_idx
  on game_ledger.market_beta_allowlist (cohort, enabled)
  where enabled;

alter table game_ledger.market_beta_allowlist enable row level security;
revoke all on table game_ledger.market_beta_allowlist from public, anon, authenticated;

drop policy if exists game_api_access on game_ledger.market_beta_allowlist;
create policy game_api_access on game_ledger.market_beta_allowlist
  for all to game_api using (true) with check (true);

grant select, insert, update on game_ledger.market_beta_allowlist to game_api;

notify pgrst, 'reload schema';
