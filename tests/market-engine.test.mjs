import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  calculateMarketFee,
  CrossPlatformMarket,
  MarketError,
} from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { PUBLIC_FILES } from '../tools/build.mjs';

function makeClock(start = '2026-12-02T10:00:00Z') {
  let ms = Date.parse(start);
  return {
    now: () => new Date(ms),
    advanceHours(h) {
      ms += h * 3600 * 1000;
    },
  };
}

test('T0 stalls enforce the 24 h account age, 5% coin sink, 24h re-list cooldown (playable immediately), and wash exclusion', () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now });

  // Decision 3 (b): a brand-new account waits 24 h, however many matches it has played.
  m.registerAccount({ accountId: 'fresh', handle: '新人', platform: 'android', startingCoins: 500, completedMatches: 9 });
  m.registerAccount({ accountId: 'ios-a', handle: '青燈', platform: 'ios', startingCoins: 300, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'steam-b', handle: '霧隱', platform: 'steam', startingCoins: 600, completedMatches: 8, createdAt: '2026-11-01T00:00:00.000Z' });

  const freshCard = m.grantCard({ ownerId: 'fresh', templateId: 'guanyu', xp: 80 });
  assert.throws(
    () => m.createListing({ actorId: 'fresh', assetId: freshCard.assetId, priceCoins: 100 }),
    err =>
      err instanceof MarketError &&
      err.code === 'TRADE_ACCOUNT_TOO_NEW' &&
      err.status === 403 &&
      err.details.retryAfterSeconds === 24 * 3600 &&
      err.details.tradableAt === '2026-12-03T10:00:00.000Z' &&
      /about 24 h 0 min/.test(err.message),
  );

  // Offline save card-000001 rejected.
  assert.throws(
    () => m.createListing({ actorId: 'ios-a', assetId: 'card-000001', priceCoins: 100 }),
    err => err.code === 'LOCAL_UID_REJECTED',
  );

  const wukong = m.grantCard({
    ownerId: 'ios-a',
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 420,
    appearances: 11,
    wins: 8,
  });

  const fee = calculateMarketFee(300);
  assert.deepEqual(fee, { grossCoins: 300, feeCoins: 15, netCoins: 285 });

  const listing = m.createListing({ actorId: 'ios-a', assetId: wukong.assetId, priceCoins: 300, idempotencyKey: 'l1' });
  assert.equal(listing.feeCoins, 15);
  assert.equal(listing.sellerNetCoins, 285);

  // Self-buy blocked.
  assert.throws(
    () => m.buyListing({ actorId: 'ios-a', listingId: listing.listingId }),
    err => err.code === 'SELF_TRADE_FORBIDDEN',
  );

  // Steam buyer buys iOS seller's card atomically.
  const trade1 = m.buyListing({ actorId: 'steam-b', listingId: listing.listingId, idempotencyKey: 'buy-1' });
  assert.equal(trade1.platformPair, 'ios->steam');
  assert.equal(trade1.washFlag, false);
  assert.equal(m.accounts.get('steam-b').coins, 300);
  assert.equal(m.accounts.get('ios-a').coins, 585);
  assert.equal(m.burnedCoinsTotal, 15);

  // Buyer can IMMEDIATELY slot the acquired card into active deck, but CANNOT re-list during 24h cooldown!
  m.setActiveDeck({ actorId: 'steam-b', assetIds: [wukong.assetId] });
  m.setActiveDeck({ actorId: 'steam-b', assetIds: [] });
  assert.throws(
    () => m.createListing({ actorId: 'steam-b', assetId: wukong.assetId, priceCoins: 400 }),
    err => err.code === 'TRADE_COOLDOWN_ACTIVE',
  );

  // Advance 25h -> cooldown clears, B lists for 999 -> A (585 coins) is cleanly rejected for insufficient coins.
  clock.advanceHours(25);
  const backList = m.createListing({ actorId: 'steam-b', assetId: wukong.assetId, priceCoins: 999 });
  assert.throws(
    () => m.buyListing({ actorId: 'ios-a', listingId: backList.listingId }),
    err => err.code === 'INSUFFICIENT_COINS' && err.status === 409,
  );
  // Expiry sweep refunds/unlocks cleanly after 72h.
  clock.advanceHours(73);
  assert.equal(m.sweepExpired(), 1);
  assert.equal(m.assets.get(wukong.assetId).custody, 'owned');
});

