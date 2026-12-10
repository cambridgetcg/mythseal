/** Web-only authoritative ledger & T0 off-chain trading HTTP boundary (/api/v1/ledger/*).
 * Opt-in behind env.LEDGER_ENABLED === 'true'; strictly excluded from dist/ store bundles.
 * Actor identity ALWAYS comes from the verified session authenticator, never request body fields. */
import { assertNotUntrustedClientSave, LedgerError } from './authoritative-ledger.mjs';
import {
  assertPresetProfileBio,
  assertPresetTradeNote,
  assertPresetTraderHandle,
  MarketError,
  PLATFORMS,
} from '../market-core.mjs';

const MAX_BODY_BYTES = 16 * 1024;
export const MAX_LEDGER_BODY_BYTES = MAX_BODY_BYTES;
const DEFAULT_REVIEW_COIN_CAP = 500;
const DB_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ECONNRESET',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ERR_SOCKET_CLOSED',
  'UND_ERR_CONNECT_TIMEOUT',
  '57P01',
  '57P02',
  '57P03',
  'TRADING_DB_UNAVAILABLE',
]);
const PG_CONNECTION_CLASS_RE = /^08[0-9A-Z]{3}$/i;
const DB_UNAVAILABLE_MESSAGE_RE =
  /connection terminated|connection refused|timeout exceeded when trying to connect|connection timeout|connect etimedout|connect econnrefused|client has encountered a connection error|terminating connection due to administrator command|the database system is (?:starting|shutting) (?:up|down)|socket hang up|socket closed unexpectedly/i;

/** Returns true for pg/Hyperdrive/socket connection, shutdown, and timeout errors (mapped to 503 TRADING_DB_UNAVAILABLE). */
export function isDatabaseUnavailableError(err, visited = new Set()) {
  if (!err || typeof err !== 'object' || visited.has(err)) return false;
  visited.add(err);
  const code = typeof err.code === 'string' ? err.code.trim() : '';
  if (code && (DB_UNAVAILABLE_CODES.has(code) || PG_CONNECTION_CLASS_RE.test(code))) return true;
  const errno = typeof err.errno === 'string' ? err.errno.trim() : '';
  if (errno && DB_UNAVAILABLE_CODES.has(errno)) return true;
  const message = typeof err.message === 'string' ? err.message : '';
  if (message && DB_UNAVAILABLE_MESSAGE_RE.test(message)) return true;
  if (err.cause && isDatabaseUnavailableError(err.cause, visited)) return true;
  if (Array.isArray(err.errors)) {
    for (const nested of err.errors) {
      if (isDatabaseUnavailableError(nested, visited)) return true;
    }
  }
  return false;
}

export class BodyTooLargeError extends LedgerError {
  constructor(maxBytes = MAX_BODY_BYTES) {
    super('REQUEST_TOO_LARGE', `Request exceeds ${Math.round(maxBytes / 1024)} KiB ledger limit.`, 413);
    this.name = 'BodyTooLargeError';
  }
}

export function assertContentLengthWithinLimit(request, maxBytes = MAX_BODY_BYTES) {
  const rawLength = request.headers.get('content-length');
  if (rawLength !== null) {
    const trimmed = rawLength.trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) > maxBytes) {
      throw new BodyTooLargeError(maxBytes);
    }
  }
}

/** Reads a request body as a bounded Uint8Array, stopping and cancelling the stream once maxBytes is exceeded. */
export async function readBoundedBodyBytes(request, maxBytes = MAX_BODY_BYTES) {
  assertContentLengthWithinLimit(request, maxBytes);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new BodyTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const rawBytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    rawBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return rawBytes;
}
export const DEFAULT_MARKET_EVENTS_RETRY_SECONDS = 15;
const MIN_EVENTS_RETRY_SECONDS = 5;
const MAX_EVENTS_RETRY_SECONDS = 300;
const CURSOR_RE = /^(?:0|[1-9][0-9]{0,15})$/;
const TEXT_ENCODER = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_ANYWHERE_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const UUID_GLOBAL_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const INTERNAL_ID_KEYS = new Set([
  'sellerId',
  'buyerId',
  'seekerId',
  'proposerId',
  'creatorId',
  'redeemerId',
  'accountId',
  'ownerId',
  'originalOwnerId',
  'previousOwnerId',
  'newOwnerId',
  'actorId',
  'recipientId',
  'counterpartyId',
  'blockerId',
  'blockedUserId',
  'reporterId',
  'playerId',
  'userId',
  'to',
]);
const DROPPED = Symbol('dropped');

/**
 * Decision 10 (a), owner 2026-12-09: the Trading Post is held in the EU and EEA until a representative is
 * appointed. ISO 3166-1 alpha-2 codes: the 27 EU member states, the three other EEA states (IS, LI, NO), and the
 * EU territories that geolocation may report under their own code (Åland, the French outermost regions and
 * Saint-Martin). This is the only list; tests/trading-rules-v070.test.mjs pins it. No legal view was checked.
 */
export const TRADING_REGION_HOLD_COUNTRIES = Object.freeze([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU',
  'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  'IS', 'LI', 'NO',
  'AX', 'GF', 'GP', 'MF', 'MQ', 'RE', 'YT',
]);
const REGION_HOLD_SET = new Set(TRADING_REGION_HOLD_COUNTRIES);
// Cloudflare reports XX when it has no country and T1 for Tor; both count as unknown.
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1']);

function normalizeCountry(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{2}$/.test(code) && !UNKNOWN_COUNTRY_CODES.has(code) ? code : null;
}

/**
 * The request's country: Cloudflare's request.cf.country on Workers, otherwise the header named by
 * TRADING_COUNTRY_HEADER, which a Node host sets only when its own proxy writes that header (for example
 * cf-ipcountry behind Cloudflare). A client-sent header is never read unless the deployment names it.
 */
