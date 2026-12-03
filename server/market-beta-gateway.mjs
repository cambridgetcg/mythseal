/** Production-Hardened Ring 2 Web-Only T0 Market Beta Gateway.
 * Connects verified Supabase HttpOnly session cookies (__Host-mythseal-access / __Host-mythseal-refresh)
 * to server/ledger-api.mjs + PostgresMarketEngine + live PostgreSQL LISTEN/NOTIFY SSE alerts.
 *
 * Security & Store-Isolation Invariants:
 *  - Strictly server-side; NEVER packaged into dist/ web or native store bundles.
 *  - Fail-closed behind env.MARKET_BETA_ENABLED === 'true'.
 *  - Actor identity ALWAYS derives from verified Supabase auth.getUser(); never trusts client body/headers.
 *  - Enforces exact Origin CSRF, X-Mythseal-Account stale-tab guard (409), closed-beta invite allowlist
 *    (when MARKET_BETA_INVITE_ONLY === 'true'), per-account sliding-window rate limits (429), and
 *    constant-time health probe tokens. */
import crypto from 'node:crypto';
import http from 'node:http';
import { createClient as defaultCreateSupabaseClient } from '@supabase/supabase-js';
import { createLedgerHandler } from './ledger-api.mjs';

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const DEFAULT_READ_LIMIT_PER_MIN = 120;
const DEFAULT_WRITE_LIMIT_PER_MIN = 30;
const DEFAULT_MAX_SSE_PER_ACCOUNT = 3;
const SSE_HEARTBEAT_MS = 30_000;

const INVALID_SESSION_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'user_not_found',
  'bad_jwt',
  'invalid_jwt',
  'session_expired',
]);

class GatewayError extends Error {
  constructor(status, code, message, extraHeaders = {}) {
    super(message);
    this.name = 'GatewayError';
    this.status = status;
    this.code = code;
    this.extraHeaders = extraHeaders;
  }
}

function isInvalidSessionError(err) {
  return [401, 403].includes(err?.status) || INVALID_SESSION_CODES.has(err?.code);
}

function parseGatewayOrigin(request, env) {
  let allowed;
  try {
    allowed = new URL(env?.APP_ORIGIN);
  } catch {
    throw new GatewayError(503, 'MARKET_BETA_UNAVAILABLE', 'Market beta origin is not configured.');
  }
  const local =
    env?.ALLOW_INSECURE_LOCAL_AUTH === 'true' &&
    allowed.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(allowed.hostname);
  if (allowed.origin !== env.APP_ORIGIN || (!local && allowed.protocol !== 'https:')) {
    throw new GatewayError(503, 'MARKET_BETA_UNAVAILABLE', 'Market beta origin must use HTTPS.');
  }
  const reqOrigin = new URL(request.url).origin;
  if (reqOrigin !== allowed.origin) {
    throw new GatewayError(403, 'ORIGIN_REJECTED', 'Use the configured Mythseal web origin.');
  }
  if (request.method.toUpperCase() !== 'GET' && request.headers.get('origin') !== allowed.origin) {
    throw new GatewayError(403, 'ORIGIN_REJECTED', 'Cross-origin market mutation rejected.');
  }
  return {
    origin: allowed.origin,
    local,
    prefix: local ? 'mythseal-local-' : '__Host-mythseal-',
  };
}

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  const matches = raw
    .split(';')
    .map(part => part.trim())
    .filter(part => part.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const val = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9._~-]{1,6000}$/.test(val) ? val : null;
}

