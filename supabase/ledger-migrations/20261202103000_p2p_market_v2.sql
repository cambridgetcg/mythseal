-- Phase 2 P2P Market v2 tables: direct barter swaps, cross-platform friend trade codes,
-- escrowed want orders, post-trade re-list cooldowns, and append-only trade history.
-- Strictly isolated inside private game_ledger schema (zero anon/authenticated access).

alter table game_ledger.card_assets
  drop constraint if exists card_assets_custody_check;
alter table game_ledger.card_assets
  add constraint card_assets_custody_check
    check (custody in ('owned', 'listed', 'escrowed', 'in_match', 'sealed'));

alter table game_ledger.card_assets
  add column if not exists trade_lock_until timestamptz;

alter table game_ledger.trade_listings
  add column if not exists fee_coins bigint not null default 0 check (fee_coins >= 0),
  add column if not exists seller_net_coins bigint not null default 0 check (seller_net_coins >= 0),
  add column if not exists seller_platform text not null default 'web'
    check (seller_platform in ('web', 'ios', 'android', 'steam')),
  add column if not exists buyer_platform text
    check (buyer_platform is null or buyer_platform in ('web', 'ios', 'android', 'steam')),
  add column if not exists note text not null default '' check (length(note) <= 80),
  add column if not exists expires_at timestamptz;

create table game_ledger.barter_offers (
  barter_id text primary key check (barter_id ~ '^ms-barter-[0-9]{6,}$'),
  listing_id text not null references game_ledger.trade_listings(listing_id),
  target_asset_id text not null references game_ledger.card_assets(asset_id),
  seller_id uuid not null references game_ledger.accounts(player_id),
  proposer_id uuid not null references game_ledger.accounts(player_id),
  proposer_platform text not null check (proposer_platform in ('web', 'ios', 'android', 'steam')),
  offered_asset_ids text[] not null check (cardinality(offered_asset_ids) between 1 and 3),
  offered_coins bigint not null default 0 check (offered_coins >= 0 and offered_coins <= 1000000000),
  fee_coins bigint not null default 0 check (fee_coins >= 0),
  note text not null default '' check (length(note) <= 80),
  status text not null check (status in ('open', 'accepted', 'declined', 'withdrawn', 'expired')),
  created_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null,
  resolved_at timestamptz,
  constraint no_self_barter check (proposer_id <> seller_id)
);
create index barter_offers_listing_idx on game_ledger.barter_offers (listing_id, status);
create index barter_offers_proposer_idx on game_ledger.barter_offers (proposer_id, status);

create table game_ledger.friend_trade_codes (
  code text primary key check (code ~ '^MS-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$'),
  creator_id uuid not null references game_ledger.accounts(player_id),
  creator_platform text not null check (creator_platform in ('web', 'ios', 'android', 'steam')),
  offered_asset_ids text[] not null check (cardinality(offered_asset_ids) between 1 and 3),
  want_template_id text check (want_template_id is null or length(want_template_id) between 1 and 64),
  want_min_level smallint not null default 1 check (want_min_level between 1 and 5),
  note text not null default '' check (length(note) <= 80),
  status text not null check (status in ('open', 'filled', 'cancelled', 'expired')),
  redeemer_id uuid references game_ledger.accounts(player_id),
  redeemer_platform text check (redeemer_platform is null or redeemer_platform in ('web', 'ios', 'android', 'steam')),
  created_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null,
  filled_at timestamptz,
  constraint no_self_friend_code check (redeemer_id is null or redeemer_id <> creator_id)
);

create table game_ledger.want_orders (
  want_order_id text primary key check (want_order_id ~ '^ms-want-[0-9]{6,}$'),
  seeker_id uuid not null references game_ledger.accounts(player_id),
  seeker_platform text not null check (seeker_platform in ('web', 'ios', 'android', 'steam')),
  template_id text not null check (length(template_id) between 1 and 64),
  printing_id text check (printing_id is null or length(printing_id) between 1 and 96),
  treatment text check (treatment is null or treatment in ('base', 'aa', 'leader', 'ink', 'treasure')),
  min_level smallint not null default 1 check (min_level between 1 and 5),
  offer_coins bigint not null check (offer_coins >= 20 and offer_coins <= 1000000000),
  fee_coins bigint not null default 0 check (fee_coins >= 0),
  note text not null default '' check (length(note) <= 80),
  status text not null check (status in ('open', 'filled', 'cancelled', 'expired')),
  seller_id uuid references game_ledger.accounts(player_id),
  fulfilled_asset_id text references game_ledger.card_assets(asset_id),
  created_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null,
  filled_at timestamptz,
  constraint no_self_want_fill check (seller_id is null or seller_id <> seeker_id),
  constraint want_filled_requires_seller check ((status = 'filled') = (seller_id is not null and fulfilled_asset_id is not null))
);
create index want_orders_open_idx on game_ledger.want_orders (template_id, status, offer_coins desc);

create table game_ledger.market_trade_history (
  trade_id text primary key check (trade_id ~ '^ms-hist-[0-9]{6,}$'),
  trade_kind text not null check (trade_kind in ('stall', 'barter', 'want', 'friend-code')),
  asset_id text not null references game_ledger.card_assets(asset_id),
  template_id text not null,
  printing_id text not null,
  treatment text not null,
  card_level smallint not null check (card_level between 1 and 5),
  card_xp integer not null check (card_xp between 0 and 700),
  seller_id uuid not null references game_ledger.accounts(player_id),
  buyer_id uuid not null references game_ledger.accounts(player_id),
  platform_pair text not null,
  price_coins bigint not null default 0 check (price_coins >= 0),
  fee_burned bigint not null default 0 check (fee_burned >= 0),
  wash_flag boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  constraint history_no_self_trade check (seller_id <> buyer_id)
);
create index market_trade_history_ref_idx
  on game_ledger.market_trade_history (template_id, treatment, created_at desc)
  where not wash_flag and price_coins > 0;

do $$
declare
  tbl text;
  v2_tables text[] := array[
    'barter_offers', 'friend_trade_codes', 'want_orders', 'market_trade_history'
  ];
begin
  foreach tbl in array v2_tables loop
    execute format('alter table game_ledger.%I enable row level security', tbl);
    execute format('revoke all on table game_ledger.%I from public, anon, authenticated', tbl);
    execute format(
      'create policy game_api_access on game_ledger.%I for all to game_api using (true) with check (true)',
      tbl
    );
  end loop;
end $$;

grant select, insert, update on
  game_ledger.barter_offers,
  game_ledger.friend_trade_codes,
  game_ledger.want_orders
to game_api;

-- Strictly append-only market history (no UPDATE, no DELETE for game_api).
grant select, insert on game_ledger.market_trade_history to game_api;

notify pgrst, 'reload schema';
