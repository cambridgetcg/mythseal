/** Production-Hardened Multi-Platform T0 Trading Post Gateway (Web + Native Carrier).
 * Connects verified Supabase HttpOnly cookies (__Host-mythseal-access / __Host-mythseal-refresh)
 * on `/api/v1/ledger/*` AND Phase 5 sealed native envelopes (`Authorization: Mythseal ms1...`)
 * on `/api/native/v1/ledger/*` to server/ledger-api.mjs + PostgresMarketEngine.
 *
 * Security & Store-Isolation Invariants:
 *  - Strictly server-side; NEVER packaged into dist/ web or native store bundles.
 *  - Pure WebCrypto + Fetch at top level (lazy `node:http` only in startMarketBetaServer) so
 *    createMarketBetaGateway runs on both Cloudflare Workers + Hyperdrive and Node 22 hosts (LG9).
 *  - Fail-closed behind env.MARKET_BETA_ENABLED === 'true' (and env.NATIVE_ENABLED === 'true' on native).
 *    Wallet and seal routes stay off unless env.WALLET_SEAL_ENABLED === 'true' as well (C17); trade writes
 *    and the daily claim answer 451 REGION_HOLD from the EU/EEA (Decision 10 (a), server/ledger-api.mjs).
 *  - Strict I1 carrier separation: web routes ignore Authorization; native routes ignore Cookies.
 *  - Actor identity and platform ALWAYS derive from the verified session/envelope (LG3).
 *  - Enforces exact Origin CSRF / NATIVE_ORIGINS CORS, X-Mythseal-Account stale-tab guard (409),
 *    closed-beta invite allowlist, per-account rate limits (429), and constant-time health probes. */
import { createClient as defaultCreateSupabaseClient } from '@supabase/supabase-js';
import {
  BodyTooLargeError,
  createLedgerHandler,
  isDatabaseUnavailableError,
  MAX_LEDGER_BODY_BYTES,
  readBoundedBodyBytes,
  resolveRequestCountry,
  stripInternalIds,
} from './ledger-api.mjs';
import {
  applyNativeCorsHeaders,
  checkNativeOrigin,
  extractNativeEnvelope,
  handleNativePreflight,
  parseNativeSessionKeys,
  sealNativeEnvelope,
  unsealNativeEnvelope,
  verifyDeviceSignature,
} from './native-carrier.mjs';

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_MARGIN_SECONDS = 5 * 60;
// Same rules as server/native-carrier.mjs on the account branch (config U4, review N1), kept
// local so this module does not depend on that file's newer exports. The mutation margin scales
// with the token's lifetime, so a short JWT expiry cannot make every fresh token "expiring";
// the binding window also covers @supabase/auth-js's own 90 s refresh inside getUser().
const SDK_REFRESH_MARGIN_SECONDS = 90;
const REFRESH_BINDING_SLACK_SECONDS = 30;

