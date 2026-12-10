/** 萬象集市 · the T0 Trading Post screen's logic, with no DOM (docs/TRADING-POST-SCREEN.md).
 *
 * The client below is the only code in the game that names a ledger route, and it can name only
 * the routes in LEDGER_ROUTES: the account, the starter roster, the market overview, the daily
 * claim, and creating, cancelling and buying a listing, plus the market events poll. Nothing here
 * reaches a chain or a collectible (C17, OW6). The carrier is the account client's own (getTransport()):
 * cookies on the web, the native envelope queue on iOS and Android. Server messages are English
 * and are never shown; the screen maps each error code to its own zh-Hant text.
 *
 * Imports nothing: market-core.mjs, market-tab-adapter.mjs and every save module stay out of the
 * player's bundle path. tests/trading-post-core.test.mjs pins the constants to market-core.mjs. */

export const MIN_PRICE = 20;
export const MAX_PRICE = 100_000;
export const FEE_BPS = 500;
export const LISTING_HOURS = 72;
/** Display fallbacks only: the daily-claim answer's own coins and cardsPerClaim win. */
export const DAILY_CLAIM_COINS = 100;
export const DAILY_CLAIM_CARD_COUNT = 3;
/** Apple 1.2 (LG11): only these handles and note labels are ever shown for another player. */
export const PRESET_TRADER_HANDLES = Object.freeze([
  '雲闕藏家', '青燈弈客', '霧隱行者', '靈犀旅人', '金陵書生', '敦煌畫師', '姑蘇織客', '龍泉窯匠', '白玉京客', '西行遊俠',
]);
export const PRESET_TRADE_NOTES = Object.freeze({
  'fair-swap': '誠意平換',
  'looking-for-aa': '徵求異畫版',
  'trained-veteran': '實戰歷練卡',
  'friend-gift': '親友結契交換',
  'open-to-barter': '歡迎以卡易卡',
  'quick-sale': '快速出讓',
  'collector-print': '典藏工藝印本',
});

export const LISTING_ID_RE = /^ms-trade-[0-9]{6,}$/;
export const ASSET_ID_RE = /^ms-asset-[0-9]{6,}$/;
const PUBLIC_ID_RE = /^ms-trd-[0-9a-f]{12}$/;
const TEMPLATE_RE = /^[a-z0-9_-]{1,64}$/;
const PRINT_RE = /^[A-Za-z0-9_./-]{1,96}$/;
const CUSTODY_RE = /^[a-z_-]{1,32}$/;
const TREATMENT_RE = /^[a-z0-9_-]{1,32}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
const CURSOR_RE = /^[A-Za-z0-9._:~-]{1,128}$/;
const CODE_RE = /^[A-Za-z_]{1,64}$/;

const LEDGER = '/api/v1/ledger';
function listingPath(id) {
  if (typeof id !== 'string' || !LISTING_ID_RE.test(id)) throw new TypeError('Not a Trading Post listing id.');
  return id;
}
function cursorQuery(after) {
  if (after === null || after === undefined || after === '') return '';
  const text = String(after);
  if (!CURSOR_RE.test(text)) throw new TypeError('Not a market events cursor.');
  return `?after=${encodeURIComponent(text)}`;
}
/** Every request the screen can make. There is no other way to build a ledger URL. */
export const LEDGER_ROUTES = Object.freeze({
  account: Object.freeze({ method: 'GET', path: () => `${LEDGER}/account` }),
  starter: Object.freeze({ method: 'POST', path: () => `${LEDGER}/starter` }),
  overview: Object.freeze({ method: 'GET', path: () => `${LEDGER}/market/overview` }),
  dailyStatus: Object.freeze({ method: 'GET', path: () => `${LEDGER}/daily-claim` }),
  dailyClaim: Object.freeze({ method: 'POST', path: () => `${LEDGER}/daily-claim` }),
  createListing: Object.freeze({ method: 'POST', path: () => `${LEDGER}/market/listings` }),
  cancelListing: Object.freeze({ method: 'DELETE', path: id => `${LEDGER}/market/listings/${listingPath(id)}` }),
  buyListing: Object.freeze({ method: 'POST', path: id => `${LEDGER}/market/listings/${listingPath(id)}/buy` }),
  events: Object.freeze({ method: 'GET', path: after => `${LEDGER}/market/events${cursorQuery(after)}` }),
});

/** Same arithmetic as market-core.mjs calculateMarketFee at FEE_BPS: 5%, floored, at least 1. */
export function feeFor(price) {
  if (!Number.isInteger(price) || price <= 0) return 0;
  return Math.max(1, Math.floor((price * FEE_BPS) / 10_000));
}

