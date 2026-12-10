import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import test from 'node:test';
import pg from 'pg';
import {
  CrossPlatformMarket,
  DAILY_CLAIM_CARD_COUNT,
  DAILY_CLAIM_COINS,
  PRESET_TRADER_HANDLES,
} from '../market-core.mjs';
import { createWorkerFetch } from '../server/account-api.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler, isDatabaseUnavailableError } from '../server/ledger-api.mjs';
import { createMarketBetaGateway } from '../server/market-beta-gateway.mjs';
import { PostgresMarketEngine } from '../server/market-postgres.mjs';
import { sealNativeEnvelope } from '../server/native-carrier.mjs';
import {
  createRequestScopedPool,
  createWorkersTradingHandler,
  isLedgerPath,
  resolveHyperdriveConnectionString,
} from '../server/trading-worker.mjs';
import { runFullTradingGateSmoke, runPublicTradingGateSmoke } from '../tools/staging-trading-gates.mjs';

const { Pool } = pg;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const PUBLIC_ID_RE = /^ms-trd-[0-9a-f]{12}$/;
const STAGING_ORIGIN = 'https://staging.mythseal.com';
const IOS_ORIGIN = 'capacitor://localhost';
const NATIVE_KEY_HEX = '11'.repeat(32);
const NATIVE_KEYS_JSON = JSON.stringify({ 'stg-1': NATIVE_KEY_HEX });

function makeMockJwt(sub, expOffsetSec = 3600) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ sub, iat: nowSec - 10, exp: nowSec + expOffsetSec, session_id: `sess-${sub.slice(0, 8)}` }),
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

function withCf(request, cf) {
  Object.defineProperty(request, 'cf', { value: cf, configurable: true });
  return request;
}

function makeMockSupabaseFactory(userDirectory) {
  return () => {
    let activeToken = null;
    return {
      auth: {
        async setSession({ access_token: accessToken, refresh_token: refreshToken }) {
          const entry = userDirectory.get(accessToken);
          if (!entry || entry.refreshToken !== refreshToken) {
            return { data: { session: null, user: null }, error: { status: 401, code: 'invalid_jwt', message: 'Invalid JWT' } };
          }
          activeToken = accessToken;
          return {
            data: {
              session: { access_token: accessToken, refresh_token: refreshToken },
              user: { id: entry.id, email: entry.email },
            },
            error: null,
          };
        },
        async getUser(explicitToken) {
          const entry = userDirectory.get(explicitToken ?? activeToken);
          if (!entry) {
            return { data: { user: null }, error: { status: 401, code: 'invalid_jwt', message: 'Invalid JWT' } };
          }
          return { data: { user: { id: entry.id, email: entry.email } }, error: null };
        },
        async refreshSession({ refresh_token: refreshToken }) {
          for (const [token, entry] of userDirectory.entries()) {
            if (entry.refreshToken === refreshToken) {
              activeToken = token;
              return {
                data: {
                  session: { access_token: token, refresh_token: refreshToken },
                  user: { id: entry.id, email: entry.email },
                },
                error: null,
              };
            }
          }
          return { data: { session: null, user: null }, error: { status: 401, code: 'refresh_token_not_found' } };
        },
      },
    };
  };
}

function assertLoopbackTestDb(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL must be a valid loopback PostgreSQL URL for mythseal_test.');
  }
  const okHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (
    !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
    !okHost ||
    parsed.pathname !== '/mythseal_test' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('Refusing non-loopback or non-mythseal_test TEST_DATABASE_URL.');
  }
}

