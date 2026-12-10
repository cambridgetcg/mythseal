-- Rollback-safe SQL privilege wall and constraint suite for game_ledger (Postgres 17).
-- Runs against disposable database mythseal_test after all migrations.

begin;

do $$
declare
  u1 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000001';
  u2 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000002';
  u3 uuid := 'de73b050-00b6-4f47-966c-1ed9e4000003';
  p1 uuid;
  p2 uuid;
  p3 uuid;
  claim_today date := (pg_catalog.now() at time zone 'UTC')::date;
  refusal text;
  probe_coins bigint;
  coins_before bigint;
  pub1 text;
  denied boolean;
  rec record;
  hits bigint;
  holders text[];
  granted text;
begin
  insert into auth.users(id, email) values (u1, 'u1@example.test'), (u2, 'u2@example.test'), (u3, 'u3@example.test');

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

  -- 0. Decision 3 (b): accounts trade only once 24 h old; game_api cannot forge an account's age.
  if game_ledger.trade_account_min_age() <> interval '24 hours' then
    raise exception 'Decision 3: the trading age setting is not 24 hours';
  end if;
  insert into game_ledger.accounts(user_id, coins, created_at) values (u3, 0, pg_catalog.now() - interval '10 days')
    returning player_id into p3;
  if (select created_at from game_ledger.accounts where player_id = p3) <> pg_catalog.now() then
    raise exception 'Decision 3: a game_api insert kept a caller-supplied created_at';
  end if;
  denied := false;
  begin
    update game_ledger.accounts set created_at = pg_catalog.now() - interval '2 days' where player_id = p1;
  exception when raise_exception then
    denied := sqlerrm like 'ACCOUNT_CREATED_AT_IMMUTABLE%';
  end;
  if not denied then raise exception 'Decision 3: game_api backdated an account'; end if;
  if game_ledger.trade_account_wait(p1) <> interval '24 hours' then
    raise exception 'Decision 3: a fresh account should wait 24 hours, got %', game_ledger.trade_account_wait(p1);
  end if;
  denied := false;
  begin
    insert into game_ledger.trade_listings(listing_id, asset_id, seller_id, price_coins, status)
      values ('ms-trade-000090', 'ms-asset-000001', p1, 100, 'open');
  exception when raise_exception then
    denied := sqlerrm like 'TRADE_ACCOUNT_TOO_NEW%';
  end;
  if not denied then raise exception 'Decision 3: a fresh account created a listing'; end if;
  denied := false;
  begin
    insert into game_ledger.want_orders(want_order_id, seeker_id, seeker_platform, template_id, offer_coins, status, expires_at)
      values ('ms-want-000090', p3, 'web', 'wukong', 100, 'open', pg_catalog.now() + interval '1 day');
  exception when raise_exception then
    denied := sqlerrm like 'TRADE_ACCOUNT_TOO_NEW%';
  end;
  if not denied then raise exception 'Decision 3: a fresh account posted a want order'; end if;
  denied := false;
  begin
    insert into game_ledger.market_trade_history(trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned)
      values ('ms-hist-000090', 'stall', 'ms-asset-000001', 'wukong', 'wukong-base', 'base', 1, 0, p1, p2, 'web->web', 100, 5);
  exception when raise_exception then
    denied := sqlerrm like 'TRADE_ACCOUNT_TOO_NEW%';
  end;
  if not denied then raise exception 'Decision 3: a trade settled with a fresh party'; end if;
  -- OD9: a review-sandboxed account is exempt (it already trades only with the owner-run counterparty).
  update game_ledger.accounts set review_sandbox = true where player_id = p3;
  if game_ledger.trade_account_wait(p3) <> interval '0' then
    raise exception 'Decision 3: a review-sandboxed account should not wait';
  end if;
  insert into game_ledger.want_orders(want_order_id, seeker_id, seeker_platform, template_id, offer_coins, status, expires_at)
    values ('ms-want-000091', p3, 'web', 'wukong', 100, 'cancelled', pg_catalog.now() + interval '1 day');
  -- The owner (not the API role) pre-ages the two trading fixtures past 24 hours.
  execute 'reset role';
  update game_ledger.accounts set created_at = pg_catalog.now() - interval '25 hours' where player_id in (p1, p2);
  execute 'set local role game_api';
  if game_ledger.trade_account_wait(p1) <> interval '0' then
    raise exception 'Decision 3: an account older than 24 hours should not wait';
  end if;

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

  -- 8b. Decision 4 (c): one daily claim per account per UTC day: the amount and the number of cards the database
  -- expects, each card the claimer's own new base-printing copy of a different pool character.
  if game_ledger.daily_claim_coins() <> 100 or game_ledger.daily_claim_card_count() <> 3
     or cardinality(game_ledger.daily_claim_pool()) <> 39 then
    raise exception 'Decision 4: daily claim settings changed without updating this test';
  end if;
  if game_ledger.daily_claim_printing('wukong') is distinct from 'legacy/wukong'
     or game_ledger.daily_claim_printing('tangsanzang') is distinct from 'wx01-001-base'
     or game_ledger.daily_claim_printing('not-in-pool') is not null
     or (select count(*) from unnest(game_ledger.daily_claim_pool()) t where game_ledger.daily_claim_printing(t) is null) <> 0 then
    raise exception 'Decision 4: the daily claim base printings do not cover the pool';
  end if;
  insert into game_ledger.card_assets(asset_id, template_id, printing_id, owner_id, custody, origin)
    values ('ms-asset-000050', 'qingxiao', 'legacy/qingxiao', p2, 'owned', 'daily-claim'),
           ('ms-asset-000051', 'yaoheng', 'legacy/yaoheng', p2, 'owned', 'daily-claim'),
           ('ms-asset-000052', 'qingxiao', 'legacy/qingxiao', p1, 'owned', 'daily-claim'),
           ('ms-asset-000053', 'wukong', 'wx01-005-aa1', p1, 'owned', 'daily-claim'),
           ('ms-asset-000054', 'chiling', 'legacy/chiling', p2, 'owned', 'daily-claim'),
           ('ms-asset-000055', 'shuangli', 'legacy/shuangli', p2, 'owned', 'daily-claim'),
           ('ms-asset-000056', 'qingxiao', 'legacy/qingxiao', p2, 'owned', 'daily-claim'),
           ('ms-asset-000057', 'cangjiao', 'legacy/cangjiao', p1, 'owned', 'daily-claim'),
           ('ms-asset-000058', 'yanxin', 'legacy/yanxin', p1, 'owned', 'daily-claim');
  -- The caller's claim_day is ignored: the database uses today (UTC), then credits the coins with a ledger entry.
  insert into game_ledger.daily_claims(player_id, claim_day, coins)
    values (p2, date '2000-01-01', 100);
  if not exists (select 1 from game_ledger.daily_claims where player_id = p2 and claim_day = claim_today) then
    raise exception 'Decision 4: the daily claim did not take the database day';
  end if;
  if (select coins from game_ledger.accounts where player_id = p2) <> 600 then
    raise exception 'Decision 4: the daily claim did not credit 100 coins';
  end if;
  if not exists (
    select 1 from game_ledger.currency_entries
    where account_id = p2 and delta = 100 and reason = 'daily-claim'
      and settlement_key = 'daily-claim:' || p2::text || ':' || claim_today::text
  ) then
    raise exception 'Decision 4: the daily claim wrote no matching currency entry';
  end if;
  insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
    values (p2, date '2000-01-01', 1, 'qingxiao', 'legacy/qingxiao', 'ms-asset-000050'),
           (p2, claim_today, 2, 'yaoheng', 'legacy/yaoheng', 'ms-asset-000051');
  -- Three copies of one character are refused: a claim's cards are different characters.
  refusal := null;
  begin
    insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
      values (p2, claim_today, 3, 'qingxiao', 'legacy/qingxiao', 'ms-asset-000056');
  exception when raise_exception then
    refusal := sqlerrm;
  end;
  if coalesce(refusal, '') not like 'DAILY_CLAIM_DUPLICATE_CARD%' then
    raise exception 'Decision 4: a claim holding the same character twice was accepted (got %)', refusal;
  end if;
  insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
    values (p2, claim_today, 3, 'chiling', 'legacy/chiling', 'ms-asset-000054');
  if (select count(*) from game_ledger.daily_claim_cards where player_id = p2 and claim_day = claim_today) <> 3 then
    raise exception 'Decision 4: the card rows did not take the database day';
  end if;
  -- The commit-time check passes for exactly three cards (run now instead of at commit), then waits again.
  execute 'set constraints game_ledger.daily_claims_card_count_trg immediate';
  execute 'set constraints game_ledger.daily_claims_card_count_trg deferred';
  -- A fourth card is refused.
  refusal := null;
  begin
    insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
      values (p2, claim_today, 4, 'shuangli', 'legacy/shuangli', 'ms-asset-000055');
  exception when raise_exception then
    refusal := sqlerrm;
  end;
  if coalesce(refusal, '') not like 'DAILY_CLAIM_CARD_COUNT_MISMATCH%' then
    raise exception 'Decision 4: a fourth claim card was accepted (got %)', refusal;
  end if;
  denied := false;
  begin
    insert into game_ledger.daily_claims(player_id, claim_day, coins)
      values (p2, claim_today, 100);
  exception when unique_violation then
    denied := true;
  end;
  if not denied then raise exception 'Decision 4: a second claim on the same UTC day was accepted'; end if;
  -- Any other amount is refused, including the provisional 20 coins it replaced.
  foreach probe_coins in array array[20, 99, 101]::bigint[] loop
    refusal := null;
    begin
      insert into game_ledger.daily_claims(player_id, claim_day, coins)
        values (p1, claim_today, probe_coins);
    exception when raise_exception then
      refusal := sqlerrm;
    end;
    if coalesce(refusal, '') not like 'DAILY_CLAIM_AMOUNT_MISMATCH%' then
      raise exception 'Decision 4: a claim of % coins was accepted (got %)', probe_coins, refusal;
    end if;
  end loop;
  -- A claim for p1 that tries a card outside the pool, a non-base printing, another account's card and a slot past
  -- the third, then commits with only two cards: each card is refused, and the commit-time check (run now) refuses
  -- the claim, which undoes it and its coins.
  coins_before := (select coins from game_ledger.accounts where player_id = p1);
  refusal := null;
  begin
    insert into game_ledger.daily_claims(player_id, claim_day, coins) values (p1, claim_today, 100);
    begin
      insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
        values (p1, claim_today, 1, 'not-in-pool', 'not-in-pool-base', 'ms-asset-000001');
      raise exception 'Decision 4: a claim card outside the pool was accepted';
    exception when raise_exception then
      if sqlerrm not like 'DAILY_CLAIM_POOL_MISMATCH%' then raise; end if;
    end;
    -- The claimer's own daily-claim copy of a pool template is still refused unless it is the base printing.
    begin
      insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
        values (p1, claim_today, 1, 'wukong', 'wx01-005-aa1', 'ms-asset-000053');
      raise exception 'Decision 4: a claim card of a non-base printing was accepted';
    exception when raise_exception then
      if sqlerrm not like 'DAILY_CLAIM_PRINTING_MISMATCH%' then raise; end if;
    end;
    begin
      insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
        values (p1, claim_today, 1, 'yaoheng', 'legacy/yaoheng', 'ms-asset-000051');
      raise exception 'Decision 4: a claim card naming another account''s card was accepted';
    exception when raise_exception then
      if sqlerrm not like 'DAILY_CLAIM_CARD_MISMATCH%' then raise; end if;
    end;
    begin
      insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
        values (p1, claim_today, 4, 'qingxiao', 'legacy/qingxiao', 'ms-asset-000052');
      raise exception 'Decision 4: a claim card in slot 4 was accepted';
    exception when raise_exception then
      if sqlerrm not like 'DAILY_CLAIM_CARD_COUNT_MISMATCH%' then raise; end if;
    end;
    insert into game_ledger.daily_claim_cards(player_id, claim_day, slot, template_id, printing_id, asset_id)
      values (p1, claim_today, 1, 'cangjiao', 'legacy/cangjiao', 'ms-asset-000057'),
             (p1, claim_today, 2, 'yanxin', 'legacy/yanxin', 'ms-asset-000058');
    execute 'set constraints game_ledger.daily_claims_card_count_trg immediate';
  exception when raise_exception then
    refusal := sqlerrm;
  end;
  if coalesce(refusal, '') not like 'DAILY_CLAIM_CARD_COUNT_MISMATCH%not 2.' then
    raise exception 'Decision 4: a claim of two cards was accepted (got %)', refusal;
  end if;
  if exists (select 1 from game_ledger.daily_claims where player_id = p1)
     or exists (select 1 from game_ledger.daily_claim_cards where player_id = p1)
     or (select coins from game_ledger.accounts where player_id = p1) <> coins_before then
    raise exception 'Decision 4: a refused claim left its row, cards or coins behind';
  end if;
  denied := false;
  begin
    update game_ledger.daily_claims set coins = 1000 where player_id = p2;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'Decision 4: game_api was allowed to UPDATE append-only daily_claims'; end if;
  denied := false;
  begin
    delete from game_ledger.daily_claims where player_id = p2;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'Decision 4: game_api was allowed to DELETE daily_claims'; end if;
  denied := false;
  begin
    update game_ledger.daily_claim_cards set template_id = 'wukong' where player_id = p2;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'Decision 4: game_api was allowed to UPDATE append-only daily_claim_cards'; end if;
  denied := false;
  begin
    delete from game_ledger.daily_claim_cards where player_id = p2;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'Decision 4: game_api was allowed to DELETE daily_claim_cards'; end if;
  execute 'reset role';
  execute 'set local role authenticated';
  denied := false;
  begin
    perform 1 from game_ledger.daily_claims;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role read game_ledger.daily_claims'; end if;
  denied := false;
  begin
    perform 1 from game_ledger.daily_claim_cards;
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role read game_ledger.daily_claim_cards'; end if;
  denied := false;
  begin
    perform game_ledger.daily_claim_card_count();
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role executed game_ledger.daily_claim_card_count'; end if;
  denied := false;
  begin
    perform game_ledger.trade_account_wait(p1);
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role executed game_ledger.trade_account_wait'; end if;
  denied := false;
  begin
    perform game_ledger.daily_claim_printing('wukong');
  exception when insufficient_privilege then
    denied := true;
  end;
  if not denied then raise exception 'authenticated role executed game_ledger.daily_claim_printing'; end if;
  execute 'reset role';
  execute 'set local role game_api';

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
