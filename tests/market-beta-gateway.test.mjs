import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { CrossPlatformMarket, CULTURAL_MATERIAL_IDS } from '../market-core.mjs';
import { createMarketBetaGateway } from '../server/market-beta-gateway.mjs';
import { runAndroidReleaseDoctor } from '../tools/android-release-doctor.mjs';

const ORIGIN = 'https://mythseal.com';
const BASE_ENV = {
  MARKET_BETA_ENABLED: 'true',
  MARKET_BETA_INVITE_ONLY: 'true',
  APP_ORIGIN: ORIGIN,
  SUPABASE_URL: 'https://supabase.test.local',
  SUPABASE_PUBLISHABLE_KEY: 'pk_test_placeholder',
  MARKET_BETA_HEALTH_TOKEN: 'ops-probe-secret-token-2026',
};

function makeFixture({
  authMode = 'valid',
  userId = 'web-beta-1',
  rotatedTokens = null,
  readLimitPerMin = 120,
  writeLimitPerMin = 30,
} = {}) {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket();
  market.registerAccount({ accountId: userId, handle: '雲闕藏家', platform: 'web', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  market.registerAccount({ accountId: 'ios-trader', handle: '青燈弈客', platform: 'ios', startingCoins: 500, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const wukong = market.grantCard({ ownerId: userId, templateId: 'wukong', printingId: 'wx01-005-aa1', xp: 240, wins: 6 });
  const nezha = market.grantCard({ ownerId: 'ios-trader', templateId: 'nezha', xp: 100, wins: 3 });

  const createSupabaseClient = () => ({
    auth: {
      onAuthStateChange(cb) {
        if (rotatedTokens) cb('TOKEN_REFRESHED', rotatedTokens);
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async setSession() {
        if (authMode === 'expired') return { data: { session: null }, error: { status: 401, code: 'session_expired' } };
        if (authMode === 'outage') return { data: { session: null }, error: { status: 500, code: 'upstream_timeout' } };
        return {
          data: {
            session: rotatedTokens || { access_token: 'acc_tok_1', refresh_token: 'ref_tok_1' },
          },
          error: null,
        };
      },
      async getUser() {
        if (authMode === 'bad-user') return { data: { user: null }, error: { status: 401, code: 'invalid_jwt' } };
        return { data: { user: { id: userId, email: `${userId}@mythseal.test` } }, error: null };
      },
    },
  });

  const gateway = createMarketBetaGateway({
    ledger,
    market,
    createSupabaseClient,
    readLimitPerMin,
    writeLimitPerMin,
  });

  return { ledger, market, gateway, wukong, nezha };
}

function cookieHeader(access = 'acc_tok_1', refresh = 'ref_tok_1', prefix = '__Host-mythseal-') {
  return `${prefix}access=${access}; ${prefix}refresh=${refresh}`;
}

test('Market Beta Gateway fails closed when disabled or non-HTTPS origin is configured', async () => {
  const { gateway } = makeFixture();

  const disabledRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    { ...BASE_ENV, MARKET_BETA_ENABLED: 'false' },
  );
  assert.equal(disabledRes.status, 503);
  assert.equal((await disabledRes.json()).error.code, 'MARKET_BETA_DISABLED');

  const httpRes = await gateway.handleRequest(
    new Request('http://mythseal.com/api/v1/ledger/market/overview', { headers: { cookie: cookieHeader() } }),
    { ...BASE_ENV, APP_ORIGIN: 'http://mythseal.com' },
  );
  assert.equal(httpRes.status, 503);
  assert.equal((await httpRes.json()).error.code, 'MARKET_BETA_UNAVAILABLE');
});

test('Market Beta Gateway enforces Supabase HttpOnly cookies, clears on 401, preserves on 503, and rotates refreshed tokens', async () => {
  // Missing cookies -> 401
  const f1 = makeFixture();
  const noCookie = await f1.gateway.handleRequest(new Request(`${ORIGIN}/api/v1/ledger/market/overview`), BASE_ENV);
  assert.equal(noCookie.status, 401);
  assert.equal((await noCookie.json()).error.code, 'UNAUTHORIZED');

  // Expired session -> 401 + clears both __Host-mythseal-* cookies
  const fExpired = makeFixture({ authMode: 'expired' });
  const expRes = await fExpired.gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(expRes.status, 401);
  const cleared = expRes.headers.getSetCookie();
  assert.equal(cleared.length, 2);
  assert.ok(cleared.every(c => c.includes('Max-Age=0') && c.includes('HttpOnly') && c.includes('Secure')));

  // Upstream outage -> 503 + preserves existing browser cookies (0 Set-Cookie headers)
  const fOutage = makeFixture({ authMode: 'outage' });
  const outRes = await fOutage.gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(outRes.status, 503);
  assert.equal(outRes.headers.getSetCookie().length, 0);

  // Rotated session tokens -> writes back new __Host-mythseal-* HttpOnly Secure cookies
  const fRotate = makeFixture({
    rotatedTokens: { access_token: 'acc_tok_rotated', refresh_token: 'ref_tok_rotated' },
  });
  fRotate.market.setBetaAccess({ accountId: 'web-beta-1', enabled: true, cohort: 'wave-1' });
  const rotRes = await fRotate.gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(rotRes.status, 200);
  const rotated = rotRes.headers.getSetCookie();
  assert.equal(rotated.length, 2);
  assert.ok(rotated.some(c => c.startsWith('__Host-mythseal-access=acc_tok_rotated;') && c.includes('HttpOnly') && c.includes('Secure')));
  assert.ok(rotated.some(c => c.startsWith('__Host-mythseal-refresh=ref_tok_rotated;') && c.includes('HttpOnly') && c.includes('Secure')));
});

test('Market Beta Gateway enforces stale-tab X-Mythseal-Account guard, invite allowlist, CSRF origin, and rate limits', async () => {
  const { gateway, market } = makeFixture({ readLimitPerMin: 2, writeLimitPerMin: 1 });

  // Stale-tab account mismatch -> 409 ACCOUNT_MISMATCH
  const staleRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, {
      headers: { cookie: cookieHeader(), 'x-mythseal-account': 'different-user-id' },
    }),
    BASE_ENV,
  );
  assert.equal(staleRes.status, 409);
  assert.equal((await staleRes.json()).error.code, 'ACCOUNT_MISMATCH');

  // Closed-beta invite gate blocks uninvited account with 403
  const uninvitedRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(uninvitedRes.status, 403);
  assert.equal((await uninvitedRes.json()).error.code, 'BETA_INVITE_REQUIRED');

  // Enrolling account unlocks access
  market.setBetaAccess({ accountId: 'web-beta-1', enabled: true, cohort: 'wave-1', inviteCode: 'MYTH-BETA-01' });

  // Cross-origin POST rejected with 403 ORIGIN_REJECTED
  const csrfRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/profile`, {
      method: 'POST',
      headers: {
        cookie: cookieHeader(),
        origin: 'https://evil.example',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ bio: 'spoof' }),
    }),
    BASE_ENV,
  );
  assert.equal(csrfRes.status, 403);
  assert.equal((await csrfRes.json()).error.code, 'ORIGIN_REJECTED');

  // Read rate limiter allows 2 reads then blocks 3rd with 429 + Retry-After
  const r1 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  const r2 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  const r3 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/overview`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(r3.status, 429);
  assert.equal((await r3.json()).error.code, 'RATE_LIMITED');
  assert.ok(Number(r3.headers.get('retry-after')) >= 1);

  // Revoking beta access immediately re-blocks the account
  market.setBetaAccess({ accountId: 'web-beta-1', enabled: false });
  const revokedRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/profile/${market.getPublicId('web-beta-1')}`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(revokedRes.status, 403);
});

test('Cosmetic Playmat & Sleeve profile loadout syncs over Market Beta API and rejects malformed slugs', async () => {
  const { gateway, market, wukong } = makeFixture();
  market.setBetaAccess({ accountId: 'web-beta-1', enabled: true });
  assert.ok(CULTURAL_MATERIAL_IDS.includes('sajin-lacquer'));
  assert.ok(CULTURAL_MATERIAL_IDS.includes('song-celadon'));

  const updateRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/profile`, {
      method: 'POST',
      headers: {
        cookie: cookieHeader(),
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        leaderAssetId: wukong.assetId,
        showcaseAssetIds: [wukong.assetId],
        playmatId: 'sajin-lacquer',
        sleeveId: 'song-celadon',
        bio: 'craft-collector',
      }),
    }),
    BASE_ENV,
  );
  assert.equal(updateRes.status, 200);
  const updated = await updateRes.json();
  assert.equal(updated.playmatId, 'sajin-lacquer');
  assert.equal(updated.sleeveId, 'song-celadon');

  const profRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/profile/${market.getPublicId('web-beta-1')}`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(profRes.status, 200);
  const prof = await profRes.json();
  assert.equal(prof.playmatId, 'sajin-lacquer');
  assert.equal(prof.sleeveId, 'song-celadon');

  const badRes = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/profile`, {
      method: 'POST',
      headers: {
        cookie: cookieHeader(),
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ playmatId: '../evil-slug!' }),
    }),
    BASE_ENV,
  );
  assert.equal(badRes.status, 400);
  assert.equal((await badRes.json()).error.code, 'INVALID_COSMETIC');
});

