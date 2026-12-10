/** Phase T Trading Post Production Hardening Gate Tests (LG1–LG6, LG9–LG11, G-T / OD9).
 * Verifies every code-level gate from docs/PLATFORM-AUTH-DESIGN-2026-12.md §5.6 without sockets. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  CrossPlatformMarket,
  PRESET_PROFILE_BIOS,
  PRESET_TRADE_NOTES,
  PRESET_TRADER_HANDLES,
} from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { base64UrlEncode } from '../server/auth-proofs.mjs';
import { formatSiweLinkMessage } from '../server/collectible-protocol.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { GAME_LEDGER_ADVISORY_SEED, PostgresAuthoritativeLedger } from '../server/ledger-postgres.mjs';
import { createMarketBetaGateway } from '../server/market-beta-gateway.mjs';
import {
  sealNativeEnvelope,
  signDeviceSignature,
  unsealNativeEnvelope,
} from '../server/native-carrier.mjs';
import { buildPhaseTMigration, exportPhaseTMigration } from '../tools/export-phase-t-migration.mjs';
import { runEconomySimulation } from '../tools/simulate-market-economy.mjs';

const ORIGIN = 'https://mythseal.com';
// No App Review account in the default harness: the OD9 sandbox is declared off (trade writes fail closed otherwise).
const ENV_ON = Object.freeze({ LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN, REVIEW_TRADING_SANDBOX: 'off' });

function makeReq(path, { method = 'GET', actor = 'u-web', platform = 'web', email = null, key, body } = {}) {
  const headers = new Headers();
  if (actor) headers.set('x-test-actor', actor);
  if (platform) headers.set('x-test-platform', platform);
  if (email) headers.set('x-test-email', email);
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
  const a = market.registerAccount({ accountId: '11111111-1111-4111-8111-111111111111', handle: '雲闕藏家', platform: 'web', startingCoins: 800, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const b = market.registerAccount({ accountId: '22222222-2222-4222-8222-222222222222', handle: '青燈弈客', platform: 'ios', startingCoins: 800, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const wukong = market.grantCard({ ownerId: a.accountId, templateId: 'wukong', printingId: 'wx01-005-aa1' });
  const nezha = market.grantCard({ ownerId: b.accountId, templateId: 'nezha' });

  const handle = createLedgerHandler({
    ledger,
    market,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      const platform = request.headers.get('x-test-platform') || 'web';
      const email = request.headers.get('x-test-email');
      return id ? { id, platform, ...(email ? { email } : {}) } : null;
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

function makeFakeJwt(expSeconds, sub = '11111111-1111-4111-8111-111111111111') {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, exp: expSeconds }));
  return `${header}.${payload}.fakesig`;
}

async function generateP256BindingKeyPair() {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const rawPub = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKeyB64Url: base64UrlEncode(rawPub) };
}

test('Phase 5 Native Carrier + I1 + LG3 + I3 Store Firewall on /api/native/v1/ledger/*', async () => {
  const { ledger, market, a, wukong } = makeHarness();
  const keyHex = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
  const keysJson = JSON.stringify({ k1: keyHex });
  const nowSeconds = 1_800_000_000;
  let refreshCalls = 0;

  const mockCreateSupabase = () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      setSession: async ({ access_token, refresh_token }) => ({
        data: { session: { access_token, refresh_token } },
        error: null,
      }),
      refreshSession: async () => {
        refreshCalls += 1;
        return {
          data: {
            session: {
              access_token: makeFakeJwt(nowSeconds + 3600, a.accountId),
              refresh_token: 'rt-rotated-2',
            },
          },
          error: null,
        };
      },
      getUser: async () => ({ data: { user: { id: a.accountId, email: 'ios-trader@example.invalid' } }, error: null }),
    },
  });

  const gateway = createMarketBetaGateway({
    ledger,
    market,
    createSupabaseClient: mockCreateSupabase,
    nowFn: () => nowSeconds * 1000,
  });

  const baseNativeEnv = {
    APP_ORIGIN: ORIGIN,
    MARKET_BETA_ENABLED: 'true',
    REVIEW_TRADING_SANDBOX: 'off',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: 'capacitor://localhost,https://localhost',
    NATIVE_SESSION_KEYS: keysJson,
    NATIVE_SESSION_KID: 'k1',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  };

  // 1. OPTIONS preflight allows capacitor://localhost + Idempotency-Key, rejects evil origin.
  const preflightOk = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/listings`, {
      method: 'OPTIONS',
      headers: { Origin: 'capacitor://localhost' },
    }),
    baseNativeEnv,
  );
  assert.equal(preflightOk.status, 204);
  assert.equal(preflightOk.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  assert.match(preflightOk.headers.get('access-control-allow-headers') || '', /Idempotency-Key/);

  const preflightBad = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/listings`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    }),
    baseNativeEnv,
  );
  assert.equal(preflightBad.status, 403);

  // 2. Fail-closed when NATIVE_ENABLED !== 'true' (with exact ACAO header preserved).
  const disabledRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/overview`, {
      headers: { Origin: 'capacitor://localhost' },
    }),
    { ...baseNativeEnv, NATIVE_ENABLED: 'false' },
  );
  assert.equal(disabledRes.status, 503);
  assert.equal(disabledRes.headers.get('access-control-allow-origin'), 'capacitor://localhost');

  // 3. Seal fresh iOS envelope and verify I1 strict carrier separation (cookies ignored on native; bearer ignored on web).
  const bkPair = await generateP256BindingKeyPair();
  const freshSealed = await sealNativeEnvelope(
    keysJson,
    'k1',
    {
      a: makeFakeJwt(nowSeconds + 3600, a.accountId),
      r: 'rt-initial-1',
      u: a.accountId,
      p: 'ios',
      bk: bkPair.publicKeyB64Url,
    },
    { nowSeconds },
  );

  const cookieOnNative = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/overview`, {
      headers: {
        Origin: 'capacitor://localhost',
        Cookie: `__Host-mythseal-access=${makeFakeJwt(nowSeconds + 3600, a.accountId)}; __Host-mythseal-refresh=rt-cookie`,
      },
    }),
    baseNativeEnv,
  );
  assert.equal(cookieOnNative.status, 401);
  assert.equal(cookieOnNative.headers.get('access-control-allow-origin'), 'capacitor://localhost');

  const bearerOnWeb = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, {
      headers: { Authorization: `Mythseal ${freshSealed.envelope}` },
    }),
    baseNativeEnv,
  );
  assert.equal(bearerOnWeb.status, 401);

  // 4. Valid native iOS envelope derives sellerPlatform='ios' even when body spoofs platform='steam' (LG3).
  const listRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/listings`, {
      method: 'POST',
      headers: {
        Origin: 'capacitor://localhost',
        Authorization: `Mythseal ${freshSealed.envelope}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'native-ios-list-1',
      },
      body: JSON.stringify({ assetId: wukong.assetId, priceCoins: 210, platform: 'steam', note: 'fair-swap' }),
    }),
    baseNativeEnv,
  );
  assert.equal(listRes.status, 201);
  assert.equal(listRes.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  assert.equal(listRes.headers.get('access-control-expose-headers'), 'X-Mythseal-Session');
  const createdListing = await listRes.json();
  assert.equal(createdListing.sellerPlatform, 'ios');

  // 5. C17: with the Trading Post on, wallet/seal routes stay off (503 WALLET_SEAL_DISABLED) until their own flag
  // is set; then the Store Firewall (I3) still blocks native iOS/Android sessions (403 STORE_FIREWALL_BLOCKED).
  for (const [route, payload] of [
    ['/api/native/v1/ledger/wallet/challenge', { address: '0x000000000000000000000000000000000000dead' }],
    ['/api/native/v1/ledger/wallet/link', { nonce: 'abc', message: 'msg', signature: '0x00' }],
    ['/api/native/v1/ledger/seal', { assetId: wukong.assetId, editionId: 1, recipientWallet: '0x000000000000000000000000000000000000dead' }],
  ]) {
    const send = env =>
      gateway.handleRequest(
        new Request(`${ORIGIN}${route}`, {
          method: 'POST',
          headers: {
            Origin: 'capacitor://localhost',
            Authorization: `Mythseal ${freshSealed.envelope}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `fw-${route}`,
          },
          body: JSON.stringify(payload),
        }),
        env,
      );
    const off = await send(baseNativeEnv);
    assert.equal(off.status, 503, `Expected 503 on ${route} without WALLET_SEAL_ENABLED`);
    assert.equal((await off.json()).error.code, 'WALLET_SEAL_DISABLED');
    const blocked = await send({ ...baseNativeEnv, WALLET_SEAL_ENABLED: 'true' });
    assert.equal(blocked.status, 403, `Expected 403 on ${route}`);
    assert.equal((await blocked.json()).error.code, 'STORE_FIREWALL_BLOCKED');
    assert.equal(blocked.headers.get('access-control-allow-origin'), 'capacitor://localhost');
  }

  // 6. Tampered envelope returns 401 + X-Mythseal-Session: cleared + exact ACAO.
  const tamperedRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/overview`, {
      headers: {
        Origin: 'capacitor://localhost',
        Authorization: `Mythseal ${freshSealed.envelope}tamper`,
      },
    }),
    baseNativeEnv,
  );
  assert.equal(tamperedRes.status, 401);
  assert.equal(tamperedRes.headers.get('x-mythseal-session'), 'cleared');
  assert.equal(tamperedRes.headers.get('access-control-allow-origin'), 'capacitor://localhost');

  // 7. Refresh margin + X-Mythseal-Binding device proof + rotated X-Mythseal-Session envelope.
  const expiringSealed = await sealNativeEnvelope(
    keysJson,
    'k1',
    {
      a: makeFakeJwt(nowSeconds + 120, a.accountId),
      r: 'rt-expiring-1',
      u: a.accountId,
      p: 'android',
      bk: bkPair.publicKeyB64Url,
    },
    { nowSeconds },
  );

  // Mutation during refresh window fails fast without touching refreshSession.
  const mutateDuringRefresh = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/profile`, {
      method: 'POST',
      headers: {
        Origin: 'https://localhost',
        Authorization: `Mythseal ${expiringSealed.envelope}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ bio: 'craft-collector' }),
    }),
    baseNativeEnv,
  );
  assert.equal(mutateDuringRefresh.status, 401);
  assert.equal((await mutateDuringRefresh.json()).error.code, 'session_refresh_required');
  assert.equal(refreshCalls, 0);

  // GET refresh without X-Mythseal-Binding fails 401 binding_required.
  const missingBinding = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/overview`, {
      headers: {
        Origin: 'https://localhost',
        Authorization: `Mythseal ${expiringSealed.envelope}`,
      },
    }),
    baseNativeEnv,
  );
  assert.equal(missingBinding.status, 401);
  assert.equal((await missingBinding.json()).error.code, 'binding_required');
  assert.equal(refreshCalls, 0);

  // GET refresh WITH valid P-256 X-Mythseal-Binding rotates tokens and reseals X-Mythseal-Session.
  const signed = await signDeviceSignature(bkPair.privateKey, {
    kind: 'binding',
    method: 'GET',
    pathAndQuery: '/api/native/v1/ledger/market/overview',
    ts: nowSeconds,
    envelope: expiringSealed.envelope,
  });
  const refreshed = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/native/v1/ledger/market/overview`, {
      headers: {
        Origin: 'https://localhost',
        Authorization: `Mythseal ${expiringSealed.envelope}`,
        'X-Mythseal-Binding': signed.header,
      },
    }),
    baseNativeEnv,
  );
  assert.equal(refreshed.status, 200);
  assert.equal(refreshCalls, 1);
  assert.equal(refreshed.headers.get('access-control-allow-origin'), 'https://localhost');
  const rotatedHeader = refreshed.headers.get('x-mythseal-session');
  assert.ok(rotatedHeader?.startsWith('ms1.k1.'));
  const unsealedRotated = await unsealNativeEnvelope(keysJson, rotatedHeader, { nowSeconds });
  assert.equal(unsealedRotated.valid, true);
  assert.equal(unsealedRotated.payload.r, 'rt-rotated-2');
  assert.equal(unsealedRotated.payload.p, 'android');
  assert.equal(unsealedRotated.payload.bk, bkPair.publicKeyB64Url);
});

test('OD9 / G-T: App Review Trader Sandbox isolates reviewer <-> owner counterparty under coin cap and fails closed', async () => {
  const { ledger, market, a: reviewer, b: counterparty, wukong: revCard, nezha: cpCard, handle } = makeHarness();
  const bystander = market.registerAccount({
    accountId: '33333333-3333-4333-8333-333333333333',
    handle: '煙波行者',
    platform: 'web',
    startingCoins: 1000,
    completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z',
  });
  const revCard2 = market.grantCard({ ownerId: reviewer.accountId, templateId: 'bajie' });
  const revCard3 = market.grantCard({ ownerId: reviewer.accountId, templateId: 'guanyin' });
  const cpCardHigh = market.grantCard({ ownerId: counterparty.accountId, templateId: 'baigu' });
  const byCard = market.grantCard({ ownerId: bystander.accountId, templateId: 'tieshan' });
  const byCard2 = market.grantCard({ ownerId: bystander.accountId, templateId: 'liuer' });

  // 1. Misconfigured sandbox (reviewer set without distinct counterparty) fails closed 503.
  const badEnv = { ...ENV_ON, REVIEW_TRADER_USER_ID: reviewer.accountId };
  const misconfList = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-misconf-1',
      body: { assetId: revCard.assetId, priceCoins: 100, note: 'fair-swap' },
    }),
    badEnv,
  );
  assert.equal(misconfList.status, 503);
  assert.equal((await misconfList.json()).error.code, 'REVIEW_SANDBOX_MISCONFIGURED');

  const sandboxEnv = {
    ...ENV_ON,
    REVIEW_TRADER_USER_ID: reviewer.accountId,
    REVIEW_TRADER_COUNTERPARTY_ID: counterparty.accountId,
    REVIEW_TRADER_COIN_CAP: '300',
  };

  // 2. Coin cap blocks reviewer listing > 300 coins and want > 300 coins.
  const overCapList = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-overcap-list',
      body: { assetId: revCard.assetId, priceCoins: 350, note: 'fair-swap' },
    }),
    sandboxEnv,
  );
  assert.equal(overCapList.status, 403);
  assert.equal((await overCapList.json()).error.code, 'REVIEW_COIN_CAP_EXCEEDED');

  const overCapWant = await handle(
    makeReq('/api/v1/ledger/wants', {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-overcap-want',
      body: { templateId: 'nezha', offerCoins: 301, note: 'looking-for-aa' },
    }),
    sandboxEnv,
  );
  assert.equal(overCapWant.status, 403);
  assert.equal((await overCapWant.json()).error.code, 'REVIEW_COIN_CAP_EXCEEDED');

  // 3. Create listings for reviewer (200), counterparty (200 & 400), and bystander (200).
  const revList = await (
    await handle(
      makeReq('/api/v1/ledger/market/listings', {
        method: 'POST',
        actor: reviewer.accountId,
        key: 'od9-rev-list',
        body: { assetId: revCard.assetId, priceCoins: 200, note: 'fair-swap' },
      }),
      sandboxEnv,
    )
  ).json();
  const cpListLow = await (
    await handle(
      makeReq('/api/v1/ledger/market/listings', {
        method: 'POST',
        actor: counterparty.accountId,
        key: 'od9-cp-low',
        body: { assetId: cpCard.assetId, priceCoins: 200, note: 'fair-swap' },
      }),
      sandboxEnv,
    )
  ).json();
  const cpListHigh = await (
    await handle(
      makeReq('/api/v1/ledger/market/listings', {
        method: 'POST',
        actor: counterparty.accountId,
        key: 'od9-cp-high',
        body: { assetId: cpCardHigh.assetId, priceCoins: 400, note: 'fair-swap' },
      }),
      sandboxEnv,
    )
  ).json();
  const byList = await (
    await handle(
      makeReq('/api/v1/ledger/market/listings', {
        method: 'POST',
        actor: bystander.accountId,
        key: 'od9-by-list',
        body: { assetId: byCard.assetId, priceCoins: 200, note: 'fair-swap' },
      }),
      sandboxEnv,
    )
  ).json();

  // 4. Visibility isolation: reviewer never sees bystander; bystander never sees reviewer.
  const revOverview = await (await handle(makeReq('/api/v1/ledger/market/overview', { actor: reviewer.accountId }), sandboxEnv)).json();
  assert.equal(revOverview.listings.some(l => l.listingId === byList.listingId), false);
  assert.equal(revOverview.listings.some(l => l.listingId === cpListLow.listingId), true);
  assert.equal(revOverview.listings.some(l => l.listingId === revList.listingId), true);

  const byOverview = await (await handle(makeReq('/api/v1/ledger/market/overview', { actor: bystander.accountId }), sandboxEnv)).json();
  assert.equal(byOverview.listings.some(l => l.listingId === revList.listingId), false);
  assert.equal(byOverview.listings.some(l => l.listingId === byList.listingId), true);

  // 5. Cross-isolation enforcement on buy, barter, and friend-code redeem.
  const revBuyBystander = await handle(
    makeReq(`/api/v1/ledger/market/listings/${byList.listingId}/buy`, {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-rev-buy-by',
      body: {},
    }),
    sandboxEnv,
  );
  assert.equal(revBuyBystander.status, 403);
  assert.equal((await revBuyBystander.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');

  const byBuyReviewer = await handle(
    makeReq(`/api/v1/ledger/market/listings/${revList.listingId}/buy`, {
      method: 'POST',
      actor: bystander.accountId,
      key: 'od9-by-buy-rev',
      body: {},
    }),
    sandboxEnv,
  );
  assert.equal(byBuyReviewer.status, 403);
  assert.equal((await byBuyReviewer.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');

  const revBarterBystander = await handle(
    makeReq('/api/v1/ledger/barters', {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-rev-barter-by',
      body: { listingId: byList.listingId, offeredAssetIds: [revCard2.assetId], offeredCoins: 0 },
    }),
    sandboxEnv,
  );
  assert.equal(revBarterBystander.status, 403);
  assert.equal((await revBarterBystander.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');

  const revCodeRes = await handle(
    makeReq('/api/v1/ledger/friend-codes', {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-rev-fc',
      body: { offeredAssetIds: [revCard3.assetId] },
    }),
    sandboxEnv,
  );
  assert.equal(revCodeRes.status, 201);
  const { code: revFriendCode } = await revCodeRes.json();

  const byRedeemRevCode = await handle(
    makeReq(`/api/v1/ledger/friend-codes/${revFriendCode}/redeem`, {
      method: 'POST',
      actor: bystander.accountId,
      key: 'od9-by-redeem-rev',
      body: { counterAssetIds: [byCard2.assetId] },
    }),
    sandboxEnv,
  );
  assert.equal(byRedeemRevCode.status, 403);
  assert.equal((await byRedeemRevCode.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');

  // 6. Reviewer buying counterparty's over-cap (400) listing fails 403; buying under-cap (200) SUCCEEDS!
  const revBuyOverCap = await handle(
    makeReq(`/api/v1/ledger/market/listings/${cpListHigh.listingId}/buy`, {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-rev-buy-over',
      body: {},
    }),
    sandboxEnv,
  );
  assert.equal(revBuyOverCap.status, 403);
  assert.equal((await revBuyOverCap.json()).error.code, 'REVIEW_COIN_CAP_EXCEEDED');

  const revBuyCounterparty = await handle(
    makeReq(`/api/v1/ledger/market/listings/${cpListLow.listingId}/buy`, {
      method: 'POST',
      actor: reviewer.accountId,
      key: 'od9-rev-buy-ok',
      body: {},
    }),
    sandboxEnv,
  );
  assert.equal(revBuyCounterparty.status, 200);
});

test('LG6: CrossPlatformMarket getEconomyAudit verifies full card conservation & economy simulator passes', () => {
  const { market, a, b, wukong, nezha } = makeHarness();
  const extraCard = market.grantCard({ ownerId: b.accountId, templateId: 'bajie' });
  const listing = market.createListing({ actorId: a.accountId, assetId: wukong.assetId, priceCoins: 200, idempotencyKey: 'lg6-l1' });
  market.proposeBarterOnListing({
    actorId: b.accountId,
    listingId: listing.listingId,
    offeredAssetIds: [nezha.assetId],
    offeredCoins: 50,
    idempotencyKey: 'lg6-b1',
  });
  market.createFriendTradeCode({ actorId: b.accountId, offeredAssetIds: [extraCard.assetId], idempotencyKey: 'lg6-fc1' });

  const midAudit = market.getEconomyAudit();
  assert.equal(midAudit.coinsConserved, true);
  assert.equal(midAudit.listedCardAssets, 1);
  assert.equal(midAudit.openListingAssets, 1);
  assert.equal(midAudit.escrowedCardAssets, 2);
  assert.equal(midAudit.openEscrowAssets, 2);
  assert.equal(midAudit.duplicateEscrowAssets, 0);
  assert.equal(midAudit.orphanOwnerAssets, 0);
  assert.equal(midAudit.cardsConserved, true);

  // Synthetic custody corruption is caught immediately by cardsConserved === false.
  market.assets.get(wukong.assetId).custody = 'owned';
  assert.equal(market.getEconomyAudit().cardsConserved, false);

  // Economy simulation conserves BOTH coins and cards with zero duplicate escrows.
  const sim = runEconomySimulation({ days: 30, players: 30, feeBps: 500 });
  assert.equal(sim.audit.coinsConserved, true);
  assert.equal(sim.audit.cardsConserved, true);
  assert.equal(sim.audit.duplicateEscrowAssets, 0);
});

test('LG9 & LG10: Workers-compatible gateway imports, hosting/PITR ADR, and monotonic LG10 migration builder', () => {
  const gatewaySrc = readFileSync(new URL('../server/market-beta-gateway.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(gatewaySrc, /^\s*import\s+.*['"]node:(http|crypto)['"]/m, 'LG9: gateway must have zero top-level node:http/node:crypto imports');

  const adrSrc = readFileSync(new URL('../docs/PHASE-T-HOSTING-AND-GATES.md', import.meta.url), 'utf8');
  assert.match(adrSrc, /Hyperdrive/);
  assert.match(adrSrc, /PITR/);
  assert.match(adrSrc, /game_api_worker/);
  assert.match(adrSrc, /REVIEW_TRADER_USER_ID/);

  // LG10: refuses non-monotonic timestamps (<= latest supabase/migrations/ timestamp).
  assert.throws(
    () => buildPhaseTMigration({ timestamp: '20261212000000' }),
    /must sort strictly after latest account migration/,
  );
  assert.throws(
    () => buildPhaseTMigration({ timestamp: '20261203174000' }),
    /must sort strictly after latest account migration/,
  );

  // Builds deterministically with strictly newer timestamp and writes cleanly to temp file without modifying supabase/migrations/.
  const dir = mkdtempSync(join(tmpdir(), 'mythseal-lg10-'));
  try {
    const outFile = join(dir, 'phase-t.sql');
    const res = exportPhaseTMigration({ timestamp: '20261220000000', outPath: outFile });
    assert.equal(res.filename, '20261220000000_phase_t_trading_post.sql');
    assert.ok(res.timestamp > res.latestAccountTimestamp);
    assert.ok(res.sourceCount >= 8);
    assert.match(res.sql, /pseudonymize_deleted_trader/);
    assert.match(res.sql, /delete from game_ledger\.market_events where recipient_id = v_player/i);
    // LG1 (review T1): history keys are pseudonymous player ids and deletion drops the auth link.
    assert.match(res.sql, /player_id uuid primary key default pg_catalog\.gen_random_uuid\(\)/i);
    assert.doesNotMatch(res.sql, /references game_ledger\.accounts\(user_id\)/i);
    assert.match(res.sql, /user_id = null,/i);
    assert.match(res.sql, /accounts_user_link_matches_status/);
    // G-T: the review flag and the owner-only card grant travel with the consolidated migration.
    assert.match(res.sql, /review_sandbox boolean not null default false/i);
    assert.match(res.sql, /create or replace function game_ledger\.operator_grant_card_copy/i);
    assert.match(res.sql, /accounts_public_id_key/);
    assert.match(res.sql, /create role game_api_worker login/i);
    assert.match(res.sql, /game_ledger\.ugc_reports/);
    assert.match(res.sql, /game_ledger\.blocked_traders/);
    assert.match(res.sql, /pseudonymous player_id key/);
    const reloadMatches = res.sql.match(/notify\s+pgrst\s*,\s*'reload schema'\s*;/gi) || [];
    assert.equal(reloadMatches.length, 1, 'Consolidated LG10 SQL should emit exactly one trailing PostgREST schema reload');
    assert.equal(readFileSync(outFile, 'utf8'), res.sql);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
