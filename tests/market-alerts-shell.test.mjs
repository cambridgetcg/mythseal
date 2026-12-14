import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CrossPlatformMarket } from '../market-core.mjs';
import {
  computeMarketDockSignal,
  createMarketShellAdapter,
  mergeShellDockSignals,
  renderMarketShellDock,
  resolvePlatformSurfacePolicy,
} from '../market-tab-adapter.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { PUBLIC_FILES } from '../tools/build.mjs';

test('price-watch alerts auto-trigger on matching cross-platform listings, push live events, and drive 5-tab dock badges', () => {
  let nowMs = Date.parse('2026-12-02T15:00:00Z');
  const m = new CrossPlatformMarket({ nowFn: () => new Date(nowMs) });
  m.registerAccount({ accountId: 'ios-1', handle: '青燈', platform: 'ios', startingCoins: 500, completedMatches: 4, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'steam-1', handle: '霧隱', platform: 'steam', startingCoins: 500, completedMatches: 4, createdAt: '2026-11-01T00:00:00.000Z' });

  const pushed = [];
  const unsub = m.subscribe(ev => pushed.push(ev));

  // iOS creates active Price Alert for Tieshan AA <= 260 coins.
  const alert = m.createPriceAlert({
    actorId: 'ios-1',
    templateId: 'tieshan',
    treatment: 'aa',
    minLevel: 1,
    maxPriceCoins: 260,
    idempotencyKey: 'a-1',
  });
  assert.equal(alert.status, 'active');

  // Shell adapter shows quiet inactive badge before any alert triggers.
  const adapter = createMarketShellAdapter({ market: m, getActorId: () => 'ios-1' });
  assert.deepEqual(adapter.getBadge(), { active: false, count: 0, reason: null });

  // Steam lists Tieshan AA at 300 (> 260) -> must NOT trigger!
  const cHigh = m.grantCard({ ownerId: 'steam-1', templateId: 'tieshan', printingId: 'wx01-010-aa1', xp: 100 });
  m.createListing({ actorId: 'steam-1', assetId: cHigh.assetId, priceCoins: 300 });
  assert.equal(m.getUnreadCount('ios-1'), 0);

  // Steam lists another Tieshan AA at 240 (<= 260) -> MUST trigger alert + emit live event + light up dock badge!
  const cMatch = m.grantCard({ ownerId: 'steam-1', templateId: 'tieshan', printingId: 'wx01-010-aa1', xp: 150 });
  const lMatch = m.createListing({ actorId: 'steam-1', assetId: cMatch.assetId, priceCoins: 240 });

  assert.equal(m.getUnreadCount('ios-1'), 1);
  assert.ok(pushed.some(e => e.eventType === 'price_alert_triggered' && e.listingId === lMatch.listingId));

  const badge = computeMarketDockSignal(m, 'ios-1');
  assert.equal(badge.active, true);
  assert.equal(badge.count, 1);
  assert.equal(badge.reason, 'price-alert');

  const merged = mergeShellDockSignals({ home: { active: false, reason: null }, market: { active: false, reason: null } }, m, 'ios-1');
  assert.equal(merged.market.active, true);
  assert.equal(merged.market.count, 1);

  const dockHtml = renderMarketShellDock({ activeDestination: 'market', marketSignal: badge });
  assert.match(dockHtml, /market-dock-count/);
  assert.match(dockHtml, /data-signal="price-alert"/);

  // Marking notifications read clears unread count cleanly.
  const read = m.markNotificationsRead({ actorId: 'ios-1' });
  assert.equal(read.updated, 1);
  assert.equal(read.unreadCount, 0);
  assert.equal(adapter.getBadge().active, false);

  unsub();
});

