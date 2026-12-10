/** Live PostgreSQL 17 integration & concurrency race verifier for PostgresAuthoritativeLedger.
 * Requires loopback TEST_DATABASE_URL pointing at disposable database mythseal_test (after migrations). */
import assert from 'node:assert/strict';
import pg from 'pg';
import { privateKeyToAccount } from 'viem/accounts';
import { PostgresAuthoritativeLedger } from '../server/ledger-postgres.mjs';
import { PostgresMarketEngine } from '../server/market-postgres.mjs';

const { Pool } = pg;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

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

function seededRng(seed = 11) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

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

async function run() {
  const url = process.env.TEST_DATABASE_URL || '';
  assertLoopbackTestDb(url);

  const pool = new Pool({ connectionString: url, max: 8 });
  const sellerId = 'de73b050-00b6-4f47-966c-1ed9e4100001';
  const buyer1Id = 'de73b050-00b6-4f47-966c-1ed9e4100002';
  const buyer2Id = 'de73b050-00b6-4f47-966c-1ed9e4100003';
  const editionId = 'pg-race-wukong-v1';
  let playerIds = [];

  try {
    await pool.query(
      `INSERT INTO auth.users(id, email)
       VALUES ($1, 'seller@test.local'), ($2, 'buyer1@test.local'), ($3, 'buyer2@test.local')
       ON CONFLICT (id) DO NOTHING`,
      [sellerId, buyer1Id, buyer2Id],
    );

    const ledger = new PostgresAuthoritativeLedger({
      pool,
      useGameApiRole: true,
      chainId: 84532,
      nowFn: () => new Date('2026-12-01T22:10:00Z'),
    });
    const market = new PostgresMarketEngine({
      pool,
      useGameApiRole: true,
      nowFn: () => new Date('2026-12-01T22:10:00Z'),
    });

    // LG4: Legacy zero-fee listing/fill methods must be removed from PostgresAuthoritativeLedger.
    assert.equal(ledger.createTradeListing, undefined);
    assert.equal(ledger.fillTradeListing, undefined);
    assert.equal(ledger.cancelTradeListing, undefined);

    await ledger.registerEdition({
      editionId,
      templateId: 'wukong',
      artManifestUri: 'ipfs://bafybeipgracewukongmanifest',
      imageUri: 'ipfs://bafybeipgracewukongimage',
      cap: 1,
    });

    // 1. Starter grants + idempotent replay + conflict detection.
    const s1 = await ledger.grantStarterRoster({ actorId: sellerId, idempotencyKey: 'init-s', startingCoins: 100 });
    const s1Replay = await ledger.grantStarterRoster({ actorId: sellerId, idempotencyKey: 'init-s', startingCoins: 100 });
    assert.deepEqual(s1Replay, s1);
    await assert.rejects(
      () => ledger.grantStarterRoster({ actorId: sellerId, idempotencyKey: 'init-s', startingCoins: 999 }),
      err => err.code === 'IDEMPOTENCY_CONFLICT' && err.status === 409,
    );
    // A second starter under a new key is refused, including when both keys race (one account per auth user).
    const starterRace = await Promise.allSettled([
      ledger.grantStarterRoster({ actorId: buyer1Id, idempotencyKey: 'init-b1', startingCoins: 400 }),
      ledger.grantStarterRoster({ actorId: buyer1Id, idempotencyKey: 'init-b1-dup', startingCoins: 400 }),
    ]);
    assert.equal(starterRace.filter(r => r.status === 'fulfilled').length, 1, 'Exactly one racing starter grant may win');
    assert.equal(starterRace.find(r => r.status === 'rejected').reason.code, 'STARTER_ALREADY_GRANTED');
    await ledger.grantStarterRoster({ actorId: buyer2Id, idempotencyKey: 'init-b2', startingCoins: 400 });

    // LG1 (review T1): each account gets a fresh random player_id; the auth id stays only in accounts.user_id.
    const keyRows = (
      await pool.query('SELECT user_id, player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])', [
        [sellerId, buyer1Id, buyer2Id],
      ])
    ).rows;
    assert.equal(keyRows.length, 3);
    for (const row of keyRows) assert.notEqual(row.player_id, row.user_id, 'player_id must not reuse the auth id');
    playerIds = keyRows.map(r => r.player_id);
    const sellerPlayerId = keyRows.find(r => r.user_id === sellerId).player_id;
    assert.doesNotMatch(JSON.stringify(s1), UUID_RE, 'LG2: starter grant response carries no UUID');

    // 2. Grant earned wukong copy, play full authoritative 4-round battle in Postgres, verify XP.
    const earned = await ledger.grantEarnedAsset({
      actorId: sellerId,
      templateId: 'wukong',
      origin: 'pg-test-clear',
      idempotencyKey: 'grant-wk',
    });
    const sellerDeck = [s1.activeDeckAssetIds[0], earned.assetId, ...s1.activeDeckAssetIds.slice(2)];
    const m = await ledger.startMatch({
      actorId: sellerId,
      deckAssetIds: sellerDeck,
      idempotencyKey: 'pg-match-start',
      rng: () => 0.99,
    });
    const orderedHand = ['wukong', ...m.playerHand.filter(c => c !== 'wukong')];
    const rng = seededRng(19);
    let st = { status: 'playing' };
    for (let r = 0; r < 4 && st.status === 'playing'; r++) {
      st = await ledger.submitTurn({
        actorId: sellerId,
        matchId: m.matchId,
        move: { cardId: orderedHand[r], pills: 2, fury: false },
        idempotencyKey: `pg-turn-${r}`,
        rng,
      });
    }
    const settlement = await ledger.settleMatch({
      actorId: sellerId,
      matchId: m.matchId,
      idempotencyKey: 'pg-settle',
    });
    const trainedXp = settlement.awardedAssets.find(a => a.id === earned.assetId)?.xp ?? 0;
    assert.ok(trainedXp > 0, 'Expected trained XP > 0 after Postgres-settled battle');

    // Decision 3 (b): a fresh account is refused with the time remaining (database clock), then the owner
    // pre-ages the three test accounts past 24 hours (the API role cannot).
    await assert.rejects(
      () => market.createListing({ actorId: sellerId, assetId: earned.assetId, priceCoins: 250, platform: 'web', idempotencyKey: 'pg-list-too-new' }),
      err => err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.status === 403 && err.details.retryAfterSeconds > 86000,
    );
    await pool.query(
      "UPDATE game_ledger.accounts SET created_at = pg_catalog.now() - interval '25 hours' WHERE user_id = ANY($1::uuid[])",
      [[sellerId, buyer1Id, buyer2Id]],
    );

    // 3. Review T4: a server-validated deck edit decides which cards the market may take.
    const trainedDeck = await ledger.setActiveDeck({ actorId: sellerId, assetIds: sellerDeck, idempotencyKey: 'deck-trained' });
    assert.deepEqual(trainedDeck.activeDeckAssetIds, sellerDeck);
    await assert.rejects(
      () => market.createListing({ actorId: sellerId, assetId: earned.assetId, priceCoins: 250, platform: 'web', idempotencyKey: 'pg-list-in-deck' }),
      err => err.code === 'ASSET_IN_ACTIVE_DECK' && err.status === 409,
    );
    await assert.rejects(
      () => ledger.setActiveDeck({ actorId: sellerId, assetIds: [s1.activeDeckAssetIds[0], ...sellerDeck.slice(0, 7)], idempotencyKey: 'deck-dup' }),
      err => err.code === 'INVALID_DECK',
    );
    await assert.rejects(
      () => ledger.setActiveDeck({ actorId: buyer1Id, assetIds: s1.activeDeckAssetIds, idempotencyKey: 'deck-not-mine' }),
      err => err.code === 'ASSET_NOT_OWNED' && err.status === 403,
    );
    // Swapping the starter copy back in frees the trained earned copy for the Trading Post.
    await ledger.setActiveDeck({ actorId: sellerId, assetIds: s1.activeDeckAssetIds, idempotencyKey: 'deck-starter' });

    // 4. Concurrent dual-buyer race on the SAME P2P listing via 5%-fee Market v2 (LG2 + LG4)!
    const listing = await market.createListing({
      actorId: sellerId,
      assetId: earned.assetId,
      priceCoins: 250,
      platform: 'web',
      idempotencyKey: 'pg-list-1',
    });
    const openBefore = await ledger.listOpenListings();
    const matchedOpen = openBefore.find(l => l.listingId === listing.listingId && l.card.xp === trainedXp);
    assert.ok(matchedOpen, 'Open listing must reflect server-settled battle XP');
    assert.match(matchedOpen.sellerPublicId, /^ms-trd-[0-9a-f]{12}$/, 'LG2: open listing must expose opaque sellerPublicId');
    assert.equal(matchedOpen.sellerId, undefined, 'LG2: open listing must never expose raw auth UUID sellerId');
    assert.doesNotMatch(JSON.stringify(openBefore), UUID_RE, 'LG2: open listings (incl. provenance) carry no UUID');
    assert.doesNotMatch(JSON.stringify(await ledger.getAccountSnapshot(sellerId)), UUID_RE, 'LG2: snapshot carries no UUID');

    const preCoinsTotal =
      (await ledger.getAccountSnapshot(sellerId)).coins +
      (await ledger.getAccountSnapshot(buyer1Id)).coins +
      (await ledger.getAccountSnapshot(buyer2Id)).coins;

    const raceResults = await Promise.allSettled([
      market.buyListing({ actorId: buyer1Id, listingId: listing.listingId, buyerPlatform: 'web', idempotencyKey: 'b1-buy' }),
      market.buyListing({ actorId: buyer2Id, listingId: listing.listingId, buyerPlatform: 'web', idempotencyKey: 'b2-buy' }),
    ]);
    const fulfilled = raceResults.filter(r => r.status === 'fulfilled');
    const rejected = raceResults.filter(r => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one buyer must win concurrent listing race');
    assert.equal(rejected.length, 1, 'Second concurrent buyer must be rejected');
    assert.equal(rejected[0].reason.code, 'LISTING_NOT_OPEN');
    assert.equal(fulfilled[0].value.feeBurned, 12, '5% burned coin sink on 250 coins must equal 12');

    const postCoinsTotal =
      (await ledger.getAccountSnapshot(sellerId)).coins +
      (await ledger.getAccountSnapshot(buyer1Id)).coins +
      (await ledger.getAccountSnapshot(buyer2Id)).coins;
    assert.equal(
      postCoinsTotal + fulfilled[0].value.feeBurned,
      preCoinsTotal,
      'Total earned coins + 5% burned sink must be strictly conserved across race',
    );

    // 5. Real cryptographic SIWE linking + concurrent edition seal cap=1 race!
    const w1 = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
    const w2 = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');
    for (const [acctId, wallet] of [
      [buyer1Id, w1],
      [buyer2Id, w2],
    ]) {
      const ch = await ledger.issueWalletLinkChallenge({
        actorId: acctId,
        address: wallet.address,
        domain: 'mythseal.com',
        uri: 'https://mythseal.com/api/v1/ledger/wallet/link',
      });
      const sig = await wallet.signMessage({ message: ch.message });
      await ledger.confirmWalletLink({ actorId: acctId, nonce: ch.nonce, message: ch.message, signature: sig });
    }

    const wkB1 = await ledger.grantEarnedAsset({
      actorId: buyer1Id,
      templateId: 'wukong',
      origin: 'pg-seal-test',
      idempotencyKey: 'wk-b1',
    });
    const wkB2 = await ledger.grantEarnedAsset({
      actorId: buyer2Id,
      templateId: 'wukong',
      origin: 'pg-seal-test',
      idempotencyKey: 'wk-b2',
    });

    const sealRace = await Promise.allSettled([
      ledger.requestSealToCollectible({
        actorId: buyer1Id,
        assetId: wkB1.assetId,
        editionId,
        recipientWallet: w1.address,
        initialMetadataUri: 'ipfs://bafybeisealb1/metadata.json',
        idempotencyKey: 'seal-b1',
      }),
      ledger.requestSealToCollectible({
        actorId: buyer2Id,
        assetId: wkB2.assetId,
        editionId,
        recipientWallet: w2.address,
        initialMetadataUri: 'ipfs://bafybeisealb2/metadata.json',
        idempotencyKey: 'seal-b2',
      }),
    ]);
    const sealOk = sealRace.filter(r => r.status === 'fulfilled');
    const sealFail = sealRace.filter(r => r.status === 'rejected');
    assert.equal(sealOk.length, 1, 'Exactly one player must win cap=1 concurrent seal race');
    assert.equal(sealFail.length, 1);
    assert.equal(sealFail[0].reason.code, 'EDITION_CAP_REACHED');

    // LG1 (review T1): receipts, matches, coins and history are keyed by player_id; the auth ids appear nowhere
    // in game_ledger except accounts.user_id.
    for (const authId of [sellerId, buyer1Id, buyer2Id]) {
      const holders = await authIdHolders(pool, authId);
      assert.deepEqual(holders, ['accounts.user_id'], `auth id must live only in accounts.user_id, found ${holders}`);
    }
    assert.ok(
      Number((await pool.query('SELECT count(*)::int AS c FROM game_ledger.command_receipts WHERE actor_id = $1', [sellerPlayerId])).rows[0].c) > 0,
      'receipts are keyed by the pseudonymous player_id',
    );

    console.log(
      `READY: PostgresAuthoritativeLedger verified (battleXP=${trainedXp}, dualBuyerRace=1win/1conflict, cap1SealRace=1win/1capReached, coinsConserved=${postCoinsTotal})`,
    );
  } finally {
    // Clean up test rows in reverse FK order (ledger rows are keyed by player_id, not the auth ids).
    const ids = playerIds.length
      ? playerIds
      : (await pool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])', [[sellerId, buyer1Id, buyer2Id]])).rows.map(
          r => r.player_id,
        );
    await pool.query('DELETE FROM game_ledger.seal_outbox WHERE edition_id = $1', [editionId]);
    await pool.query('DELETE FROM game_ledger.collectible_assets WHERE edition_id = $1', [editionId]);
    await pool.query('DELETE FROM game_ledger.collectible_editions WHERE edition_id = $1', [editionId]);
    await pool.query('DELETE FROM game_ledger.market_events WHERE recipient_id = ANY($1::uuid[]) OR actor_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.market_trade_history WHERE seller_id = ANY($1::uuid[]) OR buyer_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.trade_listings WHERE seller_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.growth_events WHERE match_id IN (SELECT match_id FROM game_ledger.matches WHERE actor_id = ANY($1::uuid[]))', [ids]);
    await pool.query('DELETE FROM game_ledger.daily_claims WHERE player_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.currency_entries WHERE account_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM game_ledger.command_receipts WHERE actor_id = ANY($1::uuid[])', [ids]);
    await pool.query('DELETE FROM auth.users WHERE id = ANY($1::uuid[])', [[sellerId, buyer1Id, buyer2Id]]);
    await pool.query('DELETE FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[])', [ids]);
    await pool.end();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