export function resolveRequestCountry(request, env = {}) {
  const fromCf = normalizeCountry(request?.cf?.country);
  if (fromCf) return fromCf;
  const headerName = typeof env?.TRADING_COUNTRY_HEADER === 'string' ? env.TRADING_COUNTRY_HEADER.trim() : '';
  if (headerName) return normalizeCountry(request?.headers?.get?.(headerName));
  return null;
}

/**
 * Refuses trade writes and the daily claim from the EU/EEA with 451 REGION_HOLD. An unknown country is allowed
 * unless TRADING_REGION_FAIL_CLOSED="true". Reads, cancellations and withdrawals stay open.
 */
export function assertTradingRegion(country, env = {}) {
  if (country && REGION_HOLD_SET.has(country)) {
    throw new LedgerError(
      'REGION_HOLD',
      'The Trading Post is not yet open in the EU and EEA. Your cards and coins stay safe, and browsing still works.',
      451,
    );
  }
  if (!country && env?.TRADING_REGION_FAIL_CLOSED === 'true') {
    throw new LedgerError(
      'REGION_HOLD',
      'The Trading Post could not confirm your region, so trading is paused for this request.',
      451,
    );
  }
}

function stripValue(value) {
  if (typeof value === 'string') return UUID_ANYWHERE_RE.test(value) ? DROPPED : value;
  if (Array.isArray(value)) return value.map(stripValue).filter(v => v !== DROPPED);
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (INTERNAL_ID_KEYS.has(k)) continue;
    const cleaned = stripValue(v);
    if (cleaned !== DROPPED) out[k] = cleaned;
  }
  return out;
}

/**
 * Strips internal identifiers from every ledger response (Phase T Gate LG2, review T2). Named id keys
 * go first; then any string that still contains a UUID is dropped, so neither an auth.users id nor a
 * ledger player_id can reach a client through a field this list does not know about.
 */
export function stripInternalIds(value) {
  const cleaned = stripValue(value);
  return cleaned === DROPPED ? null : cleaned;
}

/** Derives platform strictly from the authenticated door/session, never from request body (Phase T Gate LG3). */
function deriveSessionPlatform(user) {
  return typeof user?.platform === 'string' && PLATFORMS.includes(user.platform) ? user.platform : 'web';
}