/** A price as typed: whole numbers only, MIN_PRICE..MAX_PRICE. */
export function checkPrice(input) {
  const text = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  if (!text) return { ok: false, price: null, fee: 0, net: 0, reason: 'empty' };
  if (!/^\d+$/.test(text) || (typeof input === 'number' && !Number.isSafeInteger(input))) {
    return { ok: false, price: null, fee: 0, net: 0, reason: 'integer' };
  }
  const price = Number(text);
  if (price < MIN_PRICE) return { ok: false, price, fee: 0, net: 0, reason: 'low' };
  if (price > MAX_PRICE) return { ok: false, price, fee: 0, net: 0, reason: 'high' };
  const fee = feeFor(price);
  return { ok: true, price, fee, net: price - fee, reason: null };
}

// ---------------------------------------------------------------------------------------------
// Errors: every answer is classified by status and code, never by message text.

/** Answers that mean the Trading Post is not open here: the gateway or ledger is off or not
 * configured, no market engine is attached, or (production today) the account Worker answers
 * 404 not_found for every /api path outside its own table. */
export const CLOSED_CODES = Object.freeze([
  'MARKET_BETA_DISABLED', 'MARKET_BETA_UNAVAILABLE', 'NATIVE_DISABLED', 'NATIVE_UNAVAILABLE', 'native_unavailable',
  'LEDGER_DISABLED', 'LEDGER_UNAVAILABLE', 'NOT_FOUND', 'not_found',
]);
export const SIGNED_OUT_CODES = Object.freeze([
  'UNAUTHORIZED', 'unauthorized', 'unauthenticated', 'binding_required', 'ACCOUNT_DELETED', 'sign_in_required',
]);
export const REJECTED_CODES = Object.freeze([
  'INSUFFICIENT_COINS', 'LISTING_NOT_OPEN', 'LISTING_EXPIRED', 'UNKNOWN_LISTING', 'SELF_TRADE_FORBIDDEN',
  'ASSET_LOCKED', 'ASSET_IN_ACTIVE_DECK', 'ASSET_UNAVAILABLE', 'ASSET_NOT_OWNED', 'ASSET_IN_MATCH', 'UNKNOWN_ASSET',
  'TRADE_COOLDOWN_ACTIVE', 'INVALID_PRICE', 'INVALID_DURATION', 'INVALID_PRESET_NOTE', 'IDEMPOTENCY_CONFLICT',
  'STARTER_ALREADY_GRANTED', 'MISSING_IDEMPOTENCY_KEY', 'JSON_REQUIRED', 'INVALID_JSON', 'REQUEST_TOO_LARGE',
  'UNTRUSTED_IDENTITY_FIELD', 'LOCAL_UID_REJECTED', 'FORBIDDEN', 'INVALID_ACTOR', 'LISTING_STATE_CORRUPT', 'INVALID_INPUT',
]);
const CODE_KINDS = Object.freeze({
  BETA_INVITE_REQUIRED: 'invite-only',
  ACCOUNT_MISMATCH: 'account-changed',
  UNKNOWN_ACCOUNT: 'needs-starter',
  TRADE_ACCOUNT_TOO_NEW: 'too-new',
  REGION_HOLD: 'region-hold',
  DAILY_CLAIM_ALREADY_TAKEN: 'claim-taken',
  REVIEW_COUNTERPARTY_REQUIRED: 'review-sandbox',
  REVIEW_COIN_CAP_EXCEEDED: 'review-sandbox',
  REVIEW_SANDBOX_UNCONFIGURED: 'trading-paused',
  REVIEW_SANDBOX_MISCONFIGURED: 'trading-paused',
  REVIEW_SANDBOX_UNAVAILABLE: 'trading-paused',
  DAILY_CLAIM_UNAVAILABLE: 'claim-unavailable',
  RATE_LIMITED: 'rate-limited',
  rate_limited: 'rate-limited',
  AUTH_UNAVAILABLE: 'unavailable',
  ORIGIN_REJECTED: 'unavailable',
  GATEWAY_ERROR: 'unavailable',
  LEDGER_ERROR: 'unavailable',
  session_refresh_required: 'unavailable',
  NETWORK: 'unavailable',
  TIMEOUT: 'unavailable',
});
/** Every code classify() names; tests/trading-post-ui.test.mjs checks each has a message. */
export const KNOWN_CODES = Object.freeze([...new Set([...CLOSED_CODES, ...SIGNED_OUT_CODES, ...REJECTED_CODES, ...Object.keys(CODE_KINDS)])]);
export const KINDS = Object.freeze([
  'closed', 'invite-only', 'signed-out', 'account-changed', 'needs-starter', 'too-new', 'region-hold', 'claim-taken',
  'review-sandbox', 'trading-paused', 'claim-unavailable', 'rate-limited', 'rejected', 'unavailable',
]);
/** Kinds that replace the whole panel rather than leave a note inside it. */
export const PANEL_KINDS = Object.freeze(['closed', 'invite-only', 'signed-out', 'account-changed', 'needs-starter']);