function jwtPayload(jwt) {
  if (typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

export function gatewayRefreshMarginSeconds(accessToken) {
  const payload = jwtPayload(accessToken);
  const exp = payload?.exp;
  const iat = payload?.iat;
  if (Number.isFinite(exp) && Number.isFinite(iat) && exp > iat) {
    return Math.max(1, Math.min(REFRESH_MARGIN_SECONDS, Math.floor((exp - iat) / 2)));
  }
  return REFRESH_MARGIN_SECONDS;
}

/** True when the SDK might rotate this token during the request: no readable exp, or exp inside the binding window. */
export function gatewayRefreshMayRotate(accessToken, nowSeconds) {
  const exp = jwtPayload(accessToken)?.exp;
  if (!Number.isFinite(exp)) return true;
  const window = Math.max(gatewayRefreshMarginSeconds(accessToken), SDK_REFRESH_MARGIN_SECONDS + REFRESH_BINDING_SLACK_SECONDS);
  return exp - nowSeconds <= window;
}
const DEFAULT_READ_LIMIT_PER_MIN = 120;
const DEFAULT_WRITE_LIMIT_PER_MIN = 30;
const DEFAULT_MAX_SSE_PER_ACCOUNT = 3;
const SSE_HEARTBEAT_MS = 30_000;
const TEXT_ENCODER = new TextEncoder();

function jwtExpSeconds(jwt) {
  if (typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const decoded = typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded);
    return Number.isSafeInteger(payload?.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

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
  const bytesA = TEXT_ENCODER.encode(a);
  const bytesB = TEXT_ENCODER.encode(b);
  if (bytesA.length !== bytesB.length) return false;
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

function withSecurityHeaders(res, extraCookies = [], extraHeaders = {}, nativeOrigin = null) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store, private');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Cross-Origin-Resource-Policy', nativeOrigin ? 'cross-origin' : 'same-origin');
  if (nativeOrigin) {
    applyNativeCorsHeaders(headers, nativeOrigin);
  }
  for (const [k, v] of Object.entries(extraHeaders)) headers.set(k, v);
  for (const cookie of extraCookies) headers.append('Set-Cookie', cookie);
  return new Response(res.body, { status: res.status, headers });
}

function jsonError(status, code, message, extraCookies = [], extraHeaders = {}, nativeOrigin = null) {
  const res = new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  return withSecurityHeaders(res, extraCookies, extraHeaders, nativeOrigin);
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
      user: { id: user.id, email: typeof user.email === 'string' ? user.email : null, platform: 'web' },
      rotatedCookies,
      nativeSessionHeader: null,
    };
  } finally {
    unsubscribe();
  }
}

/**
 * Verifies a Phase 5 native sealed envelope (`Authorization: Mythseal ms1...`) on
 * `/api/native/v1/ledger/*`. Ignores all cookies (I1), derives `user.platform` strictly
 * from the authenticated envelope (LG3), enforces refresh margin + X-Mythseal-Binding,
 * and returns any rotated/cleared `X-Mythseal-Session` header.
 */
