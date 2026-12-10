/** v0.7.0 Trading Post rules from the owner's decisions of 2026-12-09 (docs/GAME-DESIGN-V070.md §12):
 *  - Decision 3 (b): 24 h account age before creating or accepting trades (replaces the one-match rule, C32);
 *  - Decision 4 (c): a capped daily claim, 100 coins and 3 cards of different characters (values decided by the owner
 *    on 2026-12-10);
 *  - Decision 10 (a): trade writes and the daily claim held in the EU/EEA;
 *  - C17: wallet and seal routes behind their own default-off flag.
 * The Postgres half (triggers, daily_claims and daily_claim_cards, created_at pinning) is proven against live Postgres by
 * supabase/tests/authoritative_ledger_v1.sql and tools/verify-{ledger,market}-postgres.mjs. */
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CARDS } from '../engine.mjs';
import {
  CrossPlatformMarket,
  DAILY_CLAIM_CARD_COUNT,
  DAILY_CLAIM_CARD_POOL,
  DAILY_CLAIM_COINS,
  MarketError,
  MIN_LISTING_PRICE,
  nextUtcMidnightIso,
  pickDailyClaimTemplates,
  TRADE_ACCOUNT_MIN_AGE_MS,
  utcClaimDay,
} from '../market-core.mjs';
import { defaultPrintId, getPrintForCard } from '../printing-catalogue.mjs';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import {
  assertTradingRegion,
  createLedgerHandler,
  resolveRequestCountry,
  TRADING_REGION_HOLD_COUNTRIES,
} from '../server/ledger-api.mjs';
import { createMarketBetaGateway } from '../server/market-beta-gateway.mjs';
import { PostgresMarketEngine } from '../server/market-postgres.mjs';
import { buildPhaseTMigration } from '../tools/export-phase-t-migration.mjs';

const ORIGIN = 'https://mythseal.com';
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const MIGRATION = readFileSync(
  new URL('../supabase/ledger-migrations/20261209230000_trading_rules_v070.sql', import.meta.url),
  'utf8',
);
const SEASONED = '2026-11-01T00:00:00.000Z';
const START = '2026-12-10T10:00:00.000Z';
const HOUR = 3600 * 1000;

function makeClock(start = START) {
  let ms = Date.parse(start);
  return {
    now: () => new Date(ms),
    advance(h) {
      ms += h * HOUR;
    },
    set(iso) {
      ms = Date.parse(iso);
    },
  };
}

function makeReq(path, { method = 'GET', actor = 'acct-a', key, body, country = null, headers = {} } = {}) {
  const h = new Headers(headers);
  if (actor) h.set('x-test-actor', actor);
  if (key) h.set('idempotency-key', key);
  if (method !== 'GET') {
    h.set('origin', ORIGIN);
    h.set('content-type', 'application/json');
  }
  const req = new Request(`${ORIGIN}${path}`, {
    method,
    headers: h,
    body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined,
  });
  // Cloudflare Workers expose the visitor's country as request.cf.country.
  if (country) Object.defineProperty(req, 'cf', { value: { country } });
  return req;
}

function makeHandler(market, { ledger = new AuthoritativeLedger() } = {}) {
  return createLedgerHandler({
    ledger,
    market,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      return id ? { id, platform: 'web' } : null;
    },
  });
}

const ENV = Object.freeze({ LEDGER_ENABLED: 'true', APP_ORIGIN: ORIGIN, REVIEW_TRADING_SANDBOX: 'off' });

test('Decision 3: one 24 h setting, mirrored in Postgres, replaces the one-match rule', () => {
  assert.equal(TRADE_ACCOUNT_MIN_AGE_MS, 24 * HOUR);
  assert.match(MIGRATION, /create or replace function game_ledger\.trade_account_min_age\(\)[\s\S]*?select interval '24 hours'/);
  // Every order table and the trade history carry the trigger, naming the trading party columns.
  for (const [table, columns] of [
    ['trade_listings', "'seller_id'"],
    ['barter_offers', "'proposer_id'"],
    ['want_orders', "'seeker_id'"],
    ['friend_trade_codes', "'creator_id'"],
    ['market_trade_history', "'seller_id', 'buyer_id'"],
  ]) {
    assert.match(
      MIGRATION,
      new RegExp(`before insert on game_ledger\\.${table}\\s+for each row execute function game_ledger\\.enforce_trade_account_age\\(${columns}\\)`),
      table,
    );
  }
  const market = new CrossPlatformMarket();
  assert.equal(market.minMatchesToTrade, undefined, 'the one-match setting is gone');
  assert.equal(market.tradeAccountMinAgeMs, TRADE_ACCOUNT_MIN_AGE_MS);
});