test('reciprocal wash-trade detection excludes BOTH legs of A<->B ping-pong from honest reference median', () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now });
  m.registerAccount({ accountId: 'a', handle: 'A', platform: 'ios', startingCoins: 2000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'b', handle: 'B', platform: 'steam', startingCoins: 2000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'c', handle: 'C', platform: 'web', startingCoins: 2000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'd', handle: 'D', platform: 'android', startingCoins: 2000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });

  // Honest C->D trade establishes true 300-coin reference median.
  const honestCard = m.grantCard({ ownerId: 'c', templateId: 'wukong', printingId: 'wx01-005-aa1', xp: 200 });
  const lh = m.createListing({ actorId: 'c', assetId: honestCard.assetId, priceCoins: 300 });
  const th = m.buyListing({ actorId: 'd', listingId: lh.listingId });
  assert.equal(th.washFlag, false);

  // Colluding pair A<->B opens at 1400 (first leg!) then ping-pongs back at 1500 after 25h.
  const washCard = m.grantCard({ ownerId: 'a', templateId: 'wukong', printingId: 'wx01-005-aa1', xp: 200 });
  const l1 = m.createListing({ actorId: 'a', assetId: washCard.assetId, priceCoins: 1400 });
  const t1 = m.buyListing({ actorId: 'b', listingId: l1.listingId });
  assert.equal(t1.washFlag, false);

  clock.advanceHours(25); // past 24h trade cooldown, still inside 72h wash window
  const l2 = m.createListing({ actorId: 'b', assetId: washCard.assetId, priceCoins: 1500 });
  const t2 = m.buyListing({ actorId: 'a', listingId: l2.listingId });
  assert.equal(t2.washFlag, true);

  // Symmetric 72h pair quarantine MUST exclude BOTH 1400 opening leg and 1500 return leg, keeping median at 300!
  const ref = m.getReferenceBand('wukong', 'aa');
  assert.deepEqual(ref, { count: 1, min: 300, median: 300, max: 300 });

  const audit = m.getEconomyAudit();
  assert.equal(audit.coinsConserved, true);
  assert.equal(audit.cardsConserved, true);
  assert.equal(audit.washExcludedTrades, 2);
});