export function classify(status, code = '', { json = true } = {}) {
  if (!status) return 'unavailable';
  if (CLOSED_CODES.includes(code)) return 'closed';
  if (!json && [404, 503].includes(status)) return 'closed';
  if (!json && status >= 200 && status < 300) return 'closed';
  if (SIGNED_OUT_CODES.includes(code)) return 'signed-out';
  if (CODE_KINDS[code]) return CODE_KINDS[code];
  if (status === 451) return 'region-hold';
  if (status === 429) return 'rate-limited';
  if (REJECTED_CODES.includes(code)) return 'rejected';
  if (status === 401) return 'signed-out';
  if (status >= 500 || !json) return 'unavailable';
  if (status >= 400) return 'rejected';
  return 'unavailable';
}

const isoOrNull = value => (typeof value === 'string' && ISO_RE.test(value) && Number.isFinite(Date.parse(value)) ? value : null);
const count = (value, fallback = 0) => (Number.isSafeInteger(value) && value >= 0 ? value : fallback);

function errorDetails(error, response) {
  const details = {};
  const tradableAt = isoOrNull(error?.tradableAt);
  const nextClaimAt = isoOrNull(error?.nextClaimAt);
  if (tradableAt) details.tradableAt = tradableAt;
  if (nextClaimAt) details.nextClaimAt = nextClaimAt;
  let retry = error?.retryAfterSeconds;
  if (!(Number.isFinite(retry) && retry >= 0)) {
    const header = Number(response?.headers?.get?.('retry-after'));
    retry = Number.isFinite(header) && header >= 0 ? header : undefined;
  }
  if (retry !== undefined) details.retryAfterSeconds = retry;
  return details;
}

/** Refused before any request: the call could not be built from what the screen holds. */
const refused = code => Object.freeze({ ok: false, status: 0, code, details: {}, kind: 'rejected' });

