/** Cloudflare Workers + Hyperdrive entry handler for Mythseal's T0 Trading Post (/api/v1/ledger/*
 * and /api/native/v1/ledger/*).
 *
 * Hosting Decision (LG9 / Owner Decision 5 (a), 2026-12-09):
 *  - Hosted inside the apex Worker (`server/account-api.mjs`) so web cookies (`__Host-mythseal-*`),
 *    native sealed envelopes (`Authorization: Mythseal ms1...`), and secrets stay on one origin with
 *    zero additional monthly host cost (within the $50/mo cap alongside Workers Paid + Supabase Pro + Resend Pro).
 *  - Uses `env.HYPERDRIVE.connectionString` with a request-scoped `pg.Pool` (`max: 1`, closed in
 *    `finally`) over `nodejs_compat`, so TCP sockets never cross Worker requests and every ledger/market
 *    transaction runs `BEGIN; SET LOCAL ROLE game_api; ...; COMMIT;` through the existing Postgres engines.
 *  - Uses bounded HTTP polling (`GET /api/v1/ledger/market/events?after=<cursor>`) rather than SSE;
 *    `/market/stream` answers 501 `SSE_NOT_SUPPORTED` on Workers while Node local dev keeps SSE working.
 *  - Fails closed with 503 whenever `MARKET_BETA_ENABLED !== 'true'`, `LEDGER_ENABLED === 'false'`,
 *    native requests arrive with `NATIVE_ENABLED !== 'true'`, or `env.HYPERDRIVE.connectionString` is missing. */
import pg from 'pg';
import {
  assertContentLengthWithinLimit,
  BodyTooLargeError,
  MAX_LEDGER_BODY_BYTES,
  readBoundedBodyBytes,
  resolveRequestCountry,
} from './ledger-api.mjs';
import { PostgresAuthoritativeLedger } from './ledger-postgres.mjs';
import { createMarketBetaGateway, SlidingWindowLimiter } from './market-beta-gateway.mjs';
import { PostgresMarketEngine } from './market-postgres.mjs';
import { applyNativeCorsHeaders, checkNativeOrigin, handleNativePreflight } from './native-carrier.mjs';

const { Pool } = pg;

const DEFAULT_READ_LIMIT_PER_MIN = 120;
const DEFAULT_WRITE_LIMIT_PER_MIN = 30;
const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
const DEFAULT_IDLE_TIMEOUT_MS = 5_000;

export function isLedgerPath(pathname) {
  return (
    pathname === '/api/v1/ledger' ||
    pathname.startsWith('/api/v1/ledger/') ||
    pathname === '/api/native/v1/ledger' ||
    pathname.startsWith('/api/native/v1/ledger/')
  );
}

export function isNativeLedgerPath(pathname) {
  return pathname === '/api/native/v1/ledger' || pathname.startsWith('/api/native/v1/ledger/');
}

/** Validates and extracts the Hyperdrive connection string from Worker `env`. Returns null if absent/invalid. */
export function resolveHyperdriveConnectionString(env) {
  const raw = env?.HYPERDRIVE?.connectionString;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !/^postgres(?:ql)?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) return null;
  } catch {
    return null;
  }
  return trimmed;
}

/** Creates a request-scoped single-connection `pg.Pool` suitable for Cloudflare Workers + Hyperdrive. */
export function createRequestScopedPool(connectionString, { PoolClass = Pool } = {}) {
  const pool = new PoolClass({
    connectionString,
    max: 1,
    connectionTimeoutMillis: DEFAULT_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: DEFAULT_IDLE_TIMEOUT_MS,
    allowExitOnIdle: true,
  });
  if (typeof pool.on === 'function') {
    pool.on('error', () => {
      // Suppress unhandled EventEmitter errors from idle sockets; queries handle their own failures.
    });
  }
  return pool;
}

function errorResponse(status, code, message, nativeOrigin = null) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': nativeOrigin ? 'cross-origin' : 'same-origin',
  });
  if (nativeOrigin) {
    applyNativeCorsHeaders(headers, nativeOrigin);
  }
  return new Response(JSON.stringify({ error: { code, message } }), { status, headers });
}

/**
 * Creates a Cloudflare Workers fetch handler for `/api/v1/ledger/*` and `/api/native/v1/ledger/*`.
 * Rate-limit buckets live per isolate; Postgres pools and engines are created and closed per request.
 */
