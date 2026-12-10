/** Live PostgreSQL 17 multi-connection concurrency, wash-trade SQL, and escrow-expiry verifier
 *  for PostgresMarketEngine (P2P Market v2).
 *  Requires loopback TEST_DATABASE_URL pointing at disposable database mythseal_test (after migrations). */
import assert from 'node:assert/strict';
import pg from 'pg';
import { mintRpcDeletionProof } from '../server/auth-proofs.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { PostgresAuthoritativeLedger } from '../server/ledger-postgres.mjs';
import { PostgresMarketEngine } from '../server/market-postgres.mjs';
import { DAILY_CLAIM_CARD_COUNT, DAILY_CLAIM_CARD_POOL, DAILY_CLAIM_COINS, pickDailyClaimTemplates } from '../market-core.mjs';
import { defaultPrintId } from '../printing-catalogue.mjs';

const { Pool } = pg;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Lists every game_ledger table.column whose text form contains the given auth id. */
async function authIdHolders(pool, authId) {
  const cols = await pool.query(
    `SELECT c.table_name, c.column_name
     FROM information_schema.columns c
     JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
     WHERE c.table_schema = 'game_ledger' AND t.table_type = 'BASE TABLE'
     ORDER BY c.table_name, c.column_name`,
  );
  const holders = [];
  for (const { table_name: table, column_name: column } of cols.rows) {
    const res = await pool.query(
      `SELECT count(*)::int AS c FROM game_ledger.${pg.escapeIdentifier(table)} WHERE ${pg.escapeIdentifier(column)}::text ILIKE $1`,
      [`%${authId}%`],
    );
    if (res.rows[0].c > 0) holders.push(`${table}.${column}`);
  }
  return holders;
}

function assertLoopbackTestDb(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid loopback PostgreSQL URL for mythseal_test.');
  }
  const okHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !okHost || parsed.pathname !== '/mythseal_test' || parsed.search || parsed.hash) {
    throw new Error('Refusing non-loopback or non-mythseal_test TEST_DATABASE_URL.');
  }
}