test('Decision 3: every way to create or accept a trade waits 24 h from account creation, in the in-memory market', () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now, tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'old', handle: 'Old', startingCoins: 1000, createdAt: SEASONED });
  m.registerAccount({ accountId: 'new', handle: 'New', startingCoins: 1000, completedMatches: 50 });
  const oldCard = () => m.grantCard({ ownerId: 'old', templateId: 'wukong' });
  const newCard = () => m.grantCard({ ownerId: 'new', templateId: 'guanyu' });

  const tooNew = err =>
    err instanceof MarketError &&
    err.code === 'TRADE_ACCOUNT_TOO_NEW' &&
    err.status === 403 &&
    err.details.tradableAt === '2026-12-11T10:00:00.000Z' &&
    err.details.retryAfterSeconds === 24 * 3600;

  const listing = m.createListing({ actorId: 'old', assetId: oldCard().assetId, priceCoins: 100, idempotencyKey: 'l1' });
  const want = m.postWantOrder({ actorId: 'old', templateId: 'guanyu', offerCoins: 100, idempotencyKey: 'w1' });
  const code = m.createFriendTradeCode({ actorId: 'old', offeredAssetIds: [oldCard().assetId], idempotencyKey: 'f1' });

  assert.throws(() => m.createListing({ actorId: 'new', assetId: newCard().assetId, priceCoins: 100, idempotencyKey: 'n1' }), tooNew);
  assert.throws(() => m.buyListing({ actorId: 'new', listingId: listing.listingId, idempotencyKey: 'n2' }), tooNew);
  assert.throws(
    () => m.proposeBarterOnListing({ actorId: 'new', listingId: listing.listingId, offeredAssetIds: [newCard().assetId], idempotencyKey: 'n3' }),
    tooNew,
  );
  assert.throws(() => m.postWantOrder({ actorId: 'new', templateId: 'wukong', offerCoins: 100, idempotencyKey: 'n4' }), tooNew);
  assert.throws(
    () => m.fulfillWantOrder({ actorId: 'new', wantOrderId: want.wantOrderId, assetId: newCard().assetId, idempotencyKey: 'n5' }),
    tooNew,
  );
  assert.throws(() => m.createFriendTradeCode({ actorId: 'new', offeredAssetIds: [newCard().assetId], idempotencyKey: 'n6' }), tooNew);
  assert.throws(
    () => m.redeemFriendTradeCode({ actorId: 'new', code: code.code, counterAssetIds: [newCard().assetId], idempotencyKey: 'n7' }),
    tooNew,
  );
  // Nothing moved while the account was too new.
  assert.equal(m.accounts.get('new').coins, 1000);
  assert.equal(m.tradeHistory.length, 0);

  // One minute short still waits, with the time left in the message; at exactly 24 h the account trades.
  clock.advance(24 - 1 / 60);
  assert.throws(
    () => m.buyListing({ actorId: 'new', listingId: listing.listingId, idempotencyKey: 'n8' }),
    err => err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.details.retryAfterSeconds === 60 && /about 1 min/.test(err.message),
  );
  clock.advance(1 / 60);
  assert.equal(m.buyListing({ actorId: 'new', listingId: listing.listingId, idempotencyKey: 'n9' }).buyerId, 'new');
});

test('Decision 3: accepting a barter checks the accepting seller too, and review-sandbox accounts are exempt (OD9)', () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now, tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'seller', handle: 'S', startingCoins: 100, createdAt: SEASONED });
  m.registerAccount({ accountId: 'proposer', handle: 'P', startingCoins: 100, createdAt: SEASONED });
  const listing = m.createListing({ actorId: 'seller', assetId: m.grantCard({ ownerId: 'seller', templateId: 'wukong' }).assetId, priceCoins: 50 });
  const offer = m.proposeBarterOnListing({
    actorId: 'proposer',
    listingId: listing.listingId,
    offeredAssetIds: [m.grantCard({ ownerId: 'proposer', templateId: 'guanyu' }).assetId],
  });
  // An account whose creation time cannot be read waits the full 24 h (fail closed).
  m.accounts.get('seller').createdAt = 'not a date';
  assert.throws(() => m.acceptBarter({ actorId: 'seller', barterId: offer.barterId }), err => err.code === 'TRADE_ACCOUNT_TOO_NEW');
  m.accounts.get('seller').createdAt = SEASONED;
  assert.equal(m.acceptBarter({ actorId: 'seller', barterId: offer.barterId }).kind, 'barter');

  // The App Review account is first signed in during review; once flagged it trades at once, but only within the
  // sandbox that ledger-api.mjs enforces (counterparty only, coin cap).
  m.registerAccount({ accountId: 'reviewer', handle: 'R', startingCoins: 100 });
  const reviewCard = m.grantCard({ ownerId: 'reviewer', templateId: 'nezha' });
  assert.throws(() => m.createListing({ actorId: 'reviewer', assetId: reviewCard.assetId, priceCoins: 30 }), err => err.code === 'TRADE_ACCOUNT_TOO_NEW');
  m.markReviewSandbox('reviewer');
  assert.equal(m.createListing({ actorId: 'reviewer', assetId: reviewCard.assetId, priceCoins: 30 }).status, 'open');

  assert.throws(() => m.registerAccount({ accountId: 'bad', handle: 'B', createdAt: 'yesterday-ish' }), err => err.code === 'INVALID_CREATED_AT');
});

test('Decision 3: the legacy in-memory ledger trade path applies the same rule', () => {
  const clock = makeClock();
  const ledger = new AuthoritativeLedger({ nowFn: clock.now });
  ledger.grantStarterRoster({ actorId: 'seller', idempotencyKey: 's' });
  const spare = ledger.grantEarnedAsset({ actorId: 'seller', templateId: 'wukong', origin: 'test', idempotencyKey: 'g' });
  assert.throws(
    () => ledger.createTradeListing({ actorId: 'seller', assetId: spare.assetId, priceCoins: 50, idempotencyKey: 'l' }),
    err => err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.status === 403 && err.details.tradableAt === '2026-12-11T10:00:00.000Z',
  );
  clock.advance(24);
  assert.equal(ledger.createTradeListing({ actorId: 'seller', assetId: spare.assetId, priceCoins: 50, idempotencyKey: 'l2' }).status, 'open');
});