test('direct barter swaps (0% pure swap fee), competing offer escrow refunds, friend trade codes, and want board', () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now });

  m.registerAccount({ accountId: 'ios', handle: '青燈', platform: 'ios', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'steam', handle: '霧隱', platform: 'steam', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'web', handle: '雲闕', platform: 'web', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });

  const iosCard = m.grantCard({ ownerId: 'ios', templateId: 'wukong', printingId: 'wx01-005-aa1', xp: 400 });
  const steamCard = m.grantCard({ ownerId: 'steam', templateId: 'baigu', printingId: 'wx01-009-laa1', xp: 300 });
  const webCard = m.grantCard({ ownerId: 'web', templateId: 'nezha', xp: 100 });
  const iosGuanyin = m.grantCard({ ownerId: 'ios', templateId: 'guanyin', printingId: 'wx01-003-aa1', xp: 120 });

  const listing = m.createListing({ actorId: 'ios', assetId: iosCard.assetId, priceCoins: 320 });

  // Both Steam (pure 0% card swap) and Web (card + 50 coin sweetener) propose barter on iOS's listing.
  const bSteam = m.proposeBarterOnListing({
    actorId: 'steam',
    listingId: listing.listingId,
    offeredAssetIds: [steamCard.assetId],
    offeredCoins: 0,
  });
  const bWeb = m.proposeBarterOnListing({
    actorId: 'web',
    listingId: listing.listingId,
    offeredAssetIds: [webCard.assetId],
    offeredCoins: 50,
  });
  assert.equal(bSteam.feeCoins, 0);
  assert.equal(m.accounts.get('web').coins, 450);
  assert.equal(m.escrowedCoinsTotal, 50);

  // iOS accepts Steam's pure swap -> 0 coins burned, Web's competing offer refunded cleanly!
  const accepted = m.acceptBarter({ actorId: 'ios', barterId: bSteam.barterId });
  assert.equal(accepted.feeBurned, 0);
  assert.equal(accepted.platformPair, 'ios<->steam');
  assert.equal(m.assets.get(iosCard.assetId).ownerId, 'steam');
  assert.equal(m.assets.get(iosCard.assetId).xp, 400);
  assert.equal(m.assets.get(steamCard.assetId).ownerId, 'ios');
  assert.equal(m.assets.get(steamCard.assetId).xp, 300);
  assert.equal(m.barters.get(bWeb.barterId).status, 'declined');
  assert.equal(m.assets.get(webCard.assetId).custody, 'owned');
  assert.equal(m.accounts.get('web').coins, 500);
  assert.equal(m.escrowedCoinsTotal, 0);

  // Cross-Platform Friend Trade Code: Web offers nezha -> iOS redeems with guanyin (0% fee).
  const fc = m.createFriendTradeCode({
    actorId: 'web',
    offeredAssetIds: [webCard.assetId],
    wantTemplateId: 'guanyin',
    wantMinLevel: 2,
  });
  assert.match(fc.code, /^MS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const fcSwap = m.redeemFriendTradeCode({
    actorId: 'ios',
    code: fc.code,
    counterAssetIds: [iosGuanyin.assetId],
  });
  assert.equal(fcSwap.feeBurned, 0);
  assert.equal(fcSwap.platformPair, 'web<->ios');
  assert.equal(m.assets.get(webCard.assetId).ownerId, 'ios');
  assert.equal(m.assets.get(iosGuanyin.assetId).ownerId, 'web');

  // Escrowed Want Board: Steam posts want for guanyin AA Lv.2+ for 200 coins -> Web fulfills after cooldown.
  clock.advanceHours(25);
  const want = m.postWantOrder({
    actorId: 'steam',
    templateId: 'guanyin',
    treatment: 'aa',
    minLevel: 2,
    offerCoins: 200,
  });
  assert.equal(m.accounts.get('steam').coins, 300);
  assert.equal(m.escrowedCoinsTotal, 200);

  const filled = m.fulfillWantOrder({ actorId: 'web', wantOrderId: want.wantOrderId, assetId: iosGuanyin.assetId });
  assert.equal(filled.platformPair, 'web->steam');
  assert.equal(filled.feeBurned, 10);
  assert.equal(m.accounts.get('web').coins, 690);
  assert.equal(m.assets.get(iosGuanyin.assetId).ownerId, 'steam');

  const audit = m.getEconomyAudit();
  assert.equal(audit.coinsConserved, true);
  assert.equal(audit.cardsConserved, true);
});

