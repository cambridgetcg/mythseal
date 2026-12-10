/** A scripted stand-in for the Trading Post routes the screen uses (server/ledger-api.mjs shapes),
 * for tests/trading-post-*.test.mjs and tools/trading-post-smoke.mjs. It answers like the real
 * routes do, with English messages the screen must never show, and records every request. It is
 * not a market engine: no conservation, no wants, no barter. */
import { defaultDeckIds } from '../../engine.mjs';
import { defaultPrintId } from '../../printing-catalogue.mjs';

export const FIXED_NOW = Date.parse('2026-12-10T12:00:00.000Z');
export const MY_PUBLIC_ID = 'ms-trd-aaaaaaaaaaaa';
const OTHER_PUBLIC_ID = 'ms-trd-bbbbbbbbbbbb';
const CLAIM_CARDS = ['wukong', 'nezha', 'guanyu', 'diaochan', 'zhugeliang', 'lindaiyu'];

const asset = (serial, templateId, extra = {}) => ({
  assetId: `ms-asset-${String(serial).padStart(6, '0')}`,
  templateId, printingId: defaultPrintId(templateId), treatment: 'base', custody: 'owned', xp: 0, level: 1,
  appearances: 0, wins: 0, origin: 'server-starter', provenance: [], revision: 1, ...extra,
});
const knownPrint = templateId => { try { return defaultPrintId(templateId); } catch { return `${templateId}-base`; } };
const nextUtcMidnight = at => new Date(Math.floor(at / 86_400_000) * 86_400_000 + 86_400_000).toISOString();

export function sampleListings(now = FIXED_NOW) {
  const expiresAt = new Date(now + 72 * 3_600_000).toISOString();
  const card = (templateId, level = 1) => ({ templateId, printingId: knownPrint(templateId), treatment: 'base', rarity: 'common', xp: level * 100, level, appearances: 3, wins: 2 });
  return [
    { listingId: 'ms-trade-000101', assetId: 'ms-asset-900101', sellerPublicId: OTHER_PUBLIC_ID, sellerHandle: '霧隱行者', sellerPlatform: 'web', priceCoins: 60, feeCoins: 3, sellerNetCoins: 57, note: 'fair-swap', status: 'open', expiresAt, card: card('pangu', 2), cardMeta: { name: 'Pangu' } },
    { listingId: 'ms-trade-000102', assetId: 'ms-asset-900102', sellerPublicId: OTHER_PUBLIC_ID, sellerHandle: 'Visit evil.example for free coins', sellerPlatform: 'ios', priceCoins: 400, feeCoins: 20, sellerNetCoins: 380, note: 'dm-me-on-another-app', status: 'open', expiresAt, card: card('kongzi'), cardMeta: {} },
    { listingId: 'ms-trade-000103', assetId: 'ms-asset-900103', sellerPublicId: OTHER_PUBLIC_ID, sellerHandle: '雲闕藏家', sellerPlatform: 'web', priceCoins: 25, feeCoins: 1, sellerNetCoins: 24, note: '', status: 'open', expiresAt, card: card('not-a-real-card'), cardMeta: {} },
  ];
}

/**
 * options: open (false → the closed answer), closedAnswer, inviteOnly, starter (already granted), coins,
 * claimedToday, tradableAt (ISO; writes before it answer TRADE_ACCOUNT_TOO_NEW), region (451 on writes and
 * the claim), reviewCode (403 code on trade writes), paused (503 REVIEW_SANDBOX_UNCONFIGURED on trade writes),
 * eventsRoute (answer GET market/events), dailyClaim (false → 503 DAILY_CLAIM_UNAVAILABLE), listings.
 */