test('Decision 3: the HTTP error names the time remaining (body and Retry-After) and the Postgres engine maps the trigger refusal', async () => {
  const clock = makeClock();
  const m = new CrossPlatformMarket({ nowFn: clock.now });
  m.registerAccount({ accountId: 'acct-a', handle: 'A', startingCoins: 100 });
  const card = m.grantCard({ ownerId: 'acct-a', templateId: 'wukong' });
  clock.advance(10);
  const handle = makeHandler(m);
  const res = await handle(
    makeReq('/api/v1/ledger/market/listings', { method: 'POST', key: 'l1', body: { assetId: card.assetId, priceCoins: 100 } }),
    ENV,
  );
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('retry-after'), String(14 * 3600));
  const body = await res.json();
  assert.deepEqual(body.error, {
    retryAfterSeconds: 14 * 3600,
    tradableAt: '2026-12-11T10:00:00.000Z',
    code: 'TRADE_ACCOUNT_TOO_NEW',
    message: body.error.message,
  });
  assert.match(body.error.message, /about 14 h 0 min/);

  // A trigger refusal raised inside a Postgres transaction becomes the same error, with the wait from DETAIL.
  const refusal = Object.assign(new Error('TRADE_ACCOUNT_TOO_NEW: accounts may trade 24:00:00 after they are created.'), { detail: '3600' });
  const pool = {
    connect: async () => ({
      query: async sql => {
        if (/^(BEGIN|ROLLBACK|SET LOCAL ROLE)/.test(sql)) return { rows: [] };
        throw refusal;
      },
      release() {},
    }),
  };
  await assert.rejects(
    () => new PostgresMarketEngine({ pool }).getEconomyAudit(),
    err => err instanceof MarketError && err.code === 'TRADE_ACCOUNT_TOO_NEW' && err.status === 403 && err.details.retryAfterSeconds === 3600,
  );
  const claimRefusal = new Error('DAILY_CLAIM_AMOUNT_MISMATCH: a daily claim is 100 coins.');
  pool.connect = async () => ({
    query: async sql => {
      if (/^(BEGIN|ROLLBACK|SET LOCAL ROLE)/.test(sql)) return { rows: [] };
      throw claimRefusal;
    },
    release() {},
  });
  await assert.rejects(
    () => new PostgresMarketEngine({ pool }).getEconomyAudit(),
    err => err instanceof MarketError && err.code === 'DAILY_CLAIM_AMOUNT_MISMATCH' && err.status === 500,
  );
  // A claim with the wrong number of cards is refused when it commits (a deferred check); that maps the same way.
  const countRefusal = new Error('DAILY_CLAIM_CARD_COUNT_MISMATCH: a daily claim grants exactly 3 cards, not 2.');
  pool.connect = async () => ({
    query: async sql => {
      if (/^COMMIT/.test(sql)) throw countRefusal;
      return { rows: [] };
    },
    release() {},
  });
  await assert.rejects(
    () => new PostgresMarketEngine({ pool })._withTx(async () => 'inserted'),
    err => err instanceof MarketError && err.code === 'DAILY_CLAIM_CARD_COUNT_MISMATCH' && err.status === 500,
  );
});