test('ledger HTTP API exposes P2P market v2 endpoints and preview files stay strictly out of dist/', async () => {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  market.registerAccount({ accountId: 'a', handle: 'A', platform: 'ios', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'b', handle: 'B', platform: 'steam', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'c', handle: 'C', platform: 'android', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  const cA = market.grantCard({ ownerId: 'a', templateId: 'wukong', xp: 100 });
  const cB = market.grantCard({ ownerId: 'b', templateId: 'guanyu', xp: 120 });

  const handle = createLedgerHandler({
    ledger,
    market,
    authenticate: async r => {
      const id = r.headers.get('x-actor');
      return id ? { id } : null;
    },
  });
  // No App Review account in this harness: declare the OD9 sandbox off (trade writes fail closed otherwise).
  const env = { LEDGER_ENABLED: 'true', APP_ORIGIN: 'https://mythseal.com', REVIEW_TRADING_SANDBOX: 'off' };
  const post = (path, actor, key, body) =>
    handle(
      new Request(`https://mythseal.com${path}`, {
        method: 'POST',
        headers: {
          origin: 'https://mythseal.com',
          'content-type': 'application/json',
          'x-actor': actor,
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      }),
      env,
    );

  // Create friend code via HTTP & redeem from second platform via HTTP.
  const fcRes = await post('/api/v1/ledger/friend-codes', 'a', 'k-fc1', { offeredAssetIds: [cA.assetId] });
  assert.equal(fcRes.status, 201);
  const { code } = await fcRes.json();

  const redRes = await post(`/api/v1/ledger/friend-codes/${code}/redeem`, 'b', 'k-fc2', {
    counterAssetIds: [cB.assetId],
  });
  assert.equal(redRes.status, 200);
  assert.equal((await redRes.json()).platformPair, 'ios<->steam');

  // Create Market v2 stall via HTTP, buy from third honest platform (Android -> non-reciprocal), verify reference band & want cancel refund.
  const listRes = await post('/api/v1/ledger/market/listings', 'b', 'k-ml1', {
    assetId: cA.assetId,
    priceCoins: 200,
    platform: 'steam',
  });
  assert.equal(listRes.status, 201);
  const { listingId } = await listRes.json();

  const buyRes = await post(`/api/v1/ledger/market/listings/${listingId}/buy`, 'c', 'k-mb1', { platform: 'android' });
  assert.equal(buyRes.status, 200);
  assert.equal((await buyRes.json()).feeBurned, 10);

  const refRes = await handle(
    new Request('https://mythseal.com/api/v1/ledger/market/reference/wukong', { headers: { 'x-actor': 'a' } }),
    env,
  );
  assert.equal(refRes.status, 200);
  assert.equal((await refRes.json()).band.median, 200);

  const wantRes = await post('/api/v1/ledger/wants', 'a', 'k-w1', { templateId: 'guanyu', offerCoins: 100 });
  assert.equal(wantRes.status, 201);
  const { wantOrderId } = await wantRes.json();

  const delWant = await handle(
    new Request(`https://mythseal.com/api/v1/ledger/wants/${wantOrderId}`, {
      method: 'DELETE',
      headers: { origin: 'https://mythseal.com', 'x-actor': 'a', 'idempotency-key': 'k-wd1' },
    }),
    env,
  );
  assert.equal(delWant.status, 200);

  const ovRes = await handle(
    new Request('https://mythseal.com/api/v1/ledger/market/overview', { headers: { 'x-actor': 'a' } }),
    env,
  );
  assert.equal(ovRes.status, 200);
  assert.equal((await ovRes.json()).audit.coinsConserved, true);

  // Store-isolation guard: preview & server market files MUST NEVER enter PUBLIC_FILES / dist/.
  const preview = JSON.parse(readFileSync(new URL('../hosting/preview-assets.json', import.meta.url), 'utf8'));
  for (const file of ['market-proto.html', 'market-proto.css', 'market-proto.mjs', 'market-core.mjs']) {
    assert.ok(preview.includes(file), `${file} must be in preview-assets.json`);
    assert.equal(PUBLIC_FILES.includes(file), false, `${file} must NEVER enter dist/ public-assets.json`);
  }
  for (const serverFile of ['server/market-postgres.mjs', 'tools/market-dev-server.mjs', 'tools/simulate-market-economy.mjs']) {
    assert.equal(PUBLIC_FILES.includes(serverFile), false, `${serverFile} must NEVER enter dist/ public-assets.json`);
  }
});