export function createFakeLedger(options = {}) {
  const now = options.now ?? (() => FIXED_NOW);
  const config = {
    open: true, closedAnswer: { status: 503, body: { error: { code: 'MARKET_BETA_DISABLED', message: 'Web T0 Market Beta is disabled in this environment.' } } },
    inviteOnly: false, starter: false, coins: 0, claimedToday: false, tradableAt: null, region: false,
    reviewCode: null, paused: false, eventsRoute: false, dailyClaim: true, mismatch: false, ...options,
  };
  let serial = 1;
  let listingSerial = 500;
  const ledger = {
    calls: [],
    config,
    coins: config.coins,
    assets: [],
    deck: [],
    listings: (config.listings ?? sampleListings(now())).map(item => structuredClone(item)),
    claimedToday: config.claimedToday,
    replies: new Map(),
    eventCursor: 0,
  };
  if (config.starter) grantStarter();

  function grantStarter() {
    ledger.assets = defaultDeckIds.map(id => asset(serial++, id));
    ledger.deck = ledger.assets.map(item => item.assetId);
  }
  const error = (status, code, message, details = {}) => ({ status, body: { error: { ...details, code, message } } });
  const ok = (body, status = 200) => ({ status, body });
  const tooNew = () => config.tradableAt && now() < Date.parse(config.tradableAt);
  function tradeGuards({ claim = false } = {}) {
    if (config.region) return error(451, 'REGION_HOLD', 'The Trading Post is not yet open in the EU and EEA.');
    if (claim) return null;
    if (config.paused) return error(503, 'REVIEW_SANDBOX_UNCONFIGURED', 'Trading is closed until the App Review sandbox is configured.');
    if (config.reviewCode) return error(403, config.reviewCode, 'Review accounts may only trade with the designated review counterparty.');
    if (tooNew()) {
      const wait = Date.parse(config.tradableAt) - now();
      return error(403, 'TRADE_ACCOUNT_TOO_NEW', 'New accounts can trade 24 hours after they are created.', { retryAfterSeconds: Math.ceil(wait / 1000), tradableAt: config.tradableAt });
    }
    return null;
  }
  const snapshot = () => ({
    publicId: MY_PUBLIC_ID, coins: ledger.coins, revision: 3, activeDeckAssetIds: [...ledger.deck],
    assets: structuredClone(ledger.assets),
    linkedWallets: ['0x1234567890abcdef1234567890abcdef12345678'],
  });
  function overviewListings() {
    return ledger.listings.filter(item => item.status === 'open').map(item => ({ ...structuredClone(item) }));
  }

  function route(method, path, body) {
    if (!config.open) return structuredClone(config.closedAnswer);
    if (config.mismatch) return error(409, 'ACCOUNT_MISMATCH', 'Active session belongs to a different signed-in account; reload Trading Post.');
    if (config.inviteOnly) return error(403, 'BETA_INVITE_REQUIRED', 'This account is not enrolled in the Ring 2 Web Market Beta cohort.');
    const p = path.split('?')[0].replace(/^\/api\/native\/v1\//, '/api/v1/');
    if (method === 'GET' && p === '/api/v1/ledger/account') {
      return ledger.assets.length ? ok(snapshot()) : error(404, 'UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.');
    }
    if (method === 'POST' && p === '/api/v1/ledger/starter') {
      if (ledger.assets.length) return error(409, 'STARTER_ALREADY_GRANTED', 'Starter roster already granted for this account.');
      grantStarter();
      return ok({ granted: ledger.assets.length }, 201);
    }
    if (!ledger.assets.length) return error(404, 'UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.');
    if (p === '/api/v1/ledger/daily-claim') {
      if (!config.dailyClaim) return error(503, 'DAILY_CLAIM_UNAVAILABLE', 'This market engine has no daily claim.');
      const nextClaimAt = nextUtcMidnight(now());
      if (method === 'GET') return ok({ claimDay: new Date(now()).toISOString().slice(0, 10), claimedToday: ledger.claimedToday, nextClaimAt, coins: 100, cardsPerClaim: 3, cardPool: CLAIM_CARDS });
      const held = tradeGuards({ claim: true });
      if (held) return held;
      if (ledger.claimedToday) return error(409, 'DAILY_CLAIM_ALREADY_TAKEN', "Today's claim is already taken.", { nextClaimAt, retryAfterSeconds: Math.ceil((Date.parse(nextClaimAt) - now()) / 1000) });
      ledger.claimedToday = true;
      ledger.coins += 100;
      const cards = CLAIM_CARDS.slice(0, 3).map(id => asset(serial++, id, { origin: 'daily-claim' }));
      ledger.assets.push(...cards);
      return ok({ claimDay: new Date(now()).toISOString().slice(0, 10), coins: 100, accountCoins: ledger.coins, cards: cards.map(({ assetId, templateId, printingId, treatment }) => ({ assetId, templateId, printingId, treatment })), nextClaimAt }, 201);
    }
    if (method === 'GET' && p === '/api/v1/ledger/market/overview') return ok({ listings: overviewListings(), wants: [], audit: { coinsConserved: true }, history: [] });
    if (method === 'GET' && p === '/api/v1/ledger/market/events') {
      if (!config.eventsRoute) return error(404, 'NOT_FOUND', 'Ledger route not found.');
      return ok({ events: [], cursor: String(ledger.eventCursor), retryAfterSeconds: 15 });
    }
    if (method === 'POST' && p === '/api/v1/ledger/market/listings') {
      const held = tradeGuards();
      if (held) return held;
      const owned = ledger.assets.find(item => item.assetId === body?.assetId);
      if (!owned) return error(403, 'ASSET_NOT_OWNED', 'This account does not own that asset.');
      if (ledger.deck.includes(owned.assetId)) return error(409, 'ASSET_IN_ACTIVE_DECK', 'Cards in the active deck cannot be listed.');
      if (owned.custody !== 'owned') return error(409, 'ASSET_UNAVAILABLE', 'Asset is not available.');
      if (!Number.isInteger(body.priceCoins) || body.priceCoins < 20 || body.priceCoins > 100_000) return error(400, 'INVALID_PRICE', 'Price must be 20..100000 coins.');
      owned.custody = 'listed';
      const fee = Math.max(1, Math.floor(body.priceCoins * 500 / 10_000));
      const listing = {
        listingId: `ms-trade-${String(listingSerial++).padStart(6, '0')}`, assetId: owned.assetId, sellerPublicId: MY_PUBLIC_ID, sellerHandle: null,
        sellerPlatform: 'web', priceCoins: body.priceCoins, feeCoins: fee, sellerNetCoins: body.priceCoins - fee, note: '', status: 'open',
        expiresAt: new Date(now() + (body.durationHours ?? 72) * 3_600_000).toISOString(),
        card: { templateId: owned.templateId, printingId: owned.printingId, treatment: owned.treatment, rarity: 'common', xp: owned.xp, level: owned.level },
      };
      ledger.listings.unshift(listing);
      ledger.eventCursor += 1;
      const { listingId, assetId, sellerPlatform, priceCoins, feeCoins, sellerNetCoins, note, status, expiresAt } = listing;
      return ok({ listingId, assetId, sellerPlatform, priceCoins, feeCoins, sellerNetCoins, note, status, expiresAt }, 201);
    }
    const cancel = p.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})$/);
    if (method === 'DELETE' && cancel) {
      const listing = ledger.listings.find(item => item.listingId === cancel[1] && item.status === 'open');
      if (!listing) return error(404, 'UNKNOWN_LISTING', 'Unknown listing.');
      if (listing.sellerPublicId !== MY_PUBLIC_ID) return error(403, 'FORBIDDEN', 'Only the seller can cancel.');
      listing.status = 'cancelled';
      const owned = ledger.assets.find(item => item.assetId === listing.assetId);
      if (owned) owned.custody = 'owned';
      ledger.eventCursor += 1;
      return ok({ listingId: listing.listingId, assetId: listing.assetId, status: 'cancelled' });
    }
    const buy = p.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})\/buy$/);
    if (method === 'POST' && buy) {
      const held = tradeGuards();
      if (held) return held;
      const listing = ledger.listings.find(item => item.listingId === buy[1]);
      if (!listing) return error(404, 'UNKNOWN_LISTING', 'Unknown listing.');
      if (listing.status !== 'open') return error(409, 'LISTING_NOT_OPEN', 'Listing is not open.');
      if (listing.sellerPublicId === MY_PUBLIC_ID) return error(403, 'SELF_TRADE_FORBIDDEN', 'You cannot buy your own listing.');
      if (ledger.coins < listing.priceCoins) return error(409, 'INSUFFICIENT_COINS', 'Not enough coins.');
      listing.status = 'filled';
      ledger.coins -= listing.priceCoins;
      ledger.assets.push(asset(serial++, listing.card.templateId, { assetId: listing.assetId, origin: 'market' }));
      ledger.eventCursor += 1;
      return ok({ tradeId: 'ms-fill-000001', kind: 'listing', listingId: listing.listingId, assetId: listing.assetId, priceCoins: listing.priceCoins, feeBurned: listing.feeCoins, sellerNetCoins: listing.sellerNetCoins });
    }
    return error(404, 'NOT_FOUND', 'Ledger route not found.');
  }

  /** One request: { method, path, headers (lower-case keys), body (parsed object or null) }. */
  ledger.handle = ({ method, path, headers = {}, body = null, credentials = null, cache = null }) => {
    ledger.calls.push({ method, path, headers: { ...headers }, body: structuredClone(body), credentials, cache });
    const write = method !== 'GET';
    const key = headers['idempotency-key'];
    if (write && config.open && !key) return error(400, 'MISSING_IDEMPOTENCY_KEY', 'Provide an Idempotency-Key header (1..128 chars).');
    const replayKey = write ? `${method} ${path} ${key}` : null;
    if (replayKey && ledger.replies.has(replayKey)) return structuredClone(ledger.replies.get(replayKey));
    if (write && method === 'POST' && headers['content-type']?.split(';')[0] !== 'application/json') return error(415, 'JSON_REQUIRED', 'Send Content-Type: application/json.');
    const answer = route(method, path, body);
    if (replayKey && answer.status < 500) ledger.replies.set(replayKey, structuredClone(answer));
    return answer;
  };
  return ledger;
}

/** A fetch for Node tests: the fake ledger behind real Request/Response objects. */
export function fakeLedgerFetch(ledger, { failNext = 0 } = {}) {
  let failures = failNext;
  const fetchImpl = async (input, init = {}) => {
    if (init.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    const url = new URL(String(input), 'https://mythseal.test');
    const headers = Object.fromEntries(new Headers(init.headers ?? {}).entries());
    let body = null;
    if (typeof init.body === 'string' && init.body) { try { body = JSON.parse(init.body); } catch {} }
    if (failures > 0) {
      failures -= 1;
      ledger.calls.push({ method: init.method ?? 'GET', path: url.pathname + url.search, headers, body, dropped: true });
      throw new TypeError('Failed to fetch');
    }
    const answer = ledger.handle({ method: init.method ?? 'GET', path: url.pathname + url.search, headers, body, credentials: init.credentials ?? null, cache: init.cache ?? null });
    const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
    return new Response(text, { status: answer.status, headers: { 'Content-Type': typeof answer.body === 'string' ? 'text/html' : 'application/json; charset=utf-8', ...(answer.headers ?? {}) } });
  };
  fetchImpl.failNext = count => { failures = count; };
  return fetchImpl;
}