test('Workers apex router: fail-closed on missing flags or HYPERDRIVE binding, production stays OFF, account routes unchanged', async () => {
  const prodConfig = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(prodConfig.hyperdrive, undefined, 'production wrangler.jsonc must not bind Hyperdrive');
  assert.equal(prodConfig.vars?.MARKET_BETA_ENABLED, undefined, 'production wrangler.jsonc must keep MARKET_BETA_ENABLED unset');

  const stagingConfig = JSON.parse(readFileSync(new URL('../wrangler.staging.jsonc', import.meta.url), 'utf8'));
  const hasRealStagingHd =
    Array.isArray(stagingConfig.hyperdrive) &&
    stagingConfig.hyperdrive.length === 1 &&
    stagingConfig.hyperdrive[0]?.binding === 'HYPERDRIVE' &&
    /^[0-9a-f]{32}$/i.test(stagingConfig.hyperdrive[0]?.id ?? '');
  assert.ok(
    stagingConfig.hyperdrive === undefined || hasRealStagingHd,
    'wrangler.staging.jsonc must omit hyperdrive or bind HYPERDRIVE to a real 32-hex id',
  );
  if (stagingConfig.vars?.MARKET_BETA_ENABLED === 'true') {
    assert.ok(hasRealStagingHd, 'MARKET_BETA_ENABLED "true" requires a real 32-hex HYPERDRIVE binding');
  } else {
    assert.equal(stagingConfig.vars?.MARKET_BETA_ENABLED, 'false', 'staging starts with Trading Post OFF');
  }

  // Decision A: account-api.mjs loads trading-worker.mjs via a lazy, memoized dynamic import (no static pg/viem pull).
  const accountApiSource = readFileSync(new URL('../server/account-api.mjs', import.meta.url), 'utf8');
  assert.equal(/^\s*import\b[^;]*trading-worker\.mjs/m.test(accountApiSource), false, 'account-api must not statically import trading-worker');
  assert.equal(/^\s*import\b[^;]*['"](?:pg|viem|\.\/(?:ledger|market)-postgres\.mjs)['"]/m.test(accountApiSource), false);
  assert.match(accountApiSource, /import\(['"]\.\/trading-worker\.mjs['"]\)/);

  // Default createWorkerFetch() fast-paths MARKET_BETA_DISABLED without loading trading-worker, then lazily loads it when enabled.
  const defaultFetch = createWorkerFetch();
  const fastClosedWeb = await defaultFetch(
    new Request('https://mythseal.com/api/v1/ledger/market/events', { method: 'GET' }),
    { APP_ORIGIN: 'https://mythseal.com' },
    null,
  );
  assert.equal(fastClosedWeb.status, 503);
  assert.equal((await fastClosedWeb.json()).error.code, 'MARKET_BETA_DISABLED');

  const fastClosedNative = await defaultFetch(
    new Request(`${STAGING_ORIGIN}/api/native/v1/ledger/market/events`, {
      method: 'GET',
      headers: { Origin: IOS_ORIGIN },
    }),
    { APP_ORIGIN: STAGING_ORIGIN, NATIVE_ORIGINS: IOS_ORIGIN },
    null,
  );
  assert.equal(fastClosedNative.status, 503);
  assert.equal((await fastClosedNative.json()).error.code, 'MARKET_BETA_DISABLED');
  assert.equal(fastClosedNative.headers.get('access-control-allow-origin'), IOS_ORIGIN);

  const lazyLoadedNoDb = await defaultFetch(
    new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events`, { method: 'GET' }),
    { APP_ORIGIN: STAGING_ORIGIN, MARKET_BETA_ENABLED: 'true' },
    null,
  );
  assert.equal(lazyLoadedNoDb.status, 503);
  assert.equal((await lazyLoadedNoDb.json()).error.code, 'TRADING_DB_UNAVAILABLE');

  assert.equal(isLedgerPath('/api/v1/ledger/market/events'), true);
  assert.equal(isLedgerPath('/api/native/v1/ledger/account'), true);
  assert.equal(isLedgerPath('/api/v1/account'), false);
  assert.equal(resolveHyperdriveConnectionString({}), null);
  assert.equal(resolveHyperdriveConnectionString({ HYPERDRIVE: { connectionString: 'https://example.com' } }), null);
  assert.equal(
    resolveHyperdriveConnectionString({ HYPERDRIVE: { connectionString: 'postgresql://u:p@127.0.0.1:5432/db' } }),
    'postgresql://u:p@127.0.0.1:5432/db',
  );

  let poolsCreated = 0;
  let assetHits = 0;
  const tradingHandler = createWorkersTradingHandler({
    createPool() {
      poolsCreated += 1;
      throw new Error('createPool must never be called when fail-closed checks reject the request');
    },
  });
  const fetchWorker = createWorkerFetch({ tradingHandler });
  const fakeAssets = {
    async fetch(req) {
      assetHits += 1;
      return new Response(`asset:${new URL(req.url).pathname}`, { status: 200 });
    },
  };

  // Production-like env: no MARKET_BETA_ENABLED, no HYPERDRIVE.
  const prodEnv = {
    APP_ORIGIN: 'https://mythseal.com',
    ASSETS: fakeAssets,
  };
  for (const [method, path, headers] of [
    ['GET', '/api/v1/ledger/account', {}],
    ['POST', '/api/v1/ledger/daily-claim', {}],
    ['GET', '/api/v1/ledger/market/events?after=0', {}],
    ['GET', '/api/v1/ledger/market/beta-health', {}],
    ['GET', '/api/native/v1/ledger/market/events', { Origin: IOS_ORIGIN }],
    ['OPTIONS', '/api/native/v1/ledger/market/events', { Origin: IOS_ORIGIN }],
  ]) {
    const res = await fetchWorker(new Request(`https://mythseal.com${path}`, { method, headers }), prodEnv, null);
    assert.equal(res.status, 503, `${method} ${path} must fail closed with 503 in production`);
    assert.equal((await res.json()).error.code, 'MARKET_BETA_DISABLED');
  }

  // Live account route and static assets are completely unaffected by ledger routing.
  const acctRes = await fetchWorker(new Request('https://mythseal.com/api/v1/account', { method: 'GET' }), prodEnv, null);
  assert.equal(acctRes.status, 200, 'live /api/v1/account remains unchanged');
  const assetRes = await fetchWorker(new Request('https://mythseal.com/index.html', { method: 'GET' }), prodEnv, null);
  assert.equal(assetRes.status, 200);
  assert.equal(assetHits, 1);

  // Explicit LEDGER_ENABLED=false fails closed.
  const ledgerOffRes = await fetchWorker(
    new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events`, { method: 'GET' }),
    { APP_ORIGIN: STAGING_ORIGIN, MARKET_BETA_ENABLED: 'true', LEDGER_ENABLED: 'false' },
    null,
  );
  assert.equal(ledgerOffRes.status, 503);
  assert.equal((await ledgerOffRes.json()).error.code, 'LEDGER_DISABLED');

  // Native channel disabled fails closed with exact ACAO for allowlisted origins only.
  const nativeOffRes = await fetchWorker(
    new Request(`${STAGING_ORIGIN}/api/native/v1/ledger/market/events`, {
      method: 'GET',
      headers: { Origin: IOS_ORIGIN },
    }),
    {
      APP_ORIGIN: STAGING_ORIGIN,
      MARKET_BETA_ENABLED: 'true',
      NATIVE_ENABLED: 'false',
      NATIVE_ORIGINS: IOS_ORIGIN,
    },
    null,
  );
  assert.equal(nativeOffRes.status, 503);
  assert.equal((await nativeOffRes.json()).error.code, 'NATIVE_DISABLED');
  assert.equal(nativeOffRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);

  // MARKET_BETA_ENABLED=true without HYPERDRIVE fails closed on every route with TRADING_DB_UNAVAILABLE.
  for (const hyperdrive of [undefined, {}, { connectionString: '' }, { connectionString: 'http://not-pg.invalid' }]) {
    const res = await fetchWorker(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`, { method: 'GET' }),
      { APP_ORIGIN: STAGING_ORIGIN, MARKET_BETA_ENABLED: 'true', HYPERDRIVE: hyperdrive },
      null,
    );
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, 'TRADING_DB_UNAVAILABLE');
  }
  assert.equal(poolsCreated, 0, 'fail-closed paths must never construct a pg.Pool');
});

test('Polling GET /api/v1/ledger/market/events contract, EU read-open, LG2 UUID safety, and Node SSE preservation', async () => {
  const sellerId = '11111111-1111-4111-8111-111111111111';
  const buyerId = '22222222-2222-4222-8222-222222222222';
  let nowMs = Date.parse('2026-12-09T00:00:00Z');
  const nowFn = () => new Date(nowMs);
  const ledger = new AuthoritativeLedger({ nowFn });
  const market = new CrossPlatformMarket({ nowFn });

  const env = {
    APP_ORIGIN: STAGING_ORIGIN,
    LEDGER_ENABLED: 'true',
    MARKET_BETA_ENABLED: 'true',
    REVIEW_TRADING_SANDBOX: 'off',
    MARKET_EVENTS_POLL_SECONDS: '20',
  };

  let activeActor = null;
  const handler = createLedgerHandler({
    ledger,
    market,
    authenticate: async () => activeActor,
  });

  // Unauthenticated request gets 401.
  const unauth = await handler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`), env);
  assert.equal(unauth.status, 401);

  // Seed seller & buyer in the in-memory market (then advance clock > 24 h so listings pass Decision 3).
  market.registerAccount({ accountId: sellerId, handle: PRESET_TRADER_HANDLES[0], startingCoins: 200 });
  market.registerAccount({ accountId: buyerId, handle: PRESET_TRADER_HANDLES[1], startingCoins: 200 });
  const sellerPublicId = market.getPublicId(sellerId);
  activeActor = { id: buyerId, platform: 'web' };

  // Invalid cursors answer 400 INVALID_CURSOR.
  for (const bad of ['abc', '-5', '1.5']) {
    const res = await handler(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=${encodeURIComponent(bad)}`),
      env,
    );
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'INVALID_CURSOR');
  }

  // Empty poll returns cursor='0' (or preserves non-zero after) and configured retryAfterSeconds.
  const empty0 = await handler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events`), env);
  assert.equal(empty0.status, 200);
  assert.deepEqual(await empty0.json(), { events: [], cursor: '0', retryAfterSeconds: 20 });

  const emptyAfter = await handler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=42`), env);
  assert.deepEqual(await emptyAfter.json(), { events: [], cursor: '42', retryAfterSeconds: 20 });

  // Advance > 24 h; seller takes daily claim; buyer sets price alert; seller lists claimed card.
  nowMs += 25 * 3600 * 1000;
  activeActor = { id: sellerId, platform: 'web' };
  const sClaim = await (
    await handler(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/daily-claim`, {
        method: 'POST',
        headers: { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'dc-s' },
        body: '{}',
      }),
      env,
    )
  ).json();
  const claimedCard = sClaim.cards[0];

  activeActor = { id: buyerId, platform: 'web' };
  const alertRes = await handler(
    new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/alerts`, {
      method: 'POST',
      headers: { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'al-1' },
      body: JSON.stringify({ templateId: claimedCard.templateId, maxPriceCoins: 100 }),
    }),
    env,
  );
  assert.equal(alertRes.status, 201);

  activeActor = { id: sellerId, platform: 'web' };
  const listRes = await handler(
    new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/listings`, {
      method: 'POST',
      headers: { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'list-1' },
      body: JSON.stringify({ assetId: claimedCard.assetId, priceCoins: 60, note: 'fair-swap' }),
    }),
    env,
  );
  assert.equal(listRes.status, 201);

  // Buyer polls from EU/EEA (Decision 10 (a): reads stay open -> 200), gets price_alert_triggered with zero UUIDs.
  activeActor = { id: buyerId, platform: 'web' };
  const pollEuRes = await handler(
    withCf(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`), { country: 'DE' }),
    env,
  );
  assert.equal(pollEuRes.status, 200, 'EU/EEA polling read stays open');
  const pollText = await pollEuRes.text();
  assert.equal(UUID_RE.test(pollText), false, 'LG2: polling payload must not leak auth UUIDs');
  const pollJson = JSON.parse(pollText);
  assert.equal(pollJson.events.length, 1);
  assert.equal(pollJson.events[0].eventType, 'price_alert_triggered');
  assert.equal(pollJson.events[0].actorPublicId, sellerPublicId);
  assert.match(pollJson.cursor, /^\d+$/);
  assert.equal(pollJson.retryAfterSeconds, 20);

  // Polling again with returned cursor yields no duplicates and preserves cursor.
  const pollNext = await (
    await handler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=${pollJson.cursor}`), env)
  ).json();
  assert.deepEqual(pollNext, { events: [], cursor: pollJson.cursor, retryAfterSeconds: 20 });

  // Node gateway keeps SSE enabled by default, while Workers gateway (sseEnabled: false) returns 501 SSE_NOT_SUPPORTED.
  const nodeGateway = createMarketBetaGateway({
    ledger,
    market,
    authenticate: async () => ({ id: buyerId, platform: 'web' }),
  });
  const workersGateway = createMarketBetaGateway({
    ledger,
    market,
    authenticate: async () => ({ id: buyerId, platform: 'web' }),
    sseEnabled: false,
  });
  try {
    const controller = new AbortController();
    const sseRes = await nodeGateway.handleRequest(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/stream`, { signal: controller.signal }),
      env,
    );
    assert.equal(sseRes.status, 200, 'Node host keeps SSE working for local dev');
    assert.match(sseRes.headers.get('content-type') || '', /^text\/event-stream/i);
    controller.abort();

    const noSseRes = await workersGateway.handleRequest(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/stream`),
      env,
    );
    assert.equal(noSseRes.status, 501);
    assert.equal((await noSseRes.json()).error.code, 'SSE_NOT_SUPPORTED');
  } finally {
    nodeGateway.close();
    workersGateway.close();
  }
});

test('tools/staging-trading-gates.mjs refuses production apex/www origins, production ref, and 3xx redirects', async () => {
  const prodConfig = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  const prodRef = new URL(prodConfig.vars.SUPABASE_URL).hostname.split('.')[0];

  let calls = 0;
  const failFetch = async () => {
    calls += 1;
    throw new Error('fetch must not be called for production targets');
  };

  const pubProd = await runPublicTradingGateSmoke({ origin: 'https://mythseal.com', fetchImpl: failFetch });
  assert.equal(pubProd.passed, false);
  assert.equal(pubProd.failure?.check, 'production_origin_forbidden');

  const pubWwwProd = await runPublicTradingGateSmoke({ origin: 'https://www.mythseal.com', fetchImpl: failFetch });
  assert.equal(pubWwwProd.passed, false);
  assert.equal(pubWwwProd.failure?.check, 'production_origin_forbidden');

  const fullProdRef = await runFullTradingGateSmoke({
    origin: STAGING_ORIGIN,
    projectRef: prodRef,
    managementToken: 'sbp_fake_token_12345678901234567890',
    fetchImpl: failFetch,
  });
  assert.equal(fullProdRef.passed, false);
  assert.equal(fullProdRef.failure?.check, 'production_ref_forbidden');
  assert.equal(calls, 0);

  // Redirect guard: makeBoundedFetch passes redirect: 'manual' and fails immediately on 3xx without following.
  const seenRedirects = [];
  const redirectFetch = async (_input, init) => {
    seenRedirects.push(init?.redirect);
    return new Response(null, { status: 308, headers: { Location: 'https://mythseal.com/api/v1/ledger/market/events' } });
  };
  const redirectReport = await runPublicTradingGateSmoke({
    origin: STAGING_ORIGIN,
    healthToken: 'secret-should-never-be-followed',
    fetchImpl: redirectFetch,
  });
  assert.equal(redirectReport.passed, false);
  assert.equal(redirectReport.failure?.status, 308);
  assert.deepEqual(seenRedirects, ['manual']);
});

test('Oversized request bodies fail fast with 413 REQUEST_TOO_LARGE without reading the full stream or opening a DB pool', async () => {
  const makeTrackedStream = (chunkCount, chunkBytes = 4096) => {
    const stats = { chunksPulled: 0, cancelled: false };
    const stream = new ReadableStream(
      {
        pull(controller) {
          if (stats.chunksPulled >= chunkCount) {
            controller.close();
            return;
          }
          stats.chunksPulled += 1;
          controller.enqueue(new Uint8Array(chunkBytes).fill(0x61));
        },
        cancel() {
          stats.cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return { stream, stats };
  };

  let poolsCreated = 0;
  const tradingHandler = createWorkersTradingHandler({
    createPool() {
      poolsCreated += 1;
      throw new Error('createPool must not be called for oversized request bodies');
    },
  });
  const env = {
    APP_ORIGIN: STAGING_ORIGIN,
    MARKET_BETA_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: IOS_ORIGIN,
    HYPERDRIVE: { connectionString: 'postgresql://u:p@127.0.0.1:5432/mythseal_test' },
  };

  // 1. Oversized Content-Length header on web and native paths -> 413 with 0 chunks pulled and 0 pools created.
  for (const [path, headers] of [
    ['/api/v1/ledger/starter', { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json', 'Content-Length': String(60 * 1024 * 1024) }],
    ['/api/native/v1/ledger/starter', { Origin: IOS_ORIGIN, 'Content-Type': 'application/json', 'Content-Length': String(60 * 1024 * 1024) }],
  ]) {
    const { stream, stats } = makeTrackedStream(100, 4096);
    const req = new Request(`${STAGING_ORIGIN}${path}`, { method: 'POST', headers, body: stream, duplex: 'half' });
    const res = await tradingHandler(req, env, null);
    assert.equal(res.status, 413, `${path} with huge Content-Length must answer 413`);
    assert.equal((await res.json()).error.code, 'REQUEST_TOO_LARGE');
    assert.equal(stats.chunksPulled, 0, `${path} must reject Content-Length before reading any body chunk`);
    if (path.startsWith('/api/native/')) {
      assert.equal(res.headers.get('access-control-allow-origin'), IOS_ORIGIN);
    }
  }

  // 2. Oversized chunked stream WITHOUT Content-Length (200 x 4 KiB = 800 KiB) -> stops right after 16 KiB and cancels stream.
  for (const [path, headers] of [
    ['/api/v1/ledger/starter', { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json' }],
    ['/api/native/v1/ledger/starter', { Origin: IOS_ORIGIN, 'Content-Type': 'application/json' }],
  ]) {
    const { stream, stats } = makeTrackedStream(200, 4096);
    const req = new Request(`${STAGING_ORIGIN}${path}`, { method: 'POST', headers, body: stream, duplex: 'half' });
    const res = await tradingHandler(req, env, null);
    assert.equal(res.status, 413, `${path} with oversized stream must answer 413`);
    assert.equal((await res.json()).error.code, 'REQUEST_TOO_LARGE');
    assert.equal(stats.cancelled, true, `${path} must cancel the reader instead of draining the stream`);
    assert.ok(stats.chunksPulled <= 6, `${path} pulled ${stats.chunksPulled} chunks; expected <= 6 (stopping at 16 KiB)`);
    if (path.startsWith('/api/native/')) {
      assert.equal(res.headers.get('access-control-allow-origin'), IOS_ORIGIN);
    }
  }
  assert.equal(poolsCreated, 0, 'oversized bodies must never create a pg.Pool');

  // 3. Direct createMarketBetaGateway (native) and createLedgerHandler (web) also bound streaming reads.
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket();
  const actorId = '11111111-1111-4111-8111-111111111111';
  const gw = createMarketBetaGateway({ ledger, market, authenticate: async () => ({ id: actorId, platform: 'ios' }), sseEnabled: false });
  const lh = createLedgerHandler({ ledger, market, authenticate: async () => ({ id: actorId, platform: 'web' }) });
  try {
    const sNative = makeTrackedStream(200, 4096);
    const gwRes = await gw.handleRequest(
      new Request(`${STAGING_ORIGIN}/api/native/v1/ledger/starter`, {
        method: 'POST',
        headers: { Origin: IOS_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'big-n' },
        body: sNative.stream,
        duplex: 'half',
      }),
      { ...env, LEDGER_ENABLED: 'true' },
    );
    assert.equal(gwRes.status, 413);
    assert.equal((await gwRes.json()).error.code, 'REQUEST_TOO_LARGE');
    assert.equal(sNative.stats.cancelled, true);
    assert.ok(sNative.stats.chunksPulled <= 6);
    assert.equal(gwRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);

    const sWeb = makeTrackedStream(200, 4096);
    const lhRes = await lh(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/starter`, {
        method: 'POST',
        headers: { Origin: STAGING_ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': 'big-w' },
        body: sWeb.stream,
        duplex: 'half',
      }),
      { ...env, LEDGER_ENABLED: 'true' },
    );
    assert.equal(lhRes.status, 413);
    assert.equal((await lhRes.json()).error.code, 'REQUEST_TOO_LARGE');
    assert.equal(sWeb.stats.cancelled, true);
    assert.ok(sWeb.stats.chunksPulled <= 6);
  } finally {
    gw.close();
  }
});

