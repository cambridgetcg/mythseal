-- Rollback-safe SQL privilege wall and constraint suite for game_ledger (Postgres 17).
-- Runs against disposable database mythseal_test after all migrations.

begin;

do $$
declare
  u1 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000001';
  u2 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000002';
  p1 uuid;
  p2 uuid;
  pub1 text;
  denied boolean;
  rec record;
  hits bigint;
  holders text[];
  granted text;
begin
  insert into auth.users(id, email) values (u1, 'u1@example.test'), (u2, 'u2@example.test');

  -- Seed minimal game_ledger state as game_api.
  execute 'set local role game_api';
  insert into game_ledger.accounts(user_id, coins, handle) values (u1, 200, '雲闕藏家') returning player_id into p1;
  insert into game_ledger.accounts(user_id, coins) values (u2, 500) returning player_id into p2;
  -- LG1: ledger rows are keyed by a fresh random player_id, never by the auth.users id.
  if p1 is null or p2 is null or p1 = u1 or p2 = u2 or p1 = u2 or p2 = u1 then
    raise exception 'LG1: accounts.player_id must be a fresh random key distinct from auth.users ids';
  end if;
  insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
    values ('ms-asset-000001', 'wukong', 'wukong-base', p1, 'owned', 'test-seed');
  if (select original_owner_handle from game_ledger.card_assets where asset_id = 'ms-asset-000001') <> '雲闕藏家' then
    raise exception 'Passport birth trigger did not stamp the trainer handle snapshot';
  end if;
  insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
    values ('ms-asset-000002', 'nezha', 'nezha-base', p2, 'owned', 'test-seed');
  -- LG2: with no trainer handle the snapshot stays empty; no id prefix is ever stored.
  if (select original_owner_handle from game_ledger.card_assets where asset_id = 'ms-asset-000002') <> '' then
    raise exception 'LG2: passport birth trigger stored an id-derived handle fallback';
  end if;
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
    values (p1, 'k1', repeat('a', 64), '{"ok":true}'::jsonb);

  -- 1. Local offline UID (card-000001) MUST be rejected by DB constraint.
  denied := false;
  begin
    insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
      values ('card-000001', 'wukong', 'wukong-base', p1, 'owned', 'offline-save');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Local offline UID card-000001 was not rejected'; end if;

  -- 2. Self-trade (buyer_id = seller_id) MUST be rejected by DB constraint.
  denied := false;
  begin
    insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, buyer_id, price_coins, status)
      values ('ms-trade-000001', 'ms-asset-000001', p1, p1, 100, 'filled');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self-trade was not rejected by constraint'; end if;

  -- 3. At most ONE open listing per asset_id.
  insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, price_coins, status)
    values ('ms-trade-000002', 'ms-asset-000001', p1, 100, 'open');
  denied := false;
  begin
    insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, price_coins, status)
      values ('ms-trade-000003', 'ms-asset-000001', p1, 150, 'open');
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
    update game_ledger.command_receipts set response = '{"tampered":true}'::jsonb where actor_id = p1;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to UPDATE append-only command_receipts'; end if;

  denied := false;
  begin
    delete from game_ledger.command_receipts where actor_id = p1;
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
      values (84532, '0x000000000000000000000000000000000000beef', '0x000000000000000000000000000000000000bEEF', p1);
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
      values ('ms-barter-000001', 'ms-trade-000002', 'ms-asset-000001', p1, p1, 'ios', array['ms-asset-000001'], 'open', pg_catalog.now() + interval '1 day');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self-barter was not rejected by constraint'; end if;

  denied := false;
  begin
    insert into game_ledger.want_orders(want_order_id, seeker_id, seeker_platform, template_id, offer_coins, status, seller_id, fulfilled_asset_id, expires_at)
      values ('ms-want-000001', p1, 'steam', 'wukong', 200, 'filled', p1, 'ms-asset-000001', pg_catalog.now() + interval '1 day');
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'Self want-order fill was not rejected by constraint'; end if;

  insert into game_ledger.market_trade_history(trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned)
    values ('ms-hist-000001', 'stall', 'ms-asset-000001', 'wukong', 'wukong-base', 'base', 1, 0, p1, p2, 'ios->steam', 200, 10);
  insert into game_ledger.market_events(recipient_id, actor_id, event_type, listing_id, title)
    values (p2, p1, 'stall_sold', 'ms-trade-000002', 'test event from the trader who will delete');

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
  perform 1 from game_ledger.accounts where player_id = p1;

  insert into game_ledger.ugc_reports(report_id, reporter_id, target_public_id, listing_id, reason)
    values ('ms-rep-111111111111111111111111', p2, (select public_id from game_ledger.accounts where player_id = p1), 'ms-trade-000002', 'spam');

  denied := false;
  begin
    delete from game_ledger.ugc_reports where report_id = 'ms-rep-111111111111111111111111';
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to DELETE append-only ugc_reports'; end if;

  -- 10. G-T / OD9: the review_sandbox flag can be set by game_api but never cleared.
  update game_ledger.accounts set review_sandbox = true where player_id = p2;
  denied := false;
  begin
    update game_ledger.accounts set review_sandbox = false where player_id = p2;
  exception when raise_exception then
    denied := sqlerrm like 'REVIEW_SANDBOX_MONOTONIC%';
  end;
  if not denied then raise exception 'G-T: game_api cleared a review_sandbox flag'; end if;

  -- 11. LG1: an active account cannot drop its auth link; only the deletion trigger tombstones it.
  denied := false;
  begin
    update game_ledger.accounts set user_id = null where player_id = p2;
  exception when check_violation then
    denied := true;
  end;
  if not denied then raise exception 'LG1: an active account was left without its auth link'; end if;

  -- 12. T4 / G-T: the operator card grant is not executable by the API role.
  denied := false;
  begin
    perform game_ledger.operator_grant_card_copy(u1, 'ms-asset-000001', 'g-t');
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api was allowed to execute operator_grant_card_copy'; end if;

  execute 'reset role';
  execute 'set local role game_api_worker';
  denied := false;
  begin
    perform game_ledger.operator_grant_card_copy(u1, 'ms-asset-000001', 'g-t');
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'game_api_worker was allowed to execute operator_grant_card_copy'; end if;

  -- The owner (SQL editor) can grant one more copy of a card the account holds; it lands outside the deck.
  execute 'reset role';
  update game_ledger.accounts set active_deck_asset_ids = array['ms-asset-000001'] where player_id = p1;
  -- The fixtures above use hand-written asset ids; real mints all draw from the sequence.
  perform pg_catalog.setval('game_ledger.asset_serial_seq', 100);
  granted := game_ledger.operator_grant_card_copy(u1, 'ms-asset-000001', 'g-t');
  if granted !~ '^ms-asset-[0-9]{6,}$' then raise exception 'operator grant returned a malformed asset id: %', granted; end if;
  if not exists (
    select 1 from game_ledger.card_assets
    where asset_id = granted and owner_id = p1 and custody = 'owned' and template_id = 'wukong'
      and printing_id = 'wukong-base' and origin = 'operator:g-t' and original_owner_id = p1
  ) then
    raise exception 'operator grant did not mint an owned copy for the same player';
  end if;
  if (select granted = any(active_deck_asset_ids) from game_ledger.accounts where player_id = p1) then
    raise exception 'operator grant placed the new copy in the active deck';
  end if;
  denied := false;
  begin
    perform game_ledger.operator_grant_card_copy(u1, 'ms-asset-000002', 'g-t');
  exception when sqlstate 'P0002' then
    denied := sqlerrm like 'OPERATOR_GRANT_SOURCE_NOT_OWNED%';
  end;
  if not denied then raise exception 'operator grant copied a card owned by another account'; end if;

  -- Positive control for the LG1 scan below: before deletion the auth UUID sits only in accounts.user_id.
  holders := '{}';
  for rec in
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'game_ledger' and t.table_type = 'BASE TABLE'
    order by c.table_name, c.column_name
  loop
    execute format('select count(*) from game_ledger.%I where %I::text ilike %L', rec.table_name, rec.column_name, '%' || u1::text || '%')
      into hits;
    if hits > 0 then holders := holders || (rec.table_name || '.' || rec.column_name); end if;
  end loop;
  if holders <> array['accounts.user_id'] then
    raise exception 'LG1: before deletion the auth UUID must live only in accounts.user_id, found %', holders;
  end if;
  pub1 := (select public_id from game_ledger.accounts where player_id = p1);

  -- Real DELETE FROM auth.users on a trader with trade_listings + market_trade_history MUST succeed (LG1)!
  delete from auth.users where id = u1;
  if (select status from game_ledger.accounts where player_id = p1) <> 'deleted' then
    raise exception 'Deleting auth.users row did not pseudonymize game_ledger.accounts';
  end if;
  if (select handle from game_ledger.accounts where player_id = p1) <> '已註銷旅人' then
    raise exception 'Deleted trader handle was not pseudonymized';
  end if;
  if (select status from game_ledger.trade_listings where listing_id = 'ms-trade-000002') <> 'cancelled' then
    raise exception 'Open listing of deleted trader was not cancelled atomically';
  end if;
  if exists (select 1 from game_ledger.accounts where user_id = u1)
     or (select user_id from game_ledger.accounts where player_id = p1) is not null then
    raise exception 'LG1: the tombstone kept its auth link';
  end if;
  if (select public_id from game_ledger.accounts where player_id = p1) = pub1 then
    raise exception 'LG1: the tombstone kept the public id other players saw';
  end if;
  if (select original_owner_handle from game_ledger.card_assets where asset_id = 'ms-asset-000001') <> '' then
    raise exception 'LG1: the deleted trainer handle snapshot survived on their card';
  end if;
  -- Counterparty history stays intact, keyed by the pseudonymous player ids.
  if not exists (
    select 1 from game_ledger.market_trade_history
    where trade_id = 'ms-hist-000001' and seller_id = p1 and buyer_id = p2
  ) then
    raise exception 'LG1: counterparty trade history was not preserved';
  end if;
  if not exists (select 1 from game_ledger.market_events where recipient_id = p2 and actor_id = p1) then
    raise exception 'LG1: the counterparty lost a notification from the deleted trader';
  end if;

  -- LG1 (review T1): after deletion no column of any game_ledger table holds the erased auth UUID.
  for rec in
    select c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'game_ledger' and t.table_type = 'BASE TABLE'
    order by c.table_name, c.column_name
  loop
    execute format('select count(*) from game_ledger.%I where %I::text ilike %L', rec.table_name, rec.column_name, '%' || u1::text || '%')
      into hits;
    if hits > 0 then
      raise exception 'LG1: game_ledger.%.% still holds the deleted auth UUID', rec.table_name, rec.column_name;
    end if;
  end loop;

  execute 'reset role';
end $$;

rollback;