test("Decision 4: the owner's claim settings (2026-12-10) are one set of values, mirrored exactly in Postgres", () => {
  assert.equal(DAILY_CLAIM_COINS, 100);
  assert.equal(DAILY_CLAIM_CARD_COUNT, 3);
  assert.ok(DAILY_CLAIM_COINS >= MIN_LISTING_PRICE, 'one claim pays for the cheapest listing');
  assert.equal(DAILY_CLAIM_CARD_POOL.length, 39);
  assert.equal(new Set(DAILY_CLAIM_CARD_POOL).size, DAILY_CLAIM_CARD_POOL.length);
  assert.ok(DAILY_CLAIM_CARD_COUNT <= DAILY_CLAIM_CARD_POOL.length);
  assert.deepEqual([...DAILY_CLAIM_CARD_POOL].sort(), CARDS.map(c => c.id).sort(), 'the pool is the 39 live characters');
  for (const id of DAILY_CLAIM_CARD_POOL) assert.equal(getPrintForCard(id, defaultPrintId(id)).treatment, 'base');

  assert.match(MIGRATION, /function game_ledger\.daily_claim_coins\(\)[\s\S]*?select (\d+)::bigint/);
  assert.equal(Number(MIGRATION.match(/function game_ledger\.daily_claim_coins\(\)[\s\S]*?select (\d+)::bigint/)[1]), DAILY_CLAIM_COINS);
  assert.equal(
    Number(MIGRATION.match(/function game_ledger\.daily_claim_card_count\(\)\s+returns integer[\s\S]*?as \$\$ select (\d+) \$\$/)[1]),
    DAILY_CLAIM_CARD_COUNT,
  );
  const sqlPool = MIGRATION.match(/function game_ledger\.daily_claim_pool\(\)[\s\S]*?array\[([\s\S]*?)\]::text\[\]/)[1]
    .split(',')
    .map(s => s.trim().replace(/^'|'$/g, ''));
  assert.deepEqual(sqlPool, [...DAILY_CLAIM_CARD_POOL], 'SQL pool order and contents match market-core.mjs');
  // Postgres refuses any other printing, so its base-printing map must equal defaultPrintId for every pool card.
  const printingBody = MIGRATION.match(/function game_ledger\.daily_claim_printing\(p_template text\)[\s\S]*?from \(values([\s\S]*?)\) as m\(template_id, printing_id\)/)[1];
  const sqlPrintings = [...printingBody.matchAll(/\('([^']+)', '([^']+)'\)/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(sqlPrintings, DAILY_CLAIM_CARD_POOL.map(id => [id, defaultPrintId(id)]));
  assert.match(
    MIGRATION,
    /if new\.printing_id is distinct from game_ledger\.daily_claim_printing\(new\.template_id\) then\s+raise exception 'DAILY_CLAIM_PRINTING_MISMATCH/,
  );
  // The amount, the card count (2 refused at commit, a 4th at insert), pool, printing, character and copy.
  assert.match(MIGRATION, /if new\.coins is distinct from game_ledger\.daily_claim_coins\(\) then\s+raise exception 'DAILY_CLAIM_AMOUNT_MISMATCH/);
  assert.match(
    MIGRATION,
    /create constraint trigger daily_claims_card_count_trg\s+after insert on game_ledger\.daily_claims\s+deferrable initially deferred\s+for each row execute function game_ledger\.check_daily_claim_card_count\(\);/,
  );
  assert.match(MIGRATION, /if v_count is distinct from game_ledger\.daily_claim_card_count\(\) then\s+raise exception 'DAILY_CLAIM_CARD_COUNT_MISMATCH/);
  assert.match(
    MIGRATION,
    /if v_count >= game_ledger\.daily_claim_card_count\(\) or new\.slot > game_ledger\.daily_claim_card_count\(\) then\s+raise exception 'DAILY_CLAIM_CARD_COUNT_MISMATCH/,
  );
  assert.match(MIGRATION, /if not \(new\.template_id = any\(game_ledger\.daily_claim_pool\(\)\)\) then\s+raise exception 'DAILY_CLAIM_POOL_MISMATCH/);
  assert.match(MIGRATION, /raise exception 'DAILY_CLAIM_DUPLICATE_CARD/);
  assert.match(MIGRATION, /constraint daily_claim_cards_distinct_character unique \(player_id, claim_day, template_id\)/);
  assert.match(MIGRATION, /raise exception 'DAILY_CLAIM_CLOSED/);
  assert.match(MIGRATION, /'game_ledger\.daily_claim_printing\(text\)'/, 'only game_api may call the printing map');
  assert.match(MIGRATION, /'game_ledger\.daily_claim_card_count\(\)'/, 'only game_api may call the card count');
  assert.match(MIGRATION, /primary key \(player_id, claim_day\)/);
  assert.match(MIGRATION, /primary key \(player_id, claim_day, slot\)/);
  assert.match(MIGRATION, /new\.claim_day := \(pg_catalog\.now\(\) at time zone 'UTC'\)::date/);
  assert.match(MIGRATION, /grant select, insert on game_ledger\.daily_claims to game_api;/);
  assert.match(MIGRATION, /grant select, insert on game_ledger\.daily_claim_cards to game_api;/);
  assert.match(MIGRATION, /alter table game_ledger\.daily_claim_cards enable row level security;/);
});

test('Decision 4: the cards are distinct, deterministic per account and day, and spread over the whole pool', () => {
  const first = pickDailyClaimTemplates('acct', '2026-12-10');
  assert.equal(first.length, DAILY_CLAIM_CARD_COUNT);
  assert.equal(new Set(first).size, DAILY_CLAIM_CARD_COUNT, 'three different characters');
  assert.deepEqual(pickDailyClaimTemplates('acct', '2026-12-10'), first, 'a retry picks the same cards in the same order');
  assert.notDeepEqual(pickDailyClaimTemplates('acct', '2026-12-11'), first, 'the next day picks again');
  assert.notDeepEqual(pickDailyClaimTemplates('acct-2', '2026-12-10'), first, 'another account picks its own');
  const counts = new Map();
  for (let i = 0; i < 1300; i++) {
    const picked = pickDailyClaimTemplates(`player-${i}`, '2026-12-10');
    assert.equal(new Set(picked).size, DAILY_CLAIM_CARD_COUNT);
    for (const id of picked) {
      assert.ok(DAILY_CLAIM_CARD_POOL.includes(id));
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  assert.equal(counts.size, DAILY_CLAIM_CARD_POOL.length);
  for (const n of counts.values()) assert.ok(n > 50 && n < 160, `expected about 100 of each card, got ${n}`);
  // Simulation settings: any count up to the pool size; never more cards than distinct characters.
  assert.equal(pickDailyClaimTemplates('acct', '2026-12-10', ['wukong'], 1)[0], 'wukong');
  assert.deepEqual(pickDailyClaimTemplates('acct', '2026-12-10', ['wukong', 'nezha', 'pangu'], 3).sort(), ['nezha', 'pangu', 'wukong']);
  assert.throws(() => pickDailyClaimTemplates('acct', '2026-12-10', ['wukong', 'nezha'], 3), err => err.code === 'DAILY_CLAIM_POOL_TOO_SMALL');
  assert.throws(() => pickDailyClaimTemplates('acct', '2026-12-10', ['wukong', 'wukong', 'nezha'], 3), err => err.code === 'DAILY_CLAIM_POOL_TOO_SMALL');
  assert.throws(() => new CrossPlatformMarket({ dailyClaimCards: 4, dailyClaimPool: ['wukong', 'nezha', 'pangu'] }), err => err.code === 'INVALID_SETTING');
  assert.throws(() => new CrossPlatformMarket({ dailyClaimPool: ['wukong', 'wukong', 'nezha'] }), err => err.code === 'INVALID_SETTING');
  assert.throws(() => new CrossPlatformMarket({ dailyClaimCards: 0 }), err => err.code === 'INVALID_SETTING');
  assert.equal(utcClaimDay('2026-12-10T23:59:59.999Z'), '2026-12-10');
  assert.equal(utcClaimDay('2026-12-11T00:00:00.000Z'), '2026-12-11');
  assert.equal(nextUtcMidnightIso('2026-12-10T23:59:59.999Z'), '2026-12-11T00:00:00.000Z');
  assert.equal(nextUtcMidnightIso('2026-12-11T00:00:00.000Z'), '2026-12-12T00:00:00.000Z');
});

test('Decision 4: one claim per UTC day grants the coins and three tradable cards, conserving the economy', () => {
  const clock = makeClock('2026-12-10T23:30:00.000Z');
  const m = new CrossPlatformMarket({ nowFn: clock.now, tradeCooldownMs: 0 });
  m.registerAccount({ accountId: 'p', handle: 'P' });
  m.registerAccount({ accountId: 'buyer', handle: 'B', startingCoins: 500, createdAt: SEASONED });
  m.grantCard({ ownerId: 'p', templateId: 'qingxiao', inActiveDeck: true });

  // A new account may claim at once (the claim is not a trade).
  const claim = m.claimDaily({ actorId: 'p', idempotencyKey: 'c1' });
  assert.equal(claim.claimDay, '2026-12-10');
  assert.equal(claim.coins, DAILY_CLAIM_COINS);
  assert.equal(claim.accountCoins, DAILY_CLAIM_COINS);
  assert.equal(claim.cards.length, DAILY_CLAIM_CARD_COUNT);
  assert.deepEqual(claim.cards.map(c => c.templateId), pickDailyClaimTemplates('p', '2026-12-10'));
  assert.equal(new Set(claim.cards.map(c => c.templateId)).size, DAILY_CLAIM_CARD_COUNT, 'three different characters');
  assert.equal(new Set(claim.cards.map(c => c.assetId)).size, DAILY_CLAIM_CARD_COUNT, 'three new copies');
  for (const card of claim.cards) {
    assert.equal(card.printingId, defaultPrintId(card.templateId));
    assert.equal(card.treatment, 'base');
    assert.equal(m.accounts.get('p').activeDeckAssetIds.includes(card.assetId), false, 'outside the active deck');
    assert.equal(m.assets.get(card.assetId).origin, 'daily-claim');
    assert.equal(m.assets.get(card.assetId).ownerId, 'p');
  }
  assert.equal(claim.nextClaimAt, '2026-12-11T00:00:00.000Z');
  assert.deepEqual(m.claimDaily({ actorId: 'p', idempotencyKey: 'c1' }), claim, 'a retry replays the receipt');
  assert.equal([...m.assets.values()].filter(a => a.origin === 'daily-claim').length, DAILY_CLAIM_CARD_COUNT, 'a retry mints nothing');
  assert.deepEqual(m.getDailyClaimStatus('p'), {
    claimDay: '2026-12-10',
    claimedToday: true,
    nextClaimAt: '2026-12-11T00:00:00.000Z',
    coins: DAILY_CLAIM_COINS,
    cardsPerClaim: DAILY_CLAIM_CARD_COUNT,
    cardPool: [...DAILY_CLAIM_CARD_POOL],
  });
  clock.advance(0.49);
  assert.throws(
    () => m.claimDaily({ actorId: 'p', idempotencyKey: 'c2' }),
    err =>
      err.code === 'DAILY_CLAIM_ALREADY_TAKEN' &&
      err.status === 409 &&
      err.details.nextClaimAt === '2026-12-11T00:00:00.000Z' &&
      err.details.retryAfterSeconds === 36,
  );
  // Midnight UTC opens the next claim.
  clock.set('2026-12-11T00:00:00.000Z');
  assert.equal(m.getDailyClaimStatus('p').claimedToday, false);
  const second = m.claimDaily({ actorId: 'p', idempotencyKey: 'c2' });
  assert.equal(second.claimDay, '2026-12-11');
  assert.equal(second.accountCoins, 2 * DAILY_CLAIM_COINS);
  assert.deepEqual(second.cards.map(c => c.templateId), pickDailyClaimTemplates('p', '2026-12-11'));
  for (const card of second.cards) assert.ok(!claim.cards.some(c => c.assetId === card.assetId), 'each claim mints new copies');

  // Claimed cards trade under the normal rules: not before the account is 24 h old, then like any card.
  assert.throws(
    () => m.createListing({ actorId: 'p', assetId: claim.cards[0].assetId, priceCoins: 30 }),
    err => err.code === 'TRADE_ACCOUNT_TOO_NEW',
  );
  clock.set('2026-12-11T23:30:00.000Z');
  const listing = m.createListing({ actorId: 'p', assetId: claim.cards[0].assetId, priceCoins: 30, idempotencyKey: 'l' });
  m.buyListing({ actorId: 'buyer', listingId: listing.listingId, idempotencyKey: 'b' });
  assert.equal(m.assets.get(claim.cards[0].assetId).ownerId, 'buyer');

  const audit = m.getEconomyAudit();
  assert.equal(audit.coinsConserved, true);
  assert.equal(audit.cardsConserved, true);
  assert.equal(audit.mintedCoinsTotal, 500 + 2 * DAILY_CLAIM_COINS);
  assert.throws(() => m.claimDaily({ actorId: 'nobody', idempotencyKey: 'x' }), err => err.code === 'UNKNOWN_ACCOUNT');
});

test('Decision 4: the daily-claim route is idempotent, refuses a second claim, and shows no internal ids', async () => {
  const clock = makeClock();
  const accountId = '55555555-5555-4555-8555-555555555555';
  const m = new CrossPlatformMarket({ nowFn: clock.now });
  m.registerAccount({ accountId, handle: '雲闕藏家' });
  const handle = makeHandler(m);

  const status = await handle(makeReq('/api/v1/ledger/daily-claim', { actor: accountId }), ENV);
  assert.equal(status.status, 200);
  const statusBody = await status.json();
  assert.equal(statusBody.claimedToday, false);
  assert.equal(statusBody.coins, DAILY_CLAIM_COINS);
  assert.equal(statusBody.cardsPerClaim, DAILY_CLAIM_CARD_COUNT);

  const noKey = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: accountId }), ENV);
  assert.equal(noKey.status, 400);
  assert.equal((await noKey.json()).error.code, 'MISSING_IDEMPOTENCY_KEY');

  const first = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: accountId, key: 'claim-1' }), ENV);
  assert.equal(first.status, 201);
  const firstText = await first.text();
  assert.doesNotMatch(firstText, UUID_RE);
  const receipt = JSON.parse(firstText);
  assert.equal(receipt.coins, DAILY_CLAIM_COINS);
  assert.equal(receipt.accountCoins, DAILY_CLAIM_COINS);
  assert.equal(receipt.cards.length, DAILY_CLAIM_CARD_COUNT);
  assert.equal(new Set(receipt.cards.map(c => c.templateId)).size, DAILY_CLAIM_CARD_COUNT);
  for (const card of receipt.cards) {
    assert.deepEqual(Object.keys(card).sort(), ['assetId', 'printingId', 'templateId', 'treatment']);
    assert.ok(DAILY_CLAIM_CARD_POOL.includes(card.templateId));
    assert.equal(card.treatment, 'base');
  }

  const replay = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: accountId, key: 'claim-1' }), ENV);
  assert.deepEqual(await replay.json(), receipt);

  const again = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: accountId, key: 'claim-2' }), ENV);
  assert.equal(again.status, 409);
  assert.equal(again.headers.get('retry-after'), String(14 * 3600));
  const againBody = await again.json();
  assert.equal(againBody.error.code, 'DAILY_CLAIM_ALREADY_TAKEN');
  assert.equal(againBody.error.nextClaimAt, '2026-12-11T00:00:00.000Z');

  // An engine without the claim answers 503, never a silent success.
  const bare = makeHandler({ browseListings: () => [] });
  const unavailable = await bare(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: accountId, key: 'k' }), ENV);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error.code, 'DAILY_CLAIM_UNAVAILABLE');
});

