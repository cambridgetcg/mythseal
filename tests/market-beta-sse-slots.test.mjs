/** SSE slot accounting when a client leaves before its stream is served.
 * A disconnect during session verification or the id lookups must not hold a per-account slot or leave a
 * dead client behind, in the Node host (startMarketBetaServer) or the Request -> Response gateway. */
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { CrossPlatformMarket } from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createMarketBetaGateway, startMarketBetaServer } from '../server/market-beta-gateway.mjs';

const USER = 'sse-slot-user';
const STREAM_PATH = '/api/v1/ledger/market/stream';

function deferred() {
  let resolve;
  const promise = new Promise(r => {
    resolve = r;
  });
  return { promise, resolve };
}

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

async function waitFor(check, label, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await tick(5);
  }
}

/** One gate per stage; a test arms a stage so the next request parks there until released. */
function makeGatedMarket() {
  const market = new CrossPlatformMarket();
  market.registerAccount({ accountId: USER, handle: '雲闕藏家', platform: 'web', startingCoins: 100, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const gates = { auth: null, publicId: null, playerId: null };
  const parkAt = async stage => {
    const gate = gates[stage];
    if (!gate) return;
    gates[stage] = null;
    gate.reached.resolve();
    await gate.release.promise;
  };
  const arm = stage => {
    const gate = { reached: deferred(), release: deferred() };
    gates[stage] = gate;
    return gate;
  };
  const getPublicId = market.getPublicId.bind(market);
  market.getPublicId = async id => {
    await parkAt('publicId');
    return getPublicId(id);
  };
  // The in-memory market keys events on the account id; the Postgres engine resolves a player_id here.
  market.getPlayerId = async id => {
    await parkAt('playerId');
    return id;
  };
  const authenticate = async () => {
    await parkAt('auth');
    return { id: USER, platform: 'web' };
  };
  return { market, arm, authenticate };
}

/** Opens the stream; resolves with the client request and, once headers arrive, the response. */
function openStream(port) {
  const req = http.get({ host: '127.0.0.1', port, path: STREAM_PATH });
  const response = new Promise((resolve, reject) => {
    req.on('response', resolve);
    req.on('error', reject);
  });
  response.catch(() => {});
  return { req, response };
}

test('Node host: a client that leaves during verification or the id lookups holds no SSE slot', async () => {
  const { market, arm, authenticate } = makeGatedMarket();
  const host = await startMarketBetaServer({
    port: 0,
    host: '127.0.0.1',
    ledger: new AuthoritativeLedger(),
    market,
    authenticate,
    env: { MARKET_BETA_ENABLED: 'true', APP_ORIGIN: 'http://127.0.0.1:8792', ALLOW_INSECURE_LOCAL_AUTH: 'true' },
  });
  const closedSockets = [];
  host.server.on('connection', socket => {
    const closed = deferred();
    socket.on('close', closed.resolve);
    closedSockets.push(closed.promise);
  });
  try {
    // Default cap is 3 streams per account; three abandoned connects used to lock the account out.
    for (const stage of ['auth', 'publicId', 'playerId']) {
      const gate = arm(stage);
      const { req } = openStream(host.port);
      await gate.reached.promise;
      req.destroy();
      await closedSockets.at(-1);
      gate.release.resolve();
      await tick(20);
      assert.deepEqual(
        host.gateway.getStats(),
        { totalSseClients: 0, accountsStreaming: 0 },
        `client gone during ${stage} must not hold a slot`,
      );
    }

    // A live stream still gets the full per-account allowance and releases its slot on disconnect.
    const live = [];
    for (let i = 0; i < 3; i += 1) {
      const stream = openStream(host.port);
      const res = await stream.response;
      assert.equal(res.statusCode, 200);
      live.push(stream);
    }
    assert.deepEqual(host.gateway.getStats(), { totalSseClients: 3, accountsStreaming: 1 });
    const fourth = openStream(host.port);
    assert.equal((await fourth.response).statusCode, 429);
    fourth.req.destroy();
    for (const stream of live) stream.req.destroy();
    await waitFor(() => host.gateway.getStats().totalSseClients === 0, 'live streams to release their slots');
    assert.deepEqual(host.gateway.getStats(), { totalSseClients: 0, accountsStreaming: 0 });
  } finally {
    await host.close();
  }
});

test('Request gateway: a request aborted during the id lookups releases its SSE slot', async () => {
  const { market, arm, authenticate } = makeGatedMarket();
  const gateway = createMarketBetaGateway({ ledger: new AuthoritativeLedger(), market, authenticate });
  const env = { MARKET_BETA_ENABLED: 'true', APP_ORIGIN: 'https://mythseal.com' };
  try {
    for (const stage of ['publicId', 'playerId']) {
      const gate = arm(stage);
      const abort = new AbortController();
      const pending = gateway.handleRequest(
        new Request(`https://mythseal.com${STREAM_PATH}`, { signal: abort.signal }),
        env,
      );
      await gate.reached.promise;
      abort.abort();
      gate.release.resolve();
      const res = await pending;
      // Nobody reads this body; the slot must already be free.
      assert.deepEqual(gateway.getStats(), { totalSseClients: 0, accountsStreaming: 0 }, `abort during ${stage}`);
      await res.body?.cancel().catch(() => {});
    }
  } finally {
    gateway.close();
  }
});