function isLocalDevelopmentOrigin(env) {
  if (env?.ALLOW_INSECURE_LOCAL_AUTH !== 'true') return false;
  try {
    const origin = new URL(env.APP_ORIGIN);
    return origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  } catch {
    return false;
  }
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function sha256Bytes(text) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compares a verified session email with REVIEW_EMAIL through SHA-256 digests in constant time. */
async function reviewEmailMatches(sessionEmail, reviewEmail) {
  const candidate = normalizeEmail(sessionEmail);
  if (!candidate || !reviewEmail) return false;
  const [a, b] = await Promise.all([sha256Bytes(candidate), sha256Bytes(reviewEmail)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Resolves the OD9 / G-T App Review trading sandbox (review T3).
 *
 * The reviewer is identified by the verified session email matching REVIEW_EMAIL, the same address the
 * review sign-in uses, so re-creating the review account (a new auth UUID) cannot escape the sandbox.
 * Every ledger account that identity touches is flagged review_sandbox in the ledger and stays flagged.
 * REVIEW_TRADER_USER_ID is still honoured as an extra reviewer id but is never needed.
 *
 * Fail-closed rules:
 *  - trade writes return 503 REVIEW_SANDBOX_UNCONFIGURED unless REVIEW_EMAIL is set, the deployment
 *    declares REVIEW_TRADING_SANDBOX="off" (no App Review account here), or it is a loopback dev origin;
 *  - a reviewer or flagged account trades only with REVIEW_TRADER_COUNTERPARTY_ID under
 *    REVIEW_TRADER_COIN_CAP, and gets 503 REVIEW_SANDBOX_MISCONFIGURED when that counterparty is missing,
 *    invalid, has no ledger account or is itself flagged;
 *  - REVIEW_TRADING_SANDBOX="off" never switches off a configured REVIEW_EMAIL or an existing flag.
 */
function resolveReviewSandbox(env) {
  const reviewEmail = normalizeEmail(env?.REVIEW_EMAIL);
  const legacyRaw = typeof env?.REVIEW_TRADER_USER_ID === 'string' ? env.REVIEW_TRADER_USER_ID.trim().toLowerCase() : '';
  const legacyReviewerId = UUID_RE.test(legacyRaw) ? legacyRaw : '';
  const counterpartyRaw =
    typeof env?.REVIEW_TRADER_COUNTERPARTY_ID === 'string' ? env.REVIEW_TRADER_COUNTERPARTY_ID.trim().toLowerCase() : '';
  const counterpartyId = UUID_RE.test(counterpartyRaw) ? counterpartyRaw : '';
  const rawCap = env?.REVIEW_TRADER_COIN_CAP;
  const coinCap = rawCap === undefined || rawCap === '' ? DEFAULT_REVIEW_COIN_CAP : Number(rawCap);
  const declaredOff = String(env?.REVIEW_TRADING_SANDBOX ?? '').trim().toLowerCase() === 'off';
  const identityConfigured = Boolean(reviewEmail || legacyReviewerId);
  return {
    reviewEmail,
    legacyReviewerId,
    counterpartyId,
    coinCap,
    identityConfigured,
    unconfigured: !reviewEmail && !declaredOff && !isLocalDevelopmentOrigin(env),
    misconfigured:
      !counterpartyId || counterpartyId === legacyReviewerId || !Number.isSafeInteger(coinCap) || coinCap < 0,
  };
}

async function safePublicId(market, accountId) {
  try {
    return (await market.getPublicId(accountId)) ?? null;
  } catch {
    return null;
  }
}

/** Builds the per-request review context lazily, so routes that never trade pay nothing for it. */
function createReviewContext({ sandbox, market, actorId = null, user = null }) {
  let pending = null;
  return () => {
    pending ??= (async () => {
      const actorKey = typeof actorId === 'string' ? actorId.trim().toLowerCase() : '';
      const byIdentity =
        Boolean(actorKey) &&
        ((sandbox.legacyReviewerId && actorKey === sandbox.legacyReviewerId) ||
          (await reviewEmailMatches(user?.email, sandbox.reviewEmail)));
      const actorIsCounterparty = Boolean(sandbox.counterpartyId) && actorKey === sandbox.counterpartyId;
      const supported =
        Boolean(market) &&
        typeof market.getPublicId === 'function' &&
        typeof market.listReviewSandboxPublicIds === 'function' &&
        typeof market.markReviewSandbox === 'function';
      if (!supported) {
        return { supported, byIdentity, actorIsReviewer: byIdentity, actorIsCounterparty, flagged: new Set() };
      }
      if (byIdentity) await market.markReviewSandbox(actorId);
      const [flaggedList, actorPublicId, counterpartyPublicId] = await Promise.all([
        market.listReviewSandboxPublicIds(),
        actorKey ? safePublicId(market, actorId) : null,
        sandbox.counterpartyId ? safePublicId(market, sandbox.counterpartyId) : null,
      ]);
      const flagged = new Set(flaggedList);
      return {
        supported,
        byIdentity,
        actorIsReviewer: byIdentity || (actorPublicId !== null && flagged.has(actorPublicId)),
        actorIsCounterparty,
        actorPublicId,
        counterpartyPublicId,
        counterpartyUsable: !sandbox.misconfigured && Boolean(counterpartyPublicId) && !flagged.has(counterpartyPublicId),
        flagged,
      };
    })();
    return pending;
  };
}

function partyOf(target, role = 'owner') {
  if (!target) return null;
  return role === 'counterparty'
    ? { publicId: target.counterpartyPublicId ?? null, reviewSandbox: Boolean(target.counterpartyReviewSandbox) }
    : { publicId: target.ownerPublicId ?? null, reviewSandbox: Boolean(target.ownerReviewSandbox) };
}

async function assertReviewSandboxTrade({ sandbox, getReviewContext, party = null, coins = 0 }) {
  if (sandbox.unconfigured) {
    throw new LedgerError(
      'REVIEW_SANDBOX_UNCONFIGURED',
      'Trading is closed until the App Review sandbox is configured (REVIEW_EMAIL) or declared off for this deployment.',
      503,
    );
  }
  const ctx = await getReviewContext();
  if (!ctx.supported) {
    if (sandbox.identityConfigured) {
      throw new LedgerError('REVIEW_SANDBOX_UNAVAILABLE', 'This market engine cannot enforce the App Review sandbox.', 503);
    }
    return;
  }
  const partyIsReviewer = Boolean(party && (party.reviewSandbox || (party.publicId && ctx.flagged.has(party.publicId))));
  if (!ctx.actorIsReviewer && !partyIsReviewer) return;
  if (!ctx.counterpartyUsable) {
    throw new LedgerError(
      'REVIEW_SANDBOX_MISCONFIGURED',
      'App Review trading sandbox requires a distinct configured counterparty and valid coin cap.',
      503,
    );
  }
  if (ctx.actorIsReviewer && party && party.publicId !== ctx.counterpartyPublicId) {
    throw new LedgerError(
      'REVIEW_COUNTERPARTY_REQUIRED',
      'Review accounts may only trade with the designated review counterparty.',
      403,
    );
  }
  if (partyIsReviewer && !ctx.actorIsCounterparty) {
    throw new LedgerError(
      'REVIEW_COUNTERPARTY_REQUIRED',
      'Only the designated review counterparty may trade with this review listing.',
      403,
    );
  }
  if (Number(coins || 0) > sandbox.coinCap) {
    throw new LedgerError(
      'REVIEW_COIN_CAP_EXCEEDED',
      `Review trading is capped at ${sandbox.coinCap} coins per transaction.`,
      403,
    );
  }
}

// Same codes the market engines raise for an unknown target, so clients see one error either way.
const UNKNOWN_TRADE_TARGET = {
  listingId: ['UNKNOWN_LISTING', 'Unknown listing.'],
  barterId: ['UNKNOWN_BARTER', 'Unknown barter offer.'],
  wantOrderId: ['UNKNOWN_WANT', 'Unknown want order.'],
  friendCode: ['UNKNOWN_CODE', 'Friend trade code not found.'],
};

/**
 * OD9 guard for a trade on an existing listing, barter, want order or friend code. The target is read in
 * its own transaction before the trade runs in a later one, so a target that is missing at check time is
 * refused (404) rather than waved through: ids are sequential, and a target created in between would
 * otherwise trade with no counterparty or coin-cap check. A target's owner, proposer, seeker or creator
 * and its coins never change after creation, and the review flag only ever turns on, so a target that
 * passes here still passes when the trade runs.
 */
async function assertTargetedTrade({ sandbox, getReviewContext, market, query, role = 'owner', coins = null }) {
  if (sandbox.unconfigured) {
    // Same refusal assertReviewSandboxTrade gives, before any lookup.
    await assertReviewSandboxTrade({ sandbox, getReviewContext });
  }
  if (typeof market.getTradeTargetMeta !== 'function') {
    throw new LedgerError('REVIEW_SANDBOX_UNAVAILABLE', 'This market engine cannot enforce the App Review sandbox.', 503);
  }
  const target = await market.getTradeTargetMeta(query);
  if (!target) {
    const [code, message] = UNKNOWN_TRADE_TARGET[Object.keys(query)[0]] ?? ['UNKNOWN_TARGET', 'Unknown trade target.'];
    throw new LedgerError(code, message, 404);
  }
  await assertReviewSandboxTrade({
    sandbox,
    getReviewContext,
    party: partyOf(target, role),
    coins: coins ?? target.coins ?? 0,
  });
  return target;
}

/** Hides review-sandboxed traders' items from everyone but the counterparty; reviewers see only the counterparty. */
async function filterSandboxPublicItems(items, { sandbox, getReviewContext, ownerField }) {
  if (!Array.isArray(items) || !items.length) return items;
  const ctx = await getReviewContext();
  if (!ctx.supported) return sandbox.identityConfigured ? [] : items;
  if (ctx.actorIsReviewer) {
    if (!ctx.counterpartyUsable) return [];
    const allowed = new Set([ctx.actorPublicId, ctx.counterpartyPublicId].filter(Boolean));
    return items.filter(item => allowed.has(item?.[ownerField]));
  }
  if (ctx.actorIsCounterparty || !ctx.flagged.size) return items;
  return items.filter(item => !ctx.flagged.has(item?.[ownerField]));
}

/** Error details carry only numbers and timestamps (time remaining, next claim); anything else is dropped. */
function publicErrorDetails(details) {
  const out = {};
  if (!details || typeof details !== 'object') return out;
  for (const [key, value] of Object.entries(details)) {
    if (['code', 'message'].includes(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) out[key] = value;
  }
  return out;
}

function jsonReply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

/** Every successful ledger response passes through stripInternalIds (LG2, review T2). */
function publicReply(body, status = 200) {
  return jsonReply(stripInternalIds(body), status);
}

function checkOrigin(request, env) {
  let allowed;
  try {
    allowed = new URL(env?.APP_ORIGIN);
  } catch {
    throw new LedgerError('LEDGER_UNAVAILABLE', 'Ledger origin is not configured.', 503);
  }
  const local =
    env?.ALLOW_INSECURE_LOCAL_AUTH === 'true' &&
    allowed.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(allowed.hostname);
  if (allowed.origin !== env.APP_ORIGIN || (!local && allowed.protocol !== 'https:')) {
    throw new LedgerError('LEDGER_UNAVAILABLE', 'Ledger origin is not configured.', 503);
  }
  const reqOrigin = new URL(request.url).origin;
  if (reqOrigin !== allowed.origin) {
    throw new LedgerError('ORIGIN_REJECTED', 'Use the configured game origin.', 403);
  }
  if (request.method !== 'GET') {
    if (request.headers.get('origin') !== allowed.origin) {
      throw new LedgerError('ORIGIN_REJECTED', 'Cross-origin ledger mutation rejected.', 403);
    }
  }
  return allowed.origin;
}

async function readJsonObject(request) {
  const ct = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') {
    throw new LedgerError('JSON_REQUIRED', 'Send Content-Type: application/json.', 415);
  }
  const rawBytes = await readBoundedBodyBytes(request, MAX_BODY_BYTES);
  let parsed;
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
    parsed = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    throw new LedgerError('INVALID_JSON', 'Request body must be valid JSON.', 400);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LedgerError('INVALID_JSON', 'Request body must be a JSON object.', 400);
  }
  assertNotUntrustedClientSave(parsed);
  if (Object.hasOwn(parsed, 'actorId') || Object.hasOwn(parsed, 'playerId') || Object.hasOwn(parsed, 'ownerId')) {
    throw new LedgerError(
      'UNTRUSTED_IDENTITY_FIELD',
      'Caller-supplied actorId/playerId/ownerId fields are rejected; identity comes solely from the verified session.',
      400,
    );
  }
  return parsed;
}

function requireIdempotencyKey(request) {
  const key = request.headers.get('idempotency-key')?.trim();
  if (!key || key.length > 128) {
    throw new LedgerError('MISSING_IDEMPOTENCY_KEY', 'Provide an Idempotency-Key header (1..128 chars).', 400);
  }
  return key;
}

function parseEventCursor(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const trimmed = String(raw).trim();
  if (!trimmed) return 0;
  if (!CURSOR_RE.test(trimmed)) {
    throw new LedgerError('INVALID_CURSOR', 'Query parameter "after" must be a non-negative integer cursor.', 400);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new LedgerError('INVALID_CURSOR', 'Query parameter "after" must be a non-negative integer cursor.', 400);
  }
  return value;
}

function resolveEventsRetryAfterSeconds(env = {}) {
  const raw = env?.MARKET_EVENTS_POLL_SECONDS;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_MARKET_EVENTS_RETRY_SECONDS;
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return DEFAULT_MARKET_EVENTS_RETRY_SECONDS;
  return Math.max(MIN_EVENTS_RETRY_SECONDS, Math.min(MAX_EVENTS_RETRY_SECONDS, n));
}

/**
 * Creates a same-origin Request -> Response handler for `/api/v1/ledger/*`.
 * @param {object} deps
 * @param {object} deps.ledger - PostgresAuthoritativeLedger or AuthoritativeLedger instance
 * @param {(request: Request, env: object) => Promise<{id: string} | null>} deps.authenticate
 */
export function createLedgerHandler({
  ledger,
  market = null,
  authenticate,
  allowNativeOrigin = false,
  resolveCountry = resolveRequestCountry,
}) {
  if (!ledger) throw new TypeError('createLedgerHandler requires a ledger instance.');
  if (typeof authenticate !== 'function') throw new TypeError('createLedgerHandler requires an authenticate function.');
  if (typeof resolveCountry !== 'function') throw new TypeError('createLedgerHandler resolveCountry must be a function.');

  return async function handleLedger(request, env = {}) {
    try {
      if (env.LEDGER_ENABLED !== 'true') {
        throw new LedgerError('LEDGER_DISABLED', 'Authoritative online ledger is disabled in this environment.', 503);
      }
      const allowedOrigin = allowNativeOrigin ? (env.APP_ORIGIN || new URL(request.url).origin) : checkOrigin(request, env);
      const sandbox = resolveReviewSandbox(env);
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method.toUpperCase();

      // Public read-only open listings projection (LG2: zero auth UUIDs exposed; hides OD9 review listings).
      if (method === 'GET' && path === '/api/v1/ledger/listings') {
        const limit = Number(url.searchParams.get('limit') ?? 50);
        const listings =
          typeof ledger.listOpenListings === 'function'
            ? await ledger.listOpenListings({ limit })
            : [...ledger.listings.values()].filter(l => l.status === 'open').slice(0, limit);
        const stripped = stripInternalIds(listings);
        const visible = await filterSandboxPublicItems(stripped, {
          sandbox,
          getReviewContext: createReviewContext({ sandbox, market }),
          ownerField: 'sellerPublicId',
        });
        return publicReply({ listings: visible }, 200);
      }

      const user = await authenticate(request, env);
      if (!user || typeof user.id !== 'string' || !user.id.trim()) {
        throw new LedgerError('UNAUTHORIZED', 'Verified session sign-in is required.', 401);
      }
      const actorId = user.id;
      const sessionPlatform = deriveSessionPlatform(user);
      const getReviewContext = createReviewContext({ sandbox, market, actorId, user });
      // Decision 10 (a): called first in every trade write and in the daily claim; reads never call it.
      const holdTradingRegion = () => assertTradingRegion(resolveCountry(request, env), env);

      if (method === 'GET' && path === '/api/v1/ledger/account') {
        const snapshot = await ledger.getAccountSnapshot(actorId);
        return publicReply(snapshot, 200);
      }

      if (method === 'POST' && path === '/api/v1/ledger/starter') {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.grantStarterRoster({ actorId, idempotencyKey, payload: body });
        // OD9: a review sign-in's new ledger account is flagged before it can create any trade.
        const review = market ? await getReviewContext() : null;
        if (review?.byIdentity && typeof market.markReviewSandbox === 'function') await market.markReviewSandbox(actorId);
        return publicReply(res, 201);
      }

      // Review T4: a validated deck edit is how a player frees a card for the Trading Post, which refuses
      // every card in the active deck.
      if (method === 'POST' && path === '/api/v1/ledger/deck') {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        if (typeof ledger.setActiveDeck !== 'function') {
          throw new LedgerError('DECK_EDIT_UNAVAILABLE', 'This ledger cannot edit the active deck.', 503);
        }
        const res = await ledger.setActiveDeck({ actorId, assetIds: body.assetIds, idempotencyKey });
        return publicReply(res, 200);
      }

      // §3 item 7 (Decision 3 (b), C14, C28, C32): server-checked matches stay off in v0.7.0. No client plays them,
      // the AI picks after the player commits, and settlement pays uncapped coins outside the daily claim.
      if (
        method === 'POST' &&
        /^\/api\/v1\/ledger\/matches(\/|$)/.test(path) &&
        env.SERVER_MATCHES_ENABLED !== 'true'
      ) {
        throw new LedgerError('MATCHES_DISABLED', 'Server-checked matches are off in this environment.', 503);
      }

      if (method === 'POST' && path === '/api/v1/ledger/matches') {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.startMatch({
          actorId,
          deckAssetIds: body.deckAssetIds,
          mode: body.mode ?? 'expedition',
          idempotencyKey,
          rawPayload: body,
        });
        return publicReply(res, 201);
      }

      const turnMatch = path.match(/^\/api\/v1\/ledger\/matches\/(ms-match-[0-9]{6,})\/turn$/);
      if (method === 'POST' && turnMatch) {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.submitTurn({
          actorId,
          matchId: turnMatch[1],
          move: body.move,
          idempotencyKey,
          rawPayload: body,
        });
        return publicReply(res, 200);
      }

      const settleMatch = path.match(/^\/api\/v1\/ledger\/matches\/(ms-match-[0-9]{6,})\/settle$/);
      if (method === 'POST' && settleMatch) {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.settleMatch({
          actorId,
          matchId: settleMatch[1],
          idempotencyKey,
          rawPayload: body,
        });
        return publicReply(res, 200);
      }

      // Legacy zero-fee /api/v1/ledger/listings POST/DELETE/fill routes removed per Phase T Gate LG4.
      // All P2P listings & fills execute exclusively through /api/v1/ledger/market/listings (5% burned sink).

      // C17: wallet linking and sealing have their own default-off flag, so enabling the ledger or the
      // Trading Post (MARKET_BETA_ENABLED) never exposes them. Collectibles are retired (OW6); turning
      // these on needs a separate owner decision.
      const walletSealRoute =
        method === 'POST' && ['/api/v1/ledger/wallet/challenge', '/api/v1/ledger/wallet/link', '/api/v1/ledger/seal'].includes(path);
      if (walletSealRoute && env.WALLET_SEAL_ENABLED !== 'true') {
        throw new LedgerError('WALLET_SEAL_DISABLED', 'Wallet linking and collectible sealing are off in this environment.', 503);
      }

      if (method === 'POST' && path === '/api/v1/ledger/wallet/challenge') {
        if (sessionPlatform !== 'web') {
          throw new LedgerError('STORE_FIREWALL_BLOCKED', 'Wallet linking is available on web only.', 403);
        }
        const body = await readJsonObject(request);
        const originUrl = new URL(allowedOrigin);
        const res = await ledger.issueWalletLinkChallenge({
          actorId,
          address: body.address,
          domain: originUrl.host,
          uri: `${allowedOrigin}/api/v1/ledger/wallet/link`,
        });
        return publicReply(res, 200);
      }

      if (method === 'POST' && path === '/api/v1/ledger/wallet/link') {
        if (sessionPlatform !== 'web') {
          throw new LedgerError('STORE_FIREWALL_BLOCKED', 'Wallet linking is available on web only.', 403);
        }
        const body = await readJsonObject(request);
        const res = await ledger.confirmWalletLink({
          actorId,
          nonce: body.nonce,
          message: body.message,
          signature: body.signature,
        });
        return publicReply(res, 200);
      }

      if (method === 'POST' && path === '/api/v1/ledger/seal') {
        if (sessionPlatform !== 'web') {
          throw new LedgerError('STORE_FIREWALL_BLOCKED', 'Collectible sealing is available on web only.', 403);
        }
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.requestSealToCollectible({
          actorId,
          assetId: body.assetId,
          editionId: body.editionId,
          recipientWallet: body.recipientWallet,
          initialMetadataUri: body.initialMetadataUri,
          idempotencyKey,
        });
        return publicReply(res, 201);
      }

      // Optional P2P Market v2 endpoints (supports both in-memory CrossPlatformMarket and async PostgresMarketEngine).
      if (market) {
        // Decision 4 (c): the daily claim. One claim per UTC day; retries with the same Idempotency-Key
        // return the same receipt. Held in the EU/EEA like a trade write (Decision 10 (a)). GET answers
        // { claimDay, claimedToday, nextClaimAt, coins, cardsPerClaim, cardPool }; POST answers 201 with
        // { claimDay, coins, accountCoins, cards: [{ assetId, templateId, printingId, treatment }], nextClaimAt },
        // DAILY_CLAIM_COINS (100) coins and DAILY_CLAIM_CARD_COUNT (3) cards of different characters (owner, 2026-12-10).
        if (path === '/api/v1/ledger/daily-claim' && (method === 'GET' || method === 'POST')) {
          if (typeof market.claimDaily !== 'function' || typeof market.getDailyClaimStatus !== 'function') {
            throw new LedgerError('DAILY_CLAIM_UNAVAILABLE', 'This market engine has no daily claim.', 503);
          }
          if (method === 'GET') return publicReply(await market.getDailyClaimStatus(actorId), 200);
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          return publicReply(await market.claimDaily({ actorId, idempotencyKey }), 201);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/overview') {
          const [listings, wants, audit] = await Promise.all([
            market.browseListings({
              faction: url.searchParams.get('faction') ?? 'all',
              rarity: url.searchParams.get('rarity') ?? 'all',
              treatment: url.searchParams.get('treatment') ?? 'all',
              minLevel: Number(url.searchParams.get('minLevel') ?? 1),
              query: url.searchParams.get('q') ?? '',
              sort: url.searchParams.get('sort') ?? 'newest',
              viewerId: actorId,
            }),
            typeof market.listOpenWants === 'function'
              ? market.listOpenWants({ viewerId: actorId })
              : Promise.resolve(market.wants ? [...market.wants.values()].filter(w => w.status === 'open') : []),
            market.getEconomyAudit(),
          ]);
          const history = Array.isArray(market.tradeHistory) ? market.tradeHistory.slice(-40).reverse() : [];
          const visibleListings = await filterSandboxPublicItems(stripInternalIds(listings), {
            sandbox,
            getReviewContext,
            ownerField: 'sellerPublicId',
          });
          const visibleWants = await filterSandboxPublicItems(stripInternalIds(wants), {
            sandbox,
            getReviewContext,
            ownerField: 'seekerPublicId',
          });
          return publicReply(
            {
              listings: visibleListings,
              wants: visibleWants,
              audit,
              history: stripInternalIds(history),
            },
            200,
          );
        }

        const refMatch = path.match(/^\/api\/v1\/ledger\/market\/reference\/([a-z0-9_-]{1,64})$/);
        if (method === 'GET' && refMatch) {
          const treatment = url.searchParams.get('treatment') || null;
          const band = await market.getReferenceBand(refMatch[1], treatment);
          return publicReply({ templateId: refMatch[1], treatment, band }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/listings') {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          await assertReviewSandboxTrade({ sandbox, getReviewContext, coins: body.priceCoins });
          const note = assertPresetTradeNote(body.note ?? '');
          const res = await market.createListing({
            actorId,
            assetId: body.assetId,
            priceCoins: body.priceCoins,
            platform: sessionPlatform,
            durationHours: body.durationHours ?? 72,
            note,
            idempotencyKey,
          });
          return publicReply(res, 201);
        }

        const buyMarketListing = path.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})\/buy$/);
        if (method === 'POST' && buyMarketListing) {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          await assertTargetedTrade({ sandbox, getReviewContext, market, query: { listingId: buyMarketListing[1] } });
          return publicReply(
            await market.buyListing({
              actorId,
              listingId: buyMarketListing[1],
              buyerPlatform: sessionPlatform,
              idempotencyKey,
            }),
            200,
          );
        }

        const cancelMarketListing = path.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelMarketListing) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(
            await market.cancelListing({ actorId, listingId: cancelMarketListing[1], idempotencyKey }),
            200,
          );
        }

        if (method === 'POST' && path === '/api/v1/ledger/barters') {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          if (typeof body.listingId !== 'string' || !body.listingId) {
            throw new LedgerError('INVALID_LISTING_ID', 'A barter names the listing it is for (listingId).', 400);
          }
          await assertTargetedTrade({
            sandbox,
            getReviewContext,
            market,
            query: { listingId: body.listingId },
            coins: body.offeredCoins ?? 0,
          });
          const note = assertPresetTradeNote(body.note ?? '');
          const res = await market.proposeBarterOnListing({
            actorId,
            listingId: body.listingId,
            offeredAssetIds: body.offeredAssetIds,
            offeredCoins: body.offeredCoins ?? 0,
            platform: sessionPlatform,
            note,
            idempotencyKey,
          });
          return publicReply(res, 201);
        }

        const acceptBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})\/accept$/);
        if (method === 'POST' && acceptBarter) {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          await assertTargetedTrade({
            sandbox,
            getReviewContext,
            market,
            query: { barterId: acceptBarter[1] },
            role: 'counterparty',
          });
          return publicReply(await market.acceptBarter({ actorId, barterId: acceptBarter[1], idempotencyKey }), 200);
        }

        const declineBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})\/decline$/);
        if (method === 'POST' && declineBarter) {
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          return publicReply(await market.declineBarter({ actorId, barterId: declineBarter[1], idempotencyKey }), 200);
        }

        const withdrawBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})$/);
        if (method === 'DELETE' && withdrawBarter) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(await market.withdrawBarter({ actorId, barterId: withdrawBarter[1], idempotencyKey }), 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/wants') {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          await assertReviewSandboxTrade({ sandbox, getReviewContext, coins: body.offerCoins });
          const note = assertPresetTradeNote(body.note ?? '');
          const res = await market.postWantOrder({
            actorId,
            templateId: body.templateId,
            printingId: body.printingId ?? null,
            treatment: body.treatment ?? null,
            minLevel: body.minLevel ?? 1,
            offerCoins: body.offerCoins,
            platform: sessionPlatform,
            note,
            idempotencyKey,
          });
          return publicReply(res, 201);
        }

        const fulfillWant = path.match(/^\/api\/v1\/ledger\/wants\/(ms-want-[0-9]{6,})\/fulfill$/);
        if (method === 'POST' && fulfillWant) {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          await assertTargetedTrade({ sandbox, getReviewContext, market, query: { wantOrderId: fulfillWant[1] } });
          return publicReply(
            await market.fulfillWantOrder({
              actorId,
              wantOrderId: fulfillWant[1],
              assetId: body.assetId,
              sellerPlatform: sessionPlatform,
              idempotencyKey,
            }),
            200,
          );
        }

        const cancelWant = path.match(/^\/api\/v1\/ledger\/wants\/(ms-want-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelWant) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(await market.cancelWantOrder({ actorId, wantOrderId: cancelWant[1], idempotencyKey }), 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/friend-codes') {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          await assertReviewSandboxTrade({ sandbox, getReviewContext, coins: 0 });
          const note = assertPresetTradeNote(body.note ?? '');
          const res = await market.createFriendTradeCode({
            actorId,
            offeredAssetIds: body.offeredAssetIds,
            wantTemplateId: body.wantTemplateId ?? null,
            wantMinLevel: body.wantMinLevel ?? 1,
            platform: sessionPlatform,
            note,
            idempotencyKey,
          });
          return publicReply(res, 201);
        }

        const redeemCode = path.match(/^\/api\/v1\/ledger\/friend-codes\/(MS-[A-Z0-9]{4}-[A-Z0-9]{4})\/redeem$/);
        if (method === 'POST' && redeemCode) {
          holdTradingRegion();
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          await assertTargetedTrade({ sandbox, getReviewContext, market, query: { friendCode: redeemCode[1] }, coins: 0 });
          return publicReply(
            await market.redeemFriendTradeCode({
              actorId,
              code: redeemCode[1],
              counterAssetIds: body.counterAssetIds,
              platform: sessionPlatform,
              idempotencyKey,
            }),
            200,
          );
        }

        const cancelCode = path.match(/^\/api\/v1\/ledger\/friend-codes\/(MS-[A-Z0-9]{4}-[A-Z0-9]{4})$/);
        if (method === 'DELETE' && cancelCode) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(await market.cancelFriendTradeCode({ actorId, code: cancelCode[1], idempotencyKey }), 200);
        }

        // Real-time Price-Watch Alerts & Notification Inbox endpoints.
        if (method === 'GET' && path === '/api/v1/ledger/market/alerts') {
          const alerts = await market.getPriceAlerts(actorId);
          return publicReply({ alerts }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/alerts') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          const alert = await market.createPriceAlert({
            actorId,
            templateId: body.templateId,
            treatment: body.treatment ?? null,
            minLevel: body.minLevel ?? 1,
            maxPriceCoins: body.maxPriceCoins,
            idempotencyKey,
          });
          return publicReply(alert, 201);
        }

        const cancelAlert = path.match(/^\/api\/v1\/ledger\/market\/alerts\/(ms-alert-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelAlert) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(await market.cancelPriceAlert({ actorId, alertId: cancelAlert[1], idempotencyKey }), 200);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/notifications') {
          const sinceEventId = Number(url.searchParams.get('since') ?? 0);
          const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
          const limit = Number(url.searchParams.get('limit') ?? 50);
          const inbox = await market.getNotifications(actorId, { sinceEventId, unreadOnly, limit });
          return publicReply(inbox, 200);
        }

        // Decision 5 (a) / LG9: cursor-based polling over market_events for Workers + Hyperdrive
        // (same auth and read-open region rules as /market/notifications; PostgresMarketEngine._emitEvent
        // serializes per-recipient inserts with a transaction advisory lock so event_id order matches commit order).
        if (method === 'GET' && path === '/api/v1/ledger/market/events') {
          const afterEventId = parseEventCursor(url.searchParams.get('after'));
          const rawLimit = Number(url.searchParams.get('limit') ?? 50);
          const limit = Math.max(1, Math.min(100, Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 50));
          const retryAfterSeconds = resolveEventsRetryAfterSeconds(env);
          let result;
          if (typeof market.getEventsAfter === 'function') {
            result = await market.getEventsAfter(actorId, { afterEventId, limit });
          } else if (Array.isArray(market.events)) {
            const hasAccount = !market.accounts || market.accounts.has(actorId);
            const matched = hasAccount
              ? market.events
                  .filter(ev => ev.recipientId === actorId && ev.eventId > afterEventId)
                  .sort((a, b) => a.eventId - b.eventId)
                  .slice(0, limit)
                  .map(ev => ({
                    eventId: ev.eventId,
                    actorPublicId:
                      ev.actorId && typeof market.getPublicId === 'function' ? market.getPublicId(ev.actorId) : null,
                    eventType: ev.eventType,
                    listingId: ev.listingId ?? null,
                    barterId: ev.barterId ?? null,
                    wantOrderId: ev.wantOrderId ?? null,
                    friendCode: ev.friendCode ?? null,
                    alertId: ev.alertId ?? null,
                    assetId: ev.assetId ?? null,
                    title: ev.title,
                    payload: ev.payload ?? {},
                    readAt: ev.readAt ?? null,
                    createdAt: ev.createdAt,
                  }))
              : [];
            result = {
              events: matched,
              cursor: matched.length ? String(matched[matched.length - 1].eventId) : String(afterEventId),
            };
          } else if (typeof market.getNotifications === 'function') {
            const inbox = await market.getNotifications(actorId, { sinceEventId: afterEventId, limit });
            const items = Array.isArray(inbox?.items) ? [...inbox.items].sort((a, b) => a.eventId - b.eventId) : [];
            result = {
              events: items,
              cursor: items.length ? String(items[items.length - 1].eventId) : String(afterEventId),
            };
          } else {
            result = { events: [], cursor: String(afterEventId) };
          }
          return publicReply(
            {
              events: result.events,
              cursor: String(result.cursor ?? afterEventId),
              retryAfterSeconds,
            },
            200,
          );
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/notifications/read') {
          const body = await readJsonObject(request);
          const res = await market.markNotificationsRead({
            actorId,
            upToEventId: body.upToEventId ?? null,
          });
          return publicReply(res, 200);
        }

        // Backpack Storage Hygiene (Lock / Trade Binder / Archive), Card Passport, Battle XP, Wishlist & Profile routes.
        const tagMatch = path.match(/^\/api\/v1\/ledger\/market\/assets\/(ms-asset-[0-9]{6,})\/tags$/);
        if (method === 'POST' && tagMatch) {
          const body = await readJsonObject(request);
          const res = await market.setAssetTag({
            actorId,
            assetId: tagMatch[1],
            locked: body.locked,
            forTrade: body.forTrade,
            archived: body.archived,
          });
          return publicReply(res, 200);
        }

        const passportMatch = path.match(/^\/api\/v1\/ledger\/market\/assets\/(ms-asset-[0-9]{6,})\/passport$/);
        if (method === 'GET' && passportMatch) {
          const chapters = Number(url.searchParams.get('chapters') ?? 5);
          const passport = await market.getCardPassport(passportMatch[1], { viewerClearedChapters: chapters });
          return publicReply(passport, 200);
        }

        // Client-reported POST /api/v1/ledger/market/assets/:id/battle removed per Phase T Gate LG4.
        // Card XP & ribbons advance strictly via server-settled matches (/api/v1/ledger/matches/*).

        if (method === 'GET' && path === '/api/v1/ledger/market/wishlist') {
          const items = await market.getWishlist(actorId);
          return publicReply({ items }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/wishlist') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          const item = await market.addWishlistItem({
            actorId,
            templateId: body.templateId,
            treatment: body.treatment ?? null,
            minLevel: body.minLevel ?? 1,
            featured: body.featured ?? false,
            autoRemove: body.autoRemove ?? true,
            maxAlertPrice: body.maxAlertPrice ?? null,
            idempotencyKey,
          });
          return publicReply(item, 201);
        }

        const delWish = path.match(/^\/api\/v1\/ledger\/market\/wishlist\/(ms-wish-[0-9]{6,})$/);
        if (method === 'DELETE' && delWish) {
          const idempotencyKey = requireIdempotencyKey(request);
          return publicReply(await market.removeWishlistItem({ actorId, wishlistId: delWish[1], idempotencyKey }), 200);
        }

        // LG2: profiles are looked up by opaque public id only, never by an auth or ledger UUID.
        const profMatch = path.match(/^\/api\/v1\/ledger\/market\/profile\/(ms-trd-[0-9a-f]{12})$/);
        if (method === 'GET' && profMatch) {
          const profile = await market.getPublicProfile(profMatch[1], { viewerId: actorId });
          return publicReply(profile, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/profile') {
          const body = await readJsonObject(request);
          const handle = body.handle !== undefined ? assertPresetTraderHandle(body.handle) : undefined;
          const bio = body.bio !== undefined ? assertPresetProfileBio(body.bio) : undefined;
          const res = await market.setProfileShowcase({
            actorId,
            handle,
            platform: sessionPlatform,
            leaderAssetId: body.leaderAssetId,
            showcaseAssetIds: body.showcaseAssetIds,
            playmatId: body.playmatId,
            sleeveId: body.sleeveId,
            bio,
          });
          return publicReply(res, 200);
        }

        // Apple 1.2 UGC Moderation: Report listing/trader + Block/Unblock trader (Phase T Gate LG11).
        if (method === 'POST' && path === '/api/v1/ledger/market/reports') {
          const body = await readJsonObject(request);
          const report = await market.reportUgc({
            actorId,
            targetPublicId: body.targetPublicId,
            listingId: body.listingId ?? null,
            reason: body.reason ?? 'spam',
          });
          return publicReply(report, 201);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/blocks') {
          const blockedPublicIds = await market.listBlockedTraders(actorId);
          return publicReply({ blockedPublicIds }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/blocks') {
          const body = await readJsonObject(request);
          const res = await market.blockTrader({ actorId, targetPublicId: body.targetPublicId });
          return publicReply(res, 200);
        }

        const unblockMatch = path.match(/^\/api\/v1\/ledger\/market\/blocks\/(ms-trd-[0-9a-f]{12})$/);
        if (method === 'DELETE' && unblockMatch) {
          const res = await market.unblockTrader({ actorId, targetPublicId: unblockMatch[1] });
          return publicReply(res, 200);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/beta-health') {
          const [audit, listings] = await Promise.all([
            market.getEconomyAudit(),
            market.browseListings({}),
          ]);
          const coinsOk = audit.ledgerBalanced ?? Boolean(audit.coinsConserved);
          const cardsOk = audit.cardsConserved !== undefined ? Boolean(audit.cardsConserved) : true;
          const balanced = Boolean(coinsOk && cardsOk);
          return publicReply(
            {
              ok: balanced,
              activeListings: listings.length,
              economy: audit,
            },
            balanced ? 200 : 503,
          );
        }
      }

      return jsonReply({ error: { code: 'NOT_FOUND', message: 'Ledger route not found.' } }, 404);
    } catch (err) {
      if (err instanceof LedgerError || err instanceof MarketError) {
        const message = String(err.message ?? '').replace(UUID_GLOBAL_RE, '[id]');
        const details = publicErrorDetails(err.details);
        const res = jsonReply({ error: { ...details, code: err.code, message } }, err.status);
        if (Number.isSafeInteger(details.retryAfterSeconds) && details.retryAfterSeconds > 0) {
          res.headers.set('Retry-After', String(details.retryAfterSeconds));
        }
        return res;
      }
      if (isDatabaseUnavailableError(err)) {
        return jsonReply(
          { error: { code: 'TRADING_DB_UNAVAILABLE', message: 'Trading Post database is temporarily unavailable.' } },
          503,
        );
      }
      return jsonReply({ error: { code: 'LEDGER_ERROR', message: 'Ledger request could not be completed.' } }, 500);
    }
  };
}