test('Decision 10: one EU/EEA list, and the country comes only from Cloudflare or the header the host names', () => {
  const eu27 = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
  for (const code of [...eu27, 'IS', 'LI', 'NO']) assert.ok(TRADING_REGION_HOLD_COUNTRIES.includes(code), code);
  for (const code of ['GB', 'CH', 'US', 'HK', 'TW', 'JP']) assert.equal(TRADING_REGION_HOLD_COUNTRIES.includes(code), false, code);
  assert.equal(TRADING_REGION_HOLD_COUNTRIES.length, 37);
  assert.ok(Object.isFrozen(TRADING_REGION_HOLD_COUNTRIES));

  const req = makeReq('/x', { country: 'fr', headers: { 'x-host-country': 'GB', 'cf-ipcountry': 'GB' } });
  assert.equal(resolveRequestCountry(req, {}), 'FR');
  // Without request.cf, a header is read only when the deployment names it; a client-sent header is ignored.
  const noCf = makeReq('/x', { headers: { 'cf-ipcountry': 'DE' } });
  assert.equal(resolveRequestCountry(noCf, {}), null);
  assert.equal(resolveRequestCountry(noCf, { TRADING_COUNTRY_HEADER: 'cf-ipcountry' }), 'DE');
  for (const unknown of ['XX', 'T1', '', 'France', '12']) {
    assert.equal(resolveRequestCountry(makeReq('/x', { country: unknown || null }), {}), null, unknown);
  }

  assert.throws(() => assertTradingRegion('DE', {}), err => err.code === 'REGION_HOLD' && err.status === 451);
  assert.doesNotThrow(() => assertTradingRegion('GB', {}));
  assert.doesNotThrow(() => assertTradingRegion(null, {}), 'unknown is allowed by default');
  assert.throws(() => assertTradingRegion(null, { TRADING_REGION_FAIL_CLOSED: 'true' }), err => err.code === 'REGION_HOLD');
  assert.doesNotThrow(() => assertTradingRegion('GB', { TRADING_REGION_FAIL_CLOSED: 'true' }));
});