test('Beta Health endpoint verifies economy conservation via ops token or verified beta session', async () => {
  const { gateway } = makeFixture();

  // Wrong probe token without cookie falls through to 401
  const badProbe = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/beta-health`, {
      headers: { 'x-mythseal-health-token': 'wrong-token' },
    }),
    BASE_ENV,
  );
  assert.equal(badProbe.status, 401);

  // Constant-time valid probe token returns 200 economy health telemetry
  const okProbe = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/beta-health`, {
      headers: { 'x-mythseal-health-token': BASE_ENV.MARKET_BETA_HEALTH_TOKEN },
    }),
    BASE_ENV,
  );
  assert.equal(okProbe.status, 200);
  const health = await okProbe.json();
  assert.equal(health.ok, true);
  assert.equal(health.ring, 'ring-2-web-beta');
  assert.equal(health.economy.coinsConserved, true);
  assert.equal(health.economy.cardsConserved, true);
});

test('Market Beta Gateway delivers authenticated SSE price alerts and enforces per-account SSE cap', async () => {
  const { gateway, market, nezha } = makeFixture();
  market.setBetaAccess({ accountId: 'web-beta-1', enabled: true });

  // Open 3 concurrent SSE alert streams for web-beta-1 (default cap = 3); 4th must fail with 429 SSE_LIMIT_EXCEEDED!
  const streamRes1 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/stream`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  const streamRes2 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/stream`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  const streamRes3 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/stream`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  const streamRes4 = await gateway.handleRequest(
    new Request(`${ORIGIN}/api/v1/ledger/market/stream`, { headers: { cookie: cookieHeader() } }),
    BASE_ENV,
  );
  assert.equal(streamRes1.status, 200);
  assert.ok(streamRes1.headers.get('content-type')?.includes('text/event-stream'));
  assert.equal(streamRes2.status, 200);
  assert.equal(streamRes3.status, 200);
  assert.equal(streamRes4.status, 429);
  assert.equal((await streamRes4.json()).error.code, 'SSE_LIMIT_EXCEEDED');
  assert.equal(gateway.getStats().totalSseClients, 3);

  const reader = streamRes1.body.getReader();
  const decoder = new TextDecoder();
  const connectedFrame = decoder.decode((await reader.read()).value);
  assert.ok(connectedFrame.includes('event: connected'));
  // LG2: the stream greets the player by public id, not by the account id.
  assert.ok(connectedFrame.includes(market.getPublicId('web-beta-1')));
  assert.equal(connectedFrame.includes('web-beta-1'), false);

  // Create price alert for web-beta-1, then ios-trader lists matching card -> SSE pushes price_alert_triggered!
  market.createPriceAlert({
    actorId: 'web-beta-1',
    templateId: 'nezha',
    maxPriceCoins: 260,
    idempotencyKey: 'sse-alert-1',
  });
  market.createListing({
    actorId: 'ios-trader',
    assetId: nezha.assetId,
    priceCoins: 220,
    platform: 'ios',
    idempotencyKey: 'sse-list-1',
  });

  const alertFrame = decoder.decode((await reader.read()).value);
  assert.ok(alertFrame.includes('event: market'));
  assert.ok(alertFrame.includes('price_alert_triggered'));
  // LG2 (review T2): the frame is routed to web-beta-1 server-side but names neither party's internal id.
  assert.equal(alertFrame.includes('web-beta-1'), false, 'SSE frame must not carry the recipient id');
  assert.equal(alertFrame.includes('ios-trader'), false, 'SSE frame must not carry the counterparty id');
  assert.equal(alertFrame.includes('recipientId'), false);
  assert.equal(alertFrame.includes('actorId'), false);

  await reader.cancel();
  await streamRes2.body.cancel();
  await streamRes3.body.cancel();
  assert.equal(gateway.getStats().totalSseClients, 0);
  gateway.close();
});

test('Ring 1 Android Release Doctor verifies all 8 offline & store-isolation invariants on the repo', () => {
  const report = runAndroidReleaseDoctor({ allowShallow: true });
  assert.equal(report.ok, true, `Android Release Doctor failed: ${JSON.stringify(report.checks, null, 2)}`);
  assert.equal(report.passedCount, 8);
  assert.equal(report.totalCount, 8);
});
