-- Rollback-safe SQL privilege wall and constraint suite for game_ledger (Postgres 17).
-- Runs against disposable database mythseal_test after all migrations.

begin;

do $$
declare
  u1 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000001';
  u2 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000002';
  denied boolean;
begin
  insert into auth.users(id, email) values (u1, 'u1@example.test'), (u2, 'u2@example.test');

  -- Seed minimal game_ledger state as game_api.
  execute 'set local role game_api';
  insert into game_ledger.accounts(user_id, coins) values (u1, 200), (u2, 500);
  insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
    values ('ms-asset-000001', 'wukong', 'wukong-base', u1, 'owned', 'test-seed');
  insert into game_ledger.collectible_editions(edition_id, edition_id_hash, template_id, art_manifest_uri, image_uri, cap)
    values (
      'ed-sql-test',
      '0x1111111111111111111111111111111111111111111111111111111111111111',
      'wukong',
      'ipfs://bafybeitestmanifest',
      'ipfs://bafybeitestimage',
      1
    );
  insert into game_ledger.command_receipts(actor_id, idempotency_key, request_hash, response)
    values (u1, 'k1', repeat('a', 64), '{"ok":true}'::jsonb);

  -- 1. Local offline UID (card-000001) MUST be rejected by DB constraint.
  denied := false;
  begin
    insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
      values ('card-000001', 'wukong', 'wukong-base', u1, 'owned', 'offline-save');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Local offline UID card-000001 was not rejected'; end if;

  -- 2. Self-trade (buyer_id = seller_id) MUST be rejected by DB constraint.
  denied := false;
  begin
    insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, buyer_id, price_coins, status)
      values ('ms-trade-000001', 'ms-asset-000001', u1, u1, 100, 'filled');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self-trade was not rejected by constraint'; end if;

  -- 3. At most ONE open listing per asset_id.
  insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, price_coins, status)
    values ('ms-trade-000002', 'ms-asset-000001', u1, 100, 'open');
  denied := false;
  begin
    insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, price_coins, status)
      values ('ms-trade-000003', 'ms-asset-000001', u1, 150, 'open');
  exception when unique_violation then
    denied := true;
  end;
  if not denied then raise exception 'Duplicate open listing per asset was not rejected'; end if;

  -- 4. Edition cap constraint prevents reserved + minted_ever > cap.
  denied := false;
  begin
    update game_ledger.collectible_editions set reserved = 2 where edition_id = 'ed-sql-test';
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Edition cap overflow was not rejected'; end if;

  -- 5. game_api CANNOT mutate or delete append-only command_receipts or touch private_backup.
  denied := false;
  begin
    update game_ledger.command_receipts set response = '{"tampered":true}'::jsonb where actor_id = u1;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to UPDATE append-only command_receipts'; end if;

  denied := false;
  begin
    delete from game_ledger.command_receipts where actor_id = u1;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to DELETE append-only command_receipts'; end if;

  denied := false;
  begin
    perform 1 from private_backup.journeys limit 1;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to read private_backup.journeys'; end if;

  -- 6. authenticated role (even with valid JWT sub) MUST have zero access to game_ledger.
  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', u1::text, true);

  denied := false;
  begin
    perform 1 from game_ledger.accounts;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role read game_ledger.accounts'; end if;

  denied := false;
  begin
    insert into game_ledger.linked_wallets(chain_id, address_lower, address_checksum, account_id)
      values (84532, '0x000000000000000000000000000000000000beef', '0x000000000000000000000000000000000000bEEF', u1);
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role wrote game_ledger.linked_wallets directly'; end if;

  -- 7. anon role MUST have zero access to game_ledger.
  execute 'reset role';
  execute 'set local role anon';
  denied := false;
  begin
    perform 1 from game_ledger.trade_listings;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'anon role read game_ledger.trade_listings'; end if;

  denied := false;
  begin
    perform 1 from game_ledger.barter_offers;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'anon role read game_ledger.barter_offers'; end if;

  denied := false;
  begin
    perform 1 from game_ledger.want_orders;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'anon role read game_ledger.want_orders'; end if;

  -- 8. Phase 2 P2P Market v2 constraints & append-only trade history as game_api.
  execute 'reset role';
  execute 'set local role game_api';

  denied := false;
  begin
    insert into game_ledger.barter_offers(barter_id, listing_id, target_asset_id, seller_id, proposer_id, proposer_platform, offered_asset_ids, status, expires_at)
      values ('ms-barter-000001', 'ms-trade-000002', 'ms-asset-000001', u1, u1, 'ios', array['ms-asset-000001'], 'open', pg_catalog.now() + interval '1 day');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self-barter was not rejected by constraint'; end if;

  denied := false;
  begin
    insert into game_ledger.want_orders(want_order_id, seeker_id, seeker_platform, template_id, offer_coins, status, seller_id, fulfilled_asset_id, expires_at)
      values ('ms-want-000001', u1, 'steam', 'wukong', 200, 'filled', u1, 'ms-asset-000001', pg_catalog.now() + interval '1 day');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self want-order fill was not rejected by constraint'; end if;

  insert into game_ledger.market_trade_history(trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned)
    values ('ms-hist-000001', 'stall', 'ms-asset-000001', 'wukong', 'wukong-base', 'base', 1, 0, u1, u2, 'ios->steam', 200, 10);

  denied := false;
  begin
    update game_ledger.market_trade_history set wash_flag = true where trade_id = 'ms-hist-000001';
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to UPDATE append-only market_trade_history'; end if;

  -- 9. Phase T Gates LG5 (game_api_worker LOGIN role), LG11 (append-only ugc_reports), and LG1 (DELETE FROM auth.users with trade history).
  execute 'reset role';
  execute 'set local role game_api_worker';
  execute 'set local role game_api';
  perform 1 from game_ledger.accounts where user_id = u1;

  insert into game_ledger.ugc_reports(report_id, reporter_id, target_public_id, listing_id, reason)
    values ('ms-rep-111111111111111111111111', u2, (select public_id from game_ledger.accounts where user_id = u1), 'ms-trade-000002', 'spam');

  denied := false;
  begin
    delete from game_ledger.ugc_reports where report_id = 'ms-rep-111111111111111111111111';
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to DELETE append-only ugc_reports'; end if;

  -- Real DELETE FROM auth.users on a trader with trade_listings + market_trade_history MUST succeed (LG1)!
  execute 'reset role';
  delete from auth.users where id = u1;
  if (select status from game_ledger.accounts where user_id = u1) <> 'deleted' then
    raise exception 'Deleting auth.users row did not pseudonymize game_ledger.accounts';
  end if;
  if (select handle from game_ledger.accounts where user_id = u1) <> '已註銷旅人' then
    raise exception 'Deleted trader handle was not pseudonymized';
  end if;
  if (select status from game_ledger.trade_listings where listing_id = 'ms-trade-000002') <> 'cancelled' then
    raise exception 'Open listing of deleted trader was not cancelled atomically';
  end if;

  execute 'reset role';
end $$;

rollback;