test('Decision 10: trade writes and the daily claim answer 451 from the EU; reads and cancellations stay open', async () => {
  const m = new CrossPlatformMarket({ tradeCooldownMs: 0 });
  for (const id of ['acct-a', 'acct-b']) m.registerAccount({ accountId: id, handle: id, startingCoins: 1000, createdAt: SEASONED });
  const card = id => m.grantCard({ ownerId: id, templateId: 'wukong' }).assetId;
  const listing = m.createListing({ actorId: 'acct-a', assetId: card('acct-a'), priceCoins: 100 });
  const barterListing = m.createListing({ actorId: 'acct-a', assetId: card('acct-a'), priceCoins: 100 });
  const offer = m.proposeBarterOnListing({ actorId: 'acct-b', listingId: barterListing.listingId, offeredAssetIds: [card('acct-b')] });
  const want = m.postWantOrder({ actorId: 'acct-b', templateId: 'wukong', offerCoins: 100 });
  const code = m.createFriendTradeCode({ actorId: 'acct-b', offeredAssetIds: [card('acct-b')] });
  const handle = makeHandler(m);

  const writes = [
    ['/api/v1/ledger/market/listings', 'acct-a', { assetId: card('acct-a'), priceCoins: 100 }],
    [`/api/v1/ledger/market/listings/${listing.listingId}/buy`, 'acct-b', {}],
    ['/api/v1/ledger/barters', 'acct-b', { listingId: listing.listingId, offeredAssetIds: [card('acct-b')] }],
    [`/api/v1/ledger/barters/${offer.barterId}/accept`, 'acct-a', {}],
    ['/api/v1/ledger/wants', 'acct-a', { templateId: 'guanyu', offerCoins: 100 }],
    [`/api/v1/ledger/wants/${want.wantOrderId}/fulfill`, 'acct-a', { assetId: card('acct-a') }],
    ['/api/v1/ledger/friend-codes', 'acct-a', { offeredAssetIds: [card('acct-a')] }],
    [`/api/v1/ledger/friend-codes/${code.code}/redeem`, 'acct-a', { counterAssetIds: [card('acct-a')] }],
    ['/api/v1/ledger/daily-claim', 'acct-a', {}],
  ];
  const before = JSON.stringify(m.getEconomyAudit());
  for (const country of ['FR', 'NO', 'GP']) {
    for (const [path, actor, body] of writes) {
      const res = await handle(makeReq(path, { method: 'POST', actor, key: `${country}-${path}`, body, country }), ENV);
      assert.equal(res.status, 451, `${country} ${path}`);
      assert.equal((await res.json()).error.code, 'REGION_HOLD');
    }
  }
  assert.equal(JSON.stringify(m.getEconomyAudit()), before, 'nothing moved');
  assert.equal(m.dailyClaims.size, 0);

  for (const path of ['/api/v1/ledger/market/overview', '/api/v1/ledger/daily-claim', '/api/v1/ledger/listings', '/api/v1/ledger/market/wishlist']) {
    const res = await handle(makeReq(path, { actor: 'acct-a', country: 'DE' }), ENV);
    assert.equal(res.status, 200, path);
  }
  const cancel = await handle(
    makeReq(`/api/v1/ledger/market/listings/${listing.listingId}`, { method: 'DELETE', actor: 'acct-a', key: 'cancel', country: 'DE' }),
    ENV,
  );
  assert.equal(cancel.status, 200, 'a held player can still take a listing down');

  // Outside the EU/EEA, and with an unknown country by default, trading proceeds.
  const gb = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: 'acct-a', key: 'gb', country: 'GB' }), ENV);
  assert.equal(gb.status, 201);
  const unknown = await handle(makeReq('/api/v1/ledger/daily-claim', { method: 'POST', actor: 'acct-b', key: 'xx', country: 'XX' }), ENV);
  assert.equal(unknown.status, 201);
  const failClosed = await handle(
    makeReq('/api/v1/ledger/market/listings', { method: 'POST', actor: 'acct-b', key: 'fc', body: { assetId: card('acct-b'), priceCoins: 100 } }),
    { ...ENV, TRADING_REGION_FAIL_CLOSED: 'true' },
  );
  assert.equal(failClosed.status, 451);
});

