import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { validateSnapshot as validateJourneySnapshot, MAX_SNAPSHOT_BYTES } from '../cloud-save.mjs';
import {
  STEP_UP_TTL_SECONDS,
  REQUESTABLE_STEP_UP_PURPOSES,
  computeStepUpCodeHmac,
  decodeJwtPayload,
  hmacSha256Hex,
  isValidRequestId,
  isValidUuid,
  matchesReviewCredentials,
  mintRpcDeletionProof,
  mintStepUpProof,
  normalizeIpBucket,
  randomBase64Url,
  randomSixDigitCode,
  safeEqual,
  sha256Hex,
  verifyStepUpProof,
} from './auth-proofs.mjs';
import {
  AuthGuard,
  AuthGuardUnavailableError,
  ERASURE_LIST_TTL_SECONDS,
  completeErasureFromIntent,
  createAuthGuardClient,
  createMythsealOps,
  reviewPathConfig,
  reviewWindowKey,
} from './auth-guard.mjs';
import {
  accountControlsMigrated,
  accountFeatures,
  accountPurgeActive,
  deletionConfigured,
  emailSignInGaps,
  isWriteUpgradeRequired,
  resolveMinClientPolicy,
  resolveRecommendedClientPolicy,
  sanitizeDeviceCode,
  sessionRegistryActive,
} from './capabilities.mjs';
import {
  applyNativeCorsHeaders,
  accessTokenRefreshDue,
  checkNativeOrigin,
  extractNativeEnvelope,
  handleNativePreflight,
  isValidP256PublicKeyEncoding,
  parseNativeSessionKeys,
  platformFromNativeRequest,
  refreshMayRotate,
  sealNativeEnvelope,
  unsealNativeEnvelope,
  verifyDeviceSignature,
} from './native-carrier.mjs';

export { AuthGuard, createMythsealOps };

// WorkerEntrypoint exists only inside workerd. Node (tests, tools) cannot load
// `cloudflare:workers`, so it gets a plain base with the same constructor shape.
let WorkerEntrypointBase = class {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
};
try {
  const workers = await import('cloudflare:workers');
  if (typeof workers.WorkerEntrypoint === 'function') WorkerEntrypointBase = workers.WorkerEntrypoint;
} catch {
  // Not running in workerd.
}

/**
 * MythsealOps (§5.5a, §6.6): the owner-side read/ack surface, reachable ONLY through a
 * service binding `{ binding, service: "<apex worker>", entrypoint: "MythsealOps" }` from
 * another Worker on the owner's account (mythseal-watch, an owner tool, or
 * mythseal-account-deleter). No HTTP route reaches it. Every method but configCheck needs
 * AUTH_GUARD and rejects when it is missing; diskUsage and recoverIntent also need SUPABASE_URL and
 * SUPABASE_PUBLISHABLE_KEY; recoverIntent needs ERASURE_LIST to finish an erasure.
 *
 *   counters()          -> { sendsLastHour, sendsLastDay, signInLastDay, stepUpLastDay,
 *                            alerts: { globalBudgetTrips, ipBudgetTrips, addressLockouts,
 *                              reviewSignIns, reviewCodeFailures, stepUpMailFailures,
 *                              erasureWriteFailures, deletionProofRejected,
 *                              deletionRpcRefused, deletionsRecovered },
 *                            deletionIntents: { open, stale } }
 *   ackAlerts(seen)     -> { ok, alerts }   subtracts the counts already reported
 *   staleIntents()      -> { intents: [{ reqHash, openedAt, ageDays }] }   open >= 7 days
 *   recoverIntent(h)    -> { state: 'recovered' | 'pending' | 'not_open' |
 *                            'erasure_unavailable' | 'erasure_failed' }
 *   diskUsage()         -> { percent }
 *   intent(h)           -> { open, alertOverdue?, intent? }   (holds the uid; deleter only)
 *   closeIntent(h)      -> { closed: true }
 *   configCheck()       -> { emailSignIn, accountFeatures, featureGaps, review: { state, window? },
 *                            retentionPurge: { fromWorker }, problems: [string] }
 *                            needs no binding; never returns a secret.
 *                            A non-empty `problems` is something the owner must fix, e.g.
 *                            review_code_stale after EMAIL_HMAC_KEY rotated (config W6).
 *
 * Alert counters also include reviewLockouts (the review code reached its wrong-code limit)
 * and reviewConfigInvalid (a sign-in for REVIEW_EMAIL met a misconfigured review path).
 */
