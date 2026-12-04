-- Phase T Trading Post Production Hardening Gates (LG1, LG2, LG5, LG11)
-- Strictly quarantined inside supabase/ledger-migrations/ until LG10 re-timestamps for staging/prod.
-- Guarantees:
--  - LG1: Deleting a real player from auth.users succeeds with ZERO FK violations even when the player
--         has active listings, barters, wants, friend codes, completed trades, or currency_entries.
--         Open escrows are atomically unwound (refunding counterparties' cards & coins cleanly with
--         double-entry currency_entries), PII/wallets/alerts/wishlists are purged, and game_ledger.accounts
--         becomes a zero-PII anonymized tombstone ('已註銷旅人') preserving traded card provenance.
--  - LG2: Opaque non-guessable public_id ('ms-trd-<12 hex>') on every trader account so auth.users UUIDs
--         never appear in public listings, wants, profiles, or passports.
--  - LG5: Least-privilege LOGIN role `game_api_worker` granted `game_api` (NOINHERIT, NOBYPASSRLS,
--         NOSUPERUSER, password set out-of-band on staging/prod).
--  - LG11: Apple 1.2 UGC moderation tables (`ugc_reports` append-only queue + `blocked_traders`).

-- ---------------------------------------------------------------------------
-- 1. LG1 + LG2: Opaque public_id + Tombstone status + Drop cascading auth FK
-- ---------------------------------------------------------------------------
alter table game_ledger.accounts
  add column if not exists public_id text,
  add column if not exists status text not null default 'active',
  add column if not exists deleted_at timestamptz;

update game_ledger.accounts
set public_id = 'ms-trd-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12)
where public_id is null;

alter table game_ledger.accounts
  alter column public_id set default ('ms-trd-' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 12)),
  alter column public_id set not null;

alter table game_ledger.accounts
  drop constraint if exists accounts_public_id_check,
  drop constraint if exists accounts_public_id_key,
  drop constraint if exists accounts_status_check,
  drop constraint if exists accounts_deleted_at_matches_status;

alter table game_ledger.accounts
  add constraint accounts_public_id_check check (public_id ~ '^ms-trd-[0-9a-f]{12}$'),
  add constraint accounts_public_id_key unique (public_id),
  add constraint accounts_status_check check (status in ('active', 'deleted')),
  add constraint accounts_deleted_at_matches_status check ((status = 'deleted') = (deleted_at is not null));

-- Drop the ON DELETE CASCADE FK from accounts(user_id) -> auth.users(id) so DELETE FROM auth.users
-- is NEVER blocked by trade_listings / currency_entries / market_trade_history NO ACTION references.
alter table game_ledger.accounts
  drop constraint if exists accounts_user_id_fkey;

-- Allow game_api to clean up wallets, challenges, and beta allowlist entries cleanly.
grant delete on game_ledger.linked_wallets, game_ledger.wallet_challenges, game_ledger.market_beta_allowlist to game_api;

