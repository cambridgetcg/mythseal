// The T0 Trading Post screen's logic (trading-post-core.mjs): constants pinned to market-core.mjs,
// the price check, the only ledger paths it can build, the client's headers, keys and refresh retry,
// error classification, the reducer and selectors for every state, idempotency keys, the poll plan
// and the native carrier. docs/TRADING-POST-SCREEN.md describes the screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MARKET_FEE_BPS, MIN_LISTING_PRICE, MAX_LISTING_PRICE, PRESET_TRADER_HANDLES as CORE_HANDLES, PRESET_TRADE_NOTES as CORE_NOTES,
  DAILY_CLAIM_COINS as CORE_CLAIM_COINS, DAILY_CLAIM_CARD_COUNT as CORE_CLAIM_CARDS, calculateMarketFee,
} from '../market-core.mjs';
import {
  MIN_PRICE, MAX_PRICE, FEE_BPS, LISTING_HOURS, DAILY_CLAIM_COINS, DAILY_CLAIM_CARD_COUNT, PRESET_TRADER_HANDLES, PRESET_TRADE_NOTES,
  LEDGER_ROUTES, feeFor, checkPrice, classify, createTradingPostClient, normalizeSnapshot, normalizeOverview,
  initialState, reduce, tradeBlock, buyState, sellState, claimView, countdown, listableAssets, deckAssets, myListings, listedElsewhere,
  createIntentKeys, createPollPlan, validEventsAnswer, POLL, CLOSED_CODES, KNOWN_CODES,
} from '../trading-post-core.mjs';
import { createNativeAccountTransport } from '../account-native-transport.mjs';
import { createAccountController } from '../account-client.mjs';
import { createFakeLedger, fakeLedgerFetch, FIXED_NOW, MY_PUBLIC_ID, sampleListings } from './support/trading-post-ledger.mjs';

const ACCOUNT_ID = '11111111-2222-4333-8444-555555555555';
const WALLET_OR_SEAL = /wallet|\/seal\b|\bseal\b|collectible|siwe/i;
let keySerial = 0;
const newKey = () => `tp-test-${++keySerial}`;
function clientFor(ledger, options = {}) {
  const fetchImpl = fakeLedgerFetch(ledger);
  const client = createTradingPostClient({ fetchImpl, getAccountId: () => ACCOUNT_ID, newKey, ...options });
  return { client, fetchImpl };
}

/** Load the way the screen does: account, then overview and the daily claim together. */
async function loadState(ledger, state = initialState(ACCOUNT_ID)) {
  const { client } = clientFor(ledger);
  const account = await client.getAccount();
  if (!account.ok) return { state: reduce(state, { type: 'failed', result: account }), client };
  const [overview, daily] = await Promise.all([client.getOverview(), client.getDailyClaim()]);
  if (!overview.ok) return { state: reduce(state, { type: 'failed', result: overview }), client };
  return { state: reduce(state, { type: 'loaded', account: account.value, overview: overview.value, daily: daily.ok ? daily.value : null, dailyKind: daily.ok ? null : daily.kind }), client };
}
async function write(state, client, intent, keys = createIntentKeys(newKey), now = FIXED_NOW) {
  const key = keys.keyFor(intent);
  const pending = reduce(state, { type: 'pending', intent });
  const call = { claim: () => client.claimDaily(key), starter: () => client.takeStarter(key), list: () => client.createListing(intent, key), cancel: () => client.cancelListing(intent.listingId, key), buy: () => client.buyListing(intent.listingId, key) }[intent.type];
  const result = await call();
  keys.settle(intent, result);
  return { result, state: reduce(pending, result.ok ? { type: 'write-ok', intent, value: result.value, now } : { type: 'write-failed', intent, result, now }) };
}

test('the screen constants equal market-core.mjs, which the screen does not import', () => {
  assert.equal(MIN_PRICE, MIN_LISTING_PRICE);
  assert.equal(MAX_PRICE, MAX_LISTING_PRICE);
  assert.equal(FEE_BPS, MARKET_FEE_BPS);
  assert.equal(LISTING_HOURS, 72, 'the ledger route defaults durationHours to 72');
  assert.equal(DAILY_CLAIM_COINS, CORE_CLAIM_COINS);
  assert.equal(DAILY_CLAIM_CARD_COUNT, CORE_CLAIM_CARDS);
  assert.deepEqual([...PRESET_TRADER_HANDLES], [...CORE_HANDLES]);
  assert.deepEqual({ ...PRESET_TRADE_NOTES }, Object.fromEntries(Object.entries(CORE_NOTES).filter(([code]) => code).map(([code, label]) => [code, label.zh])));
});

test('price limits and the fee match calculateMarketFee', () => {
  for (const [input, ok, reason] of [[19, false, 'low'], [20, true, null], [100000, true, null], [100001, false, 'high'], [20.5, false, 'integer'], ['', false, 'empty'],
    ['20.5', false, 'integer'], ['abc', false, 'integer'], ['1e3', false, 'integer'], [' 50 ', true, null], ['-20', false, 'integer'], [null, false, 'empty']]) {
    const result = checkPrice(input);
    assert.equal(result.ok, ok, `${JSON.stringify(input)}`);
    assert.equal(result.reason, reason, `${JSON.stringify(input)}`);
  }
  assert.deepEqual(checkPrice('120'), { ok: true, price: 120, fee: 6, net: 114, reason: null });
  for (let price = MIN_PRICE; price <= 5000; price += 1) {
    const expected = calculateMarketFee(price);
    assert.equal(feeFor(price), expected.feeCoins, `fee at ${price}`);
    assert.equal(checkPrice(price).net, expected.netCoins);
  }
  for (const price of [9_999, 10_000, 54_321, 99_999, 100_000]) assert.equal(feeFor(price), calculateMarketFee(price).feeCoins);
});