test('Decision B: database connection and timeout failures map to 503 TRADING_DB_UNAVAILABLE while real bugs stay 500', async () => {
  const actorId = '11111111-1111-4111-8111-111111111111';
  const healthToken = 'health-503-test-token';
  const env = {
    APP_ORIGIN: STAGING_ORIGIN,
    MARKET_BETA_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: IOS_ORIGIN,
    MARKET_BETA_HEALTH_TOKEN: healthToken,
    HYPERDRIVE: { connectionString: 'postgresql://u:p@127.0.0.1:5432/mythseal_test' },
  };

  const makeErr = (message, code) => Object.assign(new Error(message), code ? { code } : {});
  const unavailableCases = [
    ['ECONNREFUSED', makeErr('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED')],
    ['AggregateError ECONNREFUSED', new AggregateError([makeErr('connect ECONNREFUSED', 'ECONNREFUSED')], 'AggregateError')],
    ['ETIMEDOUT', makeErr('connect ETIMEDOUT', 'ETIMEDOUT')],
    ['Connection terminated', new Error('Connection terminated unexpectedly')],
    ['Connect timeout message', new Error('timeout exceeded when trying to connect')],
    ['SQLSTATE 57P01', makeErr('terminating connection due to administrator command', '57P01')],
    ['SQLSTATE 08001', makeErr('sqlclient_unable_to_establish_sqlconnection', '08001')],
    ['SQLSTATE 08006', makeErr('connection_failure', '08006')],
    ['SQLSTATE 08P01', makeErr('protocol_violation', '08P01')],
  ];

  for (const [label, dbError] of unavailableCases) {
    assert.equal(isDatabaseUnavailableError(dbError), true, `${label} must be classified as DB unavailable`);
    const failingPool = {
      async connect() {
        throw dbError;
      },
      async end() {},
    };
    const handler = createWorkersTradingHandler({
      createPool: () => failingPool,
      authenticate: async () => ({ id: actorId, platform: 'web' }),
    });

    // Ledger route path -> 503 TRADING_DB_UNAVAILABLE.
    const evRes = await handler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`), env, null);
    assert.equal(evRes.status, 503, `${label} on /market/events must return 503`);
    assert.equal((await evRes.json()).error.code, 'TRADING_DB_UNAVAILABLE');

    // Direct gateway path (/beta-health) -> 503 TRADING_DB_UNAVAILABLE.
    const healthRes = await handler(
      new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/beta-health`, {
        headers: { 'X-Mythseal-Health-Token': healthToken },
      }),
      env,
      null,
    );
    assert.equal(healthRes.status, 503, `${label} on /beta-health must return 503`);
    assert.equal((await healthRes.json()).error.code, 'TRADING_DB_UNAVAILABLE');

    // Native path preserves CORS on 503.
    const nativeRes = await handler(
      new Request(`${STAGING_ORIGIN}/api/native/v1/ledger/market/events?after=0`, {
        headers: { Origin: IOS_ORIGIN },
      }),
      env,
      null,
    );
    assert.equal(nativeRes.status, 503, `${label} on native /market/events must return 503`);
    assert.equal((await nativeRes.json()).error.code, 'TRADING_DB_UNAVAILABLE');
    assert.equal(nativeRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  }

  // Real SQL / application errors (e.g. 42P01 undefined_table or generic Error) stay 500, never masked as 503.
  for (const bugErr of [makeErr('relation "game_ledger.missing" does not exist', '42P01'), new Error('unexpected null deref')]) {
    assert.equal(isDatabaseUnavailableError(bugErr), false);
    const bugHandler = createWorkersTradingHandler({
      createPool: () => ({
        async connect() {
          throw bugErr;
        },
        async end() {},
      }),
      authenticate: async () => ({ id: actorId, platform: 'web' }),
    });
    const res = await bugHandler(new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`), env, null);
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error.code, 'LEDGER_ERROR');
  }

  // Real pg.Pool pointed at a closed local TCP port answers 503 TRADING_DB_UNAVAILABLE (not 500).
  const srv = createServer();
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const closedPort = srv.address().port;
  await new Promise(resolve => srv.close(resolve));

  const realClosedHandler = createWorkersTradingHandler({
    authenticate: async () => ({ id: actorId, platform: 'web' }),
  });
  const closedRes = await realClosedHandler(
    new Request(`${STAGING_ORIGIN}/api/v1/ledger/market/events?after=0`),
    {
      ...env,
      HYPERDRIVE: { connectionString: `postgresql://postgres:x@127.0.0.1:${closedPort}/mythseal_test` },
    },
    null,
  );
  assert.equal(closedRes.status, 503, 'closed TCP port must return 503, not 500');
  assert.equal((await closedRes.json()).error.code, 'TRADING_DB_UNAVAILABLE');
});