async function authenticateNativeEnvelopeSession(request, env, createSupabaseClient, { nowFn, rawBodyBytes = new Uint8Array(0) }) {
  const rawEnvelope = extractNativeEnvelope(request);
  if (!rawEnvelope) {
    throw new GatewayError(401, 'UNAUTHORIZED', 'Sign in with your Mythseal native account to access Trading Post.');
  }
  const nativeKeys = parseNativeSessionKeys(env?.NATIVE_SESSION_KEYS);
  const currentKid = typeof env?.NATIVE_SESSION_KID === 'string' ? env.NATIVE_SESSION_KID.trim() : '';
  if (!nativeKeys || !currentKid || !nativeKeys.has(currentKid)) {
    throw new GatewayError(503, 'NATIVE_UNAVAILABLE', 'Native session sealing is not configured.');
  }
  const nowSeconds = Math.floor(nowFn() / 1000);
  const unsealed = await unsealNativeEnvelope(nativeKeys, rawEnvelope, { nowSeconds });
  if (!unsealed.valid) {
    const err = new GatewayError(401, 'UNAUTHORIZED', 'Your Mythseal session has expired; sign in again.');
    err.clearNativeSession = true;
    throw err;
  }

  const access = unsealed.payload.a;
  const refresh = unsealed.payload.r;
  const exp = jwtExpSeconds(access);
  const needsRefresh = exp !== null && exp - nowSeconds <= gatewayRefreshMarginSeconds(access);
  const mayRotate = gatewayRefreshMayRotate(access, nowSeconds);
  const method = request.method.toUpperCase();

  // §4.5 Refresh margin: mutating calls fail fast with 401 session_refresh_required without touching tokens.
  if (needsRefresh && method !== 'GET') {
    throw new GatewayError(401, 'session_refresh_required', 'Refresh your session before retrying this market action.');
  }

  // §5.4a Binding proof: native refresh requires a fresh X-Mythseal-Binding signature over the envelope when bk is bound.
  if (mayRotate && unsealed.payload.bk) {
    const sigHeader = request.headers.get('x-mythseal-binding');
    const url = new URL(request.url);
    const binding = await verifyDeviceSignature(unsealed.payload.bk, sigHeader, {
      kind: 'binding',
      method,
      pathAndQuery: `${url.pathname}${url.search}`,
      bodyBytes: rawBodyBytes,
      envelope: rawEnvelope,
      nowSeconds,
    });
    if (!binding.valid) {
      throw new GatewayError(401, 'binding_required', 'Device binding signature required to refresh native session.');
    }
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Supabase authentication is not configured.');
  }

  const supabase = createSupabaseClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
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

    const setRes = needsRefresh && typeof supabase.auth?.refreshSession === 'function'
      ? await supabase.auth.refreshSession({ refresh_token: refresh })
      : await supabase.auth.setSession({ access_token: access, refresh_token: refresh });

    if (setRes?.error) {
      if (isInvalidSessionError(setRes.error)) {
        const err = new GatewayError(401, 'UNAUTHORIZED', 'Your Mythseal session has expired; sign in again.');
        err.clearNativeSession = true;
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
        err.clearNativeSession = true;
        throw err;
      }
      throw new GatewayError(503, 'AUTH_UNAVAILABLE', 'Authentication service is temporarily unavailable.');
    }
    const user = userRes?.data?.user;
    if (!user || typeof user.id !== 'string' || user.id !== unsealed.payload.u) {
      const err = new GatewayError(401, 'UNAUTHORIZED', 'Verified Mythseal account is required.');
      err.clearNativeSession = true;
      throw err;
    }

    let nativeSessionHeader = null;
    if (latestSession && (latestSession.access_token !== access || latestSession.refresh_token !== refresh)) {
      const sealed = await sealNativeEnvelope(
        nativeKeys,
        currentKid,
        {
          a: latestSession.access_token,
          r: latestSession.refresh_token,
          u: user.id,
          p: unsealed.payload.p,
          dk: unsealed.payload.dk ?? null,
          bk: unsealed.payload.bk ?? null,
        },
        { nowSeconds },
      );
      nativeSessionHeader = sealed.envelope;
    }

    return {
      user: {
        id: user.id,
        email: typeof user.email === 'string' ? user.email : null,
        platform: unsealed.payload.p,
      },
      rotatedCookies: [],
      nativeSessionHeader,
    };
  } finally {
    unsubscribe();
  }
}

/**
 * Market events name their recipient by the engine's internal id: the pseudonymous ledger player_id on
 * PostgresMarketEngine (LG1), the account id itself in the in-memory market. Resolves the SSE routing key
 * for a verified auth user; it is compared server-side and never sent to the client.
 */