test('the client builds only the ledger paths in its table: cancel is DELETE, buy posts {} as JSON, ids are checked first', async () => {
  assert.deepEqual(Object.keys(LEDGER_ROUTES).sort(), ['account', 'buyListing', 'cancelListing', 'createListing', 'dailyClaim', 'dailyStatus', 'events', 'overview', 'starter']);
  for (const route of Object.values(LEDGER_ROUTES)) {
    const path = route.path(route.method === 'DELETE' || /buy/.test(route.path.toString()) ? 'ms-trade-000101' : undefined);
    assert.match(path, /^\/api\/v1\/ledger\//);
    assert.doesNotMatch(path, WALLET_OR_SEAL);
  }
  assert.equal(LEDGER_ROUTES.cancelListing.method, 'DELETE');
  assert.equal(LEDGER_ROUTES.events.path('42'), '/api/v1/ledger/market/events?after=42');
  assert.equal(LEDGER_ROUTES.events.path(null), '/api/v1/ledger/market/events');
  assert.throws(() => LEDGER_ROUTES.events.path('a b/../wallet'), TypeError);
  for (const bad of ['ms-trade-1', '../wallet/link', 'ms-trade-000101/../../seal', 'ms-asset-000001', '', null]) assert.throws(() => LEDGER_ROUTES.buyListing.path(bad), TypeError);

  const ledger = createFakeLedger({ starter: true, coins: 500 });
  const { client } = clientFor(ledger);
  for (const result of await Promise.all([
    client.buyListing('../../wallet/challenge'), client.cancelListing('ms-trade-12'), client.createListing({ assetId: 'ms-asset-1', priceCoins: 50 }),
    client.createListing({ assetId: 'ms-asset-000009', priceCoins: 19 }), client.pollEvents('../seal'),
  ])) {
    assert.equal(result.ok, false);
    assert.equal(result.status, 0);
    assert.equal(result.code, 'INVALID_INPUT');
  }
  assert.equal(ledger.calls.length, 0, 'refused before any request');

  await client.buyListing('ms-trade-000101', 'tp-buy-key');
  await client.cancelListing('ms-trade-000101', 'tp-cancel-key');
  const [buy, cancel] = ledger.calls;
  assert.equal(buy.method, 'POST');
  assert.equal(buy.path, '/api/v1/ledger/market/listings/ms-trade-000101/buy');
  assert.equal(buy.headers['content-type'], 'application/json');
  assert.deepEqual(buy.body, {});
  assert.equal(buy.headers['idempotency-key'], 'tp-buy-key');
  assert.equal(cancel.method, 'DELETE');
  assert.equal(cancel.path, '/api/v1/ledger/market/listings/ms-trade-000101');
  assert.equal(cancel.body, null, 'cancel sends no body');
  assert.equal(cancel.headers['idempotency-key'], 'tp-cancel-key');
});

test('every request carries the session guard; writes carry JSON and an Idempotency-Key, reads never a key', async () => {
  const ledger = createFakeLedger({});
  const { client } = clientFor(ledger);
  await client.getAccount();
  await client.takeStarter();
  await client.getOverview();
  await client.getDailyClaim();
  await client.claimDaily();
  const mine = (await client.getAccount()).value.assets.find(asset => !ledger.deck.includes(asset.assetId));
  await client.createListing({ assetId: mine.assetId, priceCoins: 120 });
  await client.pollEvents(null);
  assert.ok(ledger.calls.length >= 8);
  for (const call of ledger.calls) {
    assert.equal(call.headers.accept, 'application/json');
    assert.equal(call.headers['x-mythseal-account'], ACCOUNT_ID);
    assert.equal(call.credentials, 'same-origin');
    assert.equal(call.cache, 'no-store');
    assert.doesNotMatch(call.path, WALLET_OR_SEAL);
    if (call.method === 'GET') assert.equal(call.headers['idempotency-key'], undefined, `${call.path}: no key on a read`);
    else {
      assert.match(call.headers['idempotency-key'], /^tp-/, `${call.method} ${call.path}`);
      assert.equal(call.headers['content-type'], 'application/json');
    }
  }
  const listing = ledger.calls.find(call => call.method === 'POST' && call.path === '/api/v1/ledger/market/listings');
  assert.deepEqual(listing.body, { assetId: mine.assetId, priceCoins: 120, durationHours: 72 }, 'T0 sends no note and the default duration');
});

test('a write refused inside the refresh margin refreshes with GET account and retries once with the same key', async () => {
  const ledger = createFakeLedger({ starter: true });
  const inner = fakeLedgerFetch(ledger);
  let refused = 0;
  const fetchImpl = async (url, init) => {
    if (init.method === 'POST' && refused === 0) {
      refused += 1;
      ledger.calls.push({ method: init.method, path: url, headers: Object.fromEntries(new Headers(init.headers).entries()), refusedForRefresh: true });
      return new Response(JSON.stringify({ error: { code: 'session_refresh_required', message: 'Refresh your session before retrying this market action.' } }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
    return inner(url, init);
  };
  const client = createTradingPostClient({ fetchImpl, getAccountId: () => ACCOUNT_ID, newKey });
  const result = await client.claimDaily('tp-claim-key');
  assert.equal(result.ok, true);
  assert.deepEqual(ledger.calls.map(call => `${call.method} ${call.path}`), [
    'POST /api/v1/ledger/daily-claim', 'GET /api/v1/ledger/account', 'POST /api/v1/ledger/daily-claim',
  ]);
  assert.equal(ledger.calls[0].headers['idempotency-key'], 'tp-claim-key');
  assert.equal(ledger.calls[2].headers['idempotency-key'], 'tp-claim-key', 'the retry reuses the key');
});

test('the client runs every request under the session lock and times out with an abort', async () => {
  const ledger = createFakeLedger({ starter: true });
  const order = [];
  const withSessionLock = async operation => { order.push('lock'); const value = await operation(); order.push('unlock'); return value; };
  const { client } = clientFor(ledger, { withSessionLock });
  await client.getAccount();
  assert.deepEqual(order, ['lock', 'unlock']);

  const timers = [];
  const hanging = async (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  const slow = createTradingPostClient({ fetchImpl: hanging, newKey, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => {} });
  const pending = slow.getOverview();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(timers[0].ms, 15_000);
  timers[0].fn();
  assert.deepEqual(await pending, { ok: false, status: 0, code: 'TIMEOUT', details: {}, kind: 'unavailable' });
});

test('classify: every not-open answer is closed, never an error', () => {
  for (const code of CLOSED_CODES) assert.equal(classify(code === 'not_found' || code === 'NOT_FOUND' ? 404 : 503, code), 'closed', code);
  assert.equal(classify(404, '', { json: false }), 'closed', 'a non-JSON 404');
  assert.equal(classify(503, '', { json: false }), 'closed', 'a non-JSON 503');
  assert.equal(classify(200, '', { json: false }), 'closed', 'an HTML page where JSON was expected');
  const table = {
    BETA_INVITE_REQUIRED: [403, 'invite-only'], UNAUTHORIZED: [401, 'signed-out'], unauthenticated: [401, 'signed-out'], binding_required: [401, 'signed-out'],
    ACCOUNT_DELETED: [410, 'signed-out'], ACCOUNT_MISMATCH: [409, 'account-changed'], UNKNOWN_ACCOUNT: [404, 'needs-starter'],
    TRADE_ACCOUNT_TOO_NEW: [403, 'too-new'], REGION_HOLD: [451, 'region-hold'], DAILY_CLAIM_ALREADY_TAKEN: [409, 'claim-taken'],
    REVIEW_COUNTERPARTY_REQUIRED: [403, 'review-sandbox'], REVIEW_COIN_CAP_EXCEEDED: [403, 'review-sandbox'],
    REVIEW_SANDBOX_UNCONFIGURED: [503, 'trading-paused'], REVIEW_SANDBOX_MISCONFIGURED: [503, 'trading-paused'], REVIEW_SANDBOX_UNAVAILABLE: [503, 'trading-paused'],
    DAILY_CLAIM_UNAVAILABLE: [503, 'claim-unavailable'], RATE_LIMITED: [429, 'rate-limited'], INSUFFICIENT_COINS: [409, 'rejected'],
    LISTING_NOT_OPEN: [409, 'rejected'], UNKNOWN_LISTING: [404, 'rejected'], STARTER_ALREADY_GRANTED: [409, 'rejected'],
    AUTH_UNAVAILABLE: [503, 'unavailable'], ORIGIN_REJECTED: [403, 'unavailable'], session_refresh_required: [401, 'unavailable'],
  };
  for (const [code, [status, kind]] of Object.entries(table)) assert.equal(classify(status, code), kind, code);
  assert.equal(classify(451, ''), 'region-hold');
  assert.equal(classify(429, ''), 'rate-limited');
  assert.equal(classify(500, 'SOMETHING_NEW'), 'unavailable');
  assert.equal(classify(400, 'SOMETHING_NEW'), 'rejected');
  assert.equal(classify(0, ''), 'unavailable');
  assert.ok(KNOWN_CODES.length > 40);
});

test('closed: each closing answer, the account Worker 404 not_found and a non-JSON 404/503, closes the panel calmly', async () => {
  const answers = [
    { status: 503, body: { error: { code: 'MARKET_BETA_DISABLED', message: 'x' } } },
    { status: 503, body: { error: { code: 'NATIVE_DISABLED', message: 'x' } } },
    { status: 503, body: { error: { code: 'MARKET_BETA_UNAVAILABLE', message: 'x' } } },
    { status: 503, body: { error: { code: 'LEDGER_DISABLED', message: 'x' } } },
    { status: 503, body: { error: { code: 'LEDGER_UNAVAILABLE', message: 'x' } } },
    { status: 503, body: { error: { code: 'native_unavailable', message: 'x' } } },
    { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Ledger route not found.' } } },
    { status: 404, body: { error: { code: 'not_found', message: 'This account endpoint does not exist.' } } },
    { status: 404, body: '<!doctype html><title>Not found</title>' },
    { status: 503, body: '<html>Service Unavailable</html>' },
  ];
  for (const closedAnswer of answers) {
    const { state } = await loadState(createFakeLedger({ open: false, closedAnswer }));
    assert.equal(state.phase, 'closed', JSON.stringify(closedAnswer));
  }
  const invite = await loadState(createFakeLedger({ inviteOnly: true }));
  assert.equal(invite.state.phase, 'invite-only');
  const changed = await loadState(createFakeLedger({ mismatch: true }));
  assert.equal(changed.state.phase, 'account-changed');
});

test('needs-starter, then the starter, then ready; STARTER_ALREADY_GRANTED is not an error', async () => {
  const ledger = createFakeLedger({});
  let { state, client } = await loadState(ledger);
  assert.equal(state.phase, 'needs-starter');
  const starter = await write(state, client, { type: 'starter' });
  assert.equal(starter.result.ok, true);
  ({ state } = await loadState(ledger, state));
  assert.equal(state.phase, 'ready');
  assert.equal(deckAssets(state).length, 8);
  assert.equal(listableAssets(state).length, 0, 'the starter deck is not tradable');
  const again = await client.takeStarter('tp-another');
  assert.equal(again.code, 'STARTER_ALREADY_GRANTED');
  assert.equal(again.kind, 'rejected');
});

test('the daily claim: a 3-card receipt with the next claim time; taken from GET and from 409', async () => {
  const ledger = createFakeLedger({ starter: true, coins: 0 });
  let { state, client } = await loadState(ledger);
  assert.equal(claimView(state, FIXED_NOW).status, 'available');
  assert.equal(claimView(state, FIXED_NOW).coins, 100);
  assert.equal(claimView(state, FIXED_NOW).cardsPerClaim, 3);
  const claimed = await write(state, client, { type: 'claim' });
  state = claimed.state;
  assert.equal(state.lastReceipt.type, 'claim');
  assert.equal(state.lastReceipt.coins, 100);
  assert.equal(state.lastReceipt.cards.length, 3);
  assert.equal(new Set(state.lastReceipt.cards.map(card => card.templateId)).size, 3);
  assert.equal(state.lastReceipt.nextClaimAt, '2026-12-11T00:00:00.000Z');
  assert.equal(state.snapshot.coins, 100);
  assert.equal(listableAssets(state).length, 3, 'claimed cards can be listed');
  assert.equal(claimView(state, FIXED_NOW).status, 'taken');
  assert.equal(claimView(state, Date.parse('2026-12-11T00:00:01Z')).status, 'available', 'a new UTC day opens it again');

  const fromGet = await loadState(createFakeLedger({ starter: true, claimedToday: true }));
  assert.equal(claimView(fromGet.state, FIXED_NOW).status, 'taken');
  assert.equal(claimView(fromGet.state, FIXED_NOW).nextClaimAt, '2026-12-11T00:00:00.000Z');

  const staleLedger = createFakeLedger({ starter: true });
  const stale = await loadState(staleLedger);
  staleLedger.claimedToday = true; // claimed in another tab after this one loaded
  const refused = await write(stale.state, stale.client, { type: 'claim' });
  assert.equal(refused.result.kind, 'claim-taken');
  assert.equal(refused.result.details.nextClaimAt, '2026-12-11T00:00:00.000Z');
  assert.equal(claimView(refused.state, FIXED_NOW).status, 'taken');
});

test('too new: tradableAt and a countdown; writes open again once the injected clock passes it; the claim is not age-gated', async () => {
  const tradableAt = '2026-12-11T09:30:00.000Z';
  const ledger = createFakeLedger({ starter: true, coins: 500, tradableAt });
  let { state, client } = await loadState(ledger);
  assert.equal(tradeBlock(state, FIXED_NOW), null, 'nothing is known before a write is refused');
  const listing = state.listings[0];
  const refused = await write(state, client, { type: 'buy', listingId: listing.listingId, priceCoins: listing.priceCoins });
  assert.equal(refused.result.kind, 'too-new');
  state = refused.state;
  assert.equal(state.tradableAt, tradableAt);
  const block = tradeBlock(state, FIXED_NOW);
  assert.equal(block.reason, 'too-new');
  assert.deepEqual(countdown(block.remainingMs), { hours: 21, minutes: 30, totalMinutes: 1290 });
  assert.deepEqual(countdown(61_000), { hours: 0, minutes: 2, totalMinutes: 2 }, 'rounded up, never 0 分 early');
  assert.equal(buyState(state, listing, FIXED_NOW).reason, 'too-new');
  assert.equal(claimView(state, FIXED_NOW).status, 'available', 'a new account can claim before it can trade');
  const later = Date.parse(tradableAt) + 1;
  assert.equal(tradeBlock(state, later), null);
  assert.equal(buyState(state, listing, later).ok, true);
  // From retryAfterSeconds alone.
  const fromSeconds = reduce(initialState(), { type: 'write-failed', intent: { type: 'buy' }, result: { ok: false, kind: 'too-new', code: 'TRADE_ACCOUNT_TOO_NEW', details: { retryAfterSeconds: 3600 } }, now: FIXED_NOW });
  assert.equal(fromSeconds.tradableAt, new Date(FIXED_NOW + 3_600_000).toISOString());
});

test('region hold blocks trade writes and the claim, and leaves browsing and cancelling open', async () => {
  const ledger = createFakeLedger({ starter: true, coins: 500 });
  let { state, client } = await loadState(ledger);
  const claimed = await write(state, client, { type: 'claim' });
  state = claimed.state;
  const asset = listableAssets(state)[0];
  const listed = await write(state, client, { type: 'list', assetId: asset.assetId, priceCoins: 80 });
  state = listed.state;
  assert.equal(listed.result.ok, true);
  ({ state } = await loadState(ledger, state));
  assert.equal(myListings(state).length, 1);
  ledger.config.region = true;
  const other = state.listings.find(item => item.sellerPublicId !== MY_PUBLIC_ID);
  const refused = await write(state, client, { type: 'buy', listingId: other.listingId, priceCoins: other.priceCoins });
  assert.equal(refused.result.status, 451);
  assert.equal(refused.result.kind, 'region-hold');
  state = refused.state;
  assert.equal(state.regionHold, true);
  assert.equal(buyState(state, other, FIXED_NOW).reason, 'region');
  assert.equal(sellState(reduce(state, { type: 'draft', assetId: listableAssets(state)[0]?.assetId ?? null, price: '50' }), FIXED_NOW).reason, 'region');
  assert.equal(claimView(state, Date.parse('2026-12-11T01:00:00Z')).status, 'region');
  const browse = await client.getOverview();
  assert.equal(browse.ok, true, 'browsing stays open');
  const cancelled = await write(state, client, { type: 'cancel', listingId: myListings(state)[0].listingId });
  assert.equal(cancelled.result.ok, true, 'cancelling stays open');
  assert.equal(cancelled.state.lastReceipt.type, 'cancel');
  assert.equal(myListings(cancelled.state).length, 0);
});

test('review sandbox (403) and trading paused (503) are notes, not a closed panel; 429 waits; account-changed and unavailable', async () => {
  const review = await loadState(createFakeLedger({ starter: true, coins: 500, reviewCode: 'REVIEW_COUNTERPARTY_REQUIRED' }));
  const listing = review.state.listings[0];
  const reviewed = await write(review.state, review.client, { type: 'buy', listingId: listing.listingId, priceCoins: listing.priceCoins });
  assert.equal(reviewed.result.kind, 'review-sandbox');
  assert.equal(reviewed.state.phase, 'ready');
  assert.equal(reviewed.state.reviewNote, 'REVIEW_COUNTERPARTY_REQUIRED');

  const paused = await loadState(createFakeLedger({ starter: true, coins: 500, paused: true }));
  const refused = await write(paused.state, paused.client, { type: 'buy', listingId: listing.listingId, priceCoins: listing.priceCoins });
  assert.equal(refused.result.status, 503);
  assert.equal(refused.result.kind, 'trading-paused');
  assert.equal(refused.state.phase, 'ready');
  assert.equal(refused.state.tradingPaused, true);
  assert.equal(buyState(refused.state, listing, FIXED_NOW).reason, 'paused');

  const limited = reduce({ ...paused.state }, { type: 'write-failed', intent: { type: 'claim' }, result: { ok: false, status: 429, code: 'RATE_LIMITED', kind: 'rate-limited', details: { retryAfterSeconds: 7 } }, now: FIXED_NOW });
  assert.deepEqual(limited.notice, { kind: 'rate-limited', code: 'RATE_LIMITED', retryAfterSeconds: 7 });

  const changed = reduce(paused.state, { type: 'write-failed', intent: { type: 'claim' }, result: { ok: false, status: 409, code: 'ACCOUNT_MISMATCH', kind: 'account-changed', details: {} } });
  assert.equal(changed.phase, 'account-changed');

  const ledger = createFakeLedger({ starter: true });
  const fetchImpl = fakeLedgerFetch(ledger, { failNext: 1 });
  const client = createTradingPostClient({ fetchImpl, getAccountId: () => ACCOUNT_ID, newKey });
  const down = await client.getAccount();
  assert.deepEqual(down, { ok: false, status: 0, code: 'NETWORK', details: {}, kind: 'unavailable' });
  assert.equal(reduce(initialState(), { type: 'failed', result: down }).phase, 'unavailable');
  assert.equal((await client.getAccount()).ok, true, 'a retry reaches the server');
});

test('one Idempotency-Key per intent: reused after a network failure, new for a new intent, dropped on success', async () => {
  const ledger = createFakeLedger({ starter: true, coins: 500 });
  const fetchImpl = fakeLedgerFetch(ledger);
  const client = createTradingPostClient({ fetchImpl, getAccountId: () => ACCOUNT_ID, newKey });
  const keys = createIntentKeys(newKey);
  const intent = { type: 'buy', listingId: 'ms-trade-000101', priceCoins: 60 };
  fetchImpl.failNext(1);
  const first = keys.keyFor(intent);
  const lost = await client.buyListing(intent.listingId, first);
  keys.settle(intent, lost);
  assert.equal(lost.kind, 'unavailable');
  const second = keys.keyFor(intent);
  assert.equal(second, first, 'the same intent retries with the same key');
  const done = await client.buyListing(intent.listingId, second);
  keys.settle(intent, done);
  assert.equal(done.ok, true);
  assert.notEqual(keys.keyFor(intent), first, 'a new intent after success gets a new key');
  const other = keys.keyFor({ type: 'buy', listingId: 'ms-trade-000103', priceCoins: 25 });
  assert.notEqual(other, first);
  const refusedKey = keys.keyFor({ type: 'claim' });
  keys.settle({ type: 'claim' }, { ok: false, kind: 'claim-taken' });
  assert.notEqual(keys.keyFor({ type: 'claim' }), refusedKey, 'a definite refusal drops the key');
  // A replayed key returns the first answer, so a retried buy never buys twice.
  const replay = await client.buyListing(intent.listingId, first);
  assert.equal(replay.ok, true);
  assert.equal(ledger.coins, 440);
  assert.equal(ledger.calls.filter(call => call.path.endsWith('/buy') && !call.dropped).length, 2);
});

test('normalizeSnapshot keeps four fields and drops linked addresses and unknown fields', () => {
  const raw = { publicId: MY_PUBLIC_ID, coins: 12, revision: 4, activeDeckAssetIds: ['ms-asset-000001', 'nope'], linkedWallets: ['0x1234567890abcdef'],
    assets: [{ assetId: 'ms-asset-000001', templateId: 'qingxiao', printingId: 'legacy/qingxiao', custody: 'owned', xp: 3, level: 2, provenance: [{ from: 'x' }], origin: 'server-starter' }, { assetId: 'local-uid-7', templateId: 'x' }] };
  const snapshot = normalizeSnapshot(raw);
  assert.deepEqual(Object.keys(snapshot).sort(), ['activeDeckAssetIds', 'assets', 'coins', 'publicId']);
  assert.deepEqual(snapshot.activeDeckAssetIds, ['ms-asset-000001']);
  assert.deepEqual(snapshot.assets, [{ assetId: 'ms-asset-000001', templateId: 'qingxiao', printingId: 'legacy/qingxiao', custody: 'owned', xp: 3, level: 2 }]);
  assert.doesNotMatch(JSON.stringify(snapshot), /0x|wallet/i);
  assert.equal(normalizeSnapshot({ coins: 'many' }), null);
});

test('overview listings: preset handles and notes only, mine by public id or by asset, cards on a stall beyond the newest 50', () => {
  const { listings } = normalizeOverview({ listings: [...sampleListings(), { listingId: 'bad' }, sampleListings()[0]] });
  assert.equal(listings.length, 3, 'invalid and duplicate rows are dropped');
  assert.equal(listings[0].sellerHandle, '霧隱行者');
  assert.equal(listings[0].note, 'fair-swap');
  assert.equal(listings[1].sellerHandle, null, 'a free-text handle is never kept');
  assert.equal(listings[1].note, '', 'an unknown note code is dropped');
  assert.equal(listings[2].templateId, 'not-a-real-card');
  const state = { ...initialState(), phase: 'ready', listings, snapshot: { publicId: MY_PUBLIC_ID, coins: 0, activeDeckAssetIds: [], assets: [
    { assetId: 'ms-asset-900103', templateId: 'kongzi', printingId: null, custody: 'listed', xp: 0, level: 1 },
    { assetId: 'ms-asset-000777', templateId: 'pangu', printingId: null, custody: 'listed', xp: 0, level: 1 },
  ] } };
  assert.deepEqual(myListings(state).map(item => item.listingId), ['ms-trade-000103'], 'an asset of mine on a stall is mine even without a public id match');
  assert.deepEqual(listedElsewhere(state).map(asset => asset.assetId), ['ms-asset-000777']);
  assert.equal(buyState(state, listings[2], FIXED_NOW).reason, 'mine');
  assert.equal(buyState(state, listings[0], FIXED_NOW).reason, 'coins');
});

test('sellState: a card must be chosen and the price valid; busy while a request is in flight', () => {
  const state = { ...initialState(), phase: 'ready', listings: [], snapshot: { publicId: MY_PUBLIC_ID, coins: 0, activeDeckAssetIds: ['ms-asset-000001'], assets: [
    { assetId: 'ms-asset-000001', templateId: 'qingxiao', printingId: null, custody: 'owned', xp: 0, level: 1 },
    { assetId: 'ms-asset-000002', templateId: 'pangu', printingId: null, custody: 'owned', xp: 0, level: 1 },
  ] } };
  assert.deepEqual(listableAssets(state).map(asset => asset.assetId), ['ms-asset-000002'], 'deck cards cannot be listed');
  assert.equal(sellState(state, FIXED_NOW).reason, 'pick');
  const picked = reduce(state, { type: 'draft', assetId: 'ms-asset-000002' });
  assert.equal(sellState(picked, FIXED_NOW).reason, 'empty');
  assert.equal(sellState(reduce(picked, { type: 'draft', price: '19' }), FIXED_NOW).reason, 'low');
  const ready = reduce(picked, { type: 'draft', price: '20' });
  assert.equal(sellState(ready, FIXED_NOW).ok, true);
  assert.equal(sellState(reduce(ready, { type: 'pending', intent: { type: 'claim' } }), FIXED_NOW).reason, 'busy');
  assert.equal(sellState(reduce(picked, { type: 'draft', assetId: 'ms-asset-000001', price: '50' }), FIXED_NOW).reason, 'pick', 'a deck card is not a choice');
});

test('a network failure keeps the confirmation so 確認 retries; a refusal clears it', () => {
  const state = { ...initialState(), phase: 'ready', confirm: { kind: 'buy', listingId: 'ms-trade-000101' } };
  const lost = reduce(state, { type: 'write-failed', intent: { type: 'buy', listingId: 'ms-trade-000101' }, result: { ok: false, status: 0, code: 'NETWORK', kind: 'unavailable', details: {} } });
  assert.deepEqual(lost.confirm, state.confirm);
  const refused = reduce(state, { type: 'write-failed', intent: { type: 'buy', listingId: 'ms-trade-000101' }, result: { ok: false, status: 409, code: 'LISTING_NOT_OPEN', kind: 'rejected', details: {} } });
  assert.equal(refused.confirm, null);
  assert.deepEqual(refused.notice, { kind: 'rejected', code: 'LISTING_NOT_OPEN', retryAfterSeconds: null });
  const gone = reduce(state, { type: 'refreshed', overview: { listings: [] } });
  assert.equal(gone.confirm, null, 'a stall that has gone takes its confirmation with it');
});

function fakeTimers() {
  let id = 0;
  const pending = new Map();
  return {
    setTimeout: (fn, ms) => { id += 1; pending.set(id, { fn, ms }); return id; },
    clearTimeout: handle => { pending.delete(handle); },
    delays: () => [...pending.values()].map(entry => entry.ms),
    async fire(index = 0) {
      const [handle, entry] = [...pending.entries()][index];
      pending.delete(handle);
      await entry.fn();
      for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve));
    },
    size: () => pending.size,
  };
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve)); };

test('poll plan: the events route when it answers, with its delay clamped to 5–60 s; activity refreshes, debounced', async () => {
  const timers = fakeTimers();
  const answers = [
    { ok: true, status: 200, value: { events: [], cursor: 'c1', retryAfterSeconds: 2 } },
    { ok: true, status: 200, value: { events: [{ kind: 'listing.filled' }], cursor: 'c2', retryAfterSeconds: 600 } },
    { ok: true, status: 200, value: { events: [], cursor: 'c2' } },
  ];
  const cursors = [];
  let refreshed = 0;
  const plan = createPollPlan({
    pollEvents: async cursor => { cursors.push(cursor); return answers.shift(); },
    refresh: async () => { refreshed += 1; return { ok: true, status: 200 }; },
    ...timers,
  });
  plan.start();
  await flush();
  assert.equal(plan.mode, 'events');
  assert.deepEqual(cursors, [null], 'the probe sends no cursor');
  assert.equal(plan.lastDelayMs, POLL.eventsMinS * 1000, 'clamped up to 5 s');
  await timers.fire();
  assert.deepEqual(cursors, [null, 'c1']);
  assert.equal(plan.lastDelayMs, POLL.eventsMaxS * 1000, 'clamped down to 60 s');
  assert.equal(timers.delays().includes(POLL.debounceMs), true, 'activity is debounced');
  const poll = [...timers.delays()].indexOf(POLL.debounceMs);
  await timers.fire(poll);
  assert.equal(refreshed, 1);
  await timers.fire();
  assert.equal(plan.lastDelayMs, POLL.eventsDefaultS * 1000, 'no retryAfterSeconds: 15 s');
  assert.equal(validEventsAnswer({ events: [], cursor: 'a b' }), false);
  plan.stop();
  assert.equal(timers.size(), 0);
});

test('poll plan: 404, 405 or a bad shape fall back to refreshing the overview every 30–60 s with injected jitter; backoff; 429', async () => {
  for (const probe of [{ ok: false, status: 404, kind: 'closed', code: 'NOT_FOUND', details: {} }, { ok: false, status: 405, kind: 'rejected', details: {} }, { ok: true, status: 200, value: { nope: true } }]) {
    const timers = fakeTimers();
    const results = [{ ok: true, status: 200 }, { ok: false, status: 503, kind: 'unavailable', details: {} }, { ok: false, status: 0, kind: 'unavailable', details: {} }, { ok: false, status: 502, kind: 'unavailable', details: {} }, { ok: false, status: 502, kind: 'unavailable', details: {} }, { ok: false, status: 429, kind: 'rate-limited', details: { retryAfterSeconds: 9 } }, { ok: false, status: 429, kind: 'rate-limited', details: {} }, { ok: true, status: 200 }];
    let refreshes = 0;
    const plan = createPollPlan({ pollEvents: async () => probe, refresh: async () => { refreshes += 1; return results.shift(); }, random: () => 0.5, ...timers });
    plan.start();
    await flush();
    assert.equal(plan.mode, 'fallback', JSON.stringify(probe));
    assert.equal(plan.lastDelayMs, 45_000, 'jitter 0.5 → 45 s');
    const delays = [];
    for (let i = 0; i < 8; i += 1) { await timers.fire(); delays.push(plan.lastDelayMs); }
    assert.equal(refreshes, 8);
    assert.deepEqual(delays, [45_000, 15_000, 30_000, 60_000, 60_000, 9_000, 60_000, 45_000]);
    plan.stop();
  }
  const low = createPollPlan({ pollEvents: async () => ({ ok: false, status: 404, details: {} }), refresh: async () => ({ ok: true }), random: () => 0, ...fakeTimers() });
  low.start(); await flush();
  assert.equal(low.lastDelayMs, 30_000);
  const high = createPollPlan({ pollEvents: async () => ({ ok: false, status: 404, details: {} }), refresh: async () => ({ ok: true }), random: () => 0.9999, ...fakeTimers() });
  high.start(); await flush();
  assert.ok(high.lastDelayMs < 60_000 && high.lastDelayMs >= 59_900);
});

test('poll plan: pauses while hidden, stops when the root is gone, stops on closed, signed-out or account-changed', async () => {
  const timers = fakeTimers();
  let hidden = false, alive = true, polls = 0;
  const plan = createPollPlan({ pollEvents: async () => { polls += 1; return { ok: true, status: 200, value: { events: [], cursor: '1' } }; }, refresh: async () => ({ ok: true }), isHidden: () => hidden, isAlive: () => alive, ...timers });
  plan.start(); await flush();
  assert.equal(polls, 1);
  hidden = true;
  await timers.fire();
  assert.equal(polls, 1, 'no request while hidden');
  assert.equal(plan.paused, true);
  assert.equal(timers.size(), 0);
  hidden = false;
  plan.resume(); await flush();
  assert.equal(polls, 2);
  alive = false;
  await timers.fire();
  assert.equal(polls, 2, 'no request once the root has left the document');
  assert.equal(plan.stopped, true);

  for (const kind of ['closed', 'signed-out', 'account-changed']) {
    const t2 = fakeTimers();
    const stops = [];
    const answers = [{ ok: true, status: 200, value: { events: [], cursor: '1' } }, { ok: false, status: kind === 'signed-out' ? 401 : kind === 'closed' ? 503 : 409, kind, details: {} }];
    const p2 = createPollPlan({ pollEvents: async () => answers.shift(), refresh: async () => ({ ok: true }), onStop: result => stops.push(result.kind), ...t2 });
    p2.start(); await flush();
    await t2.fire();
    assert.equal(p2.stopped, true, kind);
    assert.deepEqual(stops, [kind]);
    assert.equal(t2.size(), 0);
  }
});

test('native: ledger calls go to https://mythseal.com/api/native/v1/ledger/… with the envelope, through the account controller’s own queue', async () => {
  const ledger = createFakeLedger({ starter: true });
  const seen = [];
  let releaseFirst;
  const gate = new Promise(resolve => { releaseFirst = resolve; });
  const networkFetch = async (url, init) => {
    seen.push({ url, credentials: init.credentials, authorization: init.headers.get('authorization'), account: init.headers.get('x-mythseal-account'), key: init.headers.get('idempotency-key'), binding: init.headers.get('x-mythseal-binding') });
    if (url.endsWith('/api/native/v1/account')) {
      await gate;
      return new Response(JSON.stringify({ authenticated: true, emailEnabled: true, user: { id: ACCOUNT_ID, email: 'traveller@example.invalid' }, journeyVersions: [1] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const path = new URL(url).pathname + new URL(url).search;
    const answer = ledger.handle({ method: init.method, path, headers: Object.fromEntries(init.headers.entries()), body: init.body ? JSON.parse(init.body) : null, credentials: init.credentials });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
  };
  const plugin = { get: async () => ({ envelope: 'ms1.fixture-envelope' }), set: async () => {}, clear: async () => {}, signBinding: async () => ({ header: 'v1.binding-fixture' }) };
  const transport = createNativeAccountTransport({ apiOrigin: 'https://mythseal.com', platform: 'ios', plugin, fetchImpl: networkFetch });
  const account = createAccountController({ getLocalProfile: () => null, restoreLocalProfile: async () => null, fetchImpl: transport.fetch, withSessionLock: transport.withSessionLock, platform: 'ios', clientVersion: '0.7.0' });
  const carrier = account.getTransport();
  assert.equal(carrier.fetchImpl, transport.fetch, 'the same fetch');
  assert.equal(carrier.withSessionLock, transport.withSessionLock, 'the same queue');
  const init = account.init();
  await flush();
  const client = createTradingPostClient({ fetchImpl: carrier.fetchImpl, withSessionLock: carrier.withSessionLock, getAccountId: () => ACCOUNT_ID, newKey });
  const ledgerRead = client.getAccount();
  await flush();
  assert.deepEqual(seen.map(call => call.url), ['https://mythseal.com/api/native/v1/account'], 'the ledger call waits behind the account call in one queue');
  releaseFirst();
  await init;
  const snapshot = await ledgerRead;
  assert.equal(snapshot.ok, true);
  await client.claimDaily('tp-native-claim');
  const ledgerCalls = seen.filter(call => call.url.includes('/ledger/'));
  assert.deepEqual(ledgerCalls.map(call => call.url), ['https://mythseal.com/api/native/v1/ledger/account', 'https://mythseal.com/api/native/v1/ledger/daily-claim']);
  for (const call of ledgerCalls) {
    assert.equal(call.credentials, 'omit');
    assert.equal(call.authorization, 'Mythseal ms1.fixture-envelope');
    assert.equal(call.account, ACCOUNT_ID);
    assert.equal(call.binding, 'v1.binding-fixture');
  }
  assert.equal(ledgerCalls[1].key, 'tp-native-claim');
});