export function createWorkersTradingHandler({
  createPool = connectionString => createRequestScopedPool(connectionString),
  createSupabaseClient = undefined,
  authenticate = null,
  nowFn = () => Date.now(),
  readLimitPerMin = DEFAULT_READ_LIMIT_PER_MIN,
  writeLimitPerMin = DEFAULT_WRITE_LIMIT_PER_MIN,
  useGameApiRole = true,
  rulesVersion = undefined,
  chainId = undefined,
} = {}) {
  const readLimiter = new SlidingWindowLimiter({ maxRequests: readLimitPerMin, nowFn });
  const writeLimiter = new SlidingWindowLimiter({ maxRequests: writeLimitPerMin, nowFn });

  return async function handleWorkersTrading(request, env = {}, _ctx = null) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const isNative = isNativeLedgerPath(path);

    const originCheck = isNative ? checkNativeOrigin(request, env) : { present: false, allowed: true, origin: null };
    const nativeOrigin = originCheck.allowed ? originCheck.origin : null;

    // Fail closed whenever flags or the Hyperdrive binding are missing, before opening any DB socket.
    if (env?.MARKET_BETA_ENABLED !== 'true') {
      return errorResponse(503, 'MARKET_BETA_DISABLED', 'Trading Post is disabled in this environment.', nativeOrigin);
    }
    if (env?.LEDGER_ENABLED === 'false') {
      return errorResponse(503, 'LEDGER_DISABLED', 'Authoritative online ledger is disabled in this environment.', nativeOrigin);
    }
    if (isNative && env?.NATIVE_ENABLED !== 'true') {
      return errorResponse(503, 'NATIVE_DISABLED', 'Native Trading Post channel is disabled in this environment.', nativeOrigin);
    }

    const connectionString = resolveHyperdriveConnectionString(env);
    if (!connectionString) {
      return errorResponse(
        503,
        'TRADING_DB_UNAVAILABLE',
        'Trading Post database binding (HYPERDRIVE) is not configured.',
        nativeOrigin,
      );
    }

    if (isNative && method === 'OPTIONS') {
      const preflight = handleNativePreflight(request, env);
      if (preflight.status === 204) {
        const headers = new Headers(preflight.headers);
        const allowed = headers.get('Access-Control-Allow-Headers') || '';
        if (!allowed.toLowerCase().includes('idempotency-key')) {
          headers.set('Access-Control-Allow-Headers', allowed ? `${allowed}, Idempotency-Key` : 'Idempotency-Key');
        }
        return new Response(null, { status: 204, headers });
      }
      return preflight;
    }

    if (isNative && !originCheck.allowed) {
      return errorResponse(403, 'ORIGIN_REJECTED', 'Native request origin is not allowlisted.');
    }

    // Bound request bodies before opening any pool or running auth so oversized payloads cannot exhaust the
    // shared apex Worker isolate (which also serves live sign-in and cloud backups).
    let boundedRequest = request;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      try {
        assertContentLengthWithinLimit(request, MAX_LEDGER_BODY_BYTES);
        if (request.body) {
          const rawBytes = await readBoundedBodyBytes(request, MAX_LEDGER_BODY_BYTES);
          const fwdHeaders = new Headers(request.headers);
          fwdHeaders.set('content-length', String(rawBytes.byteLength));
          boundedRequest = new Request(request.url, {
            method,
            headers: fwdHeaders,
            body: rawBytes,
          });
        }
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          return errorResponse(413, 'REQUEST_TOO_LARGE', err.message, nativeOrigin);
        }
        return errorResponse(400, 'INVALID_REQUEST', 'Request body could not be read.', nativeOrigin);
      }
    }

    let pool = null;
    let gateway = null;
    try {
      pool = createPool(connectionString, env);
      const dateNow = () => new Date(nowFn());
      const ledger = new PostgresAuthoritativeLedger({
        pool,
        useGameApiRole,
        ...(rulesVersion ? { rulesVersion } : {}),
        ...(chainId !== undefined ? { chainId } : {}),
        nowFn: dateNow,
      });
      const market = new PostgresMarketEngine({
        pool,
        useGameApiRole,
        nowFn: dateNow,
      });
      gateway = createMarketBetaGateway({
        ledger,
        market,
        ...(createSupabaseClient ? { createSupabaseClient } : {}),
        ...(authenticate ? { authenticate } : {}),
        nowFn,
        sseEnabled: false,
        readLimiter,
        writeLimiter,
        resolveCountry: (_forwarded, ledgerEnv) => resolveRequestCountry(request, ledgerEnv),
      });
      return await gateway.handleRequest(boundedRequest, env);
    } catch {
      return errorResponse(
        503,
        'TRADING_DB_UNAVAILABLE',
        'Trading Post request could not reach the database.',
        nativeOrigin,
      );
    } finally {
      try {
        gateway?.close?.();
      } catch {
        // Ignore cleanup failures.
      }
      if (pool && typeof pool.end === 'function') {
        await pool.end().catch(() => {});
      }
    }
  };
}