export class MythsealOps extends WorkerEntrypointBase {
  #ops() {
    return createMythsealOps(this.env, { createClient: createSupabaseClient });
  }

  async counters() { return this.#ops().counters(); }

  async ackAlerts(seen) { return this.#ops().ackAlerts(seen); }

  async staleIntents() { return this.#ops().staleIntents(); }

  async recoverIntent(reqHash) { return this.#ops().recoverIntent(reqHash); }

  async diskUsage() { return this.#ops().diskUsage(); }

  async intent(reqHash) { return this.#ops().intent(reqHash); }

  async closeIntent(reqHash) { return this.#ops().closeIntent(reqHash); }

  async configCheck() { return this.#ops().configCheck(); }
}

const AUTH_BODY_LIMIT = 4096;
const BACKUP_BODY_LIMIT = 530 * 1024;
const BACKUP_CURRENT_BODY_LIMIT = MAX_SNAPSHOT_BYTES + 16 * 1024;
const NEW_ACCOUNT_SNAPSHOT_LIMIT = 1024 * 1024;
const NEW_ACCOUNT_AGE_MS = 24 * 60 * 60 * 1000;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const DEVICE_COOKIE_SECONDS = 365 * 24 * 60 * 60;
const AUTH_UPSTREAM_TIMEOUT_MS = 12000;
// The Worker-triggered retention purge (review C5, config check D6) is asked for at most once
// per this interval per isolate; the database runs it at most once an hour whoever asks.
const PURGE_ATTEMPT_INTERVAL_MS = 15 * 60 * 1000;
const TEXT_ENCODER = new TextEncoder();

const WEB_ROUTES = new Map([
  ['/api/v1/health', { action: 'health', methods: ['GET'] }],
  ['/api/v1/account', { action: 'account', methods: ['GET'] }],
  ['/api/v1/auth/otp', { action: 'auth-otp', methods: ['POST'] }],
  ['/api/v1/auth/verify', { action: 'auth-verify', methods: ['POST'] }],
  ['/api/v1/auth/logout', { action: 'auth-logout', methods: ['POST'] }],
  ['/api/v1/account/step-up/otp', { action: 'step-up-otp', methods: ['POST'] }],
  ['/api/v1/account/step-up/verify', { action: 'step-up-verify', methods: ['POST'] }],
  ['/api/v1/account/delete', { action: 'account-delete', methods: ['POST'] }],
  ['/api/v1/account/delete/status', { action: 'account-delete-status', methods: ['GET'] }],
  ['/api/v1/account/sessions', { action: 'sessions-list', methods: ['GET'] }],
  ['/api/v1/account/sessions/revoke', { action: 'sessions-revoke', methods: ['POST'] }],
  ['/api/v1/account/export', { action: 'account-export', methods: ['GET'] }],
  ['/api/v3/shelf', { action: 'shelf-collection', methods: ['GET', 'POST'] }],
  ['/api/v1/journey', { action: 'journey', methods: ['GET', 'PUT', 'DELETE'], journeyVersion: 1 }],
  ['/api/v2/journey', { action: 'journey', methods: ['GET', 'PUT', 'DELETE'], journeyVersion: 2 }],
  ['/api/v3/journey', { action: 'journey', methods: ['GET', 'PUT', 'DELETE'], journeyVersion: 3 }],
]);

const NATIVE_ROUTES = new Map([
  ['/api/native/v1/account', { action: 'account', methods: ['GET'] }],
  ['/api/native/v1/auth/otp', { action: 'auth-otp', methods: ['POST'] }],
  ['/api/native/v1/auth/verify', { action: 'auth-verify', methods: ['POST'] }],
  ['/api/native/v1/auth/logout', { action: 'auth-logout', methods: ['POST'] }],
  ['/api/native/v1/account/step-up/otp', { action: 'step-up-otp', methods: ['POST'] }],
  ['/api/native/v1/account/step-up/verify', { action: 'step-up-verify', methods: ['POST'] }],
  ['/api/native/v1/account/delete', { action: 'account-delete', methods: ['POST'] }],
  ['/api/native/v1/account/delete/status', { action: 'account-delete-status', methods: ['GET'] }],
  ['/api/native/v1/account/sessions', { action: 'sessions-list', methods: ['GET'] }],
  ['/api/native/v1/account/sessions/revoke', { action: 'sessions-revoke', methods: ['POST'] }],
  ['/api/native/v1/account/export', { action: 'account-export', methods: ['GET'] }],
  ['/api/native/v1/shelf', { action: 'shelf-collection', methods: ['GET', 'POST'] }],
  ['/api/native/v1/journey', { action: 'journey', methods: ['GET', 'PUT', 'DELETE'] }],
]);

const WEB_SHELF_ITEM_RE = /^\/api\/v3\/shelf\/([1-9]\d{0,17})$/;
const NATIVE_SHELF_ITEM_RE = /^\/api\/native\/v1\/shelf\/([1-9]\d{0,17})$/;

function resolveRoute(path, isNative) {
  if (isNative) {
    const direct = NATIVE_ROUTES.get(path);
    if (direct) return direct;
    const shelfMatch = NATIVE_SHELF_ITEM_RE.exec(path);
    if (shelfMatch) return { action: 'shelf-item', methods: ['GET', 'DELETE'], shelfId: Number(shelfMatch[1]) };
    return null;
  }
  const direct = WEB_ROUTES.get(path);
  if (direct) return direct;
  const shelfMatch = WEB_SHELF_ITEM_RE.exec(path);
  if (shelfMatch) return { action: 'shelf-item', methods: ['GET', 'DELETE'], shelfId: Number(shelfMatch[1]) };
  return null;
}

class ApiError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
const failure = (status, code, message) => { throw new ApiError(status, code, message); };

// Map AuthSessionMissingError (supabase-js 2.116.0 returns status 400 with no code)
// alongside explicit 401/403/invalid-session codes (§4.5).
const invalidSession = error => [401, 403].includes(error?.status)
  || error?.name === 'AuthSessionMissingError'
  || error?.name === 'AuthInvalidJwtError'
  || [
    'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found',
    'user_not_found', 'bad_jwt', 'invalid_jwt', 'session_expired',
  ].includes(error?.code);

// Supabase itself cannot be reached (Supabase configuration check A1): a network or DNS
// failure or timeout (supabase-js AuthRetryableFetchError, status 0), a 5xx or Cloudflare
// 52x/540 reply such as a paused project's, or a reply that is not Supabase's JSON
// (AuthUnknownError). A bad session is never an outage, and an outage never clears the
// player's cookies or envelope.
const authUpstreamDown = error => !invalidSession(error) && (
  error?.name === 'AuthRetryableFetchError'
  || error?.name === 'AuthUnknownError'
  || error?.status === 0
  || (Number.isInteger(error?.status) && error.status >= 500)
);

// postgrest-js reports a failed fetch (network, DNS, timeout) as status 0, and Supabase or
// PostgREST trouble as a 5xx.
const rpcUpstreamDown = result => Boolean(result?.error)
  && (result.status === 0 || (Number.isInteger(result?.status) && result.status >= 500));

// Sign-in routes answer auth_service_unavailable and signed-in account routes
// account_service_unavailable while Supabase is unreachable; email_unavailable stays for a
// Worker whose email sign-in is switched off by configuration.
const authServiceDown = () => failure(503, 'auth_service_unavailable', 'Sign-in cannot reach the account service right now. This device keeps its journey; try again later.');
const accountServiceDown = () => failure(503, 'account_service_unavailable', 'The account service cannot be reached right now. This device keeps its journey; try again later.');
const failIfRpcDown = result => { if (rpcUpstreamDown(result)) accountServiceDown(); };

const validEmail = email => typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function configuration(request, env) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { failure(503, 'account_unavailable', 'Account service is not configured.'); }
  const local = env.ALLOW_INSECURE_LOCAL_AUTH === 'true' && origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (origin.origin !== env.APP_ORIGIN || (!local && origin.protocol !== 'https:')) failure(503, 'account_unavailable', 'Account service is not configured.');
  if (new URL(request.url).origin !== origin.origin) failure(403, 'origin_rejected', 'Use the configured game origin.');
  return { origin: origin.origin, local, prefix: local ? 'mythseal-local-' : '__Host-mythseal-' };
}

function buildResponse(body, status, cookies, {
  cacheControl = 'no-store, private',
  extraHeaders = {},
  nativeCorsOrigin = null,
  nativeSessionHeader = null,
} = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  for (const [key, value] of Object.entries(extraHeaders)) {
    if (value !== null && value !== undefined) headers.set(key, value);
  }
  if (nativeSessionHeader !== null) {
    headers.set('X-Mythseal-Session', nativeSessionHeader);
  }
  if (nativeCorsOrigin) {
    applyNativeCorsHeaders(headers, nativeCorsOrigin, { isPreflight: false });
  }
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function cookieValue(request, name) {
  const matches = (request.headers.get('cookie') || '').split(';').map(value => value.trim()).filter(value => value.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9._~-]{1,6000}$/.test(value) ? value : null;
}

function makeCookie(config, suffix, value, maxAge) {
  return `${config.prefix}${suffix}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.local ? '' : '; Secure'}`;
}

function sessionCookies(config, session = null) {
  const values = session ? [session.access_token, session.refresh_token] : ['', ''];
  if (session && (!values.every(value => typeof value === 'string' && /^[A-Za-z0-9._~-]+$/.test(value)) || values[0].length > 3500 || values[1].length > 1024)) {
    failure(502, 'account_unavailable', 'The account session could not be stored.');
  }
  return ['access', 'refresh'].map((name, index) => makeCookie(config, name, values[index], session ? SESSION_SECONDS : 0));
}

function stepUpCookie(config, proof = null) {
  return makeCookie(config, 'stepup', proof ?? '', proof ? STEP_UP_TTL_SECONDS : 0);
}

function deviceCookie(config, token) {
  return makeCookie(config, 'device', token, DEVICE_COOKIE_SECONDS);
}

async function readJsonRequest(request, maximum, config, { isNative = false } = {}) {
  if (!isNative && request.headers.get('origin') !== config.origin) {
    failure(403, 'origin_rejected', 'The request origin was rejected.');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    failure(415, 'json_required', 'Send a JSON request.');
  }
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maximum)) {
    failure(413, 'request_too_large', 'The request is too large.');
  }
  const reader = request.body?.getReader();
  if (!reader) failure(400, 'invalid_request', 'A JSON object is required.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); failure(413, 'request_too_large', 'The request is too large.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const rawBytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { rawBytes.set(chunk, offset); offset += chunk.byteLength; }
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBytes));
  } catch { failure(400, 'invalid_request', 'A valid JSON object is required.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    failure(400, 'invalid_request', 'A JSON object is required.');
  }
  return { body, rawBytes };
}

async function rateLimit(binding, key) {
  if (typeof binding?.limit !== 'function') failure(503, 'account_unavailable', 'Account protection is not configured.');
  let result;
  try { result = await binding.limit({ key }); } catch { failure(503, 'account_unavailable', 'Account protection is temporarily unavailable.'); }
  if (result?.success !== true) failure(429, 'rate_limited', 'Please wait before trying again.');
}

function clientIpBucket(request, config) {
  const raw = request.headers.get('cf-connecting-ip') || (config.local ? 'loopback' : null);
  const bucket = normalizeIpBucket(raw);
  if (!bucket) failure(503, 'account_unavailable', 'Account protection is temporarily unavailable.');
  return bucket;
}

function jwtSessionId(token) {
  const payload = decodeJwtPayload(token);
  if (typeof payload?.session_id === 'string' && payload.session_id) return payload.session_id;
  return 'web-session';
}

function safeUser(user) {
  if (!user || typeof user.id !== 'string' || !validEmail(user.email)) {
    failure(502, 'account_unavailable', 'The account could not be verified.');
  }
  return { id: user.id, email: user.email };
}

// The mailer is called only through fetch (server/mailer-worker.mjs states the contract).
// Never feature-detect an RPC method on a service binding: every property of a binding
// stub reports `typeof === 'function'`, and calling one the target does not implement throws.
const STEP_UP_MAIL_URL = 'https://mythseal-mailer.internal/step-up';

async function deliverStepUpMail(env, { to, purpose, code }) {
  const mailer = env?.MAILER;
  if (typeof mailer?.fetch !== 'function') {
    failure(503, 'email_unavailable', 'Verification email service is temporarily unavailable.');
  }
  let res;
  try {
    res = await mailer.fetch(new Request(STEP_UP_MAIL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, purpose, code }),
    }));
  } catch {
    failure(503, 'email_unavailable', 'The confirmation email could not be sent.');
  }
  if (!res?.ok) failure(503, 'email_unavailable', 'The confirmation email could not be sent.');
}

// PostgREST answers PGRST202 for an RPC its schema cache does not have; Postgres itself
// says 42883 (undefined_function).
function rpcFunctionMissing(result) {
  return ['PGRST202', '42883'].includes(result?.error?.code);
}

// Shelved journeys are the player's own data, so the export carries each copy's snapshot
// (mythseal_shelf_list returns metadata only). Reads run a few at a time, and at most
// EXPORT_SHELF_SNAPSHOT_LIMIT copies are fetched, which keeps the request inside the Workers
// Free plan's 50 subrequests; any copy past that keeps its metadata with
// `snapshot: null, snapshotOmitted: true` and can still be opened from the shelf.
// A copy that expired between list and get is left out.
const EXPORT_SHELF_SNAPSHOT_LIMIT = 32;
const EXPORT_SHELF_CONCURRENCY = 4;

async function exportShelfItems(supabase, items) {
  const fetched = new Array(Math.min(items.length, EXPORT_SHELF_SNAPSHOT_LIMIT));
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < fetched.length) {
      const index = next;
      next += 1;
      const item = items[index];
      const res = await supabase.rpc('mythseal_shelf_get', { p_id: item?.id });
      if (res.error?.code === 'PT404') { fetched[index] = null; continue; }
      if (res.error || !res.data || typeof res.data !== 'object' || !('snapshot' in res.data)) {
        failed = true;
        failIfRpcDown(res);
        failure(503, 'account_unavailable', 'Your account export could not be assembled right now.');
      }
      fetched[index] = { ...item, ...res.data };
    }
  };
  await Promise.all(Array.from({ length: Math.min(EXPORT_SHELF_CONCURRENCY, fetched.length) }, worker));
  return [
    ...fetched.filter(Boolean),
    ...items.slice(fetched.length).map(item => ({ ...item, snapshot: null, snapshotOmitted: true })),
  ];
}

async function touchSessionRegistry(supabase, { platform, deviceCode }) {
  try {
    const res = await supabase.rpc('mythseal_session_touch', {
      p_platform: platform,
      p_device_code: deviceCode,
    });
    if (res?.data && res.data.revoked === true) {
      return { revoked: true };
    }
  } catch {
    // Non-fatal if session registry migration is not active on this environment.
  }
  return { revoked: false };
}

