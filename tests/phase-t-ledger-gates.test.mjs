/** Phase T Trading Post Production Hardening Gate Tests (LG2, LG3, LG4, LG5, LG6, LG11).
 * Verifies every code-level gate from docs/PLATFORM-AUTH-DESIGN-2026-12.md §5.6 without sockets. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CrossPlatformMarket,
  PRESET_PROFILE_BIOS,
  PRESET_TRADE_NOTES,
  PRESET_TRADER_HANDLES,
} from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { formatSiweLinkMessage } from '../server/collectible-protocol.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { GAME_LEDGER_ADVISORY_SEED, PostgresAuthoritativeLedger } from '../server/ledger-postgres.mjs';
import { createMarketBetaGateway } from '../server/market-beta-gateway.mjs';

const ORIGIN = 'https://mythseal.com';
const ENV_ON = Object.freeze({ LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN });

function makeReq(path, { method = 'GET', actor = 'u-web', platform = 'web', key, body } = {}) {
  const headers = new Headers();
  if (actor) headers.set('x-test-actor', actor);
  if (platform) headers.set('x-test-platform', platform);
  if (key) headers.set('idempotency-key', key);
  if (method !== 'GET') {
    headers.set('origin', ORIGIN);
    headers.set('content-type', 'application/json');
  }
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeHarness() {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket();
  const a = market.registerAccount({ accountId: '11111111-1111-4111-8111-111111111111', handle: '雲闕藏家', platform: 'web', startingCoins: 800, completedMatches: 5 });
  const b = market.registerAccount({ accountId: '22222222-2222-4222-8222-222222222222', handle: '青燈弈客', platform: 'ios', startingCoins: 800, completedMatches: 5 });
  const wukong = market.grantCard({ ownerId: a.accountId, templateId: 'wukong', printingId: 'wx01-005-aa1' });
  const nezha = market.grantCard({ ownerId: b.accountId, templateId: 'nezha' });

  const handle = createLedgerHandler({
    ledger,
    market,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      const platform = request.headers.get('x-test-platform') || 'web';
      return id ? { id, platform } : null;
    },
  });
  return { ledger, market, a, b, wukong, nezha, handle };
}

test('LG2: Public market responses expose opaque publicIds and never leak auth UUIDs (including SIWE text)', async () => {
  const { a, b, wukong, handle } = makeHarness();

  const createRes = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: a.accountId,
      platform: 'web',
      key: 'lg2-list-1',
      body: { assetId: wukong.assetId, priceCoins: 200, note: 'fair-swap' },
    }),
    ENV_ON,
  );
  assert.equal(createRes.status, 201);

  const overviewRes = await handle(makeReq('/api/v1/ledger/market/overview', { actor: b.accountId }), ENV_ON);
  assert.equal(overviewRes.status, 200);
  const overviewText = await overviewRes.text();
  assert.equal(overviewText.includes(a.accountId), false, 'Overview JSON must never contain seller auth UUID');
  assert.equal(overviewText.includes(b.accountId), false, 'Overview JSON must never contain viewer auth UUID');
  const overview = JSON.parse(overviewText);
  assert.equal(overview.listings.length, 1);
  assert.match(overview.listings[0].sellerPublicId, /^ms-trd-[0-9a-f]{12}$/);
  assert.equal(overview.listings[0].sellerId, undefined);

  // Public profile lookup via opaque publicId leaks zero auth UUIDs
  const profRes = await handle(
    makeReq(`/api/v1/ledger/market/profile/${overview.listings[0].sellerPublicId}`, { actor: b.accountId }),
    ENV_ON,
  );
  assert.equal(profRes.status, 200);
  const profText = await profRes.text();
  assert.equal(profText.includes(a.accountId), false, 'Profile JSON must never contain auth UUID');
  const prof = JSON.parse(profText);
  assert.equal(prof.publicId, a.publicId);
  assert.equal(prof.accountId, undefined);

  // SIWE link text embeds zero account/auth UUID
  const siwe = formatSiweLinkMessage({
    domain: 'mythseal.com',
    address: '0x000000000000000000000000000000000000dead',
    uri: 'https://mythseal.com/api/v1/ledger/wallet/link',
    chainId: 84532,
    nonce: '0123456789abcdef',
    issuedAt: '2026-12-03T17:00:00Z',
    expirationTime: '2026-12-03T17:05:00Z',
    accountId: a.accountId,
  });
  assert.equal(siwe.includes(a.accountId), false);
});

test('LG3: Platform is derived strictly from the authenticated door and ignores spoofed body.platform', async () => {
  const { a, wukong, market, handle } = makeHarness();

  // Client claims platform="steam" in JSON body, while authenticated door is "ios"!
  const res = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: a.accountId,
      platform: 'ios',
      key: 'lg3-list-1',
      body: { assetId: wukong.assetId, priceCoins: 180, platform: 'steam', note: 'quick-sale' },
    }),
    ENV_ON,
  );
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(created.sellerPlatform, 'ios', 'Server must derive sellerPlatform from authenticated session, ignoring body.platform');
  assert.equal(market.listings.get(created.listingId).sellerPlatform, 'ios');

  // Same for profile showcase update: body.platform="android" ignored in favor of authenticated "web"
  const profRes = await handle(
    makeReq('/api/v1/ledger/market/profile', {
      method: 'POST',
      actor: a.accountId,
      platform: 'web',
      body: { platform: 'android', handle: PRESET_TRADER_HANDLES[0], bio: 'craft-collector' },
    }),
    ENV_ON,
  );
  assert.equal(profRes.status, 200);
  assert.equal((await profRes.json()).platform, 'web');
});

test('LG4 & LG5: Client-reported /battle and legacy zero-fee /listings writes are removed; advisory lock seed unified', async () => {
  const { a, wukong, handle } = makeHarness();

  const battleRes = await handle(
    makeReq(`/api/v1/ledger/market/assets/${wukong.assetId}/battle`, {
      method: 'POST',
      actor: a.accountId,
      key: 'lg4-battle-1',
      body: { won: true, roundsWonByCard: 4, clutchWin: true },
    }),
    ENV_ON,
  );
  assert.equal(battleRes.status, 404);

  const legacyList = await handle(
    makeReq('/api/v1/ledger/listings', {
      method: 'POST',
      actor: a.accountId,
      key: 'lg4-legacy-list',
      body: { assetId: wukong.assetId, priceCoins: 100 },
    }),
    ENV_ON,
  );
  assert.equal(legacyList.status, 404);

  const legacyFill = await handle(
    makeReq('/api/v1/ledger/listings/ms-trade-000001/fill', {
      method: 'POST',
      actor: a.accountId,
      key: 'lg4-legacy-fill',
      body: {},
    }),
    ENV_ON,
  );
  assert.equal(legacyFill.status, 404);

  // PostgresAuthoritativeLedger prototype has zero legacy trade methods & exports unified advisory seed (LG5)
  assert.equal(PostgresAuthoritativeLedger.prototype.createTradeListing, undefined);
  assert.equal(PostgresAuthoritativeLedger.prototype.cancelTradeListing, undefined);
  assert.equal(PostgresAuthoritativeLedger.prototype.fillTradeListing, undefined);
  assert.equal(GAME_LEDGER_ADVISORY_SEED, 20261201);
});

test('LG11 (Apple 1.2 UGC): Rejects arbitrary free-text notes/bios/handles, accepts presets, and enforces Report + Block filtering', async () => {
  const { a, b, wukong, nezha, handle } = makeHarness();
  assert.ok(Object.hasOwn(PRESET_TRADE_NOTES, 'fair-swap'));
  assert.ok(Object.hasOwn(PRESET_PROFILE_BIOS, 'craft-collector'));

  // 1. Free-text listing note rejected 400 INVALID_PRESET_NOTE
  const badNote = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: a.accountId,
      key: 'lg11-bad-note',
      body: { assetId: wukong.assetId, priceCoins: 200, note: 'DM me on external chat @scammer!' },
    }),
    ENV_ON,
  );
  assert.equal(badNote.status, 400);
  assert.equal((await badNote.json()).error.code, 'INVALID_PRESET_NOTE');

  // 2. Free-text profile bio & custom handle rejected 400
  const badBio = await handle(
    makeReq('/api/v1/ledger/market/profile', {
      method: 'POST',
      actor: a.accountId,
      body: { bio: 'Visit my shady site https://bad.example' },
    }),
    ENV_ON,
  );
  assert.equal(badBio.status, 400);
  assert.equal((await badBio.json()).error.code, 'FREE_TEXT_DISABLED');

  const badHandle = await handle(
    makeReq('/api/v1/ledger/market/profile', {
      method: 'POST',
      actor: a.accountId,
      body: { handle: 'OffensiveCustomName123' },
    }),
    ENV_ON,
  );
  assert.equal(badHandle.status, 400);
  assert.equal((await badHandle.json()).error.code, 'INVALID_TRADER_HANDLE');

  // 3. Preset listing note succeeds, then Viewer B reports & blocks A -> A's listing vanishes from B's overview!
  const goodList = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: a.accountId,
      key: 'lg11-good-note',
      body: { assetId: wukong.assetId, priceCoins: 200, note: 'trained-veteran' },
    }),
    ENV_ON,
  );
  assert.equal(goodList.status, 201);
  const { listingId } = await goodList.json();

  const repRes = await handle(
    makeReq('/api/v1/ledger/market/reports', {
      method: 'POST',
      actor: b.accountId,
      body: { targetPublicId: a.publicId, listingId, reason: 'spam' },
    }),
    ENV_ON,
  );
  assert.equal(repRes.status, 201);
  assert.match((await repRes.json()).reportId, /^ms-rep-/);

  const blkRes = await handle(
    makeReq('/api/v1/ledger/market/blocks', {
      method: 'POST',
      actor: b.accountId,
      body: { targetPublicId: a.publicId },
    }),
    ENV_ON,
  );
  assert.equal(blkRes.status, 200);

  const hiddenOverview = await (await handle(makeReq('/api/v1/ledger/market/overview', { actor: b.accountId }), ENV_ON)).json();
  assert.equal(hiddenOverview.listings.length, 0, 'Blocked trader listings must be filtered out for blocker');

  // Unblocking restores visibility
  const unblkRes = await handle(
    makeReq(`/api/v1/ledger/market/blocks/${a.publicId}`, { method: 'DELETE', actor: b.accountId }),
    ENV_ON,
  );
  assert.equal(unblkRes.status, 200);
  const visibleOverview = await (await handle(makeReq('/api/v1/ledger/market/overview', { actor: b.accountId }), ENV_ON)).json();
  assert.equal(visibleOverview.listings.length, 1);

  // Also verify free-text want note is rejected
  const badWant = await handle(
    makeReq('/api/v1/ledger/wants', {
      method: 'POST',
      actor: b.accountId,
      key: 'lg11-bad-want',
      body: { templateId: nezha.templateId, offerCoins: 100, note: 'Free text want note!' },
    }),
    ENV_ON,
  );
  assert.equal(badWant.status, 400);
  assert.equal((await badWant.json()).error.code, 'INVALID_PRESET_NOTE');
});

test('LG6: Market Beta /beta-health fails closed (503) whenever cardsConserved is false', async () => {
  const { ledger, market } = makeHarness();
  const brokenMarket = Object.create(market);
  brokenMarket.getEconomyAudit = async () => ({
    ledgerBalanced: true,
    cardsConserved: false,
    duplicateEscrowAssets: 1,
  });
  const gateway = createMarketBetaGateway({ ledger, market: brokenMarket });
  const res = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/beta-health`, {
      headers: { 'x-mythseal-health-token': 'probe-secret' },
    }),
    {
      APP_ORIGIN: ORIGIN,
      MARKET_BETA_ENABLED: 'true',
      MARKET_BETA_HEALTH_TOKEN: 'probe-secret',
    },
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.economy.cardsConserved, false);
});