test('Decision 10: the gateway reads the region from the request it received, including rebuilt native requests', async () => {
  const user = '66666666-6666-4666-8666-666666666666';
  const m = new CrossPlatformMarket();
  m.registerAccount({ accountId: user, handle: '青燈弈客', createdAt: SEASONED });
  const gateway = createMarketBetaGateway({
    ledger: new AuthoritativeLedger(),
    market: m,
    authenticate: async () => ({ id: user }),
  });
  const env = {
    APP_ORIGIN: ORIGIN,
    MARKET_BETA_ENABLED: 'true',
    REVIEW_TRADING_SANDBOX: 'off',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: 'capacitor://localhost',
  };
  const send = (path, origin, country) => {
    const req = new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'Idempotency-Key': `${path}-${country}` },
      body: '{}',
    });
    Object.defineProperty(req, 'cf', { value: { country } });
    return gateway.handleRequest(req, env);
  };
  const web = await send('/api/v1/ledger/daily-claim', ORIGIN, 'IT');
  assert.equal(web.status, 451);
  const native = await send('/api/native/v1/ledger/daily-claim', 'capacitor://localhost', 'IT');
  assert.equal(native.status, 451, 'request.cf survives the native rebuild');
  assert.equal((await native.json()).error.code, 'REGION_HOLD');
  const nativeGb = await send('/api/native/v1/ledger/daily-claim', 'capacitor://localhost', 'GB');
  assert.equal(nativeGb.status, 201);
  gateway.close?.();
});