export function createAccountHandler({
  createClient = createSupabaseClient,
  validateSnapshot = validateJourneySnapshot,
  now = () => Date.now(),
  authGuardTimeoutMs = 2000,
  authUpstreamTimeoutMs = AUTH_UPSTREAM_TIMEOUT_MS,
  purgeAttemptIntervalMs = PURGE_ATTEMPT_INTERVAL_MS,
} = {}) {
  // Per-isolate throttle for the best-effort retention purge; see GET account.
  let lastPurgeAttemptMs = null;

  // supabase-js retries a failed refresh with backoff for up to 30 s, longer than the
  // client's 15 s abort. Bound each Supabase Auth call so the player gets a clear 503
  // instead of a dropped request (config check A1).
  // `onTimeout` either throws (the request answers 503) or returns the value to use instead.
  const withAuthDeadline = (promise, onTimeout) => {
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        try { resolve(onTimeout()); } catch (error) { reject(error); }
      }, authUpstreamTimeoutMs);
    });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
  };

  return async function handleAccount(request, env, ctx) {
    let cookies = [];
    let sessionContext = null;
    let unsubscribe = () => {};
    let responseCacheControl = 'no-store, private';
    let extraHeaders = {};
    let nativeCorsOrigin = null;
    let nativeSessionHeader = null;

    const url = new URL(request.url);
    const path = url.pathname;
    const pathAndQuery = `${url.pathname}${url.search}`;
    const isNative = path.startsWith('/api/native/');

    const finalizeAndReply = async (body, status) => {
      const context = sessionContext;
      sessionContext = null;
      if (context?.verified && context.latest) {
        const rotated = context.latest.access_token !== context.access || context.latest.refresh_token !== context.refresh;
        if (context.isNative) {
          const needsReseal = rotated || (context.currentKid && context.currentKid !== context.kid);
          if (needsReseal && context.nativeKeys && context.currentKid) {
            const { envelope } = await sealNativeEnvelope(context.nativeKeys, context.currentKid, {
              a: context.latest.access_token,
              r: context.latest.refresh_token,
              u: context.userId,
              p: context.platform,
              dk: context.dk,
              bk: context.bk,
            }, { nowSeconds: context.nowSeconds });
            nativeSessionHeader = envelope;
          }
        } else if (rotated) {
          cookies = [...sessionCookies(context.config, context.latest), ...cookies];
        }
      }
      return buildResponse(body, status, isNative ? [] : cookies, {
        cacheControl: responseCacheControl,
        extraHeaders,
        nativeCorsOrigin,
        nativeSessionHeader: isNative ? nativeSessionHeader : null,
      });
    };

    try {
      const config = configuration(request, env);

      // Phase 5: Handle OPTIONS preflight BEFORE route lookup (§4.3).
      if (isNative && request.method === 'OPTIONS') {
        return handleNativePreflight(request, env);
      }

      if (isNative) {
        const originCheck = checkNativeOrigin(request, env);
        if (!originCheck.allowed) {
          failure(403, 'origin_rejected', 'The request origin was rejected.');
        }
        nativeCorsOrigin = originCheck.origin;
        if (env.NATIVE_ENABLED !== 'true') {
          failure(503, 'native_unavailable', 'Native account service is temporarily unavailable. Offline play continues.');
        }
      }

      const route = resolveRoute(path, isNative);
      if (!route) failure(404, 'not_found', 'This account endpoint does not exist.');
      if (!route.methods.includes(request.method)) failure(405, 'method_not_allowed', 'This request method is not supported.');

      const nowMs = now();
      const nowSeconds = Math.floor(nowMs / 1000);
      const clientVersionHeader = request.headers.get('mythseal-client');
      const displayPlatform = isNative
        ? platformFromNativeRequest(nativeCorsOrigin, clientVersionHeader)
        : 'web';
      const deviceCodeFallback = isNative
        ? (displayPlatform === 'ios' ? 'iphone' : displayPlatform === 'android' ? 'android-device' : 'desktop-app')
        : 'web-browser';
      // Phase 4 RPCs (20261212000000) are called only when the owner declares that migration
      // applied (ACCOUNT_CONTROLS_ENABLED), never because a client announces itself in
      // Mythseal-Client: the web sends that header too (review C2), and production lacks M5b.
      const controlsActive = accountControlsMigrated(env);
      const registryActive = sessionRegistryActive(env);
      const features = accountFeatures(env, displayPlatform);

      const guard = createAuthGuardClient(env, { timeoutMs: authGuardTimeoutMs });
      const guardBindingPresent = Boolean(env.AUTH_GUARD);
      const nativeKeys = isNative ? parseNativeSessionKeys(env.NATIVE_SESSION_KEYS) : null;
      const currentNativeKid = isNative ? (env.NATIVE_SESSION_KID || null) : null;

      const client = () => {
        if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) failure(503, 'account_unavailable', 'Account service is not configured.');
        return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) },
        });
      };
      // A client that carries only the player's current access token. It holds no session,
      // so supabase-js can never refresh and spend the refresh token on its behalf: for work
      // after the reply, when a rotated pair could no longer reach the player.
      const tokenOnlyClient = accessToken => {
        if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) failure(503, 'account_unavailable', 'Account service is not configured.');
        return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
          accessToken: async () => accessToken,
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) },
        });
      };

      // ---- Phase 2: Public health probe (§5.3, §5.4a, §5.5) ----
      if (route.action === 'health') {
        const ipBucket = clientIpBucket(request, config);
        await rateLimit(env.PUBLIC_IP, `public:${ipBucket}`);
        const supabase = client();
        const result = await supabase.rpc('mythseal_health');
        if (!result.error && result.data?.ok === true) {
          responseCacheControl = 'public, max-age=30';
          return await finalizeAndReply({ ok: true }, 200);
        }
        return await finalizeAndReply({ ok: false }, 503);
      }

      // ---- Phase 3: Sessionless deletion status check (§4.7, §5.4a) ----
      if (route.action === 'account-delete-status') {
        const ipBucket = clientIpBucket(request, config);
        await rateLimit(env.PUBLIC_IP, `public:${ipBucket}`);
        const requestId = url.searchParams.get('d');
        if (!isValidRequestId(requestId)) {
          failure(400, 'invalid_request', 'A valid deletion request identifier is required.');
        }
        const reqHash = await sha256Hex(requestId);
        const supabase = client();
        const result = await supabase.rpc('mythseal_deletion_status', { p_request_hash: reqHash });
        if (result.error) {
          failIfRpcDown(result);
          failure(503, 'account_unavailable', 'Deletion status could not be checked right now.');
        }
        if (result.data?.completed === true && typeof result.data?.receipt === 'string') {
          // A lost reply or a failed erasure write can leave the intent open after the receipt
          // committed (§4.7, §5.5a). Finish the erasure from the intent's uid now. Best effort:
          // the player's answer does not depend on it, and an intent left open still raises
          // the 7-day stale-intent alert.
          if (guardBindingPresent) {
            await completeErasureFromIntent({ guard, env, reqHash, nowMs: now() }).catch(() => {});
          }
          return await finalizeAndReply({ state: 'completed', receipt: result.data.receipt }, 200);
        }
        if (guardBindingPresent) {
          const intent = await guard.getDeletionIntent(reqHash);
          if (intent?.open) return await finalizeAndReply({ state: 'pending' }, 200);
        }
        return await finalizeAndReply({ state: 'unknown' }, 200);
      }

      const journeyVersions = [1, ...(env.JOURNEY_V2_ENABLED === 'true' ? [2] : []), ...(env.JOURNEY_V3_ENABLED === 'true' ? [3] : [])];
      const otpLimiter = env.AUTH_OTP_IP ?? env.AUTH_RATE_LIMIT;
      const verifyLimiter = env.AUTH_VERIFY_IP ?? env.AUTH_RATE_LIMIT;
      const emailEnabled = emailSignInGaps(env).length === 0;

      // ---- Unified two-carrier authenticate() (§4.1, §4.3, §4.5) ----
      const authenticate = async ({ optional = false, refreshAhead = false, rawBodyBytes = new Uint8Array(0) } = {}) => {
        let access = null;
        let refresh = null;
        let nativeMeta = null;

        const clearCarrierAndExit = ({ emitClear = true } = {}) => {
          sessionContext = null;
          if (isNative) {
            if (emitClear) nativeSessionHeader = 'cleared';
          } else {
            cookies = sessionCookies(config);
          }
          if (optional) return null;
          failure(401, 'sign_in_required', 'Please sign in to access your cloud journey.');
        };

        if (isNative) {
          // Native routes NEVER inspect Cookie header (§4.1).
          const rawEnvelope = extractNativeEnvelope(request);
          if (!rawEnvelope) {
            if (optional) return null;
            failure(401, 'sign_in_required', 'Please sign in to access your cloud journey.');
          }
          const unsealed = await unsealNativeEnvelope(nativeKeys, rawEnvelope, { nowSeconds });
          if (!unsealed.valid) {
            return clearCarrierAndExit({ emitClear: true });
          }
          access = unsealed.payload.a;
          refresh = unsealed.payload.r;
          nativeMeta = {
            rawEnvelope,
            kid: unsealed.kid,
            userId: unsealed.payload.u,
            platform: unsealed.payload.p,
            dk: unsealed.payload.dk ?? null,
            bk: unsealed.payload.bk ?? null,
            bindingVerified: false,
          };

          // Refresh binding (§4.3, account review N1). Any route may refresh: the Worker does
          // when the token has expired or on GET account's refresh-ahead, and supabase-js does
          // on its own inside getUser() in the token's last 90 s. So whenever a refresh is
          // possible on this request and bk is bound, a valid X-Mythseal-Binding signature
          // (60 s window) is required before the refresh token is touched. A signature that
          // is sent when none is required is checked too, so a later rotation can be trusted.
          if (nativeMeta.bk) {
            const bindingHeader = request.headers.get('x-mythseal-binding');
            const mustBind = refreshMayRotate(access, nowSeconds);
            if (bindingHeader || mustBind) {
              const bindingCheck = await verifyDeviceSignature(nativeMeta.bk, bindingHeader, {
                kind: 'binding',
                method: request.method,
                pathAndQuery,
                bodyBytes: rawBodyBytes,
                envelope: rawEnvelope,
                nowSeconds,
              });
              nativeMeta.bindingVerified = bindingCheck.valid;
              if (mustBind && !bindingCheck.valid) {
                failure(401, 'sign_in_required', 'Device binding signature is required to refresh this session.');
              }
            }
          }
        } else {
          // Web routes NEVER inspect Authorization header (§4.1).
          access = cookieValue(request, `${config.prefix}access`);
          refresh = cookieValue(request, `${config.prefix}refresh`);
          if (!access || !refresh) {
            if (!access && !refresh && optional) return null;
            return clearCarrierAndExit();
          }
        }

        const supabase = client();
        const context = sessionContext = {
          isNative,
          config,
          access,
          refresh,
          latest: null,
          verified: false,
          nowSeconds,
          ...(isNative ? {
            nativeKeys,
            currentKid: currentNativeKid,
            kid: nativeMeta.kid,
            userId: nativeMeta.userId,
            platform: nativeMeta.platform,
            dk: nativeMeta.dk,
            bk: nativeMeta.bk,
          } : {}),
        };
        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
          // Capture only. Calling SDK methods from this callback can deadlock.
          if (session) context.latest = session;
        });
        unsubscribe = () => listener.subscription.unsubscribe();

        const restored = await withAuthDeadline(
          supabase.auth.setSession({ access_token: access, refresh_token: refresh }),
          accountServiceDown,
        );
        if (restored.error) {
          if (invalidSession(restored.error)) return clearCarrierAndExit({ emitClear: true });
          if (authUpstreamDown(restored.error)) accountServiceDown();
          failure(503, 'account_unavailable', 'Your account could not be checked. Please retry.');
        }
        if (
          refreshAhead
          && restored.data?.session?.access_token === access
          && accessTokenRefreshDue(access, nowSeconds)
          && typeof supabase.auth.refreshSession === 'function'
        ) {
          const refreshed = await withAuthDeadline(
            supabase.auth.refreshSession({ refresh_token: refresh }),
            accountServiceDown,
          );
          if (refreshed.error) {
            if (invalidSession(refreshed.error)) return clearCarrierAndExit({ emitClear: true });
            if (authUpstreamDown(refreshed.error)) accountServiceDown();
            failure(503, 'account_unavailable', 'Your account session could not be refreshed. Please retry.');
          }
          if (refreshed.data?.session) {
            context.latest = refreshed.data.session;
          }
        }
        const verified = await withAuthDeadline(supabase.auth.getUser(), accountServiceDown);
        if (verified.error) {
          if (invalidSession(verified.error)) return clearCarrierAndExit({ emitClear: true });
          if (authUpstreamDown(verified.error)) accountServiceDown();
          failure(503, 'account_unavailable', 'Your account could not be checked. Please retry.');
        }
        const rawUser = verified.data?.user;
        const user = safeUser(rawUser);
        if (isNative && nativeMeta.userId !== user.id) {
          return clearCarrierAndExit({ emitClear: true });
        }
        if (!restored.data?.session && !context.latest) {
          failure(503, 'account_unavailable', 'Your account session could not be refreshed.');
        }
        context.latest ??= restored.data.session;
        context.verified = true;

        const rotated = context.latest.access_token !== access || context.latest.refresh_token !== refresh;
        // Fail closed (N1): tokens of a bk-bound envelope rotated on a request that did not
        // prove the binding. The rotated pair is never resealed; the session is ended, since
        // the old refresh token is already spent.
        if (isNative && rotated && nativeMeta.bk && !nativeMeta.bindingVerified) {
          await withAuthDeadline(supabase.auth.signOut({ scope: 'local' }), () => ({ error: null })).catch(() => {});
          return clearCarrierAndExit({ emitClear: true });
        }

        // On token rotation, touch session registry (if active) and honor §4.6 fallback revocation.
        if (rotated && registryActive) {
          const touch = await touchSessionRegistry(supabase, {
            platform: isNative ? nativeMeta.platform : 'web',
            deviceCode: deviceCodeFallback,
          });
          if (touch.revoked) {
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
            return clearCarrierAndExit({ emitClear: true });
          }
        }

        return {
          supabase,
          user,
          rawUser,
          createdAt: typeof rawUser?.created_at === 'string' ? rawUser.created_at : null,
          lastSignInAt: typeof rawUser?.last_sign_in_at === 'string' ? rawUser.last_sign_in_at : null,
          sessionId: jwtSessionId(context.latest?.access_token ?? access),
          // Never serialized into a reply; only for tokenOnlyClient.
          accessToken: context.latest?.access_token ?? access,
          platform: isNative ? nativeMeta.platform : 'web',
          dk: isNative ? nativeMeta.dk : null,
          bk: isNative ? nativeMeta.bk : null,
          rawEnvelope: isNative ? nativeMeta.rawEnvelope : null,
        };
      };

      // ---- GET account ----
      if (route.action === 'account') {
        const account = await authenticate({ optional: true, refreshAhead: isNative || Boolean(clientVersionHeader) });
        // Global retention purge (review C5, config check D6; migration 20261213000400): with
        // ACCOUNT_PURGE_ENABLED the signed-in player's access token asks the database, after
        // the reply, to purge expired shelf copies, idle registry rows and old receipts for
        // every player. Best effort; the database runs it at most once an hour. Without the
        // flag a database that lacks the migration is never asked. It uses a token-only
        // client: the session client could rotate the tokens after the cookies were sent.
        if (
          account
          && accountPurgeActive(env)
          && typeof ctx?.waitUntil === 'function'
          && (lastPurgeAttemptMs === null || nowMs - lastPurgeAttemptMs >= purgeAttemptIntervalMs)
        ) {
          lastPurgeAttemptMs = nowMs;
          const accessToken = account.accessToken;
          ctx.waitUntil(
            Promise.resolve()
              .then(() => tokenOnlyClient(accessToken).rpc('mythseal_purge_expired', {}))
              .catch(() => {}),
          );
        }
        const includeClientPolicy = isNative || Boolean(clientVersionHeader);
        const recommendedClient = includeClientPolicy ? resolveRecommendedClientPolicy(env) : null;
        const payload = {
          authenticated: Boolean(account),
          user: account?.user ?? null,
          emailEnabled,
          journeyVersions,
          // Which account controls this Worker's configuration lets work (review L2); the
          // client shows a control only when its flag is true.
          accountFeatures: features,
          ...(includeClientPolicy ? { minClient: resolveMinClientPolicy(env) } : {}),
          ...(recommendedClient ? { recommendedClient } : {}),
        };
        return await finalizeAndReply(payload, 200);
      }

      // ---- POST auth/logout (Phase 4 scoped sign-out: this | others | all) ----
      if (route.action === 'auth-logout') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        const requestedScope = body.scope === undefined ? 'this' : body.scope;
        if (!['this', 'others', 'all'].includes(requestedScope)) {
          failure(400, 'invalid_request', 'Invalid sign-out scope.');
        }
        const supabaseScope = requestedScope === 'all' ? 'global' : requestedScope === 'others' ? 'others' : 'local';
        // Drop the matching device-list rows (review C6; migration 20261213000500). Best
        // effort; the list also drops rows whose Supabase session is gone. 'others' ends the
        // rows only AFTER signOut succeeds, so a failed signOut never hides a session that is
        // still signed in (supabase-js keeps the current session for that scope, so the token
        // can still call the RPC). 'this' and 'all' end them BEFORE signOut: afterwards the
        // token can no longer call it.
        const endRegistryRows = async supabase => {
          if (!registryActive) return;
          try {
            await supabase.rpc('mythseal_session_end', { p_scope: requestedScope });
          } catch {
            // Never blocks the sign-out.
          }
        };

        if (requestedScope === 'others') {
          const account = await authenticate({ optional: false, rawBodyBytes: rawBytes });
          const result = await account.supabase.auth.signOut({ scope: 'others' });
          if (result.error && !invalidSession(result.error)) {
            failure(503, 'sign_out_incomplete', 'Other sessions could not be signed out right now.');
          }
          if (!result.error) await endRegistryRows(account.supabase);
          return await finalizeAndReply({ signedOut: 'others' }, 200);
        }

        const hadStepUp = !isNative && Boolean(cookieValue(request, `${config.prefix}stepup`));
        const clearWebCookies = () => [
          ...sessionCookies(config),
          ...(hadStepUp ? [stepUpCookie(config, null)] : []),
        ];
        try {
          const account = await authenticate({ optional: true, rawBodyBytes: rawBytes });
          if (account) {
            await endRegistryRows(account.supabase);
            const result = await account.supabase.auth.signOut({ scope: supabaseScope });
            if (result.error && !invalidSession(result.error)) {
              failure(503, 'sign_out_incomplete', 'This device was signed out; remote session revocation could not be confirmed.');
            }
          }
        } catch (error) {
          sessionContext = null;
          if (isNative) nativeSessionHeader = 'cleared';
          else cookies = clearWebCookies();
          if (error instanceof ApiError && error.status === 401) return await finalizeAndReply({ authenticated: false }, 200);
          return await finalizeAndReply({ error: { code: 'sign_out_incomplete', message: 'This device was signed out; remote session revocation could not be confirmed.' } }, 503);
        }
        sessionContext = null;
        if (isNative) nativeSessionHeader = 'cleared';
        else cookies = clearWebCookies();
        return await finalizeAndReply({ authenticated: false }, 200);
      }

      // ---- POST auth/otp & auth/verify (Web + Native + AuthGuard + OD9(b)) ----
      if (route.action === 'auth-otp' || route.action === 'auth-verify') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        if (!emailEnabled) failure(503, 'email_unavailable', 'Email sign-in is being prepared. Your local journey is still available.');
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : body.email;
        if (!validEmail(email)) failure(400, 'invalid_email', 'Enter a valid email address.');
        const ipBucket = clientIpBucket(request, config);
        const isOtp = route.action === 'auth-otp';
        await rateLimit(isOtp ? otpLimiter : verifyLimiter, `auth:${ipBucket}`);

        const finishVerifiedSession = async ({ user, session, verifiedBk = null, dk = null, deviceCode = deviceCodeFallback }) => {
          if (registryActive) {
            const supabase = client();
            await supabase.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token }).catch(() => {});
            await touchSessionRegistry(supabase, { platform: displayPlatform, deviceCode });
          }

          let stepUpObj = null;
          if (env.STEPUP_KEY) {
            const { proof, claim } = await mintStepUpProof(env.STEPUP_KEY, {
              uid: user.id,
              sid: jwtSessionId(session.access_token),
              purpose: 'recent-sign-in',
              method: 'recent_sign_in',
              platform: displayPlatform,
              nowSeconds,
            });
            stepUpObj = { purpose: 'recent-sign-in', exp: claim.exp, proof };
          }

          if (isNative) {
            if (!currentNativeKid || !nativeKeys?.has(currentNativeKid)) {
              failure(503, 'native_unavailable', 'Native session sealing is not configured.');
            }
            const { envelope } = await sealNativeEnvelope(nativeKeys, currentNativeKid, {
              a: session.access_token,
              r: session.refresh_token,
              u: user.id,
              p: displayPlatform,
              dk,
              bk: verifiedBk,
            }, { nowSeconds });
            nativeSessionHeader = envelope;
            const recommendedClient = resolveRecommendedClientPolicy(env);
            return await finalizeAndReply({
              authenticated: true,
              user,
              emailEnabled,
              journeyVersions,
              minClient: resolveMinClientPolicy(env),
              ...(recommendedClient ? { recommendedClient } : {}),
              ...(stepUpObj ? { stepUp: stepUpObj } : {}),
            }, 200);
          }

          const outCookies = [...sessionCookies(config, session)];
          if (stepUpObj) outCookies.push(stepUpCookie(config, stepUpObj.proof));
          cookies = outCookies;
          return await finalizeAndReply({ authenticated: true, user, emailEnabled, journeyVersions }, 200);
        };

        // OD9(b) fixed App Review sign-in path, restricted strictly to REVIEW_EMAIL. A review
        // address whose secrets are incomplete, malformed or stale (EMAIL_HMAC_KEY rotated
        // without re-deriving REVIEW_CODE_HMAC) fails closed and alerts the owner, rather than
        // rejecting every code or falling through to real OTP mail (config check W6). The
        // path needs AuthGuard, which counts wrong codes across every IP (review S1).
        const review = await reviewPathConfig(env);
        const isReviewAddress = review.email !== null && safeEqual(email, review.email);
        if (isReviewAddress) {
          if (review.state !== 'ready' && review.state !== 'unverified') {
            if (guard.isConfigured()) await guard.recordAlert('review_config_invalid').catch(() => {});
            failure(503, 'email_unavailable', 'Email sign-in is not available for this address right now.');
          }
          if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        }

        // Derive known-device bucket key: web uses HttpOnly device cookie; native requires
        // a valid ECDSA P-256 X-Mythseal-Binding signature against body.bk (never bare key!).
        const existingWebDeviceToken = !isNative ? cookieValue(request, `${config.prefix}device`) : null;
        let deviceKey = null;
        let verifiedNativeBk = null;
        if (isNative && typeof body.bk === 'string' && isValidP256PublicKeyEncoding(body.bk)) {
          const sigHeader = request.headers.get('x-mythseal-binding');
          if (sigHeader) {
            const sigCheck = await verifyDeviceSignature(body.bk, sigHeader, {
              kind: 'binding',
              method: request.method,
              pathAndQuery,
              bodyBytes: rawBytes,
              envelope: null,
              nowSeconds,
            });
            if (sigCheck.valid) verifiedNativeBk = body.bk;
          }
        }

        if (guardBindingPresent) {
          if (!env.EMAIL_HMAC_KEY) throw new AuthGuardUnavailableError();
          if (isNative) {
            deviceKey = verifiedNativeBk ? await hmacSha256Hex(env.EMAIL_HMAC_KEY, verifiedNativeBk) : null;
          } else {
            deviceKey = existingWebDeviceToken ? await hmacSha256Hex(env.EMAIL_HMAC_KEY, existingWebDeviceToken) : null;
          }
        }

        if (isReviewAddress) {
          if (isOtp) {
            // No email is sent, but the address gets the same cooldown and daily cap as any
            // other, so repeating the request does not single it out (review S1).
            const addr = await guard.checkAddressSend(email, deviceKey);
            if (!addr.allowed) {
              failure(addr.status || 429, addr.code || 'rate_limited', 'Please wait before requesting another code.');
            }
            return await finalizeAndReply({ sent: true }, 200);
          }
          if (typeof body.token !== 'string' || !/^\d{6}$/.test(body.token)) {
            failure(400, 'invalid_code', 'Enter the six-digit email code.');
          }
          const windowKey = await reviewWindowKey(review.codeHmac);
          const slot = await guard.reserveReviewAttempt(windowKey);
          if (!slot.allowed) {
            failure(429, 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
          }
          const matched = await matchesReviewCredentials({
            REVIEW_EMAIL: review.email,
            REVIEW_CODE_HMAC: review.codeHmac,
            REVIEW_PASSWORD: env.REVIEW_PASSWORD,
            EMAIL_HMAC_KEY: env.EMAIL_HMAC_KEY,
          }, email, body.token);
          if (!matched) {
            await guard.recordAlert('review_code_failure').catch(() => {});
            if (slot.remaining === 0) {
              await guard.recordAlert('review_lockout').catch(() => {});
              failure(429, 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
            }
            failure(400, 'invalid_code', 'That code is invalid or expired. Request another code.');
          }
          await guard.refundReviewAttempt(windowKey, slot.at).catch(() => {});
          const reviewClient = client();
          const result = await withAuthDeadline(
            reviewClient.auth.signInWithPassword({ email, password: env.REVIEW_PASSWORD }),
            authServiceDown,
          );
          if (result.error) {
            if (result.error.status === 429) failure(429, 'rate_limited', 'Please wait before trying another code.');
            if (authUpstreamDown(result.error) || !result.error.status) authServiceDown();
            // The code was right, so a refusal here means REVIEW_PASSWORD or the review
            // user does not match (config check W6): the owner must fix it.
            await guard.recordAlert('review_config_invalid').catch(() => {});
            failure(503, 'email_unavailable', 'Email sign-in is not available for this address right now.');
          }
          const user = safeUser(result.data?.user);
          if (!result.data?.session) failure(502, 'account_unavailable', 'The sign-in session could not be created.');
          await guard.recordAlert('review_sign_in').catch(() => {});
          const reviewDk = isNative && isValidP256PublicKeyEncoding(body.dk) ? body.dk : null;
          const reviewBk = isNative && isValidP256PublicKeyEncoding(body.bk) ? body.bk : null;
          return await finishVerifiedSession({
            user,
            session: result.data.session,
            verifiedBk: reviewBk,
            dk: reviewDk,
            deviceCode: sanitizeDeviceCode(body.deviceCode, deviceCodeFallback),
          });
        }

        const supabase = client();
        if (isOtp) {
          if (guardBindingPresent) {
            const addr = await guard.checkAddressSend(email, deviceKey);
            if (!addr.allowed) {
              failure(addr.status || 429, addr.code || 'rate_limited', 'Please wait before requesting another code.');
            }
            const glob = await guard.consumeGlobalSend('signin', ipBucket);
            if (!glob.allowed) {
              failure(503, 'email_unavailable', 'Email sign-in is temporarily unavailable. Your local journey is still available.');
            }
          }
          const result = await withAuthDeadline(
            supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }),
            authServiceDown,
          );
          if (result.error) {
            if (result.error.status === 429) failure(429, 'rate_limited', 'Please wait before requesting another code.');
            if (authUpstreamDown(result.error)) authServiceDown();
            failure(503, 'email_unavailable', 'The sign-in email could not be requested. Please retry later.');
          }
          return await finalizeAndReply({ sent: true }, 200);
        }

        if (typeof body.token !== 'string' || !/^\d{6}$/.test(body.token)) {
          failure(400, 'invalid_code', 'Enter the six-digit email code.');
        }
        if (guardBindingPresent) {
          const check = await guard.checkAddressVerify(email, deviceKey);
          if (!check.allowed) {
            failure(check.status || 429, check.code || 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
          }
        }
        const result = await withAuthDeadline(
          supabase.auth.verifyOtp({ email, token: body.token, type: 'email' }),
          authServiceDown,
        );
        if (result.error) {
          if (result.error.status === 429) failure(429, 'rate_limited', 'Please wait before trying another code.');
          if (authUpstreamDown(result.error) || !result.error.status) authServiceDown();
          if (guardBindingPresent) {
            const fail = await guard.recordAddressVerifyFailure(email, deviceKey);
            if (fail.windowClosed && !fail.knownDevice) {
              await guard.recordAlert('address_lockout').catch(() => {});
            }
            if (fail.windowClosed) {
              failure(429, 'code_window_closed', 'Too many wrong attempts. Please request a new code.');
            }
          }
          failure(400, 'invalid_code', 'That code is invalid or expired. Request another code.');
        }
        const user = safeUser(result.data?.user);
        if (!result.data?.session) failure(502, 'account_unavailable', 'The sign-in session could not be created.');

        const dk = isNative && isValidP256PublicKeyEncoding(body.dk) ? body.dk : null;
        // On verify, native client submits dk & bk to seal into the new envelope;
        // record bk as known device in AuthGuard only if it proved possession or after verify.
        const envelopeBk = isNative && isValidP256PublicKeyEncoding(body.bk) ? body.bk : null;
        let newWebDeviceCookie = null;
        if (guardBindingPresent) {
          if (isNative) {
            const nativeDeviceKey = envelopeBk ? await hmacSha256Hex(env.EMAIL_HMAC_KEY, envelopeBk) : null;
            await guard.recordAddressVerifySuccess(email, nativeDeviceKey);
          } else {
            const finalDeviceToken = existingWebDeviceToken || randomBase64Url(24);
            const finalDeviceKey = existingWebDeviceToken ? deviceKey : await hmacSha256Hex(env.EMAIL_HMAC_KEY, finalDeviceToken);
            await guard.recordAddressVerifySuccess(email, finalDeviceKey);
            newWebDeviceCookie = deviceCookie(config, finalDeviceToken);
          }
        }

        const replyResponse = await finishVerifiedSession({
          user,
          session: result.data.session,
          verifiedBk: envelopeBk,
          dk,
          deviceCode: sanitizeDeviceCode(body.deviceCode, deviceCodeFallback),
        });
        if (newWebDeviceCookie) {
          replyResponse.headers.append('Set-Cookie', newWebDeviceCookie);
        }
        return replyResponse;
      }

      // ---- Phase 3: Worker-issued step-up codes & verification (§4.7, §5.4a) ----
      if (route.action === 'step-up-otp') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        if (!REQUESTABLE_STEP_UP_PURPOSES.includes(body.purpose)) {
          failure(400, 'invalid_request', 'A valid step-up purpose is required.');
        }
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        if (!env.STEPUP_KEY || !env.MAILER) failure(503, 'email_unavailable', 'Verification email service is temporarily unavailable.');

        const ipBucket = clientIpBucket(request, config);
        const code = randomSixDigitCode();
        const codeHmac = await computeStepUpCodeHmac(env.STEPUP_KEY, account.user.id, body.purpose, code);
        const issued = await guard.issueStepUpCode(account.user.id, body.purpose, codeHmac);
        if (!issued.allowed) {
          failure(issued.status || 429, issued.code || 'step_up_budget', 'Please wait before requesting another confirmation code.');
        }
        // A code counts against the player's 5/day and the global budget only once its email
        // is handed to the mailer; every failure below gives both back (§5.5).
        let glob;
        try {
          glob = await guard.consumeGlobalSend('stepup', ipBucket);
        } catch (error) {
          await guard.refundStepUpCode(account.user.id, codeHmac).catch(() => {});
          throw error;
        }
        if (!glob.allowed) {
          await guard.refundStepUpCode(account.user.id, codeHmac).catch(() => {});
          failure(503, 'email_unavailable', 'Confirmation emails are temporarily unavailable. Please retry later.');
        }
        try {
          await deliverStepUpMail(env, { to: account.user.email, purpose: body.purpose, code });
        } catch (error) {
          await Promise.allSettled([
            guard.refundStepUpCode(account.user.id, codeHmac),
            Number.isSafeInteger(glob.at) ? guard.refundGlobalSend('stepup', glob.at) : Promise.resolve(),
            guard.recordAlert('step_up_mail_failed'),
          ]);
          throw error;
        }
        return await finalizeAndReply({ sent: true, retryAfter: issued.retryAfter ?? 60 }, 200);
      }

      if (route.action === 'step-up-verify') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        if (!REQUESTABLE_STEP_UP_PURPOSES.includes(body.purpose)) {
          failure(400, 'invalid_request', 'A valid step-up purpose is required.');
        }
        if (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
          failure(400, 'invalid_code', 'Enter the six-digit confirmation code.');
        }
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        if (!env.STEPUP_KEY) failure(503, 'account_unavailable', 'Account confirmation is temporarily unavailable.');

        const codeHmac = await computeStepUpCodeHmac(env.STEPUP_KEY, account.user.id, body.purpose, body.code);
        const verified = await guard.verifyStepUpCode(account.user.id, body.purpose, codeHmac);
        if (!verified.verified) {
          failure(verified.status || 400, verified.code || 'invalid_code', 'That confirmation code is invalid or expired.');
        }
        const { proof, claim } = await mintStepUpProof(env.STEPUP_KEY, {
          uid: account.user.id,
          sid: account.sessionId,
          purpose: body.purpose,
          method: 'email_code',
          platform: account.platform,
          nowSeconds,
        });
        if (isNative) {
          return await finalizeAndReply({ stepUp: { purpose: body.purpose, exp: claim.exp }, proof }, 200);
        }
        cookies = [...cookies, stepUpCookie(config, proof)];
        return await finalizeAndReply({ stepUp: { purpose: body.purpose, exp: claim.exp } }, 200);
      }

      // ---- Phase 3 & 5: Proof-verified account deletion (Web step-up + Native presence/step-up) ----
      if (route.action === 'account-delete') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        if (body.confirm !== 'delete-account' || !isValidRequestId(body.d)) {
          failure(400, 'invalid_request', 'A valid deletion confirmation and request identifier are required.');
        }
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        if (!guard.isConfigured()) throw new AuthGuardUnavailableError();
        // The erasure list is written before the intent closes (§5.5a); without it a restore
        // would bring the account back, so deletion refuses to start (fails closed). The
        // CAP_OFF_ACCOUNT_DELETION kill switch (§7.1) also stops it here.
        if (!deletionConfigured(env)) {
          failure(503, 'deletion_unavailable', 'Account deletion is temporarily unavailable. Please retry later.');
        }

        // Verify either native Secure Enclave presence (dk) OR step-up proof (cookie on web, header on native).
        let verifiedMethod = null;
        if (isNative && account.dk && request.headers.get('x-mythseal-presence')) {
          const presence = await verifyDeviceSignature(
            account.dk,
            request.headers.get('x-mythseal-presence'),
            {
              kind: 'presence',
              method: request.method,
              pathAndQuery,
              bodyBytes: rawBytes,
              envelope: account.rawEnvelope,
              nowSeconds,
            },
          );
          if (presence.valid) {
            verifiedMethod = 'device_presence';
          }
        }
        if (!verifiedMethod) {
          if (!env.STEPUP_KEY) {
            failure(503, 'deletion_unavailable', 'Account deletion is temporarily unavailable. Please retry later.');
          }
          const rawStepUp = isNative
            ? request.headers.get('x-mythseal-step-up')
            : cookieValue(request, `${config.prefix}stepup`);
          const checkedStepUp = await verifyStepUpProof(env.STEPUP_KEY, rawStepUp, {
            uid: account.user.id,
            sid: account.sessionId,
            requiredPurpose: 'delete',
            nowSeconds,
          });
          if (!checkedStepUp.valid) {
            failure(403, 'step_up_required', 'Please confirm your identity before deleting your account.');
          }
          verifiedMethod = checkedStepUp.claim.method;
        }

        const reqHash = await sha256Hex(body.d);
        const intent = await guard.openDeletionIntent({
          uid: account.user.id,
          reqHash,
          platform: account.platform,
          method: verifiedMethod,
        });
        if (!intent.ok) {
          failure(intent.status || 409, intent.code || 'deletion_pending', 'Account deletion is already in progress.');
        }

        const { proof: rpcProof } = await mintRpcDeletionProof(env.RPC_PROOF_KEY, {
          uid: account.user.id,
          reqHash,
          method: verifiedMethod,
          platform: account.platform,
          nowSeconds,
        });

        let result;
        try {
          result = await account.supabase.rpc('mythseal_account_delete', {
            p_proof: rpcProof,
            p_request_hash: reqHash,
          });
        } catch (error) {
          result = { data: null, error: { message: String(error?.message ?? error) } };
        }
        let receipt = result.data?.deleted === true && typeof result.data?.receipt === 'string' ? result.data.receipt : null;
        if (!receipt) {
          // The step-up was checked above and the Worker minted the RPC proof itself, so the
          // RPC refusing it (SQLSTATE 42501) is never something the player can fix by
          // confirming again: it is a Worker/Vault key mismatch, a missing Vault key, clock
          // skew or a privilege fault. Answer 503 (keep d, retry later) and alert the owner.
          if (result.error?.code === '42501') {
            await guard.releaseDeletionIntent(reqHash).catch(() => {});
            const kind = /step-up proof/i.test(String(result.error.message ?? '')) ? 'deletion_proof_rejected' : 'deletion_rpc_refused';
            await guard.recordAlert(kind).catch(() => {});
            failure(503, 'deletion_unavailable', 'Account deletion is temporarily unavailable. Please retry later.');
          }
          // Any other failure may be a lost reply after the transaction committed: the
          // receipt is the truth, so ask for it before giving up.
          let status;
          try {
            status = await account.supabase.rpc('mythseal_deletion_status', { p_request_hash: reqHash });
          } catch {
            status = null;
          }
          if (!status?.error && status?.data?.completed === true && typeof status.data.receipt === 'string') {
            receipt = status.data.receipt;
          } else {
            await guard.releaseDeletionIntent(reqHash).catch(() => {});
            failure(503, 'deletion_unavailable', 'Account deletion could not be completed. Please retry with the same request.');
          }
        }

        // Write sha256(uid) to ERASURE_LIST KV (10-day TTL) BEFORE closing intent (§5.5a).
        // If the write fails, the account is still gone, so the player gets the receipt; the
        // intent keeps the uid for the status route or MythsealOps.recoverIntent to finish,
        // and the owner is alerted now and again once the intent is 7 days old.
        let erasureRecorded = false;
        try {
          const uidHash = await sha256Hex(account.user.id);
          const dateLabel = new Date(nowMs).toISOString().slice(0, 10);
          await env.ERASURE_LIST.put(uidHash, dateLabel, { expirationTtl: ERASURE_LIST_TTL_SECONDS });
          erasureRecorded = true;
        } catch {
          erasureRecorded = false;
        }
        if (erasureRecorded) {
          await guard.closeDeletionIntent(reqHash).catch(() => {});
        } else {
          await guard.releaseDeletionIntent(reqHash).catch(() => {});
          await guard.recordAlert('erasure_write_failed').catch(() => {});
        }

        sessionContext = null;
        if (isNative) nativeSessionHeader = 'cleared';
        else cookies = [...sessionCookies(config), stepUpCookie(config, null)];
        return await finalizeAndReply({ deleted: true, receipt }, 200);
      }

      // ---- Phase 4: Sessions list & revoke (§5.4a) ----
      // Without the registry the list would always be empty, which a player would read as
      // "no other device is signed in" (review C3), so both routes fail closed instead, with
      // accountFeatures.sessions false so the client hides the control. The codes on these
      // config refusals are ones the client already maps (tests/phase6-native-transport).
      if (route.action === 'sessions-list') {
        if (!registryActive) failure(503, 'account_unavailable', 'The device list is not enabled on this server.');
        const account = await authenticate();
        // Register this session first, so the device asking always appears even if it signed
        // in before the registry was on, and honour a §4.6 fallback revocation.
        const touch = await touchSessionRegistry(account.supabase, {
          platform: account.platform,
          deviceCode: deviceCodeFallback,
        });
        if (touch.revoked) {
          await withAuthDeadline(account.supabase.auth.signOut({ scope: 'local' }), () => ({ error: null })).catch(() => {});
          sessionContext = null;
          if (isNative) nativeSessionHeader = 'cleared';
          else cookies = sessionCookies(config);
          failure(401, 'sign_in_required', 'Please sign in again.');
        }
        const res = await account.supabase.rpc('mythseal_session_list');
        if (res.error) {
          if (res.error.code === '42501') failure(401, 'sign_in_required', 'Please sign in again.');
          failIfRpcDown(res);
          failure(503, 'account_unavailable', 'Sessions could not be loaded right now.');
        }
        const sessions = Array.isArray(res.data?.sessions) ? res.data.sessions : [];
        return await finalizeAndReply({ sessions }, 200);
      }

      if (route.action === 'sessions-revoke') {
        const { body, rawBytes } = await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative });
        if (!isValidUuid(body.sessionId)) {
          failure(400, 'invalid_request', 'A valid session identifier is required.');
        }
        if (!registryActive) failure(503, 'account_unavailable', 'The device list is not enabled on this server.');
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        const res = await account.supabase.rpc('mythseal_session_revoke', { p_session_id: body.sessionId });
        if (res.error) {
          if (res.error.code === 'PT404') failure(404, 'not_found', 'Session not found.');
          if (res.error.code === '42501') failure(401, 'sign_in_required', 'Please sign in again.');
          failIfRpcDown(res);
          failure(503, 'account_unavailable', 'The session could not be revoked right now.');
        }
        return await finalizeAndReply({
          revoked: Boolean(res.data?.revoked),
          pending: Boolean(res.data?.pending),
        }, 200);
      }

      // ---- Phase 4: Account data export (§5.3, §5.4a) ----
      if (route.action === 'account-export') {
        // Shelf and session RPCs come from the controls migration (20261212000000).
        if (!controlsActive) failure(503, 'account_unavailable', 'Account export is not enabled on this server.');
        const account = await authenticate();
        await rateLimit(env.ACCOUNT_SENSITIVE, `sensitive:${account.user.id}`);
        // v3 is read whenever its RPC exists, not only while V3 writes are on: a rollback
        // with JOURNEY_V3_ENABLED off must still export a v3 backup the player already has.
        const [v1Res, v3Raw, shelfRes, sessionsRes] = await Promise.all([
          account.supabase.rpc('mythseal_backup_read', {}),
          account.supabase.rpc('mythseal_backup_v3_read', {}),
          account.supabase.rpc('mythseal_shelf_list', {}),
          account.supabase.rpc('mythseal_session_list', {}),
        ]);
        const v3Res = v3Raw.error && !journeyVersions.includes(3) && rpcFunctionMissing(v3Raw)
          ? { data: null, error: null }
          : v3Raw;
        if (v1Res.error || v3Res.error || shelfRes.error || sessionsRes.error) {
          for (const res of [v1Res, v3Res, shelfRes, sessionsRes]) failIfRpcDown(res);
          failure(503, 'account_unavailable', 'Your account export could not be assembled right now.');
        }
        const shelf = await exportShelfItems(account.supabase, Array.isArray(shelfRes.data?.items) ? shelfRes.data.items : []);
        const exportedAt = new Date(nowMs).toISOString();
        const ymd = exportedAt.slice(0, 10).replace(/-/g, '');
        extraHeaders = {
          'Content-Disposition': `attachment; filename="mythseal-account-${ymd}.json"`,
        };
        return await finalizeAndReply({
          format: 'mythseal.account-export',
          version: 1,
          exportedAt,
          account: {
            id: account.user.id,
            email: account.user.email,
            createdAt: account.createdAt,
            lastSignInAt: account.lastSignInAt,
          },
          journeys: {
            1: v1Res.data ?? null,
            3: v3Res.data ?? null,
          },
          shelf,
          sessions: Array.isArray(sessionsRes.data?.sessions) ? sessionsRes.data.sessions : [],
        }, 200);
      }

      // ---- Phase 4: Journey Shelf (v3/shelf on web, shelf on native) ----
      // Every shelf RPC comes from the controls migration (20261212000000).
      if ((route.action === 'shelf-collection' || route.action === 'shelf-item') && !controlsActive) {
        failure(503, 'cloud_unavailable', 'The journey shelf is not enabled on this server.');
      }
      if (route.action === 'shelf-collection') {
        if (request.method === 'GET') {
          const account = await authenticate();
          const res = await account.supabase.rpc('mythseal_shelf_list');
          if (res.error) {
            failIfRpcDown(res);
            failure(503, 'cloud_unavailable', 'Your journey shelf is temporarily unavailable.');
          }
          return await finalizeAndReply({
            items: Array.isArray(res.data?.items) ? res.data.items : [],
            used: Number(res.data?.used ?? 0),
            max: Number(res.data?.max ?? 8388608),
          }, 200);
        }
        // POST shelf
        if (isWriteUpgradeRequired(clientVersionHeader, env, displayPlatform)) {
          failure(426, 'client_upgrade_required', 'Please update the game to back up or shelve journeys.');
        }
        const { body, rawBytes } = await readJsonRequest(request, BACKUP_CURRENT_BODY_LIMIT, config, { isNative });
        if (env.CAP_OFF_BACKUP_WRITES === 'true' || env.CAP_OFF_SHELF_WRITES === 'true') {
          failure(503, 'cloud_unavailable', 'Cloud shelf writes are temporarily paused.');
        }
        if (![1, 3].includes(body.format) || !isValidUuid(body.clientKey) || !['chooser', 'first_sign_in'].includes(body.reason)) {
          failure(400, 'invalid_request', 'A valid shelf format, clientKey, and reason are required.');
        }
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.BACKUP_RATE_LIMIT, `backup:${account.user.id}`);
        let validated;
        try { validated = validateSnapshot(body.snapshot, { version: body.format }); }
        catch { failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.'); }

        const res = await account.supabase.rpc('mythseal_shelf_put', {
          p_format: body.format,
          p_snapshot: validated,
          p_client_key: body.clientKey,
          p_reason: body.reason,
        });
        if (res.error) {
          if (res.error.code === 'MS409') failure(409, 'shelf_full', 'Your journey shelf is full. Restore or discard a shelved copy first.');
          if (res.error.code === '22023') failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.');
          if (res.error.code === '42501') failure(401, 'sign_in_required', 'Please sign in again.');
          failIfRpcDown(res);
          failure(503, 'cloud_unavailable', 'Your journey shelf is temporarily unavailable.');
        }
        return await finalizeAndReply({ id: res.data.id, expiresAt: res.data.expiresAt }, 200);
      }

      if (route.action === 'shelf-item') {
        if (request.method === 'GET') {
          const account = await authenticate();
          const res = await account.supabase.rpc('mythseal_shelf_get', { p_id: route.shelfId });
          if (res.error) {
            if (res.error.code === 'PT404') failure(404, 'not_found', 'Shelved journey not found.');
            failIfRpcDown(res);
            failure(503, 'cloud_unavailable', 'Your journey shelf is temporarily unavailable.');
          }
          return await finalizeAndReply(res.data, 200);
        }
        // DELETE shelf/:id
        if (isWriteUpgradeRequired(clientVersionHeader, env, displayPlatform)) {
          failure(426, 'client_upgrade_required', 'Please update the game to modify shelved journeys.');
        }
        const { rawBytes } = request.headers.get('content-type')
          ? await readJsonRequest(request, AUTH_BODY_LIMIT, config, { isNative })
          : { rawBytes: new Uint8Array(0) };
        if (!isNative && request.headers.get('origin') !== config.origin) {
          failure(403, 'origin_rejected', 'The request origin was rejected.');
        }
        if (env.CAP_OFF_BACKUP_WRITES === 'true' || env.CAP_OFF_SHELF_WRITES === 'true') {
          failure(503, 'cloud_unavailable', 'Cloud shelf writes are temporarily paused.');
        }
        const account = await authenticate({ rawBodyBytes: rawBytes });
        await rateLimit(env.BACKUP_RATE_LIMIT, `backup:${account.user.id}`);
        const res = await account.supabase.rpc('mythseal_shelf_delete', { p_id: route.shelfId });
        if (res.error) {
          if (res.error.code === 'PT404') failure(404, 'not_found', 'Shelved journey not found.');
          failIfRpcDown(res);
          failure(503, 'cloud_unavailable', 'Your journey shelf is temporarily unavailable.');
        }
        return await finalizeAndReply({ deleted: true }, 200);
      }

      // ---- Cloud Journey Backup / Restore / Tombstone (Web v1/v2/v3 + Native ?format=1|3) ----
      let journeyVersion = route.journeyVersion;
      if (isNative) {
        const formatParam = url.searchParams.get('format');
        if (formatParam === '1') journeyVersion = 1;
        else if (formatParam === '3') journeyVersion = 3;
        else failure(400, 'invalid_request', 'Specify format=1 or format=3.');
        if (request.method !== 'GET' && journeyVersion !== 3) {
          failure(400, 'invalid_request', 'Native journey writes require format=3.');
        }
      }
      if (journeyVersion > 1 && !journeyVersions.includes(journeyVersion)) {
        failure(426, 'journey_version_unsupported', 'This journey version is not available for cloud backup yet.');
      }

      let body;
      let rawBytes = new Uint8Array(0);
      if (request.method !== 'GET') {
        if (isWriteUpgradeRequired(clientVersionHeader, env, displayPlatform)) {
          failure(426, 'client_upgrade_required', 'Please update the game to back up your journey. Reads and restores remain available.');
        }
        const parsed = await readJsonRequest(
          request,
          request.method === 'PUT' ? (journeyVersion > 1 ? BACKUP_CURRENT_BODY_LIMIT : BACKUP_BODY_LIMIT) : AUTH_BODY_LIMIT,
          config,
          { isNative },
        );
        body = parsed.body;
        rawBytes = parsed.rawBytes;
        if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 || body.expectedRevision >= Number.MAX_SAFE_INTEGER) {
          failure(400, 'invalid_revision', 'A valid cloud revision is required.');
        }
        if (env.CAP_OFF_BACKUP_WRITES === 'true') {
          failure(503, 'cloud_unavailable', 'Cloud backup writes are temporarily paused. Your local journey and restores are unaffected.');
        }
        // Refresh margin (§4.5): for clients announcing Mythseal-Client (both web and native),
        // request a refresh before writing so a slow upload cannot lose a rotated token pair.
        // The margin scales with the token's lifetime (config check U4).
        if (clientVersionHeader) {
          let accessForMargin = null;
          if (isNative) {
            const rawEnv = extractNativeEnvelope(request);
            if (rawEnv) {
              const peek = await unsealNativeEnvelope(nativeKeys, rawEnv, { nowSeconds });
              if (peek.valid) accessForMargin = peek.payload.a;
            }
          } else {
            accessForMargin = cookieValue(request, `${config.prefix}access`);
          }
          if (accessForMargin && accessTokenRefreshDue(accessForMargin, nowSeconds)) {
            failure(401, 'session_refresh_required', 'Refresh the session before retrying this backup write.');
          }
        }
      }

      const account = await authenticate({ rawBodyBytes: rawBytes });
      // Stale-tab / stale-session guard, never an ownership selector.
      if (request.headers.get('x-mythseal-account') !== account.user.id) {
        failure(401, 'account_changed', 'The account changed in another tab. Sign in again before changing your journey.');
      }
      if (request.method !== 'GET') await rateLimit(env.BACKUP_RATE_LIMIT, `backup:${account.user.id}`);
      if (request.method === 'PUT') {
        if (account.createdAt && body.snapshot && typeof body.snapshot === 'object') {
          const createdMs = Date.parse(account.createdAt);
          if (Number.isFinite(createdMs) && nowMs - createdMs < NEW_ACCOUNT_AGE_MS) {
            if (TEXT_ENCODER.encode(JSON.stringify(body.snapshot)).byteLength > NEW_ACCOUNT_SNAPSHOT_LIMIT) {
              failure(413, 'request_too_large', 'The journey snapshot exceeds the 1 MiB new-account limit.');
            }
          }
        }
        try { body.snapshot = validateSnapshot(body.snapshot, { version: journeyVersion }); }
        catch { failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.'); }
      }

      const operation = { GET: 'read', PUT: 'write', DELETE: 'delete' }[request.method];
      const useWriterReplace = request.method === 'PUT' && journeyVersion === 3 && controlsActive;
      const rpcName = useWriterReplace
        ? 'mythseal_backup_v3_replace'
        : `mythseal_backup_${journeyVersion > 1 ? `v${journeyVersion}_` : ''}${operation}`;
      const parameters = useWriterReplace
        ? {
            p_expected_revision: body.expectedRevision,
            p_snapshot: body.snapshot,
            p_writer_platform: account.platform,
            p_writer_code: sanitizeDeviceCode(body.deviceCode, deviceCodeFallback),
          }
        : request.method === 'PUT'
          ? { p_expected_revision: body.expectedRevision, p_snapshot: body.snapshot }
          : request.method === 'DELETE'
            ? { p_expected_revision: body.expectedRevision }
            : {};

      const result = await account.supabase.rpc(rpcName, parameters);
      if (result.error) {
        // Mapped SQLSTATEs first: PostgREST answers 40001 (serialization failure) with a 500.
        if (result.error.code === 'MS409') failure(409, 'shelf_full', 'Your journey shelf is full. Restore or discard a shelved copy first.');
        if (result.error.code === 'PT409' || result.error.code === '40001') failure(409, 'revision_conflict', 'Your cloud journey changed. Load its current version before saving again.');
        if (result.error.code === '22023') failure(400, 'invalid_snapshot', 'The journey snapshot is invalid or too large.');
        if (result.error.code === '42501') failure(401, 'sign_in_required', 'Please sign in again.');
        failIfRpcDown(result);
        failure(503, 'cloud_unavailable', 'Your cloud journey is temporarily unavailable.');
      }
      const backup = result.data;
      if (backup !== null) {
        if (!backup || !Number.isSafeInteger(backup.revision) || backup.revision < 1 || typeof backup.updatedAt !== 'string') {
          failure(502, 'cloud_unavailable', 'The cloud journey response was invalid.');
        }
        if (backup.snapshot !== null) {
          try { validateSnapshot(backup.snapshot, { version: journeyVersion }); }
          catch { failure(502, 'cloud_unavailable', 'The cloud journey response was invalid.'); }
        }
      } else if (request.method !== 'GET') {
        failure(502, 'cloud_unavailable', 'The cloud change could not be confirmed.');
      }
      if (request.method === 'PUT' && backup.snapshot === null) failure(502, 'cloud_unavailable', 'The cloud save could not be confirmed.');
      if (request.method === 'DELETE' && backup.snapshot !== null) failure(502, 'cloud_unavailable', 'The cloud deletion could not be confirmed.');

      // Phase 4 format-skew check (§5.4): include formatsWithData on GET journey for Phase 4+ / native clients.
      let formatsWithData = undefined;
      if (request.method === 'GET' && controlsActive) {
        const fmtRes = await account.supabase.rpc('mythseal_backup_formats', {});
        if (!fmtRes.error && Array.isArray(fmtRes.data)) {
          formatsWithData = fmtRes.data;
        }
      }

      return await finalizeAndReply({
        backup: backup?.snapshot === null ? null : backup,
        revision: backup?.revision ?? 0,
        ...(formatsWithData !== undefined ? { formatsWithData } : {}),
      }, 200);
    } catch (error) {
      if (error instanceof AuthGuardUnavailableError) {
        return await finalizeAndReply({ error: { code: 'guard_unavailable', message: 'The request could not be processed right now. Please retry later.' } }, 503);
      }
      const problem = error instanceof ApiError ? error : new ApiError(503, 'account_unavailable', 'The account service is temporarily unavailable.');
      return await finalizeAndReply({ error: { code: problem.code, message: problem.message } }, problem.status);
    } finally {
      unsubscribe();
    }
  };
}