async function run() {
  const url = process.env.TEST_DATABASE_URL || '';
  assertLoopbackTestDb(url);

  const pool = new Pool({ connectionString: url, max: 8 });
  const uIos = 'de73b050-00b6-4f47-966c-2a9ce7000001';
  const uSteam = 'de73b050-00b6-4f47-966c-2a9ce7000002';
  const uWeb = 'de73b050-00b6-4f47-966c-2a9ce7000003';
  const uAndroid = 'de73b050-00b6-4f47-966c-2a9ce7000004';
  const allUsers = [uIos, uSteam, uWeb, uAndroid];

  let clockMs = Date.parse('2026-12-02T12:00:00Z');
  const nowFn = () => new Date(clockMs);
  // Ledger rows are keyed by pseudonymous player ids (LG1); captured once so checks and cleanup survive deletion.
  const pid = {};

  try {
    await pool.query(
      `INSERT INTO auth.users(id, email)
       VALUES ($1, 'ios@market.local'), ($2, 'steam@market.local'), ($3, 'web@market.local'), ($4, 'android@market.local')
       ON CONFLICT (id) DO NOTHING`,
      allUsers,
    );

    const ledger = new PostgresAuthoritativeLedger({ pool, useGameApiRole: true, chainId: 84532, nowFn });
    const market = new PostgresMarketEngine({ pool, useGameApiRole: true, nowFn });

    for (const [idx, uid] of allUsers.entries()) {
      await ledger.grantStarterRoster({ actorId: uid, idempotencyKey: `mkt-init-${idx}`, startingCoins: 2000 });
    }
    for (const row of (await pool.query('SELECT user_id, player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])', [allUsers])).rows) {
      pid[row.user_id] = row.player_id;
    }
    assert.equal(Object.keys(pid).length, allUsers.length);
    for (const uid of allUsers) assert.notEqual(pid[uid], uid, 'LG1: player_id must not reuse the auth id');
    const pub = {};
    for (const uid of allUsers) pub[uid] = await market.getPublicId(uid);

    // -------------------------------------------------------------------------
    // 0. DECISION 4 (c) DAILY CLAIM + DECISION 3 (b) 24 h ACCOUNT AGE (database clock)
    // -------------------------------------------------------------------------
    const claimStatusBefore = await market.getDailyClaimStatus(uIos);
    assert.equal(claimStatusBefore.claimedToday, false);
    assert.equal(claimStatusBefore.coins, DAILY_CLAIM_COINS);
    assert.equal(claimStatusBefore.cardsPerClaim, DAILY_CLAIM_CARD_COUNT, 'SQL and JS cards per claim must match');
    assert.deepEqual(claimStatusBefore.cardPool, [...DAILY_CLAIM_CARD_POOL], 'SQL and JS daily claim pools must match');
    const claim = await market.claimDaily({ actorId: uIos, idempotencyKey: 'daily-claim-ios-1' });
    assert.equal(claim.claimDay, claimStatusBefore.claimDay);
    assert.equal(claim.coins, DAILY_CLAIM_COINS);
    assert.equal(claim.accountCoins, 2000 + DAILY_CLAIM_COINS);
    assert.equal(claim.cards.length, DAILY_CLAIM_CARD_COUNT);
    assert.deepEqual(
      claim.cards.map(c => c.templateId),
      pickDailyClaimTemplates(pid[uIos], claim.claimDay),
      'Postgres derives the cards from the claim key (player_id and UTC day)',
    );
    assert.equal(new Set(claim.cards.map(c => c.templateId)).size, DAILY_CLAIM_CARD_COUNT, 'the cards are different characters');
    for (const card of claim.cards) {
      assert.ok(DAILY_CLAIM_CARD_POOL.includes(card.templateId));
      assert.equal(card.printingId, defaultPrintId(card.templateId));
      assert.equal(card.treatment, 'base');
    }
    assert.deepEqual(await market.claimDaily({ actorId: uIos, idempotencyKey: 'daily-claim-ios-1' }), claim, 'claim retries replay the receipt');
    await assert.rejects(
      () => market.claimDaily({ actorId: uIos, idempotencyKey: 'daily-claim-ios-2' }),
      err => err.code === 'DAILY_CLAIM_ALREADY_TAKEN' && err.status === 409 && err.details.nextClaimAt === claim.nextClaimAt,
    );
    assert.equal((await market.getDailyClaimStatus(uIos)).claimedToday, true);
    const iosAfterClaim = await ledger.getAccountSnapshot(uIos);
    assert.equal(iosAfterClaim.coins, 2000 + DAILY_CLAIM_COINS);
    for (const card of claim.cards) {
      assert.equal(iosAfterClaim.activeDeckAssetIds.includes(card.assetId), false, 'the claimed cards land outside the deck');
      assert.equal(iosAfterClaim.assets.find(a => a.assetId === card.assetId)?.origin, 'daily-claim');
    }
    const claimCardRows = await pool.query(
      'SELECT slot, template_id, printing_id, asset_id, claim_day::text AS claim_day FROM game_ledger.daily_claim_cards WHERE player_id = $1 ORDER BY slot',
      [pid[uIos]],
    );
    assert.deepEqual(
      claimCardRows.rows,
      claim.cards.map((c, i) => ({ slot: i + 1, template_id: c.templateId, printing_id: c.printingId, asset_id: c.assetId, claim_day: claim.claimDay })),
      'one daily_claim_cards row per card, in slot order',
    );
    assert.doesNotMatch(JSON.stringify(claim), UUID_RE, 'LG2: the claim receipt carries no UUID');
    // Postgres refuses a claim that differs, written directly as game_api and committed for real.
    const asGameApi = async fn => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL ROLE game_api');
        await fn(client);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    };
    let probeSerial = 0;
    const mintClaimCopies = async (client, playerId, templates) => {
      const ids = [];
      for (const templateId of templates) {
        const assetId = `ms-asset-99${String(++probeSerial).padStart(4, '0')}`;
        await client.query(
          `INSERT INTO game_ledger.card_assets (asset_id, template_id, printing_id, owner_id, custody, origin)
           VALUES ($1, $2, $3, $4, 'owned', 'daily-claim')`,
          [assetId, templateId, defaultPrintId(templateId), playerId],
        );
        ids.push(assetId);
      }
      return ids;
    };
    const insertClaimCards = async (client, playerId, templates, assetIds) => {
      for (const [i, templateId] of templates.entries()) {
        await client.query(
          `INSERT INTO game_ledger.daily_claim_cards (player_id, claim_day, slot, template_id, printing_id, asset_id)
           VALUES ($1, (pg_catalog.now() AT TIME ZONE 'UTC')::date, $2, $3, $4, $5)`,
          [playerId, i + 1, templateId, defaultPrintId(templateId), assetIds[i]],
        );
      }
    };
    const steamCoinsBefore = (await ledger.getAccountSnapshot(uSteam)).coins;
    // Two cards: every insert succeeds, and the commit is refused (the engine reports the database's code).
    await assert.rejects(
      () =>
        market._withTx(async client => {
          const templates = ['qingxiao', 'chiling'];
          const assetIds = await mintClaimCopies(client, pid[uSteam], templates);
          await client.query('INSERT INTO game_ledger.daily_claims (player_id, claim_day, coins) VALUES ($1, CURRENT_DATE, $2)', [pid[uSteam], DAILY_CLAIM_COINS]);
          await insertClaimCards(client, pid[uSteam], templates, assetIds);
        }),
      err => err.code === 'DAILY_CLAIM_CARD_COUNT_MISMATCH' && err.status === 500,
    );
    // Four cards: the fourth insert is refused.
    await assert.rejects(
      () =>
        asGameApi(async client => {
          const templates = ['qingxiao', 'chiling', 'shuangli', 'cangjiao'];
          const assetIds = await mintClaimCopies(client, pid[uSteam], templates);
          await client.query('INSERT INTO game_ledger.daily_claims (player_id, claim_day, coins) VALUES ($1, CURRENT_DATE, $2)', [pid[uSteam], DAILY_CLAIM_COINS]);
          await insertClaimCards(client, pid[uSteam], templates, assetIds);
        }),
      err => /^DAILY_CLAIM_CARD_COUNT_MISMATCH/.test(err.message),
    );
    // Another amount, including the provisional 20 coins it replaced, is refused.
    for (const coins of [20, DAILY_CLAIM_COINS + 1]) {
      await assert.rejects(
        () => asGameApi(client => client.query('INSERT INTO game_ledger.daily_claims (player_id, claim_day, coins) VALUES ($1, CURRENT_DATE, $2)', [pid[uSteam], coins])),
        err => /^DAILY_CLAIM_AMOUNT_MISMATCH/.test(err.message),
      );
    }
    // Three copies of one character are refused.
    await assert.rejects(
      () =>
        asGameApi(async client => {
          const templates = ['qingxiao', 'qingxiao', 'qingxiao'];
          const assetIds = await mintClaimCopies(client, pid[uSteam], templates);
          await client.query('INSERT INTO game_ledger.daily_claims (player_id, claim_day, coins) VALUES ($1, CURRENT_DATE, $2)', [pid[uSteam], DAILY_CLAIM_COINS]);
          await insertClaimCards(client, pid[uSteam], templates, assetIds);
        }),
      err => /^DAILY_CLAIM_DUPLICATE_CARD/.test(err.message),
    );
    // A committed claim is closed: no later transaction can add a card to it.
    await assert.rejects(
      () =>
        asGameApi(async client => {
          const spare = DAILY_CLAIM_CARD_POOL.find(t => !claim.cards.some(c => c.templateId === t));
          const [assetId] = await mintClaimCopies(client, pid[uIos], [spare]);
          await client.query(
            `INSERT INTO game_ledger.daily_claim_cards (player_id, claim_day, slot, template_id, printing_id, asset_id)
             VALUES ($1, $2::date, 4, $3, $4, $5)`,
            [pid[uIos], claim.claimDay, spare, defaultPrintId(spare), assetId],
          );
        }),
      err => /^DAILY_CLAIM_CLOSED/.test(err.message),
    );
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM game_ledger.daily_claims WHERE player_id = $1', [pid[uSteam]])).rows[0].n, 0);
    assert.equal((await ledger.getAccountSnapshot(uSteam)).coins, steamCoinsBefore, 'a refused claim credits nothing');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM game_ledger.card_assets WHERE origin = 'daily-claim' AND owner_id = $1", [pid[uSteam]])).rows[0].n, 0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM game_ledger.daily_claim_cards WHERE player_id = $1', [pid[uIos]])).rows[0].n, DAILY_CLAIM_CARD_COUNT);
    // A fresh account cannot trade its claimed card yet (24 h by the database clock), whatever the engine clock says.
    await assert.rejects(
      () => market.createListing({ actorId: uIos, assetId: claim.cards[0].assetId, priceCoins: 40, platform: 'ios', idempotencyKey: 'claim-list-too-new' }),
      err => err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.status === 403 && err.details.retryAfterSeconds > 86000,
    );
    // The database refuses the same trade written directly as game_api, too.
    const directClient = await pool.connect();
    try {
      await directClient.query('BEGIN');
      await directClient.query('SET LOCAL ROLE game_api');
      await assert.rejects(
        () =>
          directClient.query(
            `INSERT INTO game_ledger.trade_listings (listing_id, asset_id, seller_id, price_coins, status, expires_at)
             VALUES ('ms-trade-999990', $1, $2, 40, 'open', pg_catalog.now() + interval '1 day')`,
            [claim.cards[0].assetId, pid[uIos]],
          ),
        err => /^TRADE_ACCOUNT_TOO_NEW/.test(err.message),
      );
    } finally {
      await directClient.query('ROLLBACK').catch(() => {});
      directClient.release();
    }
    // The owner pre-ages every test account past 24 hours (the API role cannot change created_at).
    await pool.query(
      "UPDATE game_ledger.accounts SET created_at = pg_catalog.now() - interval '25 hours' WHERE user_id = ANY($1::uuid[])",
      [allUsers],
    );
    // Simulate the next UTC day by moving today's claim back one day (owner only), then claim again.
    await pool.query(
      `UPDATE game_ledger.currency_entries SET settlement_key = 'daily-claim:' || account_id::text || ':' || ((pg_catalog.now() AT TIME ZONE 'UTC')::date - 1)::text
       WHERE account_id = $1 AND reason = 'daily-claim'`,
      [pid[uIos]],
    );
    await pool.query('UPDATE game_ledger.daily_claims SET claim_day = claim_day - 1 WHERE player_id = $1', [pid[uIos]]);
    const claim2 = await market.claimDaily({ actorId: uIos, idempotencyKey: 'daily-claim-ios-2' });
    assert.equal(claim2.accountCoins, 2000 + 2 * DAILY_CLAIM_COINS);
    assert.equal(claim2.cards.length, DAILY_CLAIM_CARD_COUNT);
    for (const card of claim2.cards) assert.ok(!claim.cards.some(c => c.assetId === card.assetId), 'each claim mints new copies');
    // The claimed card now trades under the normal rules: list it, then cancel.
    const claimListing = await market.createListing({
      actorId: uIos,
      assetId: claim.cards[0].assetId,
      priceCoins: 40,
      platform: 'ios',
      idempotencyKey: 'claim-list-ok',
    });
    await market.cancelListing({ actorId: uIos, listingId: claimListing.listingId, idempotencyKey: 'claim-list-cancel' });

    // Seed earned tradable copies (outside active deck) across platforms.
    const wkIos = await ledger.grantEarnedAsset({
      actorId: uIos,
      templateId: 'wukong',
      printingId: 'wx01-005-aa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-wk-ios',
    });
    const bgSteam = await ledger.grantEarnedAsset({
      actorId: uSteam,
      templateId: 'baigu',
      printingId: 'wx01-009-laa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-bg-steam',
    });
    const tsSteam = await ledger.grantEarnedAsset({
      actorId: uSteam,
      templateId: 'tieshan',
      printingId: 'wx01-010-aa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-ts-steam',
    });
    const tsAndroid = await ledger.grantEarnedAsset({
      actorId: uAndroid,
      templateId: 'tieshan',
      printingId: 'wx01-010-aa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-ts-android',
    });
    const gySteam = await ledger.grantEarnedAsset({
      actorId: uSteam,
      templateId: 'guanyin',
      printingId: 'wx01-003-aa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-gy-steam',
    });
    const gyAndroid = await ledger.grantEarnedAsset({
      actorId: uAndroid,
      templateId: 'guanyin',
      printingId: 'wx01-003-aa1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-gy-android',
    });
    const fcOfferWeb = await ledger.grantEarnedAsset({
      actorId: uWeb,
      templateId: 'wukong',
      printingId: 'wx01-005-tr1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-fc-web',
    });
    const washInkIos = await ledger.grantEarnedAsset({
      actorId: uIos,
      templateId: 'liuer',
      printingId: 'wx01-012-ink1',
      origin: 'mkt-pg-test',
      idempotencyKey: 'grant-wash-ios',
    });

    // -------------------------------------------------------------------------
    // 1. CONCURRENT RACE: Buy Now (Web) vs Accept Barter (iOS seller) on SAME listing!
    // -------------------------------------------------------------------------
    const listing = await market.createListing({
      actorId: uIos,
      assetId: wkIos.assetId,
      priceCoins: 400,
      platform: 'ios',
      note: 'Alt-Art Wukong from iOS',
      idempotencyKey: 'list-wk-race',
    });
    const barter = await market.proposeBarterOnListing({
      actorId: uSteam,
      listingId: listing.listingId,
      offeredAssetIds: [bgSteam.assetId],
      offeredCoins: 100,
      platform: 'steam',
      note: 'Baigu Leader + 100 coins',
      idempotencyKey: 'barter-wk-race',
    });

    const buyVsBarter = await Promise.allSettled([
      market.buyListing({ actorId: uWeb, listingId: listing.listingId, buyerPlatform: 'web', idempotencyKey: 'race-buy-web' }),
      market.acceptBarter({ actorId: uIos, barterId: barter.barterId, idempotencyKey: 'race-accept-ios' }),
    ]);
    const bbWins = buyVsBarter.filter(r => r.status === 'fulfilled');
    const bbFails = buyVsBarter.filter(r => r.status === 'rejected');
    assert.equal(bbWins.length, 1, 'Exactly one of Buy Now vs Accept Barter must win');
    assert.equal(bbFails.length, 1, 'Competing Buy Now / Accept Barter must be rejected');
    assert.equal(bbFails[0].reason.code, 'LISTING_NOT_OPEN');

    const winnerKind = bbWins[0].value.kind;
    const bgAfter = (await pool.query('SELECT owner_id, custody FROM game_ledger.card_assets WHERE asset_id = $1', [bgSteam.assetId])).rows[0];
    if (winnerKind === 'stall') {
      // Barter lost -> proposer card and 100-coin escrow must both be refunded!
      assert.equal(bgAfter.owner_id, pid[uSteam]);
      assert.equal(bgAfter.custody, 'owned');
      assert.equal((await ledger.getAccountSnapshot(uSteam)).coins, 2000);
    } else {
      // Barter won -> cards swapped atomically!
      assert.equal(bgAfter.owner_id, pid[uIos]);
      assert.equal(bgAfter.custody, 'owned');
      assert.equal((await ledger.getAccountSnapshot(uWeb)).coins, 2000);
    }

    // -------------------------------------------------------------------------
    // 2. CONCURRENT RACE: Dual Friend Trade Code redeem (MS-XXXX-XXXX, 0% fee)
    // -------------------------------------------------------------------------
    const fc = await market.createFriendTradeCode({
      actorId: uWeb,
      offeredAssetIds: [fcOfferWeb.assetId],
      wantTemplateId: 'guanyin',
      platform: 'web',
      note: 'Zero-fee friend swap',
      idempotencyKey: 'fc-create-1',
    });
    assert.match(fc.code, /^MS-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);

    const fcRace = await Promise.allSettled([
      market.redeemFriendTradeCode({
        actorId: uSteam,
        code: fc.code,
        counterAssetIds: [gySteam.assetId],
        platform: 'steam',
        idempotencyKey: 'fc-redeem-steam',
      }),
      market.redeemFriendTradeCode({
        actorId: uAndroid,
        code: fc.code,
        counterAssetIds: [gyAndroid.assetId],
        platform: 'android',
        idempotencyKey: 'fc-redeem-android',
      }),
    ]);
    const fcWins = fcRace.filter(r => r.status === 'fulfilled');
    const fcFails = fcRace.filter(r => r.status === 'rejected');
    assert.equal(fcWins.length, 1, 'Exactly one friend may redeem a code');
    assert.equal(fcFails.length, 1);
    assert.equal(fcFails[0].reason.code, 'CODE_NOT_OPEN');
    assert.equal(fcWins[0].value.feeBurned, 0);

    // -------------------------------------------------------------------------
    // 3. CONCURRENT RACE: Dual Want Order fill (escrowed bounty)
    // -------------------------------------------------------------------------
    const want = await market.postWantOrder({
      actorId: uIos,
      templateId: 'tieshan',
      treatment: 'aa',
      offerCoins: 200,
      platform: 'ios',
      note: 'Looking for Alt-Art Tieshan',
      idempotencyKey: 'want-post-1',
    });
    const wantRace = await Promise.allSettled([
      market.fulfillWantOrder({
        actorId: uSteam,
        wantOrderId: want.wantOrderId,
        assetId: tsSteam.assetId,
        sellerPlatform: 'steam',
        idempotencyKey: 'want-fill-steam',
      }),
      market.fulfillWantOrder({
        actorId: uAndroid,
        wantOrderId: want.wantOrderId,
        assetId: tsAndroid.assetId,
        sellerPlatform: 'android',
        idempotencyKey: 'want-fill-android',
      }),
    ]);
    const wantWins = wantRace.filter(r => r.status === 'fulfilled');
    const wantFails = wantRace.filter(r => r.status === 'rejected');
    assert.equal(wantWins.length, 1, 'Exactly one seller may fill a Want Order');
    assert.equal(wantFails.length, 1);
    assert.equal(wantFails[0].reason.code, 'WANT_NOT_OPEN');
    assert.equal(wantWins[0].value.feeBurned, 10);
    assert.equal(wantWins[0].value.sellerNetCoins, 190);

    // Advance virtual clock beyond the 72h symmetric wash window so Section 3's random winner
    // (uAndroid vs uSteam filling uIos's Want Order) never contaminates Section 4's uIos -> uAndroid opening leg.
    clockMs += 73 * 3600 * 1000;

    // -------------------------------------------------------------------------
    // 4. 24h RE-LIST COOLDOWN + SYMMETRIC 72h RECIPROCAL WASH-TRADE SQL EXCLUSION
    // -------------------------------------------------------------------------
    const honestInkWeb = await ledger.grantEarnedAsset({
      actorId: uWeb,
      templateId: 'liuer',
      printingId: 'wx01-012-ink1',
      origin: 'mkt-pg-honest',
      idempotencyKey: 'grant-honest-web',
    });
    const honestList = await market.createListing({
      actorId: uWeb,
      assetId: honestInkWeb.assetId,
      priceCoins: 300,
      platform: 'web',
      idempotencyKey: 'honest-list-1',
    });
    const honestSale = await market.buyListing({
      actorId: uSteam,
      listingId: honestList.listingId,
      buyerPlatform: 'steam',
      idempotencyKey: 'honest-buy-1',
    });
    assert.equal(honestSale.washFlag, false);

    // Colluding pair uIos <-> uAndroid tries 1400 opening leg + 1500 return leg after 25h!
    const washList1 = await market.createListing({
      actorId: uIos,
      assetId: washInkIos.assetId,
      priceCoins: 1400,
      platform: 'ios',
      idempotencyKey: 'wash-list-1',
    });
    const washLeg1 = await market.buyListing({
      actorId: uAndroid,
      listingId: washList1.listingId,
      buyerPlatform: 'android',
      idempotencyKey: 'wash-buy-1',
    });
    assert.equal(washLeg1.washFlag, false);

    // Immediate re-list blocked by 24h cooldown!
    await assert.rejects(
      () =>
        market.createListing({
          actorId: uAndroid,
          assetId: washInkIos.assetId,
          priceCoins: 1500,
          platform: 'android',
          idempotencyKey: 'wash-list-too-soon',
        }),
      err => err.code === 'TRADE_COOLDOWN_ACTIVE' && err.status === 409,
    );

    // Advance virtual clock +25h (past 24h cooldown, inside 72h wash window).
    clockMs += 25 * 3600 * 1000;
    const washList2 = await market.createListing({
      actorId: uAndroid,
      assetId: washInkIos.assetId,
      priceCoins: 1500,
      platform: 'android',
      idempotencyKey: 'wash-list-2',
    });
    const washSale = await market.buyListing({
      actorId: uIos,
      listingId: washList2.listingId,
      buyerPlatform: 'ios',
      idempotencyKey: 'wash-buy-2',
    });
    assert.equal(washSale.washFlag, true, 'Reciprocal B->A trade within 72h must set wash_flag = true');

    const refBand = await market.getReferenceBand('liuer', 'ink');
    assert.deepEqual(
      refBand,
      { count: 1, min: 300, median: 300, max: 300 },
      'SQL percentile_cont(0.5) symmetric pair quarantine must exclude BOTH 1400 opening and 1500 return legs',
    );

    // -------------------------------------------------------------------------
    // 5. CANCELLATIONS & EXPIRY SWEEP (100% ESCROW REFUND + LEDGER CONSERVATION)
    // -------------------------------------------------------------------------
    const expAsset1 = await ledger.grantEarnedAsset({
      actorId: uWeb,
      templateId: 'nezha',
      origin: 'mkt-pg-expiry',
      idempotencyKey: 'grant-exp-1',
    });
    const expAsset2 = await ledger.grantEarnedAsset({
      actorId: uSteam,
      templateId: 'niumowang',
      origin: 'mkt-pg-expiry',
      idempotencyKey: 'grant-exp-2',
    });
    const expAsset3 = await ledger.grantEarnedAsset({
      actorId: uAndroid,
      templateId: 'bajie',
      origin: 'mkt-pg-expiry',
      idempotencyKey: 'grant-exp-3',
    });

    // Test manual cancel Want Order & cancel Friend Code refunds first.
    const cancelWant = await market.postWantOrder({
      actorId: uWeb,
      templateId: 'wukong',
      offerCoins: 150,
      platform: 'web',
      idempotencyKey: 'want-to-cancel',
    });
    const wantCancelled = await market.cancelWantOrder({
      actorId: uWeb,
      wantOrderId: cancelWant.wantOrderId,
      idempotencyKey: 'want-cancel-exec',
    });
    assert.equal(wantCancelled.refundedCoins, 150);

    // Create 1 of each primitive to expire via sweepExpired().
    const expListing = await market.createListing({
      actorId: uWeb,
      assetId: expAsset1.assetId,
      priceCoins: 220,
      platform: 'web',
      durationHours: 24,
      idempotencyKey: 'exp-list',
    });
    await market.proposeBarterOnListing({
      actorId: uSteam,
      listingId: expListing.listingId,
      offeredAssetIds: [expAsset2.assetId],
      offeredCoins: 80,
      platform: 'steam',
      durationHours: 48,
      idempotencyKey: 'exp-barter',
    });
    await market.createFriendTradeCode({
      actorId: uAndroid,
      offeredAssetIds: [expAsset3.assetId],
      platform: 'android',
      durationHours: 24,
      idempotencyKey: 'exp-fc',
    });
    await market.postWantOrder({
      actorId: uIos,
      templateId: 'guanyin',
      offerCoins: 120,
      platform: 'ios',
      durationHours: 24,
      idempotencyKey: 'exp-want',
    });

    clockMs += 96 * 3600 * 1000;
    const sweep = await market.sweepExpired();
    assert.equal(sweep.expiredListings, 1);
    assert.equal(sweep.expiredBarters, 1);
    assert.equal(sweep.expiredCodes, 1);
    assert.equal(sweep.expiredWants, 1);

    // Verify all 3 cards returned cleanly to custody='owned' and zero coins remain stuck in escrow.
    const expCustodies = await pool.query(
      'SELECT asset_id, custody FROM game_ledger.card_assets WHERE asset_id = ANY($1::text[])',
      [[expAsset1.assetId, expAsset2.assetId, expAsset3.assetId]],
    );
    assert.ok(expCustodies.rows.every(r => r.custody === 'owned'), 'All expired escrowed/listed cards must return to owned');

    // -------------------------------------------------------------------------
    // 6. REAL-TIME PRICE ALERTS, NOTIFICATION INBOX & ACID POSTGRES LISTEN/NOTIFY
    // -------------------------------------------------------------------------
    const listenClient = await pool.connect();
    const receivedNotifies = [];
    try {
      await listenClient.query('LISTEN mythseal_market_events');
      listenClient.on('notification', msg => {
        if (msg.channel === 'mythseal_market_events' && msg.payload) {
          receivedNotifies.push(JSON.parse(msg.payload));
        }
      });

      const alert = await market.createPriceAlert({
        actorId: uSteam,
        templateId: 'nezha',
        minLevel: 1,
        maxPriceCoins: 250,
        idempotencyKey: 'pg-alert-nezha',
      });
      assert.equal(alert.status, 'active');

      // uWeb lists returned nezha copy at 210 <= 250 -> triggers uSteam's alert & ACID pg_notify!
      const alertListing = await market.createListing({
        actorId: uWeb,
        assetId: expAsset1.assetId,
        priceCoins: 210,
        platform: 'web',
        durationHours: 24,
        idempotencyKey: 'pg-list-triggers-alert',
      });
      assert.equal(alertListing.triggeredAlerts, 1, 'Matching listing must auto-trigger active price alert');

      // Allow short event-loop flush for async Postgres NOTIFY frame delivery.
      await new Promise(r => setTimeout(r, 80));
      const matchedNotify = receivedNotifies.find(
        n => n.eventType === 'price_alert_triggered' && n.recipientId === pid[uSteam] && n.alertId === alert.alertId,
      );
      assert.ok(matchedNotify, 'PostgreSQL LISTEN mythseal_market_events must receive ACID pg_notify on commit');
      assert.equal(JSON.stringify(receivedNotifies).includes(uSteam), false, 'LG1: pg_notify payloads carry no auth id');
      // The SSE gateway routes these payloads by resolving the signed-in auth id to the same player id.
      assert.equal(await market.getPlayerId(uSteam), matchedNotify.recipientId);

      const inboxBefore = await market.getNotifications(uSteam);
      assert.ok(inboxBefore.unreadCount >= 1);
      const alertEvent = inboxBefore.items.find(ev => ev.eventType === 'price_alert_triggered' && ev.listingId === alertListing.listingId);
      assert.ok(alertEvent);
      // LG2 (review T2): the counterparty is named by public id; no UUID reaches the inbox.
      assert.equal(alertEvent.actorPublicId, pub[uWeb]);
      assert.doesNotMatch(JSON.stringify(inboxBefore), UUID_RE, 'LG2: notifications carry no UUID');

      const alertsAfter = await market.getPriceAlerts(uSteam);
      assert.equal(alertsAfter.find(a => a.alertId === alert.alertId)?.status, 'triggered');

      const readRes = await market.markNotificationsRead({ actorId: uSteam });
      assert.equal(readRes.unreadCount, 0);

      // Cancel the test listing so asset returns to owned cleanly.
      await market.cancelListing({ actorId: uWeb, listingId: alertListing.listingId, idempotencyKey: 'pg-cancel-alert-list' });
    } finally {
      await listenClient.query('UNLISTEN mythseal_market_events').catch(() => {});
      listenClient.release();
    }

    // -------------------------------------------------------------------------
    // 7. BACKPACK STORAGE HYGIENE (LOCK/TRADE BINDER), WISHLIST AUTO-FULFILL & MUTUAL PROFILE MATCH
    // -------------------------------------------------------------------------
    // Locking expAsset1 blocks listing with 409 ASSET_LOCKED; setting forTrade unlocks & puts it in Trade Binder.
    await market.setAssetTag({ actorId: uWeb, assetId: expAsset1.assetId, locked: true });
    await assert.rejects(
      () =>
        market.createListing({
          actorId: uWeb,
          assetId: expAsset1.assetId,
          priceCoins: 200,
          platform: 'web',
          idempotencyKey: 'pg-locked-blocked',
        }),
      err => err.code === 'ASSET_LOCKED' && err.status === 409,
    );
    await market.setAssetTag({ actorId: uWeb, assetId: expAsset1.assetId, locked: false, forTrade: true });
    await market.setAssetTag({ actorId: uSteam, assetId: expAsset2.assetId, forTrade: true });

    // Mutual Wishlist: uSteam wants nezha (with auto-linked Price Alert <= 230), uWeb wants niumowang!
    const wishSteam = await market.addWishlistItem({
      actorId: uSteam,
      templateId: 'nezha',
      featured: true,
      autoRemove: true,
      maxAlertPrice: 230,
      idempotencyKey: 'pg-wish-steam',
    });
    assert.ok(wishSteam.linkedAlertId, 'Wishlist with maxAlertPrice must atomically create linked price_alert');
    await market.addWishlistItem({
      actorId: uWeb,
      templateId: 'niumowang',
      featured: true,
      autoRemove: true,
      idempotencyKey: 'pg-wish-web',
    });
    await market.setProfileShowcase({
      actorId: uSteam,
      handle: '霧隱行者',
      platform: 'steam',
      leaderAssetId: expAsset2.assetId,
      showcaseAssetIds: [expAsset2.assetId],
      playmatId: 'sajin-lacquer',
      sleeveId: 'song-celadon',
      bio: 'Steam Deck 收集玩家',
    });

    const prof = await market.getPublicProfile(uSteam, { viewerId: uWeb });
    assert.equal(prof.handle, '霧隱行者');
    assert.equal(prof.playmatId, 'sajin-lacquer');
    assert.equal(prof.sleeveId, 'song-celadon');
    assert.equal(prof.showcaseCards.length, 1);
    assert.equal(prof.mutualMatch.isMutual, true, 'PostgreSQL getPublicProfile must detect live Mutual Match');

    // Ring 2 Closed-Beta Allowlist persistence & revocation under game_api RLS.
    assert.equal(await market.isBetaAllowed(uWeb), false);
    const betaGrant = await market.setBetaAccess({ accountId: uWeb, enabled: true, cohort: 'beta-wave-1', inviteCode: 'WAVE1-TEST' });
    assert.equal(betaGrant.enabled, true);
    assert.equal(await market.isBetaAllowed(uWeb), true);
    await market.setBetaAccess({ accountId: uWeb, enabled: false, cohort: 'beta-wave-1', inviteCode: 'WAVE1-TEST' });
    assert.equal(await market.isBetaAllowed(uWeb), false);

    // When uSteam buys uWeb's nezha stall, uSteam's auto_remove wishlist must transition to 'fulfilled'!
    const wishFulfillList = await market.createListing({
      actorId: uWeb,
      assetId: expAsset1.assetId,
      priceCoins: 200,
      platform: 'web',
      idempotencyKey: 'pg-wish-fulfill-list',
    });
    await market.buyListing({
      actorId: uSteam,
      listingId: wishFulfillList.listingId,
      buyerPlatform: 'steam',
      idempotencyKey: 'pg-wish-fulfill-buy',
    });
    const steamActiveWishes = await market.getWishlist(uSteam, { activeOnly: true });
    assert.equal(steamActiveWishes.length, 0, 'Acquiring a wishlisted card must auto-fulfill active wishlist item');

    // -------------------------------------------------------------------------
    // 8. POKÉMON-STYLE CARD PASSPORT, 1.5x TRADED XP, RIBBONS & POSTGRES IMMUTABILITY TRIGGER
    // -------------------------------------------------------------------------
    // expAsset1 was minted by uWeb (birthPlatform=web) and bought by uSteam (steam) above -> traded cross-platform!
    const tradedPassport = await market.getCardPassport(expAsset1.assetId, { viewerClearedChapters: 2 });
    assert.equal(tradedPassport.birthDna.originalOwnerPublicId, pub[uWeb], 'Original Trainer (OT) must remain uWeb after trade');
    assert.equal(tradedPassport.holderState.ownerPublicId, pub[uSteam]);
    // LG2 (review T2): passports name owners by public id or handle only; no UUID anywhere, provenance included.
    assert.doesNotMatch(JSON.stringify(tradedPassport), UUID_RE, 'LG2: passport carries no UUID');
    assert.equal(tradedPassport.birthDna.originalOwnerHandle, pub[uWeb], 'A trainer with no handle shows its public id');
    assert.equal(tradedPassport.livingHistory.ownerHistory[0].handle, pub[uWeb]);
    assert.equal(tradedPassport.holderState.isTradedCard, true);
    assert.equal(tradedPassport.holderState.xpMultiplier, 1.5);
    assert.equal(tradedPassport.holderState.bond, 10, 'Stall trade must reset holder bond to 10');
    assert.equal(tradedPassport.livingHistory.tradeCount, 1);
    assert.equal(tradedPassport.livingHistory.ownerHistory.length, 1);
    assert.ok(
      tradedPassport.livingHistory.ribbons.some(r => r.id === 'cross-realm-voyager'),
      'Cross-platform trade (web -> steam) must stamp cross-realm-voyager ribbon',
    );
    assert.equal(tradedPassport.digestValid, true, 'PostgreSQL state_digest must match canonical SHA-256');

    // Battle with traded card earns 1.5x Traded XP Boost + clutch & fire-mountain ribbons + bond growth!
    const tradedBattle = await market.recordCardBattle({
      actorId: uSteam,
      assetId: expAsset1.assetId,
      mode: 'expedition',
      won: true,
      roundsWonByCard: 2,
      clutchWin: true,
      fireMountainClear: true,
      idempotencyKey: 'pg-traded-battle-1',
    });
    // base 20 + 2*6 + 8 clutch = 40 * 1.5 = 60 XP!
    assert.equal(tradedBattle.xpBreakdown.gainedXp, 60);
    assert.equal(tradedBattle.isTradedCard, true);
    assert.equal(tradedBattle.bond, 16);
    assert.ok(tradedBattle.ribbons.includes('clutch-hero'));
    assert.ok(tradedBattle.ribbons.includes('fire-mountain-victor'));

    // Friend Trade Code swap (fcOfferWeb) must have stamped oathbound-traveler + friend bond 25!
    const friendPassport = await market.getCardPassport(fcOfferWeb.assetId);
    assert.equal(friendPassport.holderState.bond, 25, 'Friend Trade Code must set warmer starting bond 25');
    assert.ok(friendPassport.livingHistory.ribbons.some(r => r.id === 'oathbound-traveler'));

    // Prove PostgreSQL BEFORE UPDATE immutability trigger actively blocks tampering!
    await assert.rejects(
      () => pool.query('UPDATE game_ledger.card_assets SET original_owner_id = $2 WHERE asset_id = $1', [expAsset1.assetId, pid[uSteam]]),
      err => /CARD_PASSPORT_IMMUTABLE_OT/.test(err.message),
      'DB trigger must reject mutating original_owner_id',
    );
    await assert.rejects(
      () => pool.query('UPDATE game_ledger.card_assets SET xp = 0 WHERE asset_id = $1', [expAsset1.assetId]),
      err => /CARD_PASSPORT_MONOTONIC_VIOLATION/.test(err.message),
      'DB trigger must reject rolling back xp',
    );
    await assert.rejects(
      () => pool.query('UPDATE game_ledger.card_assets SET ribbons = \'{}\' WHERE asset_id = $1', [expAsset1.assetId]),
      err => /CARD_PASSPORT_RIBBON_STRIPPED/.test(err.message),
      'DB trigger must reject stripping earned ribbons',
    );

    // -------------------------------------------------------------------------
    // 9. PHASE T GATES: LG1 (TRADER-SAFE AUTH DELETE), LG2 (PUBLIC IDs), LG6 (CARD CONSERVATION), LG11 (REPORT/BLOCK)
    // -------------------------------------------------------------------------
    // 9a. LG2: Public profile lookup via opaque publicId & getPublicId / getTradeTargetMeta live SQL parity.
    const webSnap = await ledger.getAccountSnapshot(uWeb);
    assert.match(webSnap.publicId, /^ms-trd-[0-9a-f]{12}$/);
    const steamSnap = await ledger.getAccountSnapshot(uSteam);
    assert.equal(await market.getPublicId(uSteam), steamSnap.publicId);
    const publicSteamProf = await market.getPublicProfile(steamSnap.publicId, { viewerId: uWeb });
    assert.equal(publicSteamProf.publicId, steamSnap.publicId);
    assert.equal(publicSteamProf.accountId, undefined);

    // 9b. Open stall + counterparty barter + open want for uWeb, then test LG11 Report/Block & LG6 Card Audit!
    const delAssetWeb = await ledger.grantEarnedAsset({
      actorId: uWeb,
      templateId: 'bajie',
      origin: 'mkt-pg-phase-t',
      idempotencyKey: 'grant-del-web-phase-t',
    });
    const delListing = await market.createListing({
      actorId: uWeb,
      assetId: delAssetWeb.assetId,
      priceCoins: 240,
      platform: 'web',
      note: 'fair-swap',
      idempotencyKey: 'pg-phase-t-list',
    });
    const metaListing = await market.getTradeTargetMeta({ listingId: delListing.listingId });
    assert.deepEqual(metaListing, {
      kind: 'listing',
      ownerPublicId: webSnap.publicId,
      ownerReviewSandbox: false,
      counterpartyPublicId: null,
      counterpartyReviewSandbox: false,
      coins: 240,
    });
    const liveListings = await market.browseListings({ viewerId: uAndroid });
    const foundDel = liveListings.find(l => l.listingId === delListing.listingId);
    assert.ok(foundDel);
    assert.equal(foundDel.sellerPublicId, webSnap.publicId, 'LG2: browseListings exposes opaque sellerPublicId');
    assert.equal(foundDel.sellerId, undefined, 'LG2: browseListings must never expose raw auth UUID sellerId');

    // LG11: Report + Block hides uWeb's listing from uAndroid, and Unblock restores it!
    const rep = await market.reportUgc({
      actorId: uAndroid,
      targetPublicId: webSnap.publicId,
      listingId: delListing.listingId,
      reason: 'spam',
    });
    assert.match(rep.reportId, /^ms-rep-/);
    await market.blockTrader({ actorId: uAndroid, targetPublicId: webSnap.publicId });
    assert.equal(
      (await market.browseListings({ viewerId: uAndroid })).some(l => l.listingId === delListing.listingId),
      false,
      'LG11: blocked trader listings must be hidden from blocker',
    );
    assert.deepEqual(await market.listBlockedTraders(uAndroid), [webSnap.publicId]);
    await market.unblockTrader({ actorId: uAndroid, targetPublicId: webSnap.publicId });
    assert.equal(
      (await market.browseListings({ viewerId: uAndroid })).some(l => l.listingId === delListing.listingId),
      true,
    );

    const steamCoinsBeforeBarter = (await ledger.getAccountSnapshot(uSteam)).coins;
    await market.proposeBarterOnListing({
      actorId: uSteam,
      listingId: delListing.listingId,
      offeredAssetIds: [expAsset2.assetId],
      offeredCoins: 80,
      platform: 'steam',
      note: 'open-to-barter',
      idempotencyKey: 'pg-phase-t-barter',
    });
    await market.postWantOrder({
      actorId: uWeb,
      templateId: 'wukong',
      offerCoins: 150,
      platform: 'web',
      note: 'looking-for-aa',
      idempotencyKey: 'pg-phase-t-want',
    });

    // Confirm uWeb has at least one personal market_events inbox row (barter_received) before deletion.
    const inboxBeforeDelete = Number(
      (await pool.query('SELECT COUNT(*)::int AS c FROM game_ledger.market_events WHERE recipient_id = $1', [pid[uWeb]])).rows[0].c,
    );
    assert.ok(inboxBeforeDelete >= 1, 'Expected uWeb to have >=1 market_events inbox row before deletion');

    // LG6 mid-escrow check: 1 listed card + 1 escrowed card, 0 duplicate escrows -> cardsConserved === true!
    const midAudit = await market.getEconomyAudit();
    assert.equal(midAudit.listedCardAssets, 1);
    assert.equal(midAudit.openListingAssets, 1);
    assert.equal(midAudit.escrowedCardAssets, 1);
    assert.equal(midAudit.openEscrowAssets, 1);
    assert.equal(midAudit.duplicateEscrowAssets, 0);
    assert.equal(midAudit.cardsConserved, true);

    // 9c. LG1 + PHASE 3 COMBINED LIVE PROOF: Seed a private_backup.journeys_v3 cloud save for uWeb,
    // then execute the real Phase 3 `public.mythseal_account_delete(rp1_proof, req_hash)` RPC as `authenticated`!
    // Must atomically cascade cloud backups, record a sessionless deletion receipt, unwind active Trading Post
    // escrows, refund counterparties, purge uWeb's market_events inbox, and pseudonymize uWeb with ZERO FK errors!
    const deleteReqHash = '9999b05000b64f47966c2a9ce70000039999b05000b64f47966c2a9ce7000003';
    const hasPhase3DeleteRpc = Boolean(
      (await pool.query("SELECT to_regprocedure('public.mythseal_account_delete(text,text)') AS fn")).rows[0].fn,
    );
    assert.equal(hasPhase3DeleteRpc, true, 'Phase 3 public.mythseal_account_delete RPC must exist in mythseal_test');

    const rpcProofKey = 'mythseal-test-rpc-proof-key-v1-do-not-use-in-prod';
    await pool.query(
      `INSERT INTO vault.decrypted_secrets (name, decrypted_secret)
       VALUES ('mythseal_rpc_proof_key', $1)
       ON CONFLICT (name) DO UPDATE SET decrypted_secret = excluded.decrypted_secret`,
      [rpcProofKey],
    );

    const authClient = await pool.connect();
    let deleteResult;
    let statusResult;
    try {
      await authClient.query('BEGIN');
      await authClient.query('SET LOCAL ROLE authenticated');
      await authClient.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uWeb]);
      await authClient.query(
        `SELECT public.mythseal_backup_v3_write(
           0,
           '{"format":"mythseal.offline-journey","version":3,"profile":{"version":5,"collectionVersion":2,"collectionExpansion":2,"wx01":{},"expansion":{"version":1,"fireMountain":{"run":null}},"pending":null}}'::jsonb
         )`,
      );
      const { proof } = await mintRpcDeletionProof(rpcProofKey, {
        uid: uWeb,
        reqHash: deleteReqHash,
        method: 'email_code',
        platform: 'web',
      });
      deleteResult = (await authClient.query('SELECT public.mythseal_account_delete($1, $2) AS res', [proof, deleteReqHash])).rows[0].res;
      await authClient.query('SET LOCAL ROLE anon');
      statusResult = (await authClient.query('SELECT public.mythseal_deletion_status($1) AS res', [deleteReqHash])).rows[0].res;
      await authClient.query('COMMIT');
    } catch (err) {
      await authClient.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      authClient.release();
    }
    assert.equal(deleteResult?.deleted, true, 'Phase 3 mythseal_account_delete must succeed for active trader');
    assert.ok(deleteResult?.receipt, 'Phase 3 mythseal_account_delete must return deletion receipt UUID');
    assert.equal(statusResult?.completed, true);
    assert.equal(statusResult?.receipt, deleteResult.receipt);

    // Verify Phase 3 backup cascade AND LG1 market_events inbox purge both completed atomically!
    assert.equal(
      Number((await pool.query('SELECT COUNT(*)::int AS c FROM private_backup.journeys_v3 WHERE user_id = $1', [uWeb])).rows[0].c),
      0,
      'Phase 3 v3 journey backup must cascade on mythseal_account_delete',
    );
    assert.equal(
      Number((await pool.query('SELECT COUNT(*)::int AS c FROM game_ledger.market_events WHERE recipient_id = $1', [pid[uWeb]])).rows[0].c),
      0,
      'LG1: deleted trader personal market_events inbox rows must be purged',
    );

    // Counterparty uSteam receives 100% of their 80 coins & expAsset2 back!
    assert.equal((await ledger.getAccountSnapshot(uSteam)).coins, steamCoinsBeforeBarter);
    const steamBarterCard = (await pool.query('SELECT custody FROM game_ledger.card_assets WHERE asset_id = $1', [expAsset2.assetId])).rows[0];
    assert.equal(steamBarterCard.custody, 'owned');

    // uWeb's game_ledger account is a pseudonymized tombstone: no auth link, a fresh public id, no trading.
    const delAcct = (
      await pool.query('SELECT status, deleted_at, handle, user_id, public_id FROM game_ledger.accounts WHERE player_id = $1', [pid[uWeb]])
    ).rows[0];
    assert.equal(delAcct.status, 'deleted');
    assert.ok(delAcct.deleted_at);
    assert.equal(delAcct.handle, '已註銷旅人');
    assert.equal(delAcct.user_id, null, 'LG1: the tombstone keeps no auth link');
    assert.notEqual(delAcct.public_id, webSnap.publicId, 'LG1: the tombstone drops the public id other players saw');
    // The erased auth id no longer resolves to any ledger account.
    await assert.rejects(
      () =>
        market.createListing({
          actorId: uWeb,
          assetId: delAssetWeb.assetId,
          priceCoins: 100,
          platform: 'web',
          idempotencyKey: 'pg-deleted-acct-blocked',
        }),
      err => err.code === 'UNKNOWN_ACCOUNT' && err.status === 404,
    );

    // LG1 (review T1): no column of any game_ledger table still holds the erased auth UUID.
    assert.deepEqual(await authIdHolders(pool, uWeb), [], 'LG1: deleted trader auth id must be gone from game_ledger');
    // Counterparties' history is intact, keyed by the pseudonymous player id.
    assert.ok(
      Number(
        (
          await pool.query('SELECT count(*)::int AS c FROM game_ledger.market_trade_history WHERE seller_id = $1 OR buyer_id = $1', [
            pid[uWeb],
          ])
        ).rows[0].c,
      ) > 0,
      'LG1: trade history with the deleted trader must survive',
    );

    // Traded card expAsset1 (held by uSteam, OT = uWeb) keeps OT lineage, XP, ribbons & valid SHA-256 digest!
    const postDelPassport = await market.getCardPassport(expAsset1.assetId, { viewerClearedChapters: 2 });
    assert.equal(postDelPassport.birthDna.originalOwnerPublicId, delAcct.public_id);
    assert.equal(postDelPassport.birthDna.originalOwnerHandle, '已註銷旅人', 'Deleted trainer shows as the tombstone');
    assert.equal(postDelPassport.livingHistory.ownerHistory[0].handle, '已註銷旅人');
    assert.doesNotMatch(JSON.stringify(postDelPassport), UUID_RE);
    assert.equal(postDelPassport.livingHistory.xp, 60);
    assert.equal(postDelPassport.digestValid, true);

    // -------------------------------------------------------------------------
    // 10. REVIEW T4 / G-T: OWNER-TO-OWNER TRADE OF A STARTER CARD ON POSTGRES
    // -------------------------------------------------------------------------
    // The starter roster fills the active deck, so the owner-run grant mints one more copy outside it.
    const androidStarter = await ledger.getAccountSnapshot(uAndroid);
    const sourceAssetId = androidStarter.activeDeckAssetIds[0];
    const grantedCopy = (
      await pool.query("SELECT game_ledger.operator_grant_card_copy($1, $2, 'g-t') AS asset_id", [uAndroid, sourceAssetId])
    ).rows[0].asset_id;
    const copyRow = (await pool.query('SELECT owner_id, origin, custody FROM game_ledger.card_assets WHERE asset_id = $1', [grantedCopy])).rows[0];
    assert.deepEqual(copyRow, { owner_id: pid[uAndroid], origin: 'operator:g-t', custody: 'owned' });
    // The deck edit swaps the copy in, which frees the original starter card for the Trading Post.
    await assert.rejects(
      () => market.createListing({ actorId: uAndroid, assetId: sourceAssetId, priceCoins: 120, platform: 'android', idempotencyKey: 'gt-list-in-deck' }),
      err => err.code === 'ASSET_IN_ACTIVE_DECK',
    );
    const swappedDeck = [grantedCopy, ...androidStarter.activeDeckAssetIds.slice(1)];
    await ledger.setActiveDeck({ actorId: uAndroid, assetIds: swappedDeck, idempotencyKey: 'gt-deck-swap' });
    const gtListing = await market.createListing({
      actorId: uAndroid,
      assetId: sourceAssetId,
      priceCoins: 120,
      platform: 'android',
      idempotencyKey: 'gt-list-starter',
    });
    const gtSale = await market.buyListing({ actorId: uIos, listingId: gtListing.listingId, buyerPlatform: 'ios', idempotencyKey: 'gt-buy-starter' });
    assert.equal(gtSale.priceCoins, 120);
    assert.equal(
      (await pool.query('SELECT owner_id FROM game_ledger.card_assets WHERE asset_id = $1', [sourceAssetId])).rows[0].owner_id,
      pid[uIos],
    );

    // -------------------------------------------------------------------------
    // 11. REVIEW T2: LG2 UUID SCAN OVER THE HTTP API ON POSTGRES
    // -------------------------------------------------------------------------
    const handle = createLedgerHandler({
      ledger,
      market,
      authenticate: async request => {
        const id = request.headers.get('x-verify-actor');
        return id ? { id, platform: 'web' } : null;
      },
    });
    const httpEnv = { LEDGER_ENABLED: 'true', APP_ORIGIN: 'https://mythseal.com', REVIEW_TRADING_SANDBOX: 'off' };
    const httpGet = async (path, actor) => {
      const res = await handle(new Request(`https://mythseal.com${path}`, { headers: { 'x-verify-actor': actor } }), httpEnv);
      assert.equal(res.status, 200, path);
      return res.text();
    };
    const seenTexts = [
      await httpGet('/api/v1/ledger/market/overview', uIos),
      await httpGet(`/api/v1/ledger/market/assets/${sourceAssetId}/passport`, uSteam),
      await httpGet(`/api/v1/ledger/market/assets/${expAsset1.assetId}/passport`, uIos),
      await httpGet('/api/v1/ledger/market/notifications', uAndroid),
      await httpGet('/api/v1/ledger/market/notifications', uSteam),
      await httpGet(`/api/v1/ledger/market/profile/${pub[uSteam]}`, uIos),
      await httpGet('/api/v1/ledger/account', uIos),
      await httpGet('/api/v1/ledger/listings', uIos),
      await httpGet('/api/v1/ledger/daily-claim', uIos),
    ];
    for (const text of seenTexts) assert.doesNotMatch(text, UUID_RE, 'LG2: no UUID in any public response');
    const rawProfile = await handle(
      new Request(`https://mythseal.com/api/v1/ledger/market/profile/${uSteam}`, { headers: { 'x-verify-actor': uIos } }),
      httpEnv,
    );
    assert.equal(rawProfile.status, 404, 'LG2: profiles are not addressable by auth UUID');
    // OD9: a target the SQL lookup cannot find is refused before any trade transaction runs.
    const missingBuy = await handle(
      new Request('https://mythseal.com/api/v1/ledger/market/listings/ms-trade-999999999/buy', {
        method: 'POST',
        headers: {
          'x-verify-actor': uIos,
          origin: 'https://mythseal.com',
          'content-type': 'application/json',
          'idempotency-key': 'verify-missing-target-buy',
        },
        body: '{}',
      }),
      httpEnv,
    );
    assert.equal(missingBuy.status, 404, 'OD9: a missing trade target fails closed');
    assert.equal((await missingBuy.json()).error.code, 'UNKNOWN_LISTING');

    const audit = await market.getEconomyAudit();
    assert.equal(audit.escrowedCoinsTotal, 0, 'Zero coins may remain stuck in escrow after sweepExpired & trader auth deletion');
    assert.equal(audit.ledgerBalanced, true, 'accounts SUM(coins) must equal currency_entries SUM(delta)');
    assert.equal(audit.cardsConserved, true, 'LG6: live SQL card conservation audit must pass');
    assert.equal(audit.duplicateEscrowAssets, 0);
    assert.equal(audit.washExcludedTrades, 1);
    assert.ok(audit.burnedCoinsTotal > 0, 'Burned market coin sink must be positive');

    console.log(
      `READY: PostgresMarketEngine v2 verified (buyVsBarterWinner=${winnerKind}, friendCodeRace=1win/1conflict, wantRace=1win/1conflict, washRefMedian=${refBand.median}, sweep=1/1/1/1, pgNotifyDelivered=${receivedNotifies.length}, mutualMatch=true, wishAutoFulfilled=true, phase3PlusLg1AtomicDelete=true, lg6CardsConserved=${audit.cardsConserved}, burnedCoins=${audit.burnedCoinsTotal}, ledgerBalanced=${audit.ledgerBalanced})`,
    );
  } finally {
    // Ledger rows are keyed by player_id; uWeb's tombstone no longer carries its auth id.
    const ids = Object.values(pid).length
      ? Object.values(pid)
      : (await pool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])', [allUsers])).rows.map(r => r.player_id);
    await pool.query(
      "DELETE FROM private_account.deletion_receipts WHERE request_hash = '9999b05000b64f47966c2a9ce70000039999b05000b64f47966c2a9ce7000003'",
    ).catch(() => {});
    await pool.query('DELETE FROM game_ledger.ugc_reports WHERE reporter_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.blocked_traders WHERE blocker_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.market_beta_allowlist WHERE account_id = ANY($1::uuid[])', [ids]);
    await pool.query('UPDATE game_ledger.accounts SET leader_asset_id = NULL, showcase_asset_ids = \'{}\' WHERE player_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.wishlists WHERE account_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.market_events WHERE recipient_id = ANY($1::uuid[]) OR actor_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.price_alerts WHERE account_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.market_trade_history WHERE seller_id = ANY($1::uuid[]) OR buyer_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.barter_offers WHERE seller_id = ANY($1::uuid[]) OR proposer_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.friend_trade_codes WHERE creator_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.want_orders WHERE seeker_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.trade_listings WHERE seller_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.daily_claims WHERE player_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.currency_entries WHERE account_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.command_receipts WHERE actor_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM auth.users WHERE id = ANY($1::uuid[])', [allUsers]);
    await pool.query('DELETE FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[])', [ids]);
    await pool.end();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