test(
  'Workers + Hyperdrive code path against real local Postgres 17: polling, fail-closed, PR #102/#106 age/claim/region rules, and staging LG runner',
  { skip: !process.env.TEST_DATABASE_URL && 'set TEST_DATABASE_URL to a loopback mythseal_test database' },
  async () => {
    const dbUrl = process.env.TEST_DATABASE_URL || '';
    assertLoopbackTestDb(dbUrl);

    const adminPool = new Pool({ connectionString: dbUrl, max: 4 });
    const sellerUid = randomUUID();
    const buyerUid = randomUUID();
    const createdAuthIds = new Set([sellerUid, buyerUid]);
    const trackedPlayerIds = new Set();

    const sellerToken = makeMockJwt(sellerUid);
    const buyerToken = makeMockJwt(buyerUid);
    const userDirectory = new Map([
      [sellerToken, { id: sellerUid, email: `seller-${sellerUid.slice(0, 8)}@test.invalid`, refreshToken: 'rt-seller' }],
      [buyerToken, { id: buyerUid, email: `buyer-${buyerUid.slice(0, 8)}@test.invalid`, refreshToken: 'rt-buyer' }],
    ]);

    const poolStats = { created: 0, ended: 0 };
    const tradingHandler = createWorkersTradingHandler({
      createPool(connectionString) {
        poolStats.created += 1;
        const pool = createRequestScopedPool(connectionString);
        const origEnd = pool.end.bind(pool);
        pool.end = async (...args) => {
          poolStats.ended += 1;
          return origEnd(...args);
        };
        return pool;
      },
      createSupabaseClient: makeMockSupabaseFactory(userDirectory),
      useGameApiRole: true,
    });
    const fetchWorker = createWorkerFetch({ tradingHandler });

    const healthToken = `stg-health-${randomBytes(12).toString('hex')}`;
    const workerEnv = {
      APP_ORIGIN: STAGING_ORIGIN,
      SUPABASE_URL: 'https://rhmteqszqzufendlqxtu.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key_placeholder',
      MARKET_BETA_ENABLED: 'true',
      NATIVE_ENABLED: 'true',
      NATIVE_ORIGINS: `${IOS_ORIGIN},https://localhost`,
      NATIVE_SESSION_KEYS: NATIVE_KEYS_JSON,
      NATIVE_SESSION_KID: 'stg-1',
      REVIEW_TRADING_SANDBOX: 'off',
      MARKET_BETA_HEALTH_TOKEN: healthToken,
      HYPERDRIVE: { connectionString: dbUrl },
    };

    const webCookieFor = (token, rt) => `__Host-mythseal-access=${token}; __Host-mythseal-refresh=${rt}`;
    const sellerCookie = webCookieFor(sellerToken, 'rt-seller');
    const buyerCookie = webCookieFor(buyerToken, 'rt-buyer');

    const callWorker = async (
      method,
      path,
      { cookie = null, body = undefined, key = null, cf = { country: 'GB' }, env = workerEnv, headers: extra = {} } = {},
    ) => {
      const headers = new Headers(extra);
      if (cookie) headers.set('Cookie', cookie);
      if (method !== 'GET' && method !== 'OPTIONS') {
        if (!headers.has('Origin')) headers.set('Origin', STAGING_ORIGIN);
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      }
      if (key) headers.set('Idempotency-Key', key);
      const req = withCf(
        new Request(`${STAGING_ORIGIN}${path}`, {
          method,
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
        cf,
      );
      const res = await fetchWorker(req, env, null);
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // Non-JSON (e.g. 204 preflight).
      }
      return { res, text, json };
    };

    try {
      // Seed auth.users fixtures in local disposable Postgres 17.
      await adminPool.query(
        `INSERT INTO auth.users(id, email)
         VALUES ($1, $2), ($3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [
          sellerUid,
          userDirectory.get(sellerToken).email,
          buyerUid,
          userDirectory.get(buyerToken).email,
        ],
      );

      // 1. Fail-closed without HYPERDRIVE binding (even when MARKET_BETA_ENABLED='true').
      const noDb = await callWorker('GET', '/api/v1/ledger/market/events?after=0', {
        cookie: sellerCookie,
        env: { ...workerEnv, HYPERDRIVE: undefined },
      });
      assert.equal(noDb.res.status, 503);
      assert.equal(noDb.json?.error?.code, 'TRADING_DB_UNAVAILABLE');
      assert.equal(poolStats.created, 0);

      // 2. Starter grants + account snapshots through real Hyperdrive code path + LG2 zero UUIDs.
      const sStarter = await callWorker('POST', '/api/v1/ledger/starter', {
        cookie: sellerCookie,
        body: {},
        key: `hd-st-s-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(sStarter.res.status, 201, sStarter.text);
      assert.match(sStarter.json.publicId, PUBLIC_ID_RE);
      assert.equal(UUID_RE.test(sStarter.text), false);
      const sellerPublicId = sStarter.json.publicId;

      const bStarter = await callWorker('POST', '/api/v1/ledger/starter', {
        cookie: buyerCookie,
        body: {},
        key: `hd-st-b-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(bStarter.res.status, 201, bStarter.text);
      assert.match(bStarter.json.publicId, PUBLIC_ID_RE);
      assert.equal(UUID_RE.test(bStarter.text), false);

      for (const row of (
        await adminPool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])', [
          [sellerUid, buyerUid],
        ])
      ).rows) {
        trackedPlayerIds.add(row.player_id);
      }

      // 3. PR #102 Decision 10 (a): EU/EEA region hold blocks daily-claim & trade writes (451), keeps reads open (200).
      const euClaim = await callWorker('POST', '/api/v1/ledger/daily-claim', {
        cookie: sellerCookie,
        body: {},
        key: `hd-eu-claim-${sellerUid.slice(0, 8)}`,
        cf: { country: 'DE' },
      });
      assert.equal(euClaim.res.status, 451);
      assert.equal(euClaim.json?.error?.code, 'REGION_HOLD');

      const euEvents = await callWorker('GET', '/api/v1/ledger/market/events?after=0', {
        cookie: sellerCookie,
        cf: { country: 'DE' },
      });
      assert.equal(euEvents.res.status, 200);
      assert.deepEqual(euEvents.json, { events: [], cursor: '0', retryAfterSeconds: 15 });

      const euOverview = await callWorker('GET', '/api/v1/ledger/market/overview', {
        cookie: sellerCookie,
        cf: { country: 'FR' },
      });
      assert.equal(euOverview.res.status, 200);

      // 4. PR #102 / #106 Decision 4 (c): daily claim grants 100 coins + 3 distinct base cards outside deck, idempotent.
      const claimStatus = await callWorker('GET', '/api/v1/ledger/daily-claim', { cookie: sellerCookie });
      assert.equal(claimStatus.res.status, 200);
      assert.equal(claimStatus.json.coins, DAILY_CLAIM_COINS);
      assert.equal(claimStatus.json.cardsPerClaim, DAILY_CLAIM_CARD_COUNT);
      assert.equal(claimStatus.json.claimedToday, false);

      const claimKey = `hd-claim-s-${sellerUid.slice(0, 8)}`;
      const sClaim = await callWorker('POST', '/api/v1/ledger/daily-claim', {
        cookie: sellerCookie,
        body: {},
        key: claimKey,
      });
      assert.equal(sClaim.res.status, 201, sClaim.text);
      assert.equal(sClaim.json.coins, 100);
      assert.equal(sClaim.json.cards.length, 3);
      assert.equal(new Set(sClaim.json.cards.map(c => c.templateId)).size, 3);
      assert.equal(UUID_RE.test(sClaim.text), false);

      const sClaimReplay = await callWorker('POST', '/api/v1/ledger/daily-claim', {
        cookie: sellerCookie,
        body: {},
        key: claimKey,
      });
      assert.equal(sClaimReplay.res.status, 201);
      assert.deepEqual(sClaimReplay.json, sClaim.json);

      const sClaimDup = await callWorker('POST', '/api/v1/ledger/daily-claim', {
        cookie: sellerCookie,
        body: {},
        key: `${claimKey}-second`,
      });
      assert.equal(sClaimDup.res.status, 409);
      assert.equal(sClaimDup.json?.error?.code, 'DAILY_CLAIM_ALREADY_TAKEN');

      // Buyer also claims daily coins (so buyer has 220 coins total: 120 starter + 100 daily claim).
      const bClaim = await callWorker('POST', '/api/v1/ledger/daily-claim', {
        cookie: buyerCookie,
        body: {},
        key: `hd-claim-b-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(bClaim.res.status, 201, bClaim.text);

      // 5. PR #102 Decision 3 (b): fresh account (< 24 h) cannot list card -> 403 TRADE_ACCOUNT_TOO_NEW + Retry-After.
      const card1 = sClaim.json.cards[0];
      const card2 = sClaim.json.cards[1];
      const tooNew = await callWorker('POST', '/api/v1/ledger/market/listings', {
        cookie: sellerCookie,
        body: { assetId: card1.assetId, priceCoins: 50, note: 'fair-swap' },
        key: `hd-too-new-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(tooNew.res.status, 403, tooNew.text);
      assert.equal(tooNew.json?.error?.code, 'TRADE_ACCOUNT_TOO_NEW');
      assert.ok(Number(tooNew.res.headers.get('retry-after')) > 0);

      // EU/EEA region hold ALSO rejects listing before age/trade execution.
      const euList = await callWorker('POST', '/api/v1/ledger/market/listings', {
        cookie: sellerCookie,
        body: { assetId: card1.assetId, priceCoins: 50, note: 'fair-swap' },
        key: `hd-eu-list-${sellerUid.slice(0, 8)}`,
        cf: { country: 'DE' },
      });
      assert.equal(euList.res.status, 451);
      assert.equal(euList.json?.error?.code, 'REGION_HOLD');

      // Backdate seller & buyer accounts > 24 h (owner-only test step; game_api cannot update created_at).
      await adminPool.query(
        `UPDATE game_ledger.accounts
            SET created_at = now() - interval '25 hours'
          WHERE user_id = ANY($1::uuid[])`,
        [[sellerUid, buyerUid]],
      );

      // 6. Buyer creates price alert -> Seller lists 2 cards -> Buyer polls events & buys listing -> Seller polls events.
      const alertRes = await callWorker('POST', '/api/v1/ledger/market/alerts', {
        cookie: buyerCookie,
        body: { templateId: card1.templateId, maxPriceCoins: 80 },
        key: `hd-alert-1-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(alertRes.res.status, 201, alertRes.text);

      const alertRes2 = await callWorker('POST', '/api/v1/ledger/market/alerts', {
        cookie: buyerCookie,
        body: { templateId: card2.templateId, maxPriceCoins: 80 },
        key: `hd-alert-2-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(alertRes2.res.status, 201, alertRes2.text);

      const list1 = await callWorker('POST', '/api/v1/ledger/market/listings', {
        cookie: sellerCookie,
        body: { assetId: card1.assetId, priceCoins: 50, note: 'fair-swap' },
        key: `hd-list-1-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(list1.res.status, 201, list1.text);

      const list2 = await callWorker('POST', '/api/v1/ledger/market/listings', {
        cookie: sellerCookie,
        body: { assetId: card2.assetId, priceCoins: 55, note: 'quick-sale' },
        key: `hd-list-2-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(list2.res.status, 201, list2.text);

      // Paginated ascending polling (limit=1) returns event 1 then event 2 without skipping, with zero UUIDs.
      const page1 = await callWorker('GET', '/api/v1/ledger/market/events?after=0&limit=1', { cookie: buyerCookie });
      assert.equal(page1.res.status, 200, page1.text);
      assert.equal(UUID_RE.test(page1.text), false);
      assert.equal(page1.json.events.length, 1);
      assert.equal(page1.json.events[0].eventType, 'price_alert_triggered');
      assert.equal(page1.json.events[0].actorPublicId, sellerPublicId);
      assert.equal(page1.json.retryAfterSeconds, 15);
      const cursor1 = page1.json.cursor;
      assert.match(cursor1, /^\d+$/);

      const page2 = await callWorker('GET', `/api/v1/ledger/market/events?after=${cursor1}&limit=1`, { cookie: buyerCookie });
      assert.equal(page2.res.status, 200, page2.text);
      assert.equal(page2.json.events.length, 1);
      assert.equal(page2.json.events[0].eventType, 'price_alert_triggered');
      assert.ok(BigInt(page2.json.cursor) > BigInt(cursor1), 'ascending pagination advances cursor');

      const page3 = await callWorker('GET', `/api/v1/ledger/market/events?after=${page2.json.cursor}`, { cookie: buyerCookie });
      assert.equal(page3.res.status, 200);
      assert.deepEqual(page3.json, { events: [], cursor: page2.json.cursor, retryAfterSeconds: 15 });

      // Seller never sees buyer's price alert events.
      const sellerBeforeBuy = await callWorker('GET', '/api/v1/ledger/market/events?after=0', { cookie: sellerCookie });
      assert.equal(sellerBeforeBuy.res.status, 200);
      assert.equal(sellerBeforeBuy.json.events.length, 0);

      // Buyer buys list1; seller polls and receives listing_sold event.
      const buyRes = await callWorker('POST', `/api/v1/ledger/market/listings/${list1.json.listingId}/buy`, {
        cookie: buyerCookie,
        body: {},
        key: `hd-buy-1-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(buyRes.res.status, 200, buyRes.text);
      assert.equal(UUID_RE.test(buyRes.text), false);

      const sellerAfterBuy = await callWorker('GET', '/api/v1/ledger/market/events?after=0', { cookie: sellerCookie });
      assert.equal(sellerAfterBuy.res.status, 200);
      assert.equal(sellerAfterBuy.json.events.length, 1);
      assert.equal(sellerAfterBuy.json.events[0].eventType, 'stall_sold');
      assert.equal(UUID_RE.test(sellerAfterBuy.text), false);

      // 7. Workers SSE endpoint refuses with 501 SSE_NOT_SUPPORTED.
      const sseRes = await callWorker('GET', '/api/v1/ledger/market/stream', { cookie: buyerCookie });
      assert.equal(sseRes.res.status, 501);
      assert.equal(sseRes.json?.error?.code, 'SSE_NOT_SUPPORTED');

      // 8. Native /api/native/v1/ledger/market/events + LG3 platform derivation over Hyperdrive.
      const sealed = await sealNativeEnvelope(NATIVE_KEYS_JSON, 'stg-1', {
        a: buyerToken,
        r: 'rt-buyer',
        u: buyerUid,
        p: 'ios',
        dk: null,
        bk: null,
      });
      const nativeEvents = await callWorker('GET', '/api/native/v1/ledger/market/events?after=0', {
        headers: { Origin: IOS_ORIGIN, Authorization: `Mythseal ${sealed.envelope}` },
      });
      assert.equal(nativeEvents.res.status, 200, nativeEvents.text);
      assert.equal(nativeEvents.res.headers.get('access-control-allow-origin'), IOS_ORIGIN);
      assert.equal(nativeEvents.json.events.length, 2);
      assert.equal(UUID_RE.test(nativeEvents.text), false);

      const nativeProf = await callWorker('POST', '/api/native/v1/ledger/market/profile', {
        headers: {
          Origin: IOS_ORIGIN,
          Authorization: `Mythseal ${sealed.envelope}`,
          'Content-Type': 'application/json',
        },
        body: { handle: PRESET_TRADER_HANDLES[1], bio: 'craft-collector', platform: 'steam' },
      });
      assert.equal(nativeProf.res.status, 200, nativeProf.text);
      assert.equal(nativeProf.json.platform, 'ios', 'LG3: native platform comes from envelope, ignoring spoofed body');

      // 9. Default-off flags (C17 wallet/seal & §3 item 7 matches) and LG6 /beta-health.
      const walletOff = await callWorker('POST', '/api/v1/ledger/wallet/challenge', {
        cookie: sellerCookie,
        body: {},
        key: `hd-w-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(walletOff.res.status, 503);
      assert.equal(walletOff.json?.error?.code, 'WALLET_SEAL_DISABLED');

      const matchOff = await callWorker('POST', '/api/v1/ledger/matches', {
        cookie: sellerCookie,
        body: {},
        key: `hd-m-${sellerUid.slice(0, 8)}`,
      });
      assert.equal(matchOff.res.status, 503);
      assert.equal(matchOff.json?.error?.code, 'MATCHES_DISABLED');

      const healthRes = await callWorker('GET', '/api/v1/ledger/market/beta-health', {
        headers: { 'X-Mythseal-Health-Token': healthToken },
      });
      assert.equal(healthRes.res.status, 200, healthRes.text);
      assert.equal(healthRes.json.ok, true);
      assert.equal(healthRes.json.economy.ledgerBalanced, true);
      assert.equal(healthRes.json.economy.cardsConserved, true);
      assert.equal(healthRes.json.economy.duplicateEscrowAssets, 0);
      assert.equal(UUID_RE.test(healthRes.text), false);

      // 10. Every request closed its request-scoped pg.Pool in finally (no leaked sockets across Worker requests).
      assert.ok(poolStats.created > 10, `expected > 10 request-scoped pools, got ${poolStats.created}`);
      assert.equal(poolStats.ended, poolStats.created, 'every request-scoped pg.Pool must be ended before returning');

      // 11. Run tools/staging-trading-gates.mjs --mode full end-to-end against our Workers + Hyperdrive handler & local Postgres 17!
      const smokeUserState = new Map();
      const smokeFetch = async input => {
        const req = input instanceof Request ? input : new Request(input);
        const url = new URL(req.url);
        if (url.origin === STAGING_ORIGIN) {
          return fetchWorker(withCf(req, { country: 'GB' }), workerEnv, null);
        }
        if (url.hostname === 'api.supabase.com' && url.pathname.endsWith('/database/query')) {
          const { query } = await req.json();
          // Vanilla local mythseal_test has no supabase_migrations table; run the real game_ledger table check instead.
          const effectiveQuery = query.includes('supabase_migrations.schema_migrations')
            ? `SELECT
                 (SELECT count(*)::int FROM information_schema.tables
                  WHERE table_schema = 'game_ledger'
                    AND table_name IN ('accounts','card_assets','trade_listings','market_events','daily_claims','daily_claim_cards','ugc_reports','blocked_traders')) AS expected_tables,
                 0 AS legacy_unretimes`
            : query;
          const result = await adminPool.query(effectiveQuery);
          return new Response(JSON.stringify(result.rows), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.hostname === 'api.supabase.com' && url.pathname.endsWith('/api-keys')) {
          return new Response(
            JSON.stringify([
              { type: 'publishable', api_key: 'sb_publishable_staging_test_1234567890' },
              { type: 'secret', api_key: 'sb_secret_staging_test_1234567890123456' },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected fetch URL in smoke test: ${req.url}`);
      };
      const smokeSupabaseFactory = () => ({
        auth: {
          admin: {
            async createUser({ email }) {
              const id = randomUUID();
              createdAuthIds.add(id);
              await adminPool.query('INSERT INTO auth.users(id, email) VALUES ($1, $2)', [id, email]);
              smokeUserState.set(email, id);
              return { data: { user: { id, email } }, error: null };
            },
            async deleteUser(id) {
              const rows = await adminPool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = $1', [id]);
              for (const r of rows.rows) trackedPlayerIds.add(r.player_id);
              await adminPool.query('DELETE FROM auth.users WHERE id = $1', [id]);
              return { data: {}, error: null };
            },
          },
          async signInWithPassword({ email }) {
            const id = smokeUserState.get(email);
            const token = makeMockJwt(id);
            const rt = `rt-${id.slice(0, 8)}`;
            userDirectory.set(token, { id, email, refreshToken: rt });
            return {
              data: { session: { access_token: token, refresh_token: rt }, user: { id, email } },
              error: null,
            };
          },
        },
      });

      const gateReport = await runFullTradingGateSmoke({
        origin: STAGING_ORIGIN,
        projectRef: 'rhmteqszqzufendlqxtu',
        managementToken: 'sbp_test_staging_scoped_token_1234567890',
        healthToken,
        nativeSessionKeys: NATIVE_KEYS_JSON,
        nativeSessionKid: 'stg-1',
        fetchImpl: smokeFetch,
        createSupabaseClient: smokeSupabaseFactory,
      });
      assert.equal(gateReport.passed, true, JSON.stringify(gateReport, null, 2));
      assert.equal(gateReport.checks.lg5_game_api_worker_role, true);
      assert.equal(gateReport.checks.lg10_ledger_schema_and_order, true);
      assert.equal(gateReport.checks.lg2_public_ids_and_zero_uuids, true);
      assert.equal(gateReport.checks.lg2_passport_zero_uuids, true);
      assert.equal(gateReport.checks.v070_daily_claim_and_account_age, true);
      assert.equal(gateReport.checks.lg4_lg7_lg8_disabled_routes, true);
      assert.equal(gateReport.checks.lg9_polling_events_and_no_sse, true);
      assert.equal(gateReport.checks.lg11_ugc_presets_and_reports, true);
      assert.equal(gateReport.checks.lg3_native_platform, true);
      assert.equal(gateReport.checks.lg6_authenticated_audit, true);
      assert.equal(gateReport.checks.lg1_pseudonymized_and_cleaned, true);
      assert.equal(poolStats.ended, poolStats.created, 'smoke test must also close every request-scoped pg.Pool');

      // 12. Two-connection out-of-order-commit test on local Postgres 17:
      //     Verifies PostgresMarketEngine._emitEvent serializes per-recipient inserts with pg_advisory_xact_lock
      //     so a faster concurrent transaction cannot jump ahead with a higher event_id and cause polling to skip
      //     an earlier uncommitted transaction's event.
      const buyerPidRow = await adminPool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = $1', [buyerUid]);
      const sellerPidRow = await adminPool.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = $1', [sellerUid]);
      const buyerPid = buyerPidRow.rows[0].player_id;
      const sellerPid = sellerPidRow.rows[0].player_id;

      const pgMarket = new PostgresMarketEngine({ pool: adminPool, useGameApiRole: true });
      const beforeRace = await callWorker('GET', '/api/v1/ledger/market/events?after=0&limit=100', { cookie: buyerCookie });
      assert.equal(beforeRace.res.status, 200);
      const baselineCursor = beforeRace.json.cursor;

      const clientA = await adminPool.connect();
      const clientB = await adminPool.connect();
      try {
        await clientA.query('BEGIN');
        await clientA.query('SET LOCAL ROLE game_api');
        await clientB.query('BEGIN');
        await clientB.query('SET LOCAL ROLE game_api');

        // Tx A inserts an event for buyerPid and holds the transaction open (uncommitted).
        const nowIso = new Date().toISOString();
        const idA = await pgMarket._emitEvent(clientA, {
          recipientId: buyerPid,
          actorId: sellerPid,
          eventType: 'barter_received',
          title: 'concurrent-tx-A',
          payload: { seq: 'A' },
          nowIso,
        });

        // Tx B attempts to emit to the SAME recipient while Tx A is still uncommitted; it must wait on the
        // per-recipient advisory lock instead of grabbing a higher event_id and committing ahead of Tx A.
        let bResolved = false;
        const idBPromise = pgMarket
          ._emitEvent(clientB, {
            recipientId: buyerPid,
            actorId: sellerPid,
            eventType: 'barter_received',
            title: 'concurrent-tx-B',
            payload: { seq: 'B' },
            nowIso,
          })
          .then(id => {
            bResolved = true;
            return id;
          });

        await new Promise(r => setTimeout(r, 60));
        assert.equal(bResolved, false, 'Tx B must block on per-recipient advisory lock while Tx A is uncommitted');

        // A poll landing while Tx A is uncommitted sees neither event and keeps baselineCursor.
        const midPoll0 = await callWorker('GET', `/api/v1/ledger/market/events?after=${baselineCursor}`, { cookie: buyerCookie });
        assert.equal(midPoll0.res.status, 200);
        assert.deepEqual(midPoll0.json.events, []);
        assert.equal(midPoll0.json.cursor, baselineCursor);

        // Tx A commits -> Tx B unblocks and receives idB > idA, while staying uncommitted yet.
        await clientA.query('COMMIT');
        const idB = await idBPromise;
        assert.ok(idB > idA, `expected idB (${idB}) > idA (${idA})`);

        // A poll landing between Tx A's commit and Tx B's commit receives Tx A cleanly.
        const midPoll1 = await callWorker('GET', `/api/v1/ledger/market/events?after=${baselineCursor}`, { cookie: buyerCookie });
        assert.equal(midPoll1.res.status, 200);
        assert.equal(midPoll1.json.events.length, 1);
        assert.equal(midPoll1.json.events[0].eventId, idA);
        assert.equal(midPoll1.json.events[0].title, 'concurrent-tx-A');
        assert.equal(midPoll1.json.cursor, String(idA));

        // Tx B commits -> next poll with after=idA receives Tx B cleanly (zero skipped events).
        await clientB.query('COMMIT');
        const midPoll2 = await callWorker('GET', `/api/v1/ledger/market/events?after=${midPoll1.json.cursor}`, { cookie: buyerCookie });
        assert.equal(midPoll2.res.status, 200);
        assert.equal(midPoll2.json.events.length, 1);
        assert.equal(midPoll2.json.events[0].eventId, idB);
        assert.equal(midPoll2.json.events[0].title, 'concurrent-tx-B');
        assert.equal(midPoll2.json.cursor, String(idB));

        const midPoll3 = await callWorker('GET', `/api/v1/ledger/market/events?after=${midPoll2.json.cursor}`, { cookie: buyerCookie });
        assert.equal(midPoll3.res.status, 200);
        assert.deepEqual(midPoll3.json.events, []);
      } finally {
        await clientA.query('ROLLBACK').catch(() => {});
        await clientB.query('ROLLBACK').catch(() => {});
        clientA.release();
        clientB.release();
      }

      // Also verify two concurrent real createListing calls matching two DIFFERENT price alerts for the SAME watcher
      // deliver both alerts across sequential polls without skipping or deadlocking.
      const card3 = sClaim.json.cards[2];
      // Grant seller an extra tradable copy of card2 (distinct character from card3, still owned by seller)
      // so each concurrent listing triggers a separate alert for the same watcher in two separate transactions.
      const extraCopy = (
        await adminPool.query('SELECT game_ledger.operator_grant_card_copy($1, $2, $3) AS asset_id', [
          sellerUid,
          card2.assetId,
          'concurrent-alert-test',
        ])
      ).rows[0].asset_id;
      const beforeAlerts = await callWorker('GET', '/api/v1/ledger/market/events?after=0&limit=100', { cookie: buyerCookie });
      let alertCursor = beforeAlerts.json.cursor;

      const concAlert1 = await callWorker('POST', '/api/v1/ledger/market/alerts', {
        cookie: buyerCookie,
        body: { templateId: card3.templateId, maxPriceCoins: 90 },
        key: `hd-conc-al1-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(concAlert1.res.status, 201, concAlert1.text);
      const concAlert2 = await callWorker('POST', '/api/v1/ledger/market/alerts', {
        cookie: buyerCookie,
        body: { templateId: card2.templateId, maxPriceCoins: 95 },
        key: `hd-conc-al2-${buyerUid.slice(0, 8)}`,
      });
      assert.equal(concAlert2.res.status, 201, concAlert2.text);

      // List both cards concurrently while polling concurrently; sequential cursor polls must observe both alerts.
      const deliveredTitles = [];
      const [concL1, concL2, midConcPoll] = await Promise.all([
        callWorker('POST', '/api/v1/ledger/market/listings', {
          cookie: sellerCookie,
          body: { assetId: card3.assetId, priceCoins: 50, note: 'fair-swap' },
          key: `hd-conc-l1-${sellerUid.slice(0, 8)}`,
        }),
        callWorker('POST', '/api/v1/ledger/market/listings', {
          cookie: sellerCookie,
          body: { assetId: extraCopy, priceCoins: 55, note: 'quick-sale' },
          key: `hd-conc-l2-${sellerUid.slice(0, 8)}`,
        }),
        callWorker('GET', `/api/v1/ledger/market/events?after=${alertCursor}`, { cookie: buyerCookie }),
      ]);
      assert.equal(concL1.res.status, 201, concL1.text);
      assert.equal(concL2.res.status, 201, concL2.text);
      assert.equal(midConcPoll.res.status, 200);
      for (const ev of midConcPoll.json.events) deliveredTitles.push(ev.alertId);
      alertCursor = midConcPoll.json.cursor;

      const finalConcPoll = await callWorker('GET', `/api/v1/ledger/market/events?after=${alertCursor}`, { cookie: buyerCookie });
      assert.equal(finalConcPoll.res.status, 200);
      for (const ev of finalConcPoll.json.events) deliveredTitles.push(ev.alertId);
      assert.deepEqual(
        [...deliveredTitles].sort(),
        [concAlert1.json.alertId, concAlert2.json.alertId].sort(),
        'both price alerts triggered by concurrent listings must be delivered with zero skipped events',
      );
    } finally {
      // Capture any remaining player_ids before deleting auth.users, then scrub all synthetic ledger rows cleanly.
      const authList = [...createdAuthIds];
      if (authList.length) {
        const rows = await adminPool.query(
          'SELECT player_id FROM game_ledger.accounts WHERE user_id = ANY($1::uuid[])',
          [authList],
        );
        for (const r of rows.rows) trackedPlayerIds.add(r.player_id);
        await adminPool.query('DELETE FROM auth.users WHERE id = ANY($1::uuid[])', [authList]).catch(() => {});
      }
      const pidList = [...trackedPlayerIds];
      if (pidList.length) {
        await adminPool.query('DELETE FROM game_ledger.ugc_reports WHERE reporter_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.blocked_traders WHERE blocker_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.market_beta_allowlist WHERE account_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query("UPDATE game_ledger.accounts SET leader_asset_id = NULL, showcase_asset_ids = '{}' WHERE player_id = ANY($1::uuid[])", [pidList]);
        await adminPool.query('DELETE FROM game_ledger.wishlists WHERE account_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.market_events WHERE recipient_id = ANY($1::uuid[]) OR actor_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.price_alerts WHERE account_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.market_trade_history WHERE seller_id = ANY($1::uuid[]) OR buyer_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.barter_offers WHERE seller_id = ANY($1::uuid[]) OR proposer_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.friend_trade_codes WHERE creator_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.want_orders WHERE seeker_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.trade_listings WHERE seller_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.daily_claims WHERE player_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.currency_entries WHERE account_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.command_receipts WHERE actor_id = ANY($1::uuid[])', [pidList]);
        await adminPool.query('DELETE FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[])', [pidList]);
      }
      await adminPool.end();
    }
  },
);
