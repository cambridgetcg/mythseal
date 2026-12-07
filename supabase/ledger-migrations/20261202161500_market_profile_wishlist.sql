-- Phase 2c Backpack Storage Hygiene, Trade Binder, Collector Showcase, and Public Wishlist
-- (T0 cross-platform collection <-> market loop; strictly isolated inside private game_ledger schema).

create sequence if not exists game_ledger.wishlist_serial_seq as bigint start with 1 increment by 1;

alter table game_ledger.card_assets
  add column if not exists locked boolean not null default false,
  add column if not exists for_trade boolean not null default false,
  add column if not exists archived boolean not null default false;

alter table game_ledger.card_assets
  drop constraint if exists card_assets_lock_trade_exclusive;
alter table game_ledger.card_assets
  add constraint card_assets_lock_trade_exclusive
    check (not (locked and for_trade));

create index if not exists card_assets_for_trade_idx
  on game_ledger.card_assets (owner_id, template_id)
  where for_trade and custody = 'owned';

alter table game_ledger.accounts
  add column if not exists handle text not null default '' check (length(handle) <= 48),
  add column if not exists platform text not null default 'web'
    check (platform in ('web', 'ios', 'android', 'steam')),
  add column if not exists leader_asset_id text references game_ledger.card_assets(asset_id),
  add column if not exists showcase_asset_ids text[] not null default '{}'
    check (cardinality(showcase_asset_ids) <= 3),
  add column if not exists bio text not null default '' check (length(bio) <= 120),
  add column if not exists arena_points integer not null default 0 check (arena_points >= 0);

create table game_ledger.wishlists (
  wishlist_id text primary key check (wishlist_id ~ '^ms-wish-[0-9]{6,}$'),
  account_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  template_id text not null check (length(template_id) between 1 and 64),
  treatment text check (treatment is null or treatment in ('base', 'aa', 'leader', 'ink', 'treasure')),
  min_level smallint not null default 1 check (min_level between 1 and 5),
  featured boolean not null default false,
  auto_remove boolean not null default true,
  max_alert_price bigint check (max_alert_price is null or (max_alert_price >= 20 and max_alert_price <= 1000000000)),
  linked_alert_id text references game_ledger.price_alerts(alert_id),
  status text not null check (status in ('active', 'fulfilled', 'removed')),
  created_at timestamptz not null default pg_catalog.now(),
  fulfilled_at timestamptz
);

create unique index wishlists_one_active_spec_idx
  on game_ledger.wishlists (account_id, template_id, coalesce(treatment, '*'))
  where status = 'active';
create index wishlists_account_active_idx
  on game_ledger.wishlists (account_id, featured desc, created_at desc)
  where status = 'active';

alter table game_ledger.wishlists enable row level security;
revoke all on table game_ledger.wishlists from public, anon, authenticated;
create policy game_api_access on game_ledger.wishlists for all to game_api using (true) with check (true);

grant usage, select on sequence game_ledger.wishlist_serial_seq to game_api;
grant select, insert, update on game_ledger.wishlists to game_api;

notify pgrst, 'reload schema';