test('C17: with the Trading Post on, web wallet and seal routes stay off until WALLET_SEAL_ENABLED is set', async () => {
  const user = '77777777-7777-4777-8777-777777777777';
  const m = new CrossPlatformMarket();
  m.registerAccount({ accountId: user, handle: '雲闕藏家', createdAt: SEASONED });
  const gateway = createMarketBetaGateway({ ledger: new AuthoritativeLedger(), market: m, authenticate: async () => ({ id: user }) });
  const env = { APP_ORIGIN: ORIGIN, MARKET_BETA_ENABLED: 'true', REVIEW_TRADING_SANDBOX: 'off' };
  for (const path of ['/api/v1/ledger/wallet/challenge', '/api/v1/ledger/wallet/link', '/api/v1/ledger/seal']) {
    const res = await gateway.handleRequest(
      new Request(`${ORIGIN}${path}`, {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'Idempotency-Key': path },
        body: '{}',
      }),
      env,
    );
    assert.equal(res.status, 503, path);
    assert.equal((await res.json()).error.code, 'WALLET_SEAL_DISABLED');
  }
  gateway.close?.();
});

test('LG10: the consolidated migration carries the v0.7.0 trading rules and refuses SQL without them', () => {
  const sql = buildPhaseTMigration({ timestamp: '20261220000000' }).sql;
  for (const needle of [
    /create trigger market_trade_history_account_age_trg/i,
    /create trigger accounts_pin_created_at_trg/i,
    /create table if not exists game_ledger\.daily_claims/i,
    /new\.printing_id is distinct from game_ledger\.daily_claim_printing\(new\.template_id\)/i,
    /create constraint trigger daily_claims_card_count_trg/i,
    /constraint daily_claim_cards_distinct_character unique \(player_id, claim_day, template_id\)/i,
    /create table if not exists game_ledger\.daily_claim_cards/i,
  ]) {
    assert.match(sql, needle);
  }
  const root = mkdtempSync(join(tmpdir(), 'mythseal-v070-rules-'));
  try {
    const repo = new URL('..', import.meta.url);
    cpSync(new URL('supabase/migrations', repo), join(root, 'supabase/migrations'), { recursive: true });
    cpSync(new URL('supabase/ledger-migrations', repo), join(root, 'supabase/ledger-migrations'), { recursive: true });
    const file = join(root, 'supabase/ledger-migrations/20261209230000_trading_rules_v070.sql');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/create trigger market_trade_history_account_age_trg/g, 'create trigger x_trg'));
    assert.throws(() => buildPhaseTMigration({ root, timestamp: '20261220000000' }), /Decision 3 gate/);
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(/create trigger x_trg/g, 'create trigger market_trade_history_account_age_trg')
        .replace(/if new\.printing_id is distinct from game_ledger\.daily_claim_printing\(new\.template_id\) then/, 'if false then'),
    );
    assert.throws(() => buildPhaseTMigration({ root, timestamp: '20261220000000' }), /Decision 4 gate/);
    // Without the commit-time card count, a claim of two cards could commit: the export refuses that SQL too.
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(/if false then/, 'if new.printing_id is distinct from game_ledger.daily_claim_printing(new.template_id) then')
        .replace(/create constraint trigger daily_claims_card_count_trg/, 'create trigger daily_claims_card_count_trg'),
    );
    assert.throws(() => buildPhaseTMigration({ root, timestamp: '20261220000000' }), /Decision 4 gate \(a daily claim commits only with exactly/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('§3 item 7: server-checked match routes stay off unless SERVER_MATCHES_ENABLED is set, even with the Trading Post on', async () => {
  const ledger = new AuthoritativeLedger();
  const handle = makeHandler(new CrossPlatformMarket(), { ledger });
  await handle(makeReq('/api/v1/ledger/starter', { method: 'POST', key: 'st' }), ENV);
  for (const path of ['/api/v1/ledger/matches', '/api/v1/ledger/matches/ms-match-000001/turn', '/api/v1/ledger/matches/ms-match-000001/settle']) {
    const res = await handle(makeReq(path, { method: 'POST', key: `m-${path}`, body: {} }), ENV);
    assert.equal(res.status, 503, path);
    assert.equal((await res.json()).error.code, 'MATCHES_DISABLED');
  }
  assert.equal(ledger.matches.size, 0);
  const on = await handle(makeReq('/api/v1/ledger/matches', { method: 'POST', key: 'm-on', body: {} }), { ...ENV, SERVER_MATCHES_ENABLED: 'true' });
  assert.equal(on.status, 201, 'the flag exists for a later online client');
});

test('docs index: the Phase T row records the 2026-12-09 rules, the owner\'s 2026-12-10 claim values, and no longer calls T4 open', () => {
  const index = readFileSync(new URL('../docs/README.md', import.meta.url), 'utf8');
  const row = index.split('\n').find((line) => line.startsWith('| [Phase T hosting and gates](PHASE-T-HOSTING-AND-GATES.md)'));
  assert.ok(row, 'docs/README.md lists PHASE-T-HOSTING-AND-GATES.md');
  assert.match(row, /updated 2026-12-09 for Decisions 3 \(b\), 4 \(c\) and 10 \(a\)/);
  assert.match(row, /T4[^|]*answered by a daily claim[^|]*the owner decided on 2026-12-10 \(100 coins and 3 cards a day/);
  assert.doesNotMatch(row, /T4[^|;]*provisional/);
  assert.match(row, /24 h account age replaces the one-match rule/);
  assert.match(row, /EU\/EEA/);
  assert.match(row, /wallet\/seal and server-match routes/);
  assert.doesNotMatch(row, /T4[^|;]*is open/);
});
