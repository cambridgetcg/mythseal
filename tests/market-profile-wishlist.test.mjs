import test from 'node:test';
import assert from 'node:assert/strict';
import { CrossPlatformMarket } from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';

test('backpack storage hygiene (Lock / Trade Binder / Archive) and character grouping enforce strict protection', () => {
  const m = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'p1', handle: '青燈', platform: 'ios', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const c1 = m.grantCard({ ownerId: 'p1', templateId: 'wukong', printingId: 'wx01-005-aa1', xp: 400 });
  const c2 = m.grantCard({ ownerId: 'p1', templateId: 'wukong', xp: 0, archived: true });

  // Mutual exclusion between locked and forTrade; locked blocks listing with 409 ASSET_LOCKED!
  assert.throws(
    () => m.setAssetTag({ actorId: 'p1', assetId: c1.assetId, locked: true, forTrade: true }),
    err => err.code === 'INVALID_TAG',
  );
  m.setAssetTag({ actorId: 'p1', assetId: c1.assetId, locked: true });
  assert.throws(
    () => m.createListing({ actorId: 'p1', assetId: c1.assetId, priceCoins: 300 }),
    err => err.code === 'ASSET_LOCKED' && err.status === 409,
  );

  // Unlocking & tagging forTrade moves card into Trade Binder cleanly; archived duplicate stays hidden from active binder!
  m.setAssetTag({ actorId: 'p1', assetId: c1.assetId, locked: false, forTrade: true });
  const activeGroups = m.getBackpackGroups('p1', { includeArchived: false });
  assert.equal(activeGroups.length, 1);
  assert.equal(activeGroups[0].totalCount, 1);
  assert.equal(activeGroups[0].forTradeCount, 1);

  const allGroups = m.getBackpackGroups('p1', { includeArchived: true });
  assert.equal(allGroups[0].totalCount, 2);

  // Restoring from 靜心藏匣 returns copy to active binder.
  m.setAssetTag({ actorId: 'p1', assetId: c2.assetId, archived: false });
  assert.equal(m.getBackpackGroups('p1', { includeArchived: false })[0].totalCount, 2);
});

test('Public Trader Profile, Featured Wishlist (3-slot rotation + linked Price Alert), Mutual Match, and auto-remove on trade', () => {
  const m = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'ios', handle: '青燈', platform: 'ios', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'steam', handle: '霧隱', platform: 'steam', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });

  const iosGuanyu = m.grantCard({ ownerId: 'ios', templateId: 'guanyu', xp: 240, forTrade: true });
  const steamZhuge = m.grantCard({ ownerId: 'steam', templateId: 'zhugeliang', xp: 280, forTrade: true });

  m.setProfileShowcase({ actorId: 'steam', leaderAssetId: steamZhuge.assetId, showcaseAssetIds: [steamZhuge.assetId], bio: 'Steam Deck 收集控' });

  // Mutual Wishlists: iOS wants Zhugeliang Lv.2+ (with auto-linked Price Alert <= 260); Steam wants Guanyu Lv.2+!
  const wIos = m.addWishlistItem({
    actorId: 'ios',
    templateId: 'zhugeliang',
    minLevel: 2,
    featured: true,
    maxAlertPrice: 260,
    idempotencyKey: 'w-ios-1',
  });
  assert.ok(wIos.linkedAlertId);
  m.addWishlistItem({ actorId: 'steam', templateId: 'guanyu', minLevel: 2, featured: true, idempotencyKey: 'w-st-1' });

  // Visiting Steam's profile as iOS detects Mutual Match!
  const prof = m.getPublicProfile('steam', { viewerId: 'ios' });
  assert.equal(prof.codexCollected, 1);
  assert.equal(prof.showcaseCards.length, 1);
  assert.equal(prof.mutualMatch.isMutual, true);
  assert.equal(prof.mutualMatch.youCanOffer[0].asset.assetId, iosGuanyu.assetId);
  assert.equal(prof.mutualMatch.theyCanOffer[0].asset.assetId, steamZhuge.assetId);

  // Completing a 0%-fee Friend Trade Code swap auto-fulfills BOTH players' autoRemove wishlists AND resets old showcase/tags!
  const fc = m.createFriendTradeCode({
    actorId: 'ios',
    offeredAssetIds: [iosGuanyu.assetId],
    wantTemplateId: 'zhugeliang',
  });
  m.redeemFriendTradeCode({ actorId: 'steam', code: fc.code, counterAssetIds: [steamZhuge.assetId] });

  assert.equal(m.getWishlist('ios', { activeOnly: true }).length, 0);
  assert.equal(m.getWishlist('steam', { activeOnly: true }).length, 0);
  assert.equal(m.alerts.get(wIos.linkedAlertId).status, 'cancelled');
  assert.equal(m.accounts.get('steam').leaderAssetId, null);
  assert.equal(m.assets.get(steamZhuge.assetId).forTrade, false);
});

test('HTTP API exposes asset tags, wishlist CRUD, and public profile mutual-match endpoints', async () => {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  market.registerAccount({ accountId: 'u1', handle: 'U1', platform: 'ios', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'u2', handle: 'U2', platform: 'steam', startingCoins: 400, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  const a1 = market.grantCard({ ownerId: 'u1', templateId: 'guanyu', xp: 200 });
  const a2 = market.grantCard({ ownerId: 'u2', templateId: 'nezha', xp: 200 });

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
  const call = (method, path, actor, body = null, key = null) =>
    handle(
      new Request(`https://mythseal.com${path}`, {
        method,
        headers: {
          origin: 'https://mythseal.com',
          'x-actor': actor,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(key ? { 'idempotency-key': key } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );

  // Tag both cards into Trade Binders via HTTP.
  assert.equal((await call('POST', `/api/v1/ledger/market/assets/${a1.assetId}/tags`, 'u1', { forTrade: true })).status, 200);
  assert.equal((await call('POST', `/api/v1/ledger/market/assets/${a2.assetId}/tags`, 'u2', { forTrade: true })).status, 200);

  // Add mutual wishlists via HTTP & inspect public profile via HTTP.
  const w1 = await (await call('POST', '/api/v1/ledger/market/wishlist', 'u1', { templateId: 'nezha', featured: true }, 'hw-1')).json();
  assert.equal(w1.status, 'active');
  await call('POST', '/api/v1/ledger/market/wishlist', 'u2', { templateId: 'guanyu', featured: true }, 'hw-2');

  // LG2 (review T2): the profile route takes opaque public ids only; internal account ids get 404.
  assert.equal((await call('GET', '/api/v1/ledger/market/profile/u2', 'u1')).status, 404);
  const pRes = await call('GET', `/api/v1/ledger/market/profile/${market.getPublicId('u2')}`, 'u1');
  assert.equal(pRes.status, 200);
  const p = await pRes.json();
  assert.equal(p.mutualMatch.isMutual, true);

  assert.equal((await call('DELETE', `/api/v1/ledger/market/wishlist/${w1.wishlistId}`, 'u1', null, 'hwd-1')).status, 200);
});