function defaultKey() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `tp-${uuid}`;
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  return `tp-${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}
export const newIntentKey = defaultKey;

/**
 * The Trading Post's HTTP client. fetchImpl and withSessionLock are the account client's own
 * (account.getTransport()), so web requests carry its cookie session and native requests go
 * through its envelope queue and URL rewrite (/api/v1/ledger/* → /api/native/v1/ledger/*).
 */
export function createTradingPostClient({
  fetchImpl,
  withSessionLock = operation => operation(),
  getAccountId = () => null,
  newKey = defaultKey,
  timeoutMs = 15_000,
  setTimeout: setTimer = (...args) => globalThis.setTimeout(...args),
  clearTimeout: clearTimer = (...args) => globalThis.clearTimeout(...args),
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('createTradingPostClient needs the account transport fetchImpl.');
  // Called as a plain function, never as a method of the transport object (WebIDL fetch).
  const send = fetchImpl;
  const lock = withSessionLock;

  async function once(method, path, { body, key }) {
    const controller = new AbortController();
    const timer = setTimer(() => controller.abort(), timeoutMs);
    try {
      const headers = { Accept: 'application/json' };
      const accountId = getAccountId();
      if (typeof accountId === 'string' && accountId) headers['X-Mythseal-Account'] = accountId;
      if (method === 'POST') headers['Content-Type'] = 'application/json';
      if (key) headers['Idempotency-Key'] = key;
      const response = await send(path, {
        method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers,
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
      });
      let value = null;
      try {
        const parsed = JSON.parse(await response.text());
        value = parsed && typeof parsed === 'object' ? parsed : null;
      } catch {}
      return { response, value };
    } finally {
      clearTimer(timer);
    }
  }

  function settle(response, value) {
    const status = response.status;
    if (response.ok && value && !value.error) return Object.freeze({ ok: true, status, value });
    const rawCode = value?.error?.code;
    const code = typeof rawCode === 'string' && CODE_RE.test(rawCode) ? rawCode : '';
    return Object.freeze({
      ok: false, status, code, details: errorDetails(value?.error, response),
      kind: classify(status, code, { json: value !== null }),
    });
  }

  async function request(route, { arg, body, key } = {}) {
    let path;
    try { path = route.path(arg); } catch { return refused('INVALID_INPUT'); }
    const method = route.method;
    const write = method !== 'GET';
    const idempotencyKey = write ? (key || newKey()) : null;
    try {
      return await lock(async () => {
        let { response, value } = await once(method, path, { body, key: idempotencyKey });
        // §4.5: a write refused inside the refresh margin refreshes with a GET, then retries once with the same key.
        if (write && response.status === 401 && value?.error?.code === 'session_refresh_required') {
          const refreshed = await once('GET', LEDGER_ROUTES.account.path(), {});
          if (!refreshed.response.ok) return settle(refreshed.response, refreshed.value);
          ({ response, value } = await once(method, path, { body, key: idempotencyKey }));
        }
        return settle(response, value);
      });
    } catch (error) {
      const code = error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK';
      return Object.freeze({ ok: false, status: 0, code, details: {}, kind: 'unavailable' });
    }
  }

  return Object.freeze({
    getAccount: () => request(LEDGER_ROUTES.account),
    takeStarter: key => request(LEDGER_ROUTES.starter, { body: {}, key }),
    getOverview: () => request(LEDGER_ROUTES.overview),
    getDailyClaim: () => request(LEDGER_ROUTES.dailyStatus),
    claimDaily: key => request(LEDGER_ROUTES.dailyClaim, { body: {}, key }),
    createListing({ assetId, priceCoins } = {}, key) {
      if (typeof assetId !== 'string' || !ASSET_ID_RE.test(assetId) || !checkPrice(priceCoins).ok) return Promise.resolve(refused('INVALID_INPUT'));
      // Duration stays at the server default (72 h) and the note stays empty in T0.
      return request(LEDGER_ROUTES.createListing, { body: { assetId, priceCoins, durationHours: LISTING_HOURS }, key });
    },
    cancelListing: (listingId, key) => request(LEDGER_ROUTES.cancelListing, { arg: listingId, key }),
    buyListing: (listingId, key) => request(LEDGER_ROUTES.buyListing, { arg: listingId, body: {}, key }),
    pollEvents: cursor => request(LEDGER_ROUTES.events, { arg: cursor }),
  });
}

// ---------------------------------------------------------------------------------------------
// What the server sends, reduced to what the screen shows. Nothing else is kept.

function normalizeAsset(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.assetId !== 'string' || !ASSET_ID_RE.test(raw.assetId)) return null;
  if (typeof raw.templateId !== 'string' || !TEMPLATE_RE.test(raw.templateId)) return null;
  return {
    assetId: raw.assetId,
    templateId: raw.templateId,
    printingId: typeof raw.printingId === 'string' && PRINT_RE.test(raw.printingId) ? raw.printingId : null,
    custody: typeof raw.custody === 'string' && CUSTODY_RE.test(raw.custody) ? raw.custody : 'unknown',
    xp: count(raw.xp),
    level: Math.max(1, count(raw.level, 1)),
  };
}

/** GET /ledger/account, kept to the four fields the screen shows; every other field is dropped. */
export function normalizeSnapshot(value) {
  if (!value || typeof value !== 'object' || !Number.isSafeInteger(value.coins)) return null;
  const assets = Array.isArray(value.assets) ? value.assets.map(normalizeAsset).filter(Boolean) : [];
  const deck = Array.isArray(value.activeDeckAssetIds)
    ? value.activeDeckAssetIds.filter(id => typeof id === 'string' && ASSET_ID_RE.test(id))
    : [];
  return {
    publicId: typeof value.publicId === 'string' && PUBLIC_ID_RE.test(value.publicId) ? value.publicId : null,
    coins: Math.max(0, value.coins),
    activeDeckAssetIds: deck,
    assets,
  };
}

export function normalizeListing(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.listingId !== 'string' || !LISTING_ID_RE.test(raw.listingId)) return null;
  if (typeof raw.assetId !== 'string' || !ASSET_ID_RE.test(raw.assetId)) return null;
  const price = raw.priceCoins;
  if (!Number.isSafeInteger(price) || price < 1) return null;
  const card = raw.card && typeof raw.card === 'object' ? raw.card : {};
  const fee = Number.isSafeInteger(raw.feeCoins) && raw.feeCoins >= 0 ? raw.feeCoins : feeFor(price);
  return {
    listingId: raw.listingId,
    assetId: raw.assetId,
    sellerPublicId: typeof raw.sellerPublicId === 'string' && PUBLIC_ID_RE.test(raw.sellerPublicId) ? raw.sellerPublicId : null,
    // LG11: a handle outside the preset list is never shown; the screen says 旅人.
    sellerHandle: PRESET_TRADER_HANDLES.includes(raw.sellerHandle) ? raw.sellerHandle : null,
    note: typeof raw.note === 'string' && Object.hasOwn(PRESET_TRADE_NOTES, raw.note) ? raw.note : '',
    priceCoins: price,
    feeCoins: fee,
    sellerNetCoins: Number.isSafeInteger(raw.sellerNetCoins) && raw.sellerNetCoins >= 0 ? raw.sellerNetCoins : price - fee,
    expiresAt: isoOrNull(raw.expiresAt),
    templateId: typeof card.templateId === 'string' && TEMPLATE_RE.test(card.templateId) ? card.templateId : null,
    printingId: typeof card.printingId === 'string' && PRINT_RE.test(card.printingId) ? card.printingId : null,
    treatment: typeof card.treatment === 'string' && TREATMENT_RE.test(card.treatment) ? card.treatment : null,
    level: Math.max(1, count(card.level, 1)),
    xp: count(card.xp),
  };
}

export function normalizeOverview(value) {
  const listings = Array.isArray(value?.listings) ? value.listings.map(normalizeListing).filter(Boolean) : [];
  const seen = new Set();
  return { listings: listings.filter(item => !seen.has(item.listingId) && seen.add(item.listingId)) };
}

export function normalizeDailyStatus(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    claimedToday: value.claimedToday === true,
    nextClaimAt: isoOrNull(value.nextClaimAt),
    coins: count(value.coins, DAILY_CLAIM_COINS),
    cardsPerClaim: count(value.cardsPerClaim, DAILY_CLAIM_CARD_COUNT),
  };
}

export function normalizeClaimReceipt(value) {
  const cards = Array.isArray(value?.cards)
    ? value.cards.map(card => normalizeAsset({ ...card, custody: 'owned', xp: 0, level: 1 })).filter(Boolean)
    : [];
  return {
    coins: count(value?.coins, DAILY_CLAIM_COINS),
    accountCoins: Number.isSafeInteger(value?.accountCoins) ? Math.max(0, value.accountCoins) : null,
    cards,
    nextClaimAt: isoOrNull(value?.nextClaimAt),
  };
}

// ---------------------------------------------------------------------------------------------
// State. One reducer; the controller in trading-post-ui.mjs dispatches and renders.

export const PHASES = Object.freeze(['loading', 'signed-out', 'closed', 'invite-only', 'unavailable', 'needs-starter', 'account-changed', 'ready']);

export function initialState(accountId = null) {
  return {
    phase: 'loading',
    accountId,
    snapshot: null,
    listings: [],
    daily: null,
    dailyIssue: null,
    regionHold: false,
    tradableAt: null,
    reviewNote: null,
    tradingPaused: false,
    lastReceipt: null,
    pending: null,
    confirm: null,
    notice: null,
    draft: { assetId: null, price: '' },
  };
}

const PHASE_FOR_KIND = Object.freeze({
  closed: 'closed', 'invite-only': 'invite-only', 'signed-out': 'signed-out',
  'account-changed': 'account-changed', 'needs-starter': 'needs-starter',
});

export function intentId(intent) {
  return [intent?.type ?? '', intent?.listingId ?? intent?.assetId ?? '', intent?.priceCoins ?? ''].join(':');
}

function withAsset(snapshot, assetId, patch) {
  if (!snapshot) return snapshot;
  return { ...snapshot, assets: snapshot.assets.map(asset => (asset.assetId === assetId ? { ...asset, ...patch } : asset)) };
}

function noticeFor(result) {
  return { kind: result.kind, code: result.code || '', retryAfterSeconds: result.details?.retryAfterSeconds ?? null };
}

export function reduce(state, event) {
  switch (event?.type) {
    case 'loading': {
      const same = event.accountId && event.accountId === state.accountId;
      const fresh = initialState(event.accountId ?? null);
      // Learned only from refused writes, so a reload of the same account keeps them.
      return same
        ? { ...fresh, regionHold: state.regionHold, tradableAt: state.tradableAt, reviewNote: state.reviewNote, tradingPaused: state.tradingPaused, draft: state.draft }
        : fresh;
    }
    case 'signed-out':
      return { ...initialState(null), phase: 'signed-out' };
    case 'failed': {
      const kind = event.result?.kind;
      return { ...state, phase: PHASE_FOR_KIND[kind] ?? 'unavailable', pending: null, confirm: null, notice: event.result ? noticeFor(event.result) : null };
    }
    case 'loaded': {
      const snapshot = normalizeSnapshot(event.account);
      if (!snapshot) return { ...state, phase: 'unavailable', notice: { kind: 'unavailable', code: '', retryAfterSeconds: null } };
      return {
        ...state,
        phase: 'ready',
        snapshot,
        listings: normalizeOverview(event.overview).listings,
        daily: normalizeDailyStatus(event.daily),
        dailyIssue: event.daily ? null : (event.dailyKind ?? 'unavailable'),
        notice: null,
      };
    }
    case 'refreshed': {
      const snapshot = event.account ? normalizeSnapshot(event.account) : null;
      const listings = event.overview ? normalizeOverview(event.overview).listings : state.listings;
      // A stall that has gone takes its open confirmation with it.
      const confirm = state.confirm?.kind === 'buy' && !listings.some(item => item.listingId === state.confirm.listingId) ? null : state.confirm;
      return {
        ...state,
        snapshot: snapshot ?? state.snapshot,
        listings,
        confirm,
        daily: event.daily ? normalizeDailyStatus(event.daily) : state.daily,
      };
    }
    case 'pending':
      return { ...state, pending: event.intent, notice: null };
    case 'confirm':
      return { ...state, confirm: event.confirm, notice: null };
    case 'confirm-cancel':
      return { ...state, confirm: null };
    case 'draft':
      return {
        ...state,
        draft: {
          assetId: event.assetId !== undefined ? event.assetId : state.draft.assetId,
          price: event.price !== undefined ? String(event.price).slice(0, 12) : state.draft.price,
        },
      };
    case 'write-ok':
      return writeSucceeded({ ...state, pending: null, confirm: null, notice: null }, event.intent, event.value ?? {});
    case 'write-failed':
      return writeFailed({ ...state, pending: null }, event.intent, event.result, event.now ?? Date.now());
    case 'dismiss-receipt':
      return { ...state, lastReceipt: null };
    default:
      return state;
  }
}

function writeSucceeded(state, intent, value) {
  switch (intent?.type) {
    case 'claim': {
      const receipt = normalizeClaimReceipt(value);
      const snapshot = state.snapshot && {
        ...state.snapshot,
        coins: receipt.accountCoins ?? state.snapshot.coins + receipt.coins,
        assets: [...state.snapshot.assets, ...receipt.cards.filter(card => !state.snapshot.assets.some(a => a.assetId === card.assetId))],
      };
      return {
        ...state,
        snapshot,
        daily: { ...(state.daily ?? normalizeDailyStatus({})), claimedToday: true, nextClaimAt: receipt.nextClaimAt ?? state.daily?.nextClaimAt ?? null },
        dailyIssue: null,
        lastReceipt: { type: 'claim', coins: receipt.coins, cards: receipt.cards, nextClaimAt: receipt.nextClaimAt },
      };
    }
    case 'list': {
      const price = Number.isSafeInteger(value.priceCoins) ? value.priceCoins : intent.priceCoins;
      const fee = Number.isSafeInteger(value.feeCoins) ? value.feeCoins : feeFor(price);
      return {
        ...state,
        snapshot: withAsset(state.snapshot, intent.assetId, { custody: 'listed' }),
        draft: { assetId: null, price: '' },
        lastReceipt: {
          type: 'list', assetId: intent.assetId,
          listingId: typeof value.listingId === 'string' && LISTING_ID_RE.test(value.listingId) ? value.listingId : null,
          priceCoins: price, feeCoins: fee,
          sellerNetCoins: Number.isSafeInteger(value.sellerNetCoins) ? value.sellerNetCoins : price - fee,
          expiresAt: isoOrNull(value.expiresAt),
        },
      };
    }
    case 'buy': {
      const listing = state.listings.find(item => item.listingId === intent.listingId);
      const price = Number.isSafeInteger(value.priceCoins) ? value.priceCoins : listing?.priceCoins ?? 0;
      return {
        ...state,
        snapshot: state.snapshot && { ...state.snapshot, coins: Math.max(0, state.snapshot.coins - price) },
        listings: state.listings.filter(item => item.listingId !== intent.listingId),
        lastReceipt: {
          type: 'buy', listingId: intent.listingId, assetId: listing?.assetId ?? null, priceCoins: price,
          templateId: listing?.templateId ?? null, printingId: listing?.printingId ?? null, level: listing?.level ?? 1,
        },
      };
    }
    case 'cancel': {
      const listing = state.listings.find(item => item.listingId === intent.listingId);
      return {
        ...state,
        snapshot: listing ? withAsset(state.snapshot, listing.assetId, { custody: 'owned' }) : state.snapshot,
        listings: state.listings.filter(item => item.listingId !== intent.listingId),
        lastReceipt: { type: 'cancel', listingId: intent.listingId, templateId: listing?.templateId ?? null, printingId: listing?.printingId ?? null },
      };
    }
    default:
      return state;
  }
}

function writeFailed(state, intent, result = {}, now) {
  const notice = noticeFor(result);
  // A network failure keeps the confirmation, so 確認 retries the same intent with the same key.
  const confirm = result.kind === 'unavailable' ? state.confirm : null;
  const phase = PHASE_FOR_KIND[result.kind];
  if (phase) return { ...state, phase, confirm: null, notice };
  switch (result.kind) {
    case 'too-new': {
      const at = result.details?.tradableAt
        ?? (Number.isFinite(result.details?.retryAfterSeconds) ? new Date(now + result.details.retryAfterSeconds * 1000).toISOString() : null);
      return { ...state, tradableAt: at ?? state.tradableAt, confirm, notice };
    }
    case 'region-hold':
      return { ...state, regionHold: true, confirm, notice };
    case 'claim-taken':
      return {
        ...state,
        daily: { ...(state.daily ?? normalizeDailyStatus({})), claimedToday: true, nextClaimAt: result.details?.nextClaimAt ?? state.daily?.nextClaimAt ?? null },
        confirm, notice,
      };
    case 'review-sandbox':
      return { ...state, reviewNote: result.code || 'REVIEW_COUNTERPARTY_REQUIRED', confirm, notice };
    case 'trading-paused':
      return { ...state, tradingPaused: true, confirm, notice };
    case 'claim-unavailable':
      return { ...state, dailyIssue: 'claim-unavailable', confirm, notice };
    default:
      return { ...state, confirm, notice };
  }
}

// ---------------------------------------------------------------------------------------------
// Selectors. `now` is always passed in.

export function isMine(state, listing) {
  if (!state.snapshot || !listing) return false;
  if (state.snapshot.publicId && listing.sellerPublicId === state.snapshot.publicId) return true;
  return state.snapshot.assets.some(asset => asset.assetId === listing.assetId);
}
export const myListings = state => state.listings.filter(listing => isMine(state, listing));
/** Cards the ledger says are on a stall but that are not among the overview's newest listings. */
export const listedElsewhere = state => (state.snapshot?.assets ?? [])
  .filter(asset => asset.custody === 'listed' && !state.listings.some(listing => listing.assetId === asset.assetId));
export const deckAssets = state => (state.snapshot?.assets ?? []).filter(asset => state.snapshot.activeDeckAssetIds.includes(asset.assetId));
export const listableAssets = state => (state.snapshot?.assets ?? [])
  .filter(asset => asset.custody === 'owned' && !state.snapshot.activeDeckAssetIds.includes(asset.assetId));

/** Why trade writes are held, or null. Browsing and cancelling are never held. */
export function tradeBlock(state, now) {
  if (state.regionHold) return { reason: 'region' };
  if (state.tradingPaused) return { reason: 'paused' };
  const at = state.tradableAt ? Date.parse(state.tradableAt) : NaN;
  if (Number.isFinite(at) && now < at) return { reason: 'too-new', tradableAt: state.tradableAt, remainingMs: at - now };
  return null;
}

export function buyState(state, listing, now) {
  if (isMine(state, listing)) return { ok: false, reason: 'mine' };
  if (state.pending) return { ok: false, reason: 'busy' };
  const block = tradeBlock(state, now);
  if (block) return { ok: false, reason: block.reason };
  if ((state.snapshot?.coins ?? 0) < listing.priceCoins) return { ok: false, reason: 'coins' };
  return { ok: true, reason: null };
}

export function sellState(state, now) {
  const price = checkPrice(state.draft.price);
  const listable = listableAssets(state);
  const chosen = listable.some(asset => asset.assetId === state.draft.assetId);
  const block = tradeBlock(state, now);
  const reason = state.pending ? 'busy' : block ? block.reason : !listable.length ? 'none' : !chosen ? 'pick' : !price.ok ? price.reason : null;
  return { ok: !reason, reason, price };
}

/** The daily claim is not age-gated (a new account can claim before it can trade); the EU/EEA hold applies. */
export function claimView(state, now) {
  const daily = state.daily;
  const coins = daily?.coins ?? DAILY_CLAIM_COINS;
  const cardsPerClaim = daily?.cardsPerClaim ?? DAILY_CLAIM_CARD_COUNT;
  const nextClaimAt = daily?.nextClaimAt ?? null;
  const base = { coins, cardsPerClaim, nextClaimAt };
  if (state.dailyIssue === 'claim-unavailable') return { ...base, status: 'unavailable' };
  if (state.regionHold) return { ...base, status: 'region' };
  const next = nextClaimAt ? Date.parse(nextClaimAt) : NaN;
  if (daily?.claimedToday && !(Number.isFinite(next) && now >= next)) return { ...base, status: 'taken' };
  if (!daily) return { ...base, status: 'unknown' };
  if (state.pending?.type === 'claim') return { ...base, status: 'busy' };
  if (state.pending) return { ...base, status: 'waiting' };
  return { ...base, status: 'available' };
}

/** Time left as hours and whole minutes, rounded up so it never reads 0 分 early. */
export function countdown(ms) {
  const totalMinutes = Math.max(0, Math.ceil(Math.max(0, ms) / 60_000));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60, totalMinutes };
}

// ---------------------------------------------------------------------------------------------
// Idempotency: one key per intent, kept across a network failure or a timeout and reused on
// retry; dropped on success, on a definite refusal, or when the intent changes.

export function createIntentKeys(newKey = defaultKey) {
  let held = null;
  return {
    keyFor(intent) {
      const id = intentId(intent);
      if (!held || held.id !== id) held = { id, key: newKey() };
      return held.key;
    },
    settle(intent, result) {
      if (held && held.id === intentId(intent) && (result?.ok || result?.kind !== 'unavailable')) held = null;
    },
    clear() { held = null; },
    peek() { return held ? { ...held } : null; },
  };
}

// ---------------------------------------------------------------------------------------------
// Polling. The market events route is not on main yet: probe it once, use it when it answers
// with { events, cursor, retryAfterSeconds }, otherwise refresh the overview every 30–60 s.

export const POLL = Object.freeze({
  eventsDefaultS: 15, eventsMinS: 5, eventsMaxS: 60,
  fallbackMinS: 30, fallbackSpanS: 30,
  rateLimitedS: 60,
  backoffS: Object.freeze([15, 30, 60]),
  debounceMs: 1500,
});
const STOP_KINDS = new Set(['closed', 'signed-out', 'account-changed', 'invite-only', 'needs-starter']);

export function validEventsAnswer(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.events)) return false;
  const cursor = value.cursor;
  if (!(cursor === null || cursor === undefined || (typeof cursor === 'string' && CURSOR_RE.test(cursor)) || (Number.isSafeInteger(cursor) && cursor >= 0))) return false;
  return value.retryAfterSeconds === undefined || value.retryAfterSeconds === null || Number.isFinite(value.retryAfterSeconds);
}

export function createPollPlan({
  pollEvents,
  refresh,
  onActivity = refresh,
  onStop = () => {},
  isHidden = () => false,
  isAlive = () => true,
  setTimeout: setTimer,
  clearTimeout: clearTimer,
  random = Math.random,
} = {}) {
  let mode = 'probe', cursor = null, timer = null, debounce = null, failures = 0, stopped = false, waiting = false, lastDelayMs = null;
  const clampEvents = seconds => (Number.isFinite(seconds) ? Math.min(POLL.eventsMaxS, Math.max(POLL.eventsMinS, seconds)) : POLL.eventsDefaultS);
  const jitter = () => POLL.fallbackMinS + Math.min(0.999, Math.max(0, Number(random()) || 0)) * POLL.fallbackSpanS;

  function schedule(seconds) {
    if (stopped) return;
    if (timer !== null) clearTimer(timer);
    lastDelayMs = Math.round(seconds * 1000);
    timer = setTimer(tick, lastDelayMs);
  }
  function stop() {
    stopped = true;
    if (timer !== null) clearTimer(timer);
    if (debounce !== null) clearTimer(debounce);
    timer = null; debounce = null;
  }
  function activity() {
    if (debounce !== null) clearTimer(debounce);
    debounce = setTimer(() => { debounce = null; if (!stopped && isAlive()) onActivity(); }, POLL.debounceMs);
  }
  async function tick() {
    timer = null;
    if (stopped) return;
    if (!isAlive()) return stop();
    if (isHidden()) { waiting = true; return; }
    let result;
    try {
      result = mode === 'fallback' ? await refresh() : await pollEvents(mode === 'probe' ? null : cursor);
    } catch {
      result = { ok: false, status: 0, code: 'NETWORK', details: {}, kind: 'unavailable' };
    }
    if (stopped) return;
    if (!isAlive()) return stop();
    handle(result ?? { ok: false, status: 0, kind: 'unavailable', details: {} });
  }
  function handle(result) {
    if (mode !== 'fallback') {
      if (result.ok && validEventsAnswer(result.value)) {
        const probing = mode === 'probe';
        failures = 0; mode = 'events';
        if (result.value.cursor !== undefined && result.value.cursor !== null) cursor = String(result.value.cursor);
        if (!probing && result.value.events.length) activity();
        return schedule(clampEvents(result.value.retryAfterSeconds));
      }
      if (result.ok || result.status === 404 || result.status === 405) {
        failures = 0; mode = 'fallback';
        return schedule(jitter());
      }
    } else if (result.ok) {
      failures = 0;
      return schedule(jitter());
    }
    if (STOP_KINDS.has(result.kind)) { stop(); return onStop(result); }
    if (result.status === 429 || result.kind === 'rate-limited') {
      const wait = result.details?.retryAfterSeconds;
      return schedule(Number.isFinite(wait) && wait > 0 ? wait : POLL.rateLimitedS);
    }
    const wait = POLL.backoffS[Math.min(failures, POLL.backoffS.length - 1)];
    failures += 1;
    return schedule(wait);
  }

  return {
    start() { if (!stopped && timer === null) tick(); },
    stop,
    resume() { if (waiting && !stopped) { waiting = false; tick(); } },
    get mode() { return mode; },
    get cursor() { return cursor; },
    get stopped() { return stopped; },
    get paused() { return waiting; },
    get lastDelayMs() { return lastDelayMs; },
  };
}
