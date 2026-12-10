/** Local loopback dev server for /market-proto.html + real /api/v1/ledger/* P2P Market v2 API.
 * Supports both zero-setup in-memory CrossPlatformMarket (default) and live PostgreSQL 17 (DATABASE_URL).
 * Strictly localhost-only (127.0.0.1) and never packaged into dist/ store builds. */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { CrossPlatformMarket } from '../market-core.mjs';
// Decision 3 (b): accounts trade only 24 h after they are created, so the seeded personas existed well before
// the clock this file starts at.
const SEEDED_ACCOUNTS_CREATED_AT = '2026-11-01T00:00:00.000Z';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8124);
const HOST = '127.0.0.1';
const ORIGIN = `http://${HOST}:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const publicAssets = JSON.parse(readFileSync(path.join(ROOT, 'hosting/public-assets.json'), 'utf8'));
const previewAssets = JSON.parse(readFileSync(path.join(ROOT, 'hosting/preview-assets.json'), 'utf8'));
const allowedExact = new Set([...publicAssets, ...previewAssets]);

function isAllowedStaticPath(relPath) {
  if (!relPath || relPath.includes('..') || relPath.includes('\\')) return false;
  if (allowedExact.has(relPath)) return true;
  if (/^assets\/[a-zA-Z0-9._/-]+\.(webp|png|svg|jpg)$/i.test(relPath)) return true;
  return false;
}

function buildSeededMemoryBackend() {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket();

  market.registerAccount({ accountId: 'ios-player', createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '青燈弈客', platform: 'ios', startingCoins: 520, completedMatches: 9 });
  market.registerAccount({ accountId: 'steam-player', createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '霧隱行者', platform: 'steam', startingCoins: 680, completedMatches: 14 });
  market.registerAccount({ accountId: 'web-player', createdAt: SEEDED_ACCOUNTS_CREATED_AT, handle: '雲闕藏家', platform: 'web', startingCoins: 460, completedMatches: 18 });

  const iosWukong = market.grantCard({
    ownerId: 'ios-player',
    templateId: 'wukong',
    printingId: 'wx01-005-aa1',
    xp: 420,
    appearances: 11,
    wins: 8,
    origin: '西行續卷 · 火焰山三連戰',
  });
  const steamBaigu = market.grantCard({
    ownerId: 'steam-player',
    templateId: 'baigu',
    printingId: 'wx01-009-laa1',
    xp: 440,
    appearances: 13,
    wins: 9,
    origin: '白骨嶺首勝',
  });
  market.grantCard({
    ownerId: 'web-player',
    templateId: 'tieshan',
    printingId: 'wx01-010-aa1',
    xp: 180,
    appearances: 6,
    wins: 4,
    origin: '芭蕉洞試煉',
  });
  market.createListing({
    actorId: 'ios-player',
    assetId: iosWukong.assetId,
    priceCoins: 320,
    note: 'Live API Seeded Stall',
    idempotencyKey: 'dev-seed-1',
  });
  market.createListing({
    actorId: 'steam-player',
    assetId: steamBaigu.assetId,
    priceCoins: 360,
    note: 'Steam Deck Leader Alt',
    idempotencyKey: 'dev-seed-2',
  });
  return { backend: 'memory', ledger, market, close: async () => {} };
}

async function buildBackend() {
  if (!process.env.DATABASE_URL) return buildSeededMemoryBackend();
  const parsed = new URL(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    throw new Error('Refusing non-loopback DATABASE_URL in local market-dev-server.');
  }
  const { default: pg } = await import('pg');
  const { PostgresAuthoritativeLedger } = await import('../server/ledger-postgres.mjs');
  const { PostgresMarketEngine } = await import('../server/market-postgres.mjs');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
  const ledger = new PostgresAuthoritativeLedger({ pool, useGameApiRole: true });
  const market = new PostgresMarketEngine({ pool, useGameApiRole: true });
  return { backend: 'postgres', ledger, market, pool, close: () => pool.end() };
}

export async function startMarketDevServer({ port = PORT } = {}) {
  const { backend, ledger, market, pool = null, close } = await buildBackend();
  const origin = `http://${HOST}:${port}`;
  const env = {
    LEDGER_ENABLED: 'true',
    APP_ORIGIN: origin,
    ALLOW_INSECURE_LOCAL_AUTH: 'true',
  };
  const handleLedger = createLedgerHandler({
    ledger,
    market,
    authenticate: async req => {
      const id = req.headers.get('x-dev-actor')?.trim();
      return id ? { id } : null;
    },
  });

  // Real-time SSE client registry (backed by CrossPlatformMarket.subscribe or Postgres LISTEN).
  const sseClients = new Set(); // { res, actorId }
  let unsubscribeMem = null;
  let pgListenClient = null;
  const broadcastEvent = ev => {
    const line = `event: market_event\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const sub of sseClients) {
      if (!sub.actorId || sub.actorId === ev.recipientId) {
        try {
          sub.res.write(line);
        } catch {}
      }
    }
  };
  if (typeof market.subscribe === 'function') {
    unsubscribeMem = market.subscribe(broadcastEvent);
  } else if (pool) {
    pgListenClient = await pool.connect();
    await pgListenClient.query('LISTEN mythseal_market_events');
    pgListenClient.on('notification', msg => {
      if (msg.channel === 'mythseal_market_events' && msg.payload) {
        try {
          broadcastEvent(JSON.parse(msg.payload));
        } catch {}
      }
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', origin);
      if (url.pathname === '/') {
        res.writeHead(302, { Location: '/market-proto.html?api=1' });
        res.end();
        return;
      }
      if (url.pathname === '/api/v1/dev/health') {
        const audit = await market.getEconomyAudit();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, backend, origin, sse: true, audit }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/ledger/market/stream') {
        const actorId = (req.headers['x-dev-actor'] || url.searchParams.get('actor') || '').toString().trim();
        if (!actorId) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Provide actor query param or x-dev-actor header.' } }));
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          Connection: 'keep-alive',
        });
        const client = { res, actorId };
        sseClients.add(client);
        res.write(`event: ready\ndata: ${JSON.stringify({ actorId, backend })}\n\n`);
        const hb = setInterval(() => {
          try {
            res.write(`: heartbeat ${Date.now()}\n\n`);
          } catch {}
        }, 25_000);
        req.on('close', () => {
          clearInterval(hb);
          sseClients.delete(client);
        });
        return;
      }
      if (url.pathname.startsWith('/api/v1/ledger/')) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bodyBuf = Buffer.concat(chunks);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === 'string') headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(', '));
        }
        const webReq = new Request(url.href, {
          method: req.method,
          headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : bodyBuf,
        });
        const webRes = await handleLedger(webReq, env);
        res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
        res.end(Buffer.from(await webRes.arrayBuffer()));
        return;
      }

      const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      if (!isAllowedStaticPath(relPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const absPath = path.resolve(ROOT, relPath);
      if (!absPath.startsWith(ROOT + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const data = await readFile(absPath);
      const ext = path.extname(absPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, resolve);
  });

  return {
    server,
    origin,
    backend,
    async stop() {
      for (const sub of sseClients) {
        try {
          sub.res.end();
        } catch {}
      }
      sseClients.clear();
      if (unsubscribeMem) unsubscribeMem();
      if (pgListenClient) {
        await pgListenClient.query('UNLISTEN mythseal_market_events').catch(() => {});
        pgListenClient.release();
      }
      await new Promise(resolve => server.close(resolve));
      await close();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const srv = await startMarketDevServer();
  console.log(`Mythseal Market Dev Server listening at ${srv.origin}/market-proto.html?api=1 (backend=${srv.backend})`);
  process.on('SIGINT', async () => {
    await srv.stop();
    process.exit(0);
  });
}
