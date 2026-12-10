/** Regression tests for the 2026-12-04 account review's Trading Post findings (T2, T3, T4).
 * T1 (pseudonymous player_id) and the Postgres half of T2/T4 are proven against live Postgres by
 * supabase/tests/authoritative_ledger_v1.sql and tools/verify-{ledger,market}-postgres.mjs. */
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { defaultDeckIds } from '../engine.mjs';
import { CrossPlatformMarket } from '../market-core.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler, stripInternalIds } from '../server/ledger-api.mjs';
import { buildPhaseTMigration } from '../tools/export-phase-t-migration.mjs';

const ORIGIN = 'https://mythseal.com';
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const REVIEW_EMAIL = 'app-review@mythseal.test';

const REVIEWER = '11111111-1111-4111-8111-111111111111';
const COUNTERPARTY = '22222222-2222-4222-8222-222222222222';
const BYSTANDER = '33333333-3333-4333-8333-333333333333';
const REVIEWER_RECREATED = '44444444-4444-4444-8444-444444444444';

function makeReq(path, { method = 'GET', actor, email = null, key, body, origin = ORIGIN } = {}) {
  const headers = new Headers();
  if (actor) headers.set('x-test-actor', actor);
  if (email) headers.set('x-test-email', email);
  if (key) headers.set('idempotency-key', key);
  if (method !== 'GET') {
    headers.set('origin', origin);
    headers.set('content-type', 'application/json');
  }
  return new Request(`${origin}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function makeHarness() {
  const ledger = new AuthoritativeLedger();
  const market = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  for (const [accountId, handle] of [
    [REVIEWER, '雲闕藏家'],
    [COUNTERPARTY, '青燈弈客'],
    [BYSTANDER, '煙波行者'],
  ]) {
    market.registerAccount({ accountId, handle, platform: 'web', startingCoins: 1000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  }
  const handle = createLedgerHandler({
    ledger,
    market,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      const email = request.headers.get('x-test-email');
      return id ? { id, platform: 'web', ...(email ? { email } : {}) } : null;
    },
  });
  return { ledger, market, handle };
}

async function listCard(handle, env, { actor, email = null, assetId, priceCoins = 200, key }) {
  return handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor,
      email,
      key,
      body: { assetId, priceCoins, note: 'fair-swap' },
    }),
    env,
  );
}

async function buy(handle, env, { actor, email = null, listingId, key }) {
  return handle(makeReq(`/api/v1/ledger/market/listings/${listingId}/buy`, { method: 'POST', actor, email, key, body: {} }), env);
}

async function overviewListingIds(handle, env, { actor, email = null }) {
  const res = await handle(makeReq('/api/v1/ledger/market/overview', { actor, email }), env);
  assert.equal(res.status, 200);
  return (await res.json()).listings.map(l => l.listingId);
}

test('T3: trade writes fail closed until the review sandbox is configured or declared off', async () => {
  const { market, handle } = makeHarness();
  const card = market.grantCard({ ownerId: BYSTANDER, templateId: 'tieshan' });
  const bare = { LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN };

  const refused = await listCard(handle, bare, { actor: BYSTANDER, assetId: card.assetId, key: 't3-unconf' });
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).error.code, 'REVIEW_SANDBOX_UNCONFIGURED');

  // A stale REVIEW_TRADER_USER_ID alone does not count as configuration.
  const legacyOnly = await listCard(handle, { ...bare, REVIEW_TRADER_USER_ID: REVIEWER }, {
    actor: BYSTANDER,
    assetId: card.assetId,
    key: 't3-legacy-only',
  });
  assert.equal(legacyOnly.status, 503);
  assert.equal((await legacyOnly.json()).error.code, 'REVIEW_SANDBOX_UNCONFIGURED');

  // Reads stay open.
  assert.equal((await handle(makeReq('/api/v1/ledger/market/overview', { actor: BYSTANDER }), bare)).status, 200);

  // A deployment with no App Review account says so explicitly.
  const off = await listCard(handle, { ...bare, REVIEW_TRADING_SANDBOX: 'off' }, {
    actor: BYSTANDER,
    assetId: card.assetId,
    key: 't3-off',
  });
  assert.equal(off.status, 201);

  // Loopback dev origins (the local market-dev-server) need no review settings.
  const localOrigin = 'http://127.0.0.1:8124';
  const localCard = market.grantCard({ ownerId: BYSTANDER, templateId: 'liuer' });
  const local = await handle(
    makeReq('/api/v1/ledger/market/listings', {
      method: 'POST',
      actor: BYSTANDER,
      key: 't3-local',
      origin: localOrigin,
      body: { assetId: localCard.assetId, priceCoins: 150, note: 'fair-swap' },
    }),
    { LEDGER_ENABLED: 'true', APP_ORIGIN: localOrigin, ALLOW_INSECURE_LOCAL_AUTH: 'true' },
  );
  assert.equal(local.status, 201);
});

test('T3: the reviewer is keyed on the verified REVIEW_EMAIL and stays sandboxed after the account is re-created', async () => {
  const { market, handle } = makeHarness();
  const env = {
    LEDGER_ENABLED: 'true',
    APP_ORIGIN: ORIGIN,
    // Case and spacing differ from the session email on purpose; the comparison normalizes both.
    REVIEW_EMAIL: ' App-Review@Mythseal.test ',
    REVIEW_TRADER_COUNTERPARTY_ID: COUNTERPARTY,
    REVIEW_TRADER_COIN_CAP: '300',
    // "off" never switches off a configured REVIEW_EMAIL.
    REVIEW_TRADING_SANDBOX: 'off',
  };
  const revCard = market.grantCard({ ownerId: REVIEWER, templateId: 'wukong' });
  const cpCard = market.grantCard({ ownerId: COUNTERPARTY, templateId: 'nezha' });
  const byCard = market.grantCard({ ownerId: BYSTANDER, templateId: 'tieshan' });

  // No REVIEW_TRADER_USER_ID anywhere: the email alone identifies the reviewer.
  const overCap = await listCard(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL, assetId: revCard.assetId, priceCoins: 350, key: 'r-over' });
  assert.equal(overCap.status, 403);
  assert.equal((await overCap.json()).error.code, 'REVIEW_COIN_CAP_EXCEEDED');

  const revList = await (await listCard(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL, assetId: revCard.assetId, key: 'r-list' })).json();
  const cpList = await (await listCard(handle, env, { actor: COUNTERPARTY, assetId: cpCard.assetId, key: 'c-list' })).json();
  const byList = await (await listCard(handle, env, { actor: BYSTANDER, assetId: byCard.assetId, key: 'b-list' })).json();
  assert.ok(revList.listingId && cpList.listingId && byList.listingId);
  assert.deepEqual(market.listReviewSandboxPublicIds(), [market.getPublicId(REVIEWER)]);

  // Visibility: the reviewer sees only itself and the counterparty; bystanders never see the reviewer.
  const revSees = await overviewListingIds(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL });
  assert.deepEqual(revSees.sort(), [revList.listingId, cpList.listingId].sort());
  const bySees = await overviewListingIds(handle, env, { actor: BYSTANDER });
  assert.equal(bySees.includes(revList.listingId), false);

  // Cross-isolation both ways.
  const revBuysBystander = await buy(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL, listingId: byList.listingId, key: 'r-buy-b' });
  assert.equal(revBuysBystander.status, 403);
  assert.equal((await revBuysBystander.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');
  const bystanderBuysReviewer = await buy(handle, env, { actor: BYSTANDER, listingId: revList.listingId, key: 'b-buy-r' });
  assert.equal(bystanderBuysReviewer.status, 403);
  assert.equal((await bystanderBuysReviewer.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');

  // The review account is deleted during review and the owner re-creates it: a new auth UUID, same address.
  market.registerAccount({ accountId: REVIEWER_RECREATED, handle: '雲闕藏家', platform: 'ios', startingCoins: 1000, completedMatches: 5, createdAt: '2026-11-01T00:00:00.000Z' });
  const recreatedSees = await overviewListingIds(handle, env, { actor: REVIEWER_RECREATED, email: 'APP-REVIEW@mythseal.test' });
  assert.equal(recreatedSees.includes(byList.listingId), false, 'Re-created review account must not see real listings');
  const recreatedBuys = await buy(handle, env, {
    actor: REVIEWER_RECREATED,
    email: 'APP-REVIEW@mythseal.test',
    listingId: byList.listingId,
    key: 'r2-buy-b',
  });
  assert.equal(recreatedBuys.status, 403);
  assert.equal((await recreatedBuys.json()).error.code, 'REVIEW_COUNTERPARTY_REQUIRED');
  assert.equal(market.listReviewSandboxPublicIds().length, 2);

  // Even if REVIEW_EMAIL later changes, the flagged accounts stay sandboxed in the ledger.
  const movedEnv = { ...env, REVIEW_EMAIL: 'next-review@mythseal.test' };
  const flaggedStillBlocked = await buy(handle, movedEnv, { actor: REVIEWER, listingId: byList.listingId, key: 'r-buy-b-moved' });
  assert.equal(flaggedStillBlocked.status, 403);
  const bystanderStillBlocked = await buy(handle, movedEnv, { actor: BYSTANDER, listingId: revList.listingId, key: 'b-buy-r-moved' });
  assert.equal(bystanderStillBlocked.status, 403);

  // The owner-run counterparty can still complete the review trade, under the cap.
  const cpBuysReviewer = await buy(handle, env, { actor: COUNTERPARTY, listingId: revList.listingId, key: 'c-buy-r' });
  assert.equal(cpBuysReviewer.status, 200);
  const revBuysCounterparty = await buy(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL, listingId: cpList.listingId, key: 'r-buy-c' });
  assert.equal(revBuysCounterparty.status, 200);
});

test('T3: a reviewer with no usable counterparty fails closed while other players keep trading', async () => {
  const { market, handle } = makeHarness();
  const env = { LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN, REVIEW_EMAIL };
  const revCard = market.grantCard({ ownerId: REVIEWER, templateId: 'wukong' });
  const byCard = market.grantCard({ ownerId: BYSTANDER, templateId: 'tieshan' });

  const misconf = await listCard(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL, assetId: revCard.assetId, key: 'm-r' });
  assert.equal(misconf.status, 503);
  assert.equal((await misconf.json()).error.code, 'REVIEW_SANDBOX_MISCONFIGURED');
  assert.deepEqual(await overviewListingIds(handle, env, { actor: REVIEWER, email: REVIEW_EMAIL }), []);

  const byOk = await listCard(handle, env, { actor: BYSTANDER, assetId: byCard.assetId, key: 'm-b' });
  assert.equal(byOk.status, 201);

  // A counterparty id that has no ledger account is as unusable as a missing one.
  const ghostEnv = { ...env, REVIEW_TRADER_COUNTERPARTY_ID: '55555555-5555-4555-8555-555555555555' };
  const ghost = await listCard(handle, ghostEnv, { actor: REVIEWER, email: REVIEW_EMAIL, assetId: revCard.assetId, key: 'm-r-ghost' });
  assert.equal(ghost.status, 503);
  assert.equal((await ghost.json()).error.code, 'REVIEW_SANDBOX_MISCONFIGURED');
});

test('T3: a trade target missing at check time is refused, not traded without the sandbox checks', async () => {
  const { market, handle } = makeHarness();
  const env = {
    LEDGER_ENABLED: 'true',
    APP_ORIGIN: ORIGIN,
    REVIEW_EMAIL,
    REVIEW_TRADER_COUNTERPARTY_ID: COUNTERPARTY,
    REVIEW_TRADER_COIN_CAP: '300',
  };
  market.markReviewSandbox(REVIEWER);
  const byListing = market.createListing({
    actorId: BYSTANDER,
    assetId: market.grantCard({ ownerId: BYSTANDER, templateId: 'tieshan' }).assetId,
    priceCoins: 200,
    idempotencyKey: 'mt-b-list',
  });
  const revListing = market.createListing({
    actorId: REVIEWER,
    assetId: market.grantCard({ ownerId: REVIEWER, templateId: 'wukong' }).assetId,
    priceCoins: 200,
    idempotencyKey: 'mt-r-list',
  });
  // Set up straight on the engine, past the route gates: what matters is what the routes do next.
  const revBarter = market.proposeBarterOnListing({
    actorId: REVIEWER,
    listingId: byListing.listingId,
    offeredAssetIds: [market.grantCard({ ownerId: REVIEWER, templateId: 'nezha' }).assetId],
    idempotencyKey: 'mt-r-barter',
  });
  const revWant = market.postWantOrder({ actorId: REVIEWER, templateId: 'liuer', offerCoins: 100, idempotencyKey: 'mt-r-want' });
  const byWantCard = market.grantCard({ ownerId: BYSTANDER, templateId: 'liuer' });
  const revCode = market.createFriendTradeCode({
    actorId: REVIEWER,
    offeredAssetIds: [market.grantCard({ ownerId: REVIEWER, templateId: 'wukong' }).assetId],
    idempotencyKey: 'mt-r-code',
  });
  const byBarterCard = market.grantCard({ ownerId: BYSTANDER, templateId: 'nezha' });

  // The check-time read finds nothing: the target was committed after it, and the trade would succeed.
  market.getTradeTargetMeta = () => null;
  const post = (path, actor, key, body = {}) =>
    handle(
      makeReq(path, { method: 'POST', actor, email: actor === REVIEWER ? REVIEW_EMAIL : null, key, body }),
      env,
    );
  const refusals = [
    [await post(`/api/v1/ledger/market/listings/${byListing.listingId}/buy`, REVIEWER, 'mt-1'), 'UNKNOWN_LISTING'],
    [await post(`/api/v1/ledger/market/listings/${revListing.listingId}/buy`, BYSTANDER, 'mt-2'), 'UNKNOWN_LISTING'],
    [
      await post('/api/v1/ledger/barters', BYSTANDER, 'mt-3', {
        listingId: revListing.listingId,
        offeredAssetIds: [byBarterCard.assetId],
        note: 'fair-swap',
      }),
      'UNKNOWN_LISTING',
    ],
    [await post(`/api/v1/ledger/barters/${revBarter.barterId}/accept`, BYSTANDER, 'mt-4'), 'UNKNOWN_BARTER'],
    [
      await post(`/api/v1/ledger/wants/${revWant.wantOrderId}/fulfill`, BYSTANDER, 'mt-5', { assetId: byWantCard.assetId }),
      'UNKNOWN_WANT',
    ],
    [
      await post(`/api/v1/ledger/friend-codes/${revCode.code}/redeem`, BYSTANDER, 'mt-6', { counterAssetIds: [] }),
      'UNKNOWN_CODE',
    ],
  ];
  for (const [res, code] of refusals) {
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, code);
  }
  assert.equal(market.listings.get(byListing.listingId).status, 'open');
  assert.equal(market.listings.get(revListing.listingId).status, 'open');
  assert.equal(market.barters.get(revBarter.barterId).status, 'open');
  assert.equal(market.wants.get(revWant.wantOrderId).status, 'open');
  assert.equal(market.friendCodes.get(revCode.code).status, 'open');

  // A barter must name its listing; with none there is no party to check.
  const noListing = await post('/api/v1/ledger/barters', BYSTANDER, 'mt-7', {
    listingId: 42,
    offeredAssetIds: [byBarterCard.assetId],
    note: 'fair-swap',
  });
  assert.equal(noListing.status, 400);
  assert.equal((await noListing.json()).error.code, 'INVALID_LISTING_ID');

  // An unconfigured sandbox still answers first, before any target lookup.
  const unconfigured = await handle(
    makeReq(`/api/v1/ledger/market/listings/${byListing.listingId}/buy`, { method: 'POST', actor: BYSTANDER, key: 'mt-8', body: {} }),
    { LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN },
  );
  assert.equal(unconfigured.status, 503);
  assert.equal((await unconfigured.json()).error.code, 'REVIEW_SANDBOX_UNCONFIGURED');
});

test('T2: notifications, passports, snapshots, profiles and errors carry no UUIDs', async () => {
  const { ledger, market, handle } = makeHarness();
  const env = { LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN, REVIEW_TRADING_SANDBOX: 'off' };
  const card = market.grantCard({ ownerId: COUNTERPARTY, templateId: 'nezha' });

  // A price alert names the seller; a sale names the buyer. Neither id may reach the inbox.
  const alert = await handle(
    makeReq('/api/v1/ledger/market/alerts', {
      method: 'POST',
      actor: BYSTANDER,
      key: 't2-alert',
      body: { templateId: 'nezha', maxPriceCoins: 400 },
    }),
    env,
  );
  assert.equal(alert.status, 201);
  assert.doesNotMatch(await alert.text(), UUID_RE);
  const listing = await (await listCard(handle, env, { actor: COUNTERPARTY, assetId: card.assetId, priceCoins: 300, key: 't2-list' })).json();
  assert.equal((await buy(handle, env, { actor: BYSTANDER, listingId: listing.listingId, key: 't2-buy' })).status, 200);

  for (const [actor, path] of [
    [BYSTANDER, '/api/v1/ledger/market/notifications'],
    [COUNTERPARTY, '/api/v1/ledger/market/notifications'],
    [BYSTANDER, `/api/v1/ledger/market/assets/${card.assetId}/passport`],
    [BYSTANDER, '/api/v1/ledger/market/alerts'],
    [BYSTANDER, '/api/v1/ledger/market/overview'],
    [BYSTANDER, `/api/v1/ledger/market/profile/${market.getPublicId(COUNTERPARTY)}`],
  ]) {
    const res = await handle(makeReq(path, { actor }), env);
    assert.equal(res.status, 200, path);
    assert.doesNotMatch(await res.text(), UUID_RE, `${path} must carry no UUID`);
  }
  const inbox = await (await handle(makeReq('/api/v1/ledger/market/notifications', { actor: COUNTERPARTY }), env)).json();
  assert.ok(inbox.items.some(ev => ev.eventType === 'stall_sold'));

  // Raw UUID profile lookups are not routed at all.
  const rawProfile = await handle(makeReq(`/api/v1/ledger/market/profile/${COUNTERPARTY}`, { actor: BYSTANDER }), env);
  assert.equal(rawProfile.status, 404);

  // The account snapshot and starter grant leave out the caller's own ids, including mint provenance `to`.
  assert.equal((await handle(makeReq('/api/v1/ledger/starter', { method: 'POST', actor: BYSTANDER, key: 't2-st', body: {} }), env)).status, 201);
  const snap = await handle(makeReq('/api/v1/ledger/account', { actor: BYSTANDER }), env);
  assert.equal(snap.status, 200);
  assert.doesNotMatch(await snap.text(), UUID_RE);
  assert.ok(ledger.getAccountSnapshot(BYSTANDER).assets[0].provenance[0].to, 'fixture: the in-memory mint records `to`');

  // Engine error text that interpolates an id is scrubbed before it leaves the API.
  const err = await handle(
    makeReq('/api/v1/ledger/matches', { method: 'POST', actor: COUNTERPARTY, key: 't2-err', body: {} }),
    { ...env, SERVER_MATCHES_ENABLED: 'true' },
  );
  assert.equal(err.status, 404);
  assert.doesNotMatch(await err.text(), UUID_RE);
});

test('T2: stripInternalIds drops id keys and any UUID-bearing string but keeps public fields and dates', () => {
  const at = new Date('2026-12-07T00:00:00Z');
  const cleaned = stripInternalIds({
    publicId: 'ms-trd-0123456789ab',
    to: REVIEWER,
    note: `seller ${REVIEWER}`,
    provenance: [{ type: 'mint', to: REVIEWER, origin: 'server-starter', at }],
    nested: { counterpartyId: COUNTERPARTY, reporterId: BYSTANDER, list: [REVIEWER, 'ms-asset-000001'] },
    createdAt: at,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(cleaned)), {
    publicId: 'ms-trd-0123456789ab',
    provenance: [{ type: 'mint', origin: 'server-starter', at: at.toISOString() }],
    nested: { list: ['ms-asset-000001'] },
    createdAt: at.toISOString(),
  });
});

test('T4: a validated deck edit frees a starter card for the Trading Post', async () => {
  const ledger = new AuthoritativeLedger();
  const handle = createLedgerHandler({
    ledger,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      return id ? { id } : null;
    },
  });
  const env = { LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN, REVIEW_TRADING_SANDBOX: 'off' };
  const post = (path, actor, key, body) => handle(makeReq(path, { method: 'POST', actor, key, body }), env);

  assert.equal((await post('/api/v1/ledger/starter', REVIEWER, 'deck-st', {})).status, 201);
  assert.equal((await post('/api/v1/ledger/starter', BYSTANDER, 'deck-st-b', {})).status, 201);
  const starter = ledger.getAccountSnapshot(REVIEWER);
  assert.equal(starter.activeDeckAssetIds.length, 8);
  const copy = ledger.grantEarnedAsset({ actorId: REVIEWER, templateId: defaultDeckIds[0], origin: 'operator-grant', idempotencyKey: 'deck-copy' });
  const swapped = [copy.assetId, ...starter.activeDeckAssetIds.slice(1)];

  // Shape, ownership and deck-rule checks.
  assert.equal((await post('/api/v1/ledger/deck', REVIEWER, null, { assetIds: swapped })).status, 400, 'Idempotency-Key required');
  for (const [assetIds, code, status] of [
    [swapped.slice(0, 7), 'INVALID_DECK', 400],
    [[...swapped.slice(0, 7), 'card-000001'], 'LOCAL_UID_REJECTED', 400],
    [[swapped[0], ...swapped.slice(0, 7)], 'INVALID_DECK', 400],
    [[...swapped.slice(0, 7), ledger.getAccountSnapshot(BYSTANDER).activeDeckAssetIds[7]], 'ASSET_NOT_OWNED', 403],
    [[copy.assetId, ...starter.activeDeckAssetIds.slice(0, 7)], 'INVALID_DECK', 400],
  ]) {
    const res = await post('/api/v1/ledger/deck', REVIEWER, `deck-bad-${code}-${assetIds.length}-${assetIds[0]}`, { assetIds });
    assert.equal(res.status, status, code);
    assert.equal((await res.json()).error.code, code);
  }

  const ok = await post('/api/v1/ledger/deck', REVIEWER, 'deck-ok', { assetIds: swapped });
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).activeDeckAssetIds, swapped);
  assert.deepEqual(ledger.getAccountSnapshot(REVIEWER).activeDeckAssetIds, swapped);
  // Replaying the same key returns the stored result; a different deck under it is refused.
  assert.equal((await post('/api/v1/ledger/deck', REVIEWER, 'deck-ok', { assetIds: swapped })).status, 200);
  assert.equal((await post('/api/v1/ledger/deck', REVIEWER, 'deck-ok', { assetIds: starter.activeDeckAssetIds })).status, 409);
  assert.equal(ledger.getAccountSnapshot(REVIEWER).activeDeckAssetIds.includes(starter.activeDeckAssetIds[0]), false);

  // Disabled ledgers still fail closed before any deck logic.
  assert.equal((await handle(makeReq('/api/v1/ledger/deck', { method: 'POST', actor: REVIEWER, key: 'deck-off', body: { assetIds: swapped } }), { APP_ORIGIN: ORIGIN })).status, 503);
});

test('T1 / LG10: the consolidated migration refuses ledger SQL keyed on the auth id', () => {
  const root = mkdtempSync(join(tmpdir(), 'mythseal-lg1-'));
  try {
    const repo = new URL('..', import.meta.url);
    cpSync(new URL('supabase/migrations', repo), join(root, 'supabase/migrations'), { recursive: true });
    cpSync(new URL('supabase/ledger-migrations', repo), join(root, 'supabase/ledger-migrations'), { recursive: true });
    assert.ok(buildPhaseTMigration({ root, timestamp: '20261220000000' }).sql.includes('operator_grant_card_copy'));

    const v1 = join(root, 'supabase/ledger-migrations/20261201220000_authoritative_ledger_v1.sql');
    const keyedOnAuth = readFileSync(v1, 'utf8').replace(
      'player_id uuid primary key default pg_catalog.gen_random_uuid(),',
      'player_id uuid not null default pg_catalog.gen_random_uuid(),',
    );
    writeFileSync(v1, keyedOnAuth);
    assert.throws(() => buildPhaseTMigration({ root, timestamp: '20261220000000' }), /LG1 gate \(pseudonymous player_id/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