async function resolveEventRecipientKey(market, authUserId) {
  if (typeof market?.getPlayerId !== 'function') return authUserId;
  try {
    return (await market.getPlayerId(authUserId)) ?? null;
  } catch {
    return null;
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
  sseEnabled = true,
  readLimiter: sharedReadLimiter = null,
  writeLimiter: sharedWriteLimiter = null,
  resolveCountry = resolveRequestCountry,
} = {}) {
  if (!ledger) throw new TypeError('createMarketBetaGateway requires a ledger instance.');
  if (!market) throw new TypeError('createMarketBetaGateway requires a market instance.');

  const readLimiter = sharedReadLimiter ?? new SlidingWindowLimiter({ maxRequests: readLimitPerMin, nowFn });
  const writeLimiter = sharedWriteLimiter ?? new SlidingWindowLimiter({ maxRequests: writeLimitPerMin, nowFn });
  const sseCountsByAccount = new Map();
  const sseStreams = new Set();
  let totalSseClients = 0;

  const encoder = new TextEncoder();
  const pushMarketEvent = ev => {
    // Events route on the engine's internal recipient id; the frame itself carries no internal id (LG2).
    const frame = encoder.encode(`event: market\ndata: ${JSON.stringify(stripInternalIds(ev))}\n\n`);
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
  const unsubscribeMarket = sseEnabled && typeof market.subscribe === 'function' ? market.subscribe(pushMarketEvent) : () => {};

  async function resolveSession(request, env, config, { isNative = false, rawBodyBytes = new Uint8Array(0) } = {}) {
    if (typeof authenticate === 'function') {
      const user = await authenticate(request, env, config);
      if (!user || typeof user.id !== 'string' || !user.id.trim()) {
        throw new GatewayError(401, 'UNAUTHORIZED', 'Verified Mythseal account is required.');
      }
      return {
        user: { ...user, platform: user.platform || (isNative ? 'ios' : 'web') },
        rotatedCookies: [],
        nativeSessionHeader: null,
      };
    }
    if (isNative) {
      return authenticateNativeEnvelopeSession(request, env, createSupabaseClient, { nowFn, rawBodyBytes });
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

  async function verifyAuthenticatedActor(request, env, { isNative = false, rawBodyBytes = new Uint8Array(0) } = {}) {
    if (env.MARKET_BETA_ENABLED !== 'true') {
      throw new GatewayError(503, 'MARKET_BETA_DISABLED', 'Web T0 Market Beta is disabled in this environment.');
    }
    let config = null;
    let nativeOrigin = null;
    if (isNative) {
      if (env.NATIVE_ENABLED !== 'true') {
        throw new GatewayError(503, 'NATIVE_DISABLED', 'Native Trading Post channel is disabled in this environment.');
      }
      const originCheck = checkNativeOrigin(request, env);
      if (!originCheck.allowed) {
        throw new GatewayError(403, 'ORIGIN_REJECTED', 'Native request origin is not allowlisted.');
      }
      nativeOrigin = originCheck.origin;
    } else {
      config = parseGatewayOrigin(request, env);
    }

    const { user, rotatedCookies, nativeSessionHeader } = await resolveSession(request, env, config, {
      isNative,
      rawBodyBytes,
    });

    const expectedTabAccount = request.headers.get('x-mythseal-account')?.trim();
    if (expectedTabAccount && expectedTabAccount !== user.id) {
      throw new GatewayError(
        409,
        'ACCOUNT_MISMATCH',
        'Active session belongs to a different signed-in account; reload Trading Post.',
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

    return { user, rotatedCookies, nativeSessionHeader, nativeOrigin, config };
  }

  async function handleRequest(request, env = {}) {
    let configForErrors = null;
    let nativeOriginForErrors = null;
    let isNative = false;
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method.toUpperCase();
      isNative = path.startsWith('/api/native/v1/ledger');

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

      if (isNative) {
        const originCheck = checkNativeOrigin(request, env);
        if (!originCheck.allowed) {
          return jsonError(403, 'ORIGIN_REJECTED', 'Native request origin is not allowlisted.');
        }
        nativeOriginForErrors = originCheck.origin;
      }

      if (env.MARKET_BETA_ENABLED !== 'true') {
        throw new GatewayError(503, 'MARKET_BETA_DISABLED', 'Web T0 Market Beta is disabled in this environment.');
      }
      if (env.LEDGER_ENABLED === 'false') {
        throw new GatewayError(503, 'LEDGER_DISABLED', 'Authoritative online ledger is disabled in this environment.');
      }

      const normalizedPath = isNative ? path.replace(/^\/api\/native\/v1\/ledger/, '/api/v1/ledger') : path;

      // Health probe path: permits either constant-time ops probe token OR verified beta account.
      if (method === 'GET' && normalizedPath === '/api/v1/ledger/market/beta-health') {
        const probeToken = request.headers.get('x-mythseal-health-token');
        if (probeToken && env.MARKET_BETA_HEALTH_TOKEN && safeTimingEqual(probeToken, env.MARKET_BETA_HEALTH_TOKEN)) {
          return withSecurityHeaders(await handleBetaHealth(request, env), [], {}, nativeOriginForErrors);
        }
        if (!isNative) configForErrors = parseGatewayOrigin(request, env);
        const { rotatedCookies, nativeSessionHeader, nativeOrigin } = await verifyAuthenticatedActor(request, env, { isNative });
        const extraHeaders = nativeSessionHeader ? { 'X-Mythseal-Session': nativeSessionHeader } : {};
        const res = await handleBetaHealth(request, env);
        return withSecurityHeaders(res, rotatedCookies, extraHeaders, nativeOrigin);
      }

      if (!isNative) configForErrors = parseGatewayOrigin(request, env);

      // Buffer body once on native requests with a strict byte cap so X-Mythseal-Binding & ledger-api both see exact bytes.
      let rawBodyBytes = new Uint8Array(0);
      let forwardedRequest = request;
      if (isNative) {
        const hasBody = !['GET', 'HEAD'].includes(method);
        const rawBuf = hasBody ? await readBoundedBodyBytes(request, MAX_LEDGER_BODY_BYTES) : new Uint8Array(0);
        rawBodyBytes = rawBuf;
        const rewrittenUrl = `${url.origin}${normalizedPath}${url.search}`;
        const fwdHeaders = new Headers(request.headers);
        fwdHeaders.delete('cookie');
        forwardedRequest = new Request(rewrittenUrl, {
          method,
          headers: fwdHeaders,
          ...(hasBody ? { body: rawBuf } : {}),
        });
      }

      const { user, rotatedCookies, nativeSessionHeader, nativeOrigin } = await verifyAuthenticatedActor(request, env, {
        isNative,
        rawBodyBytes,
      });
      const sessionHeaders = nativeSessionHeader ? { 'X-Mythseal-Session': nativeSessionHeader } : {};

      // Authenticated per-account Server-Sent Events stream (Node host & local dev; Workers + Hyperdrive uses polling).
      if (method === 'GET' && normalizedPath === '/api/v1/ledger/market/stream') {
        if (!sseEnabled) {
          return jsonError(
            501,
            'SSE_NOT_SUPPORTED',
            'Live SSE streaming is unavailable on Workers + Hyperdrive; poll GET /api/v1/ledger/market/events instead.',
            rotatedCookies,
            sessionHeaders,
            nativeOrigin,
          );
        }
        // Resolve ids before taking a slot, so a failed lookup cannot leak one.
        const publicId = typeof market.getPublicId === 'function' ? await market.getPublicId(user.id) : null;
        const streamKey = await resolveEventRecipientKey(market, user.id);
        if (!acquireSseSlot(user.id)) {
          return jsonError(429, 'SSE_LIMIT_EXCEEDED', 'Too many active alert streams for this account.', rotatedCookies, sessionHeaders, nativeOrigin);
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
            streamRec = { accountId: streamKey, controller };
            sseStreams.add(streamRec);
            controller.enqueue(
              encoder.encode(
                // LG2: the stream names the player by public id only, never by the auth UUID.
                `event: connected\ndata: ${JSON.stringify({
                  ...(publicId ? { publicId } : {}),
                  platform: user.platform || 'web',
                  ring: isNative ? 'ring-3-native-market' : 'ring-2-web-beta',
                })}\n\n`,
              ),
            );
            const onAbort = () => {
              cleanup();
              try {
                controller.close();
              } catch {
                // Already closed.
              }
            };
            // An abort during the awaits above has already fired; a listener added now would never run.
            if (request.signal?.aborted) onAbort();
            else request.signal?.addEventListener?.('abort', onAbort, { once: true });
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
        return withSecurityHeaders(sseRes, rotatedCookies, sessionHeaders, nativeOrigin);
      }

      const ledgerHandler = createLedgerHandler({
        ledger,
        market,
        authenticate: async () => user,
        allowNativeOrigin: isNative,
        // Decision 10 (a): the region comes from the request the host received. Native or pre-bounded
        // requests are rebuilt, and a rebuilt Request has no Cloudflare request.cf.
        resolveCountry: (_forwarded, ledgerEnv) => resolveCountry(request, ledgerEnv),
      });
      const res = await ledgerHandler(forwardedRequest, { ...env, LEDGER_ENABLED: 'true' });
      return withSecurityHeaders(res, rotatedCookies, sessionHeaders, nativeOrigin);
    } catch (err) {
      if (err instanceof GatewayError) {
        const clearCookies = !isNative && err.clearSessionCookies && configForErrors ? buildSessionCookies(configForErrors, null) : [];
        const extraHeaders = {
          ...(err.extraHeaders || {}),
          ...(isNative && err.clearNativeSession ? { 'X-Mythseal-Session': 'cleared' } : {}),
        };
        return jsonError(err.status, err.code, err.message, clearCookies, extraHeaders, nativeOriginForErrors);
      }
      if (err instanceof BodyTooLargeError) {
        return jsonError(413, 'REQUEST_TOO_LARGE', err.message, [], {}, nativeOriginForErrors);
      }
      if (isDatabaseUnavailableError(err)) {
        return jsonError(
          503,
          'TRADING_DB_UNAVAILABLE',
          'Trading Post database is temporarily unavailable.',
          [],
          {},
          nativeOriginForErrors,
        );
      }
      return jsonError(500, 'GATEWAY_ERROR', 'Market beta request could not be completed.', [], {}, nativeOriginForErrors);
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
  const { default: http } = await import('node:http');
  const gateway = createMarketBetaGateway({ ledger, market, authenticate, createSupabaseClient });
  const sseClients = new Set();

  let unsubMemory = () => {};
  let pgListenClient = null;

  const fanoutEvent = ev => {
    const frame = `event: market\ndata: ${JSON.stringify(stripInternalIds(ev))}\n\n`;
    for (const client of sseClients) {
      if (!ev.recipientId || (client.accountId && ev.recipientId === client.accountId)) {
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
        // The close handler goes on before the first await. A client that leaves while the session is
        // verified or its ids are looked up has already fired 'close'; a listener added afterwards
        // would never run, and the slot and dead client it guards would stay until restart.
        let clientGone = false;
        let slotAccountId = null;
        let client = null;
        req.once('close', () => {
          clientGone = true;
          if (client) sseClients.delete(client);
          if (slotAccountId !== null) {
            gateway.releaseSseSlot(slotAccountId);
            slotAccountId = null;
          }
        });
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
        // Resolve ids before the slot is taken, so nothing awaits between taking it and serving the stream.
        const connectedPublicId =
          typeof market.getPublicId === 'function'
            ? await Promise.resolve()
                .then(() => market.getPublicId(verified.user.id))
                .catch(() => null)
            : null;
        const recipientKey = await resolveEventRecipientKey(market, verified.user.id);
        // The client left during the awaits above: take no slot for a stream nobody reads.
        if (clientGone || req.destroyed || res.destroyed || req.socket?.destroyed) return;
        if (!gateway.acquireSseSlot(verified.user.id)) {
          res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, private' });
          res.end(JSON.stringify({ error: { code: 'SSE_LIMIT_EXCEEDED', message: 'Too many active alert streams.' } }));
          return;
        }
        slotAccountId = verified.user.id;
        const sseHeaders = {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, private',
          Connection: 'keep-alive',
          'X-Content-Type-Options': 'nosniff',
        };
        if (verified.rotatedCookies.length) sseHeaders['Set-Cookie'] = verified.rotatedCookies;
        res.writeHead(200, sseHeaders);
        res.write(
          `event: connected\ndata: ${JSON.stringify({ ...(connectedPublicId ? { publicId: connectedPublicId } : {}), ring: 'ring-2-web-beta' })}\n\n`,
        );
        client = { accountId: recipientKey, res };
        sseClients.add(client);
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