-- ---------------------------------------------------------------------------
-- 2. LG11: Apple 1.2 UGC Reports (append-only) & Blocked Traders
-- ---------------------------------------------------------------------------
create table if not exists game_ledger.ugc_reports (
  report_id text primary key check (report_id ~ '^ms-rep-[0-9a-f]{24,}$'),
  reporter_id uuid not null references game_ledger.accounts(user_id),
  target_public_id text not null check (target_public_id ~ '^ms-trd-[0-9a-f]{12}$'),
  listing_id text,
  reason text not null check (reason in ('spam', 'scam', 'abusive', 'other')),
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists ugc_reports_target_idx on game_ledger.ugc_reports (target_public_id, created_at desc);

alter table game_ledger.ugc_reports enable row level security;
revoke all on table game_ledger.ugc_reports from public, anon, authenticated;
drop policy if exists game_api_access on game_ledger.ugc_reports;
create policy game_api_access on game_ledger.ugc_reports
  for all to game_api using (true) with check (true);
-- Append-only moderation log: no UPDATE or DELETE for game_api.
grant select, insert on game_ledger.ugc_reports to game_api;

create table if not exists game_ledger.blocked_traders (
  blocker_id uuid not null references game_ledger.accounts(user_id),
  blocked_user_id uuid not null references game_ledger.accounts(user_id),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (blocker_id, blocked_user_id),
  constraint no_self_block check (blocker_id <> blocked_user_id)
);

alter table game_ledger.blocked_traders enable row level security;
revoke all on table game_ledger.blocked_traders from public, anon, authenticated;
drop policy if exists game_api_access on game_ledger.blocked_traders;
create policy game_api_access on game_ledger.blocked_traders
  for all to game_api using (true) with check (true);
grant select, insert, delete on game_ledger.blocked_traders to game_api;

-- ---------------------------------------------------------------------------
-- 3. LG1: Atomic BEFORE DELETE ON auth.users Pseudonymization & Escrow Unwind
-- ---------------------------------------------------------------------------
create or replace function game_ledger.pseudonymize_deleted_trader()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_listing record;
  v_barter record;
  v_want record;
  v_code record;
begin
  -- Fast path: non-trader players with no game_ledger account row pass straight through.
  perform 1 from game_ledger.accounts where user_id = old.id for update;
  if not found then
    return old;
  end if;

  -- 1. Cancel open listings owned by the deleting player AND refund counterparties' open barters on them.
  for v_listing in
    select listing_id, asset_id
    from game_ledger.trade_listings
    where seller_id = old.id and status = 'open'
    order by listing_id
    for update
  loop
    for v_barter in
      select barter_id, proposer_id, offered_asset_ids, offered_coins
      from game_ledger.barter_offers
      where listing_id = v_listing.listing_id and status = 'open'
      order by barter_id
      for update
    loop
      if array_length(v_barter.offered_asset_ids, 1) > 0 then
        update game_ledger.card_assets
        set custody = 'owned', revision = revision + 1, updated_at = v_now
        where asset_id = any(v_barter.offered_asset_ids) and custody = 'escrowed';
      end if;
      if v_barter.offered_coins > 0 then
        update game_ledger.accounts
        set coins = coins + v_barter.offered_coins, revision = revision + 1, updated_at = v_now
        where user_id = v_barter.proposer_id;
        insert into game_ledger.currency_entries (account_id, delta, reason)
        values (v_barter.proposer_id, v_barter.offered_coins, 'acct-del-barter-refund:' || v_barter.barter_id);
      end if;
      update game_ledger.barter_offers
      set status = 'declined', resolved_at = v_now
      where barter_id = v_barter.barter_id;
    end loop;

    update game_ledger.card_assets
    set custody = 'owned', revision = revision + 1, updated_at = v_now
    where asset_id = v_listing.asset_id and custody = 'listed';

    update game_ledger.trade_listings
    set status = 'cancelled'
    where listing_id = v_listing.listing_id;
  end loop;

  -- 2. Withdraw any open barter offers proposed by the deleting player (refunding own cards & coins).
  for v_barter in
    select barter_id, offered_asset_ids, offered_coins
    from game_ledger.barter_offers
    where proposer_id = old.id and status = 'open'
    order by barter_id
    for update
  loop
    if array_length(v_barter.offered_asset_ids, 1) > 0 then
      update game_ledger.card_assets
      set custody = 'owned', revision = revision + 1, updated_at = v_now
      where asset_id = any(v_barter.offered_asset_ids) and custody = 'escrowed';
    end if;
    if v_barter.offered_coins > 0 then
      update game_ledger.accounts
      set coins = coins + v_barter.offered_coins, revision = revision + 1, updated_at = v_now
      where user_id = old.id;
      insert into game_ledger.currency_entries (account_id, delta, reason)
      values (old.id, v_barter.offered_coins, 'acct-del-barter-withdraw:' || v_barter.barter_id);
    end if;
    update game_ledger.barter_offers
    set status = 'withdrawn', resolved_at = v_now
    where barter_id = v_barter.barter_id;
  end loop;

  -- 3. Cancel open want orders posted by the deleting player (refunding escrowed coins).
  for v_want in
    select want_order_id, offer_coins
    from game_ledger.want_orders
    where seeker_id = old.id and status = 'open'
    order by want_order_id
    for update
  loop
    if v_want.offer_coins > 0 then
      update game_ledger.accounts
      set coins = coins + v_want.offer_coins, revision = revision + 1, updated_at = v_now
      where user_id = old.id;
      insert into game_ledger.currency_entries (account_id, delta, reason)
      values (old.id, v_want.offer_coins, 'acct-del-want-refund:' || v_want.want_order_id);
    end if;
    update game_ledger.want_orders
    set status = 'cancelled'
    where want_order_id = v_want.want_order_id;
  end loop;

  -- 4. Cancel open friend trade codes created by the deleting player (returning escrowed cards).
  for v_code in
    select code, offered_asset_ids
    from game_ledger.friend_trade_codes
    where creator_id = old.id and status = 'open'
    order by code
    for update
  loop
    if array_length(v_code.offered_asset_ids, 1) > 0 then
      update game_ledger.card_assets
      set custody = 'owned', revision = revision + 1, updated_at = v_now
      where asset_id = any(v_code.offered_asset_ids) and custody = 'escrowed';
    end if;
    update game_ledger.friend_trade_codes
    set status = 'cancelled'
    where code = v_code.code;
  end loop;

  -- 5. Purge personal alerts, notification inbox, wishlists, wallets, beta allowlist, and block lists.
  update game_ledger.price_alerts set status = 'cancelled' where account_id = old.id and status = 'active';
  delete from game_ledger.market_events where recipient_id = old.id;
  update game_ledger.wishlists set status = 'removed' where account_id = old.id and status = 'active';
  delete from game_ledger.linked_wallets where account_id = old.id;
  delete from game_ledger.wallet_challenges where account_id = old.id;
  delete from game_ledger.market_beta_allowlist where account_id = old.id;
  delete from game_ledger.blocked_traders where blocker_id = old.id or blocked_user_id = old.id;

  -- 6. Pseudonymize account row into a zero-PII tombstone preserving trade history & double-entry balance.
  update game_ledger.accounts
  set status = 'deleted',
      deleted_at = coalesce(deleted_at, v_now),
      handle = '已註銷旅人',
      bio = '',
      leader_asset_id = null,
      showcase_asset_ids = '{}',
      active_deck_asset_ids = '{}',
      revision = revision + 1,
      updated_at = v_now
  where user_id = old.id;

  return old;
end;
$$;

drop trigger if exists game_ledger_pseudonymize_deleted_trader on auth.users;
create trigger game_ledger_pseudonymize_deleted_trader
  before delete on auth.users
  for each row
  execute function game_ledger.pseudonymize_deleted_trader();

-- ---------------------------------------------------------------------------
-- 4. LG5: Least-Privilege LOGIN Role Granted game_api
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'game_api_worker') then
    create role game_api_worker login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
end $$;

grant game_api to game_api_worker;

notify pgrst, 'reload schema';
