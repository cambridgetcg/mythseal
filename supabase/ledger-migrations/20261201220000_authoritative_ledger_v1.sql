-- Authoritative online game ledger, T0 off-chain P2P trading, SIWE wallet linking,
-- opt-in collectible sealing outbox, and chain ownership logs (Packets P1/M1-M3/T0).
-- Strictly isolated from private_backup.journeys and unreachable by anon/authenticated roles.

create schema if not exists game_ledger;
revoke all on schema game_ledger from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'game_api') then
    create role game_api nologin noinherit;
  end if;
end $$;

grant usage on schema game_ledger to game_api;

create sequence game_ledger.asset_serial_seq as bigint start with 1 increment by 1;
create sequence game_ledger.collectible_serial_seq as bigint start with 1 increment by 1;
create sequence game_ledger.match_serial_seq as bigint start with 1 increment by 1;
create sequence game_ledger.listing_serial_seq as bigint start with 1 increment by 1;
create sequence game_ledger.claim_serial_seq as bigint start with 1 increment by 1;

-- LG1: every ledger row is keyed by a random, pseudonymous player_id. The auth.users id lives only in
-- accounts.user_id, which account deletion nulls (20261203174000), so no history row ever stores it.
create table game_ledger.accounts (
  player_id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  coins bigint not null default 0 check (coins >= 0 and coins <= 1000000000),
  active_deck_asset_ids text[] not null default '{}',
  revision bigint not null default 1 check (revision between 1 and 9007199254740991),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
comment on table game_ledger.accounts is 'Authoritative earned-only coin balances and active deck pointers keyed by pseudonymous player_id; user_id is the auth link, nulled on deletion; never writable by client roles.';

create table game_ledger.card_assets (
  asset_id text primary key check (asset_id ~ '^ms-asset-[0-9]{6,}$'),
  template_id text not null check (length(template_id) between 1 and 64),
  printing_id text not null check (length(printing_id) between 1 and 96),
  owner_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  custody text not null default 'owned' check (custody in ('owned', 'listed', 'in_match', 'sealed')),
  xp integer not null default 0 check (xp between 0 and 700),
  level smallint not null default 1 check (level between 1 and 5),
  appearances integer not null default 0 check (appearances >= 0),
  wins integer not null default 0 check (wins >= 0 and wins <= appearances),
  origin text not null check (length(origin) between 1 and 80),
  provenance jsonb not null default '[]'::jsonb check (pg_catalog.jsonb_typeof(provenance) = 'array'),
  revision bigint not null default 1 check (revision >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index card_assets_owner_idx on game_ledger.card_assets (owner_id, custody);
comment on table game_ledger.card_assets is 'Authoritative per-copy server card instances; local offline card-000001 UIDs are rejected by constraint.';

create table game_ledger.matches (
  match_id text primary key check (match_id ~ '^ms-match-[0-9]{6,}$'),
  actor_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  mode text not null check (mode in ('expedition', 'arena', 'practice', 'activity')),
  rules_version text not null check (length(rules_version) between 1 and 64),
  status text not null check (status in ('playing', 'finished')),
  winner text check (winner is null or winner in ('player', 'opponent', 'draw')),
  turn_count integer not null default 0 check (turn_count between 0 and 4),
  frozen_assets jsonb not null check (pg_catalog.jsonb_typeof(frozen_assets) = 'array'),
  engine_state jsonb not null check (pg_catalog.jsonb_typeof(engine_state) = 'object'),
  settled boolean not null default false,
  settlement jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint settled_requires_finished check (not settled or status = 'finished')
);
create index matches_actor_idx on game_ledger.matches (actor_id, status);

create table game_ledger.match_asset_locks (
  asset_id text primary key,
  match_id text not null references game_ledger.matches(match_id) on delete cascade,
  locked_at timestamptz not null default pg_catalog.now()
);
comment on table game_ledger.match_asset_locks is 'Prevents any ordinary or collectible card from entering two concurrent matches.';

create table game_ledger.trade_listings (
  listing_id text primary key check (listing_id ~ '^ms-trade-[0-9]{6,}$'),
  asset_id text not null references game_ledger.card_assets(asset_id),
  seller_id uuid not null references game_ledger.accounts(player_id),
  buyer_id uuid references game_ledger.accounts(player_id),
  price_coins bigint not null check (price_coins > 0 and price_coins <= 1000000000),
  status text not null check (status in ('open', 'filled', 'cancelled')),
  created_at timestamptz not null default pg_catalog.now(),
  filled_at timestamptz,
  constraint no_self_trade check (buyer_id is null or buyer_id <> seller_id),
  constraint filled_requires_buyer check ((status = 'filled') = (buyer_id is not null))
);
create unique index trade_listings_one_open_per_asset
  on game_ledger.trade_listings (asset_id)
  where status = 'open';
create index trade_listings_status_idx on game_ledger.trade_listings (status, created_at desc);

create table game_ledger.command_receipts (
  actor_id uuid not null, -- game_ledger.accounts.player_id, never the auth.users id (LG1)
  idempotency_key text not null check (length(idempotency_key) between 1 and 128),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  response jsonb not null,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (actor_id, idempotency_key)
);

create table game_ledger.growth_events (
  settlement_key text primary key,
  match_id text not null references game_ledger.matches(match_id),
  asset_id text not null,
  asset_kind text not null check (asset_kind in ('ordinary', 'collectible')),
  xp_delta integer not null check (xp_delta >= 0),
  new_xp integer not null check (new_xp between 0 and 700),
  new_level smallint not null check (new_level between 1 and 5),
  rules_version text not null,
  observed_block bigint,
  created_at timestamptz not null default pg_catalog.now()
);
create index growth_events_asset_idx on game_ledger.growth_events (asset_id, created_at);

create table game_ledger.currency_entries (
  entry_id bigint generated always as identity primary key,
  settlement_key text unique,
  account_id uuid not null references game_ledger.accounts(player_id),
  delta bigint not null check (delta <> 0),
  reason text not null check (length(reason) between 1 and 128),
  created_at timestamptz not null default pg_catalog.now()
);
create index currency_entries_account_idx on game_ledger.currency_entries (account_id, entry_id desc);

create table game_ledger.wallet_challenges (
  nonce text primary key check (length(nonce) between 16 and 128),
  account_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  chain_id integer not null check (chain_id > 0),
  address_checksum text not null check (address_checksum ~ '^0x[0-9a-fA-F]{40}$'),
  domain text not null,
  uri text not null,
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default pg_catalog.now()
);

create table game_ledger.linked_wallets (
  chain_id integer not null check (chain_id > 0),
  address_lower text not null check (address_lower ~ '^0x[0-9a-f]{40}$'),
  address_checksum text not null check (address_checksum ~ '^0x[0-9a-fA-F]{40}$'),
  account_id uuid not null references game_ledger.accounts(player_id) on delete cascade,
  method text not null default 'siwe' check (method in ('siwe', 'embedded_passkey')),
  verified_at timestamptz not null default pg_catalog.now(),
  primary key (chain_id, address_lower)
);
create index linked_wallets_account_idx on game_ledger.linked_wallets (account_id);
comment on table game_ledger.linked_wallets is 'Server-verified wallet bindings; writable only by game_api after SIWE verification.';

create table game_ledger.collectible_editions (
  edition_id text primary key check (length(edition_id) between 1 and 96),
  edition_id_hash text not null unique check (edition_id_hash ~ '^0x[0-9a-f]{64}$'),
  template_id text not null check (length(template_id) between 1 and 64),
  art_manifest_uri text not null check (art_manifest_uri like 'ipfs://%'),
  image_uri text not null check (image_uri like 'ipfs://%'),
  cap integer not null check (cap > 0),
  reserved integer not null default 0 check (reserved >= 0),
  minted_ever integer not null default 0 check (minted_ever >= 0),
  created_at timestamptz not null default pg_catalog.now(),
  constraint edition_cap_never_exceeded check (reserved + minted_ever <= cap)
);

create table game_ledger.collectible_assets (
  collectible_asset_id text primary key check (collectible_asset_id ~ '^ms-collectible-[0-9]{6,}$'),
  asset_id_hash text not null unique check (asset_id_hash ~ '^0x[0-9a-f]{64}$'),
  source_asset_id text not null unique references game_ledger.card_assets(asset_id),
  edition_id text not null references game_ledger.collectible_editions(edition_id),
  template_id text not null,
  xp integer not null check (xp between 0 and 700),
  level smallint not null check (level between 1 and 5),
  appearances integer not null default 0 check (appearances >= 0),
  wins integer not null default 0 check (wins >= 0 and wins <= appearances),
  checkpoint_sequence integer not null default 0 check (checkpoint_sequence >= 0),
  latest_digest text not null check (latest_digest ~ '^0x[0-9a-f]{64}$'),
  token_id text unique check (token_id is null or token_id ~ '^[0-9]+$'),
  revision bigint not null default 1 check (revision >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table game_ledger.seal_outbox (
  claim_id_hash text primary key check (claim_id_hash ~ '^0x[0-9a-f]{64}$'),
  claim_id_str text not null unique,
  collectible_asset_id text not null unique references game_ledger.collectible_assets(collectible_asset_id),
  edition_id text not null references game_ledger.collectible_editions(edition_id),
  status text not null check (status in ('reserved', 'submitted', 'confirmed', 'expired', 'failed')),
  initial_metadata_uri text not null check (initial_metadata_uri like 'ipfs://%'),
  claim_payload jsonb not null,
  metadata_payload jsonb not null,
  token_id text check (token_id is null or token_id ~ '^[0-9]+$'),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create table game_ledger.chain_logs (
  chain_id integer not null check (chain_id > 0),
  contract_address text not null check (contract_address ~ '^0x[0-9a-f]{40}$'),
  block_number bigint not null check (block_number >= 0),
  block_hash text not null,
  parent_hash text not null,
  tx_hash text not null,
  log_index integer not null check (log_index >= 0),
  event_type text not null check (event_type in ('CardMinted', 'Transfer', 'CheckpointPublished')),
  token_id text not null check (token_id ~ '^[0-9]+$'),
  from_address text,
  to_address text not null,
  collectible_asset_id text,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (chain_id, contract_address, block_hash, tx_hash, log_index)
);
create index chain_logs_height_idx on game_ledger.chain_logs (chain_id, contract_address, block_number, log_index);

create table game_ledger.chain_checkpoints (
  chain_id integer not null check (chain_id > 0),
  contract_address text not null check (contract_address ~ '^0x[0-9a-f]{40}$'),
  deployment_block bigint not null default 0 check (deployment_block >= 0),
  finalized_block bigint not null default 0 check (finalized_block >= deployment_block),
  latest_block bigint not null default 0 check (latest_block >= finalized_block),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (chain_id, contract_address)
);

-- Defense-in-depth: enable RLS on every table, revoke all client privileges,
-- and grant least-privilege access solely to game_api (append-only on audit ledgers).
do $$
declare
  tbl text;
  all_tables text[] := array[
    'accounts', 'card_assets', 'matches', 'match_asset_locks', 'trade_listings',
    'command_receipts', 'growth_events', 'currency_entries', 'wallet_challenges',
    'linked_wallets', 'collectible_editions', 'collectible_assets', 'seal_outbox',
    'chain_logs', 'chain_checkpoints'
  ];
begin
  foreach tbl in array all_tables loop
    execute format('alter table game_ledger.%I enable row level security', tbl);
    execute format('revoke all on table game_ledger.%I from public, anon, authenticated', tbl);
    execute format(
      'create policy game_api_access on game_ledger.%I for all to game_api using (true) with check (true)',
      tbl
    );
  end loop;
end $$;

grant usage, select on all sequences in schema game_ledger to game_api;

-- Mutable game state tables (no TRUNCATE, no DROP, no DELETE except match locks & reorg cleanup).
grant select, insert, update on
  game_ledger.accounts,
  game_ledger.card_assets,
  game_ledger.matches,
  game_ledger.trade_listings,
  game_ledger.wallet_challenges,
  game_ledger.linked_wallets,
  game_ledger.collectible_editions,
  game_ledger.collectible_assets,
  game_ledger.seal_outbox,
  game_ledger.chain_checkpoints
to game_api;

grant select, insert, delete on game_ledger.match_asset_locks to game_api;
grant select, insert, delete on game_ledger.chain_logs to game_api;

-- Strictly append-only audit & idempotency ledgers (no UPDATE, no DELETE for game_api).
grant select, insert on
  game_ledger.command_receipts,
  game_ledger.growth_events,
  game_ledger.currency_entries
to game_api;

notify pgrst, 'reload schema';