function isLedgerPath(pathname) {
  return (
    pathname === '/api/v1/ledger' ||
    pathname.startsWith('/api/v1/ledger/') ||
    pathname === '/api/native/v1/ledger' ||
    pathname.startsWith('/api/native/v1/ledger/')
  );
}

function isNativeLedgerPath(pathname) {
  return pathname === '/api/native/v1/ledger' || pathname.startsWith('/api/native/v1/ledger/');
}

function createLazyTradingHandler() {
  let handlerPromise = null;
  return async function handleLazyTrading(request, env = {}, ctx = null) {
    // Fast-path fail closed while Trading Post is off so live apex cold starts never evaluate pg/viem/engines.
    if (env?.MARKET_BETA_ENABLED !== 'true') {
      const pathname = new URL(request.url).pathname;
      const isNative = isNativeLedgerPath(pathname);
      const originCheck = isNative ? checkNativeOrigin(request, env) : { present: false, allowed: true, origin: null };
      const nativeOrigin = originCheck.allowed ? originCheck.origin : null;
      const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Resource-Policy': nativeOrigin ? 'cross-origin' : 'same-origin',
      });
      if (nativeOrigin) applyNativeCorsHeaders(headers, nativeOrigin);
      return new Response(
        JSON.stringify({
          error: { code: 'MARKET_BETA_DISABLED', message: 'Trading Post is disabled in this environment.' },
        }),
        { status: 503, headers },
      );
    }
    if (!handlerPromise) {
      handlerPromise = import('./trading-worker.mjs')
        .then(({ createWorkersTradingHandler }) => createWorkersTradingHandler())
        .catch(err => {
          handlerPromise = null;
          throw err;
        });
    }
    const handler = await handlerPromise;
    return handler(request, env, ctx);
  };
}

export function createWorkerFetch({
  accountHandler = createAccountHandler(),
  tradingHandler = createLazyTradingHandler(),
} = {}) {
  return async function fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (isLedgerPath(pathname)) return tradingHandler(request, env, ctx);
    if (pathname.startsWith('/api/')) return accountHandler(request, env, ctx);
    return env.ASSETS.fetch(request);
  };
}

const handleAccount = createAccountHandler();
const handleTrading = createLazyTradingHandler();
export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (isLedgerPath(pathname)) return handleTrading(request, env, ctx);
    if (pathname.startsWith('/api/')) return handleAccount(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