function buildSessionCookies(config, session = null) {
  const values = session ? [session.access_token, session.refresh_token] : ['', ''];
  if (
    session &&
    (!values.every(v => typeof v === 'string' && /^[A-Za-z0-9._~-]+$/.test(v)) ||
      values[0].length > 3500 ||
      values[1].length > 1024)
  ) {
    throw new GatewayError(502, 'AUTH_UNAVAILABLE', 'Session tokens could not be stored safely.');
  }
  const maxAge = session ? SESSION_SECONDS : 0;
  const secure = config.local ? '' : '; Secure';
  return ['access', 'refresh'].map(
    (name, idx) => `${config.prefix}${name}=${values[idx]}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
  );
}

function safeTimingEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function withSecurityHeaders(res, extraCookies = [], extraHeaders = {}) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store, private');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  for (const cookie of extraCookies) headers.append('Set-Cookie', cookie);
  return new Response(res.body, { status: res.status, headers });
}

function jsonError(status, code, message, extraCookies = [], extraHeaders = {}) {
  const res = new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  return withSecurityHeaders(res, extraCookies, extraHeaders);
}

/** Deterministic in-process sliding-window rate limiter (60s window). */
export class SlidingWindowLimiter {
  constructor({ maxRequests, windowMs = 60_000, nowFn = () => Date.now() }) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.nowFn = nowFn;
    this.buckets = new Map();
  }

  check(key) {
    const now = this.nowFn();
    const cutoff = now - this.windowMs;
    let stamps = this.buckets.get(key);
    if (!stamps) {
      stamps = [];
      this.buckets.set(key, stamps);
    }
    while (stamps.length && stamps[0] <= cutoff) stamps.shift();
    if (stamps.length >= this.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((stamps[0] + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    stamps.push(now);
    if (this.buckets.size > 10_000) {
      for (const [k, list] of this.buckets.entries()) {
        if (!list.length || list[list.length - 1] <= cutoff) this.buckets.delete(k);
      }
    }
    return { allowed: true, remaining: this.maxRequests - stamps.length, retryAfterSec: 0 };
  }
}

/**
 * Verifies the player's Supabase HttpOnly session cookies without ever exposing tokens to the browser.
 * Returns { user, rotatedCookies } or throws GatewayError (with clearCookies flag when invalid).
 */
async function authenticateSupabaseCookieSession(request, env, config, createSupabaseClient) {
  const access = readCookie(request, `${config.prefix}access`);
  const refresh = readCookie(request, `${config.prefix}refresh`);
  if (!access || !refresh) {
    throw new GatewayError(401, 'UNAUTHORIZED', 'Sign in with your Mythseal web account to enter Market Beta.');
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Supabase authentication is not configured.');
  }

  const supabase = createSupabaseClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  let latestSession = null;
  let unsubscribe = () => {};
  try {
    if (typeof supabase.auth?.onAuthStateChange === 'function') {
      const sub = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.access_token && session?.refresh_token) latestSession = session;
      });
      unsubscribe = () => sub?.data?.subscription?.unsubscribe?.();
    }

    const setRes = await supabase.auth.setSession({ access_token: access, refresh_token: refresh });
    if (setRes?.error) {
      if (isInvalidSessionError(setRes.error)) {
        const err = new GatewayError(401, 'UNAUTHORIZED', 'Your Mythseal session has expired; sign in again.');
        err.clearSessionCookies = true;
        throw err;
      }
      throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Authentication service is temporarily unavailable.');
    }
    if (setRes?.data?.session?.access_token && setRes?.data?.session?.refresh_token) {
      latestSession = setRes.data.session;
    }

    const userRes = await supabase.auth.getUser();
    if (userRes?.error) {
      if (isInvalidSessionError(userRes.error)) {
        const err = new GatewayError(401, 'UNAUTHORIZED', 'Your Mythseal session could not be verified.');
        err.clearSessionCookies = true;
        throw err;
      }
      throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Authentication service is temporarily unavailable.');
    }
    const user = userRes?.data?.user;
    if (!user || typeof user.id !== 'string' || !user.id.trim()) {
      const err = new GatewayError(401, 'UNAUTHORIZED', 'Verified Mythseal account is required.');
      err.clearSessionCookies = true;
      throw err;
    }

    const rotatedCookies =
      latestSession && (latestSession.access_token !== access || latestSession.refresh_token !== refresh)
        ? buildSessionCookies(config, latestSession)
        : [];

    return {
      user: { id: user.id, email: typeof user.email === 'string' ? user.email : null },
      rotatedCookies,
    };
  } finally {
    unsubscribe();
  }
}

/**
 * Creates a production Ring 2 Web T0 Market Beta Request -> Response gateway.
 * Suitable for Node HTTP servers, reverse-proxied beta deployments, and deterministic unit/integration tests.
 */
export function createMarketBetaGateway({
  ledger,
  market,
  createSupabaseClient = defaultCreateSupabaseClient,
  authenticate = null,
  nowFn = () => Date.now(),
  readLimitPerMin = DEFAULT_READ_LIMIT_PER_MIN,
  writeLimitPerMin = DEFAULT_WRITE_LIMIT_PER_MIN,
  maxSsePerAccount = DEFAULT_MAX_SSE_PER_ACCOUNT,
} = {}) {
  if (!ledger) throw new TypeError('createMarketBetaGateway requires a ledger instance.');
  if (!market) throw new TypeError('createMarketBetaGateway requires a market instance.');

  const readLimiter = new SlidingWindowLimiter({ maxRequests: readLimitPerMin, nowFn });
  const writeLimiter = new SlidingWindowLimiter({ maxRequests: writeLimitPerMin, nowFn });
  const sseCountsByAccount = new Map();
  const sseStreams = new Set();
  let totalSseClients = 0;

  const encoder = new TextEncoder();
  const pushMarketEvent = ev => {
    const frame = encoder.encode(`event: market\ndata: ${JSON.stringify(ev)}\n\n`);
    for (const stream of sseStreams) {
      if (!ev?.recipientId || ev.recipientId === stream.accountId) {
        try {
          stream.controller.enqueue(frame);
        } catch {
          sseStreams.delete(stream);
        }
      }
    }
  };
  const unsubscribeMarket = typeof market.subscribe === 'function' ? market.subscribe(pushMarketEvent) : () => {};

  async function resolveSession(request, env, config) {
    if (typeof authenticate === 'function') {
      const user = await authenticate(request, env, config);
      if (!user || typeof user.id !== 'string' || !user.id.trim()) {
        throw new GatewayError(401, 'UNAUTHORIZED', 'Verified Mythseal account is required.');
      }
      return { user, rotatedCookies: [] };
    }
    return authenticateSupabaseCookieSession(request, env, config, createSupabaseClient);
  }

  async function checkInviteAccess(userId, env) {
    if (env.MARKET_BETA_INVITE_ONLY !== 'true') return true;
    const envIds = String(env.MARKET_BETA_ALLOWLIST_IDS || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (envIds.includes(userId)) return true;
    if (typeof market.isBetaAllowed === 'function') {
      return Boolean(await market.isBetaAllowed(userId));
    }
    return false;
  }

  async function handleBetaHealth(request, env) {
    const [audit, listings] = await Promise.all([market.getEconomyAudit(), market.browseListings({})]);
    const coinsOk = audit.ledgerBalanced ?? Boolean(audit.coinsConserved);
    const cardsOk = audit.cardsConserved !== undefined ? Boolean(audit.cardsConserved) : true;
    const balanced = Boolean(coinsOk && cardsOk);
    return withSecurityHeaders(
      new Response(
        JSON.stringify({
          ok: balanced,
          ring: 'ring-2-web-beta',
          inviteOnly: env.MARKET_BETA_INVITE_ONLY === 'true',
          activeListings: listings.length,
          sseClients: totalSseClients,
          economy: audit,
          generatedAt: new Date(nowFn()).toISOString(),
        }),
        {
          status: balanced ? 200 : 503,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        },
      ),
    );
  }

  async function verifyAuthenticatedActor(request, env) {
    if (env.MARKET_BETA_ENABLED !== 'true') {
      throw new GatewayError(503, 'MARKET_BETA_DISABLED', 'Web T0 Market Beta is disabled in this environment.');
    }
    const config = parseGatewayOrigin(request, env);
    const { user, rotatedCookies } = await resolveSession(request, env, config);

    const expectedTabAccount = request.headers.get('x-mythseal-account')?.trim();
    if (expectedTabAccount && expectedTabAccount !== user.id) {
      throw new GatewayError(
        409,
        'ACCOUNT_MISMATCH',
        'Active browser tab belongs to a different signed-in account; reload Market Beta.',
      );
    }

    const invited = await checkInviteAccess(user.id, env);
    if (!invited) {
      throw new GatewayError(403, 'BETA_INVITE_REQUIRED', 'This account is not enrolled in the Ring 2 Web Market Beta cohort.');
    }

    const method = request.method.toUpperCase();
    const limiter = method === 'GET' ? readLimiter : writeLimiter;
    const limitResult = limiter.check(user.id);
    if (!limitResult.allowed) {
      throw new GatewayError(429, 'RATE_LIMITED', 'Too many market requests; please wait briefly.', {
        'Retry-After': String(limitResult.retryAfterSec),
      });
    }

    return { user, rotatedCookies, config };
  }

  async function handleRequest(request, env = {}) {
    let configForErrors = null;
    try {
      if (env.MARKET_BETA_ENABLED !== 'true') {
        throw new GatewayError(503, 'MARKET_BETA_DISABLED', 'Web T0 Market Beta is disabled in this environment.');
      }
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method.toUpperCase();

      // Health probe path: permits either constant-time ops probe token OR verified beta account.
      if (method === 'GET' && path === '/api/v1/ledger/market/beta-health') {
        const probeToken = request.headers.get('x-mythseal-health-token');
        if (probeToken && env.MARKET_BETA_HEALTH_TOKEN && safeTimingEqual(probeToken, env.MARKET_BETA_HEALTH_TOKEN)) {
          return await handleBetaHealth(request, env);
        }
        configForErrors = parseGatewayOrigin(request, env);
        const { rotatedCookies } = await verifyAuthenticatedActor(request, env);
        const res = await handleBetaHealth(request, env);
        return withSecurityHeaders(res, rotatedCookies);
      }

      configForErrors = parseGatewayOrigin(request, env);
      const { user, rotatedCookies } = await verifyAuthenticatedActor(request, env);

      // Authenticated per-account Server-Sent Events stream (works in Workers, Node HTTP, and zero-socket tests).
      if (method === 'GET' && path === '/api/v1/ledger/market/stream') {
        if (!acquireSseSlot(user.id)) {
          return jsonError(429, 'SSE_LIMIT_EXCEEDED', 'Too many active alert streams for this account.', rotatedCookies);
        }
        let streamRec = null;
        let released = false;
        const cleanup = () => {
          if (released) return;
          released = true;
          if (streamRec) sseStreams.delete(streamRec);
          releaseSseSlot(user.id);
        };
        const body = new ReadableStream({
          start(controller) {
            streamRec = { accountId: user.id, controller };
            sseStreams.add(streamRec);
            controller.enqueue(
              encoder.encode(`event: connected\ndata: ${JSON.stringify({ accountId: user.id, ring: 'ring-2-web-beta' })}\n\n`),
            );
            request.signal?.addEventListener?.('abort', () => {
              cleanup();
              try {
                controller.close();
              } catch {
                // Already closed.
              }
            });
          },
          cancel() {
            cleanup();
          },
        });
        const sseRes = new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            Connection: 'keep-alive',
          },
        });
        return withSecurityHeaders(sseRes, rotatedCookies);
      }

      const ledgerHandler = createLedgerHandler({
        ledger,
        market,
        authenticate: async () => user,
      });
      const res = await ledgerHandler(request, { ...env, LEDGER_ENABLED: 'true' });
      return withSecurityHeaders(res, rotatedCookies);
    } catch (err) {
      if (err instanceof GatewayError) {
        const clearCookies = err.clearSessionCookies && configForErrors ? buildSessionCookies(configForErrors, null) : [];
        return jsonError(err.status, err.code, err.message, clearCookies, err.extraHeaders);
      }
      return jsonError(500, 'GATEWAY_ERROR', 'Market beta request could not be completed.');
    }
  }

  function acquireSseSlot(accountId) {
    const cur = sseCountsByAccount.get(accountId) || 0;
    if (cur >= maxSsePerAccount) return false;
    sseCountsByAccount.set(accountId, cur + 1);
    totalSseClients += 1;
    return true;
  }

  function releaseSseSlot(accountId) {
    const cur = sseCountsByAccount.get(accountId) || 0;
    if (cur <= 1) sseCountsByAccount.delete(accountId);
    else sseCountsByAccount.set(accountId, cur - 1);
    totalSseClients = Math.max(0, totalSseClients - 1);
  }

  return {
    handleRequest,
    verifyAuthenticatedActor,
    acquireSseSlot,
    releaseSseSlot,
    pushMarketEvent,
    close: () => {
      unsubscribeMarket();
      for (const s of sseStreams) {
        try {
          s.controller.close();
        } catch {
          // Ignore.
        }
      }
      sseStreams.clear();
      sseCountsByAccount.clear();
      totalSseClients = 0;
    },
    getStats: () => ({ totalSseClients, accountsStreaming: sseCountsByAccount.size }),
  };
}

/**
 * Starts a standalone Node HTTP server running Ring 2 Web T0 Market Beta + PostgreSQL LISTEN/NOTIFY SSE.
 * Intended strictly for dedicated Web-only Ring 2 deployment (never packaged into dist/ store bundles).
 */
export async function startMarketBetaServer({
  port = Number(process.env.PORT || 8792),
  host = process.env.HOST || '127.0.0.1',
  ledger,
  market,
  pool = null,
  env = process.env,
  authenticate = null,
  createSupabaseClient = defaultCreateSupabaseClient,
} = {}) {
  const gateway = createMarketBetaGateway({ ledger, market, authenticate, createSupabaseClient });
  const sseClients = new Set();

  let unsubMemory = () => {};
  let pgListenClient = null;

  const fanoutEvent = ev => {
    const frame = `event: market\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const client of sseClients) {
      if (!ev.recipientId || ev.recipientId === client.accountId) {
        try {
          client.res.write(frame);
        } catch {
          // Disconnect handler cleans up.
        }
      }
    }
  };

  if (pool) {
    pgListenClient = await pool.connect();
    await pgListenClient.query('LISTEN mythseal_market_events');
    pgListenClient.on('notification', msg => {
      if (msg.channel === 'mythseal_market_events' && msg.payload) {
        try {
          fanoutEvent(JSON.parse(msg.payload));
        } catch {
          // Ignore malformed payload.
        }
      }
    });
  } else if (typeof market.subscribe === 'function') {
    unsubMemory = market.subscribe(fanoutEvent);
  }

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.res.write(': heartbeat\n\n');
      } catch {
        // Ignore broken pipe.
      }
    }
  }, SSE_HEARTBEAT_MS);
  heartbeat.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      const originBase = env.APP_ORIGIN || `http://${host}:${port}`;
      const fullUrl = new URL(req.url || '/', originBase);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }

      if (req.method === 'GET' && fullUrl.pathname === '/api/v1/ledger/market/stream') {
        const webReq = new Request(fullUrl.toString(), { method: 'GET', headers });
        let verified;
        try {
          verified = await gateway.verifyAuthenticatedActor(webReq, env);
        } catch (err) {
          const status = err instanceof GatewayError ? err.status : 401;
          const code = err instanceof GatewayError ? err.code : 'UNAUTHORIZED';
          const msg = err instanceof GatewayError ? err.message : 'Unauthorized';
          res.writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, private',
          });
          res.end(JSON.stringify({ error: { code, message: msg } }));
          return;
        }
        if (!gateway.acquireSseSlot(verified.user.id)) {
          res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, private' });
          res.end(JSON.stringify({ error: { code: 'SSE_LIMIT_EXCEEDED', message: 'Too many active alert streams.' } }));
          return;
        }
        const sseHeaders = {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, private',
          Connection: 'keep-alive',
          'X-Content-Type-Options': 'nosniff',
        };
        if (verified.rotatedCookies.length) sseHeaders['Set-Cookie'] = verified.rotatedCookies;
        res.writeHead(200, sseHeaders);
        res.write(`event: connected\ndata: ${JSON.stringify({ accountId: verified.user.id, ring: 'ring-2-web-beta' })}\n\n`);
        const client = { accountId: verified.user.id, res };
        sseClients.add(client);
        req.on('close', () => {
          sseClients.delete(client);
          gateway.releaseSseSlot(verified.user.id);
        });
        return;
      }

      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 32 * 1024) {
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: { code: 'REQUEST_TOO_LARGE', message: 'Body exceeds 32 KiB limit.' } }));
          return;
        }
        chunks.push(chunk);
      }
      const bodyBuf = Buffer.concat(chunks);
      const webReq = new Request(fullUrl.toString(), {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : bodyBuf,
      });

      const webRes = await gateway.handleRequest(webReq, env);
      const outHeaders = {};
      for (const [k, v] of webRes.headers.entries()) {
        if (k.toLowerCase() === 'set-cookie') continue;
        outHeaders[k] = v;
      }
      const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
      if (setCookies.length) outHeaders['Set-Cookie'] = setCookies;
      res.writeHead(webRes.status, outHeaders);
      res.end(Buffer.from(await webRes.arrayBuffer()));
    } catch {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'GATEWAY_ERROR', message: 'Internal market beta gateway error.' } }));
    }
  });

  await new Promise(resolve => server.listen(port, host, resolve));
  const actualPort = server.address().port;

  return {
    server,
    port: actualPort,
    origin: `http://${host}:${actualPort}`,
    gateway,
    async close() {
      clearInterval(heartbeat);
      for (const client of sseClients) {
        try {
          client.res.end();
        } catch {
          // Ignore.
        }
      }
      sseClients.clear();
      unsubMemory();
      if (pgListenClient) {
        await pgListenClient.query('UNLISTEN mythseal_market_events').catch(() => {});
        pgListenClient.release();
      }
      await new Promise(resolve => server.close(resolve));
    },
  };
}