test('Web-only Base Sepolia Seal firewall blocks iOS/Android/Steam and isolates sealed Web cards permanently', () => {
  const m = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'ios-u', handle: 'iOS', platform: 'ios', startingCoins: 300, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'steam-u', handle: 'Steam', platform: 'steam', startingCoins: 300, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'android-u', handle: 'Android', platform: 'android', startingCoins: 300, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  m.registerAccount({ accountId: 'web-u', handle: 'Web', platform: 'web', startingCoins: 300, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });

  // C19 & C17 (OW6): default surface policy keeps T0 trading and wallet/sealing off everywhere.
  for (const plat of ['web', 'ios', 'android', 'steam', 'unknown']) {
    const defPol = resolvePlatformSurfacePolicy(plat);
    assert.equal(defPol.t0TradingEnabled, false, `${plat} default t0TradingEnabled must be false`);
    assert.equal(defPol.canLinkWebWallet, false, `${plat} default canLinkWebWallet must be false`);
    assert.equal(defPol.canSealOnChain, false, `${plat} default canSealOnChain must be false`);
  }

  // Turning on accountFeatures.tradingPost unlocks T0 on supported platforms only, never wallet/seal.
  for (const plat of ['web', 'ios', 'android', 'steam']) {
    const t0Pol = resolvePlatformSurfacePolicy(plat, { accountFeatures: { tradingPost: true } });
    assert.equal(t0Pol.t0TradingEnabled, true);
    assert.equal(t0Pol.canLinkWebWallet, false);
    assert.equal(t0Pol.canSealOnChain, false);
  }
  assert.equal(
    resolvePlatformSurfacePolicy('offline', { accountFeatures: { tradingPost: true } }).t0TradingEnabled,
    false,
    'unknown/offline platform never enables T0 trading',
  );

  // Store-isolation firewall: walletSealEnabled unlocks web only, never iOS/Android/Steam.
  for (const plat of ['ios', 'android', 'steam']) {
    const blocked = resolvePlatformSurfacePolicy(plat, { tradingPostEnabled: true, walletSealEnabled: true });
    assert.equal(blocked.t0TradingEnabled, true);
    assert.equal(blocked.canLinkWebWallet, false);
    assert.equal(blocked.canSealOnChain, false);
  }
  const webSealedPol = resolvePlatformSurfacePolicy('web', { tradingPostEnabled: true, walletSealEnabled: true });
  assert.equal(webSealedPol.t0TradingEnabled, true);
  assert.equal(webSealedPol.canLinkWebWallet, true);
  assert.equal(webSealedPol.canSealOnChain, true);

  // createMarketShellAdapter forwards accountFeatures / flags cleanly.
  const webAdapter = createMarketShellAdapter({
    market: m,
    getActorId: () => 'web-u',
    accountFeatures: { tradingPost: true },
  });
  assert.equal(webAdapter.getPolicy().t0TradingEnabled, true);
  assert.equal(webAdapter.getPolicy().canSealOnChain, false);
  assert.equal(webAdapter.getPolicy({ walletSealEnabled: true }).canSealOnChain, true);

  for (const uid of ['ios-u', 'steam-u', 'android-u']) {
    assert.throws(
      () => m.linkWebWallet({ actorId: uid, address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' }),
      err => err.code === 'WEB_ONLY_SEAL_FORBIDDEN' && err.status === 403,
    );
  }

  const webCard = m.grantCard({ ownerId: 'web-u', templateId: 'wukong', printingId: 'wx01-005-tr1', xp: 700 });
  assert.throws(
    () => m.sealAssetToCollectible({ actorId: 'web-u', assetId: webCard.assetId }),
    err => err.code === 'WALLET_NOT_LINKED' && err.status === 409,
  );

  m.linkWebWallet({ actorId: 'web-u', address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' });
  const seal = m.sealAssetToCollectible({
    actorId: 'web-u',
    assetId: webCard.assetId,
    editionId: 'pilot-sepolia-wukong-v1',
    idempotencyKey: 'seal-web-1',
  });
  assert.equal(seal.chainId, 84532);
  assert.equal(seal.preservedXp, 700);
  assert.equal(seal.exitedMobileAndSteamPools, true);
  assert.equal(m.assets.get(webCard.assetId).custody, 'sealed');

  // Once sealed, the card can NEVER re-enter T0 listings.
  assert.throws(
    () => m.createListing({ actorId: 'web-u', assetId: webCard.assetId, priceCoins: 500 }),
    err => err.code === 'ASSET_UNAVAILABLE' && err.status === 409,
  );
});

test('HTTP market alert & notification routes work end-to-end and market-tab-adapter stays strictly out of dist/', async () => {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  market.registerAccount({ accountId: 'a', handle: 'A', platform: 'ios', startingCoins: 500, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'b', handle: 'B', platform: 'steam', startingCoins: 500, completedMatches: 3, createdAt: '2026-11-01T00:00:00.000Z' });
  const cB = market.grantCard({ ownerId: 'b', templateId: 'guanyin', printingId: 'wx01-003-aa1', xp: 200 });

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
  const req = (method, path, actor, body = null, key = null) =>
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

  // Create alert via HTTP, list matching card from second account, verify unread notification, then mark read.
  const aRes = await req('POST', '/api/v1/ledger/market/alerts', 'a', { templateId: 'guanyin', treatment: 'aa', maxPriceCoins: 300 }, 'al-1');
  assert.equal(aRes.status, 201);

  const lRes = await req('POST', '/api/v1/ledger/market/listings', 'b', { assetId: cB.assetId, priceCoins: 250, platform: 'steam' }, 'ls-1');
  assert.equal(lRes.status, 201);

  const nRes = await req('GET', '/api/v1/ledger/market/notifications?unreadOnly=true', 'a');
  assert.equal(nRes.status, 200);
  const inbox = await nRes.json();
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.items[0].eventType, 'price_alert_triggered');

  const rRes = await req('POST', '/api/v1/ledger/market/notifications/read', 'a', {});
  assert.equal(rRes.status, 200);
  assert.equal((await rRes.json()).unreadCount, 0);

  // Create & cancel a second alert via DELETE.
  const a2 = await (await req('POST', '/api/v1/ledger/market/alerts', 'a', { templateId: 'wukong', maxPriceCoins: 400 }, 'al-2')).json();
  const dRes = await req('DELETE', `/api/v1/ledger/market/alerts/${a2.alertId}`, 'a', null, 'al-del-2');
  assert.equal(dRes.status, 200);

  // Store-isolation guard: market-tab-adapter.mjs MUST be preview-only, NEVER in PUBLIC_FILES / dist/!
  const preview = JSON.parse(readFileSync(new URL('../hosting/preview-assets.json', import.meta.url), 'utf8'));
  assert.ok(preview.includes('market-tab-adapter.mjs'));
  assert.equal(PUBLIC_FILES.includes('market-tab-adapter.mjs'), false);
});
