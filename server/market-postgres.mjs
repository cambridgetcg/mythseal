/** Full transactional PostgreSQL persistence for Mythseal P2P Market v2:
 *  - Fixed-Price Stalls (5% burned coin sink, 24h trade_lock_until, expiry)
 *  - Direct Barter Swaps (1-3 escrowed cards + optional coin sweetener, 0% pure swap fee)
 *  - Cross-Platform Friend Trade Codes (MS-XXXX-XXXX, 0% fee atomic swap)
 *  - Escrowed Want Board (funded earned-coin bounties)
 *  - 72h Reciprocal Wash-Trade SQL detection & non-wash percentile_cont(0.5) reference medians
 *  - Deadlock-free canonical lock ordering: listing -> barter/code/want -> card_assets(id) -> accounts(uuid) -> price_alerts(alert_id) -> market-events advisory lock (key order).
 * Server-only module (excluded from dist/ web and native store bundles). */
import { randomBytes } from 'node:crypto';
import { CARDS, FACTIONS, getCard } from '../engine.mjs';
import { getInstanceLevel, MAX_CARD_XP } from '../collection.mjs';
import { CARD_RARITIES } from '../progression.mjs';
import { defaultPrintId, getPrintForCard } from '../printing-catalogue.mjs';
import {
  calculateMarketFee,
  CARD_RIBBONS,
  computeCardBattleXp,
  computeCardStateDigest,
  computeEffectiveExpeditionLevel,
  COSMETIC_ID_RE,
  DAILY_CLAIM_CARD_COUNT,
  DAILY_CLAIM_CARD_POOL,
  DAILY_CLAIM_COINS,
  DAILY_CLAIM_ORIGIN,
  dailyClaimTakenError,
  DEFAULT_TRADE_COOLDOWN_MS,
  FRIEND_TRADE_BOND,
  getMasteryRank,
  INITIAL_OWNER_BOND,
  MARKET_TRADE_BOND,
  MarketError,
  MAX_BARTER_CARDS,
  MAX_CARD_BOND,
  MAX_FEATURED_WISHLIST,
  MAX_LISTING_PRICE,
  MAX_SHOWCASE_CARDS,
  MAX_WISHLIST_ITEMS,
  MIN_LISTING_PRICE,
  nextUtcMidnightIso,
  pickDailyClaimTemplates,
  PLATFORMS,
  TRADE_ACCOUNT_MIN_AGE_MS,
  tradeAccountTooNewError,
  TRADED_XP_MULTIPLIER,
  UGC_REPORT_REASONS,
} from '../market-core.mjs';
import { sha256Canonical } from './collectible-protocol.mjs';
import { GAME_LEDGER_ADVISORY_SEED } from './ledger-postgres.mjs';

const PUBLIC_ID_RE = /^ms-trd-[0-9a-f]{12}$/;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value, label = 'actorId') {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new MarketError('INVALID_ACTOR', `${label} must be a valid UUID.`, 400);
  }
  return value.toLowerCase();
}

function assertPlatform(platform) {
  if (!PLATFORMS.includes(platform)) {
    throw new MarketError('INVALID_PLATFORM', `Unknown platform: ${platform}`);
  }
  return platform;
}

/**
 * Turns the Trading Post triggers' refusals (supabase/ledger-migrations/20261209230000_trading_rules_v070.sql)
 * into the engine's errors. The engine checks first, so these are the backstop.
 */
function mapTradingRuleDbError(err) {
  const message = String(err?.message ?? '');
  if (message.startsWith('TRADE_ACCOUNT_TOO_NEW')) {
    const waitSeconds = Number(err.detail);
    const waitMs = Number.isFinite(waitSeconds) && waitSeconds > 0 ? waitSeconds * 1000 : TRADE_ACCOUNT_MIN_AGE_MS;
    return tradeAccountTooNewError(waitMs, Date.now() + waitMs);
  }
  if (/^(DAILY_CLAIM_[A-Z_]+|ACCOUNT_CREATED_AT_IMMUTABLE):/.test(message)) {
    return new MarketError(message.split(':')[0], 'The Trading Post database refused this change.', 500);
  }
  return err;
}

function formatFriendCode(serial) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let seed = (Number(serial) * 2654435761 + 0x9e3779b9) >>> 0;
  let chars = '';
  for (let i = 0; i < 8; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    chars += alphabet[seed % alphabet.length];
  }
  return `MS-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export class PostgresMarketEngine {
  constructor({
    pool,
    useGameApiRole = true,
    tradeCooldownMs = DEFAULT_TRADE_COOLDOWN_MS,
    nowFn = () => new Date(),
  }) {
    if (!pool || typeof pool.connect !== 'function') {
      throw new TypeError('PostgresMarketEngine requires a pg Pool instance.');
    }
    this.pool = pool;
    this.useGameApiRole = useGameApiRole;
    this.tradeCooldownMs = tradeCooldownMs;
    this.nowFn = nowFn;
  }

  async _withTx(fn) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (this.useGameApiRole) {
        await client.query('SET LOCAL ROLE game_api');
      }
      const res = await fn(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {}
      throw mapTradingRuleDbError(err);
    } finally {
      client.release();
    }
  }

  /**
   * Decision 3 (b): refuses an account younger than game_ledger.trade_account_min_age() (24 h), unless it is
   * review-sandboxed (OD9). The same rule runs in triggers on every order and history insert; checking here
   * first gives the caller the time remaining. Reads the database clock, like the triggers.
   */
  async _assertTradeAccountAge(client, playerId) {
    const res = await client.query(
      `SELECT extract(epoch FROM w.wait)::float8 AS wait_seconds, pg_catalog.now() + w.wait AS tradable_at
       FROM (SELECT game_ledger.trade_account_wait($1::uuid) AS wait) w`,
      [playerId],
    );
    const row = res.rows[0];
    if (!row || row.wait_seconds === null) {
      throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
    }
    const waitSeconds = Number(row.wait_seconds);
    if (waitSeconds > 0) throw tradeAccountTooNewError(waitSeconds * 1000, row.tradable_at);
  }

  /**
   * Maps a verified auth.users id to the pseudonymous game_ledger player_id (LG1). Every market row,
   * receipt, event and response uses player_id; only game_ledger.accounts.user_id holds the auth id,
   * and account deletion nulls it.
   */
  async _resolvePlayer(client, authUserId) {
    if (!authUserId) return null;
    const res = await client.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = $1', [authUserId]);
    return res.rows[0]?.player_id ?? null;
  }

  async _executeIdempotent(actorId, idempotencyKey, payload, fn) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length > 128) {
      throw new MarketError('MISSING_IDEMPOTENCY_KEY', 'An idempotencyKey (1..128 chars) is required.', 400);
    }
    const requestHash = sha256Canonical(payload);
    return this._withTx(async client => {
      // Unified LG5 advisory-lock namespace shared with PostgresAuthoritativeLedger.
      await client.query(
        `SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, ${GAME_LEDGER_ADVISORY_SEED}))`,
        [`${authUserId}:${idempotencyKey}`],
      );
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const existing = await client.query(
        'SELECT request_hash, response FROM game_ledger.command_receipts WHERE actor_id = $1 AND idempotency_key = $2',
        [actor, idempotencyKey],
      );
      if (existing.rows.length) {
        if (existing.rows[0].request_hash !== requestHash) {
          throw new MarketError('IDEMPOTENCY_CONFLICT', 'Idempotency key reused with a different payload.', 409);
        }
        return existing.rows[0].response;
      }
      const response = await fn(client, actor);
      await client.query(
        `INSERT INTO game_ledger.command_receipts (actor_id, idempotency_key, request_hash, response)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [actor, idempotencyKey, requestHash, JSON.stringify(response)],
      );
      return response;
    });
  }

  async _nextId(client, seqName, prefix) {
    const res = await client.query(`SELECT nextval('game_ledger.${seqName}') AS n`);
    return `${prefix}-${String(res.rows[0].n).padStart(6, '0')}`;
  }

  async _isReciprocalWash(client, sellerId, buyerId, nowIso) {
    const res = await client.query(
      `SELECT 1 FROM game_ledger.market_trade_history
       WHERE seller_id = $1 AND buyer_id = $2
         AND created_at >= ($3::timestamptz - interval '72 hours')
       LIMIT 1`,
      [buyerId, sellerId, nowIso],
    );
    return res.rows.length > 0;
  }

  _nextLockIso(now) {
    return this.tradeCooldownMs > 0 ? new Date(now.getTime() + this.tradeCooldownMs).toISOString() : null;
  }

  /** Inserts into game_ledger.market_events inside the active transaction (fires ACID pg_notify on commit).
   *  Acquires a per-recipient transaction-scoped advisory lock before INSERT so per-recipient event_id order
   *  matches commit order, preventing cursor-based polling from skipping out-of-order commits. */
  async _emitEvent(
    client,
    {
      recipientId,
      actorId = null,
      eventType,
      listingId = null,
      barterId = null,
      wantOrderId = null,
      friendCode = null,
      alertId = null,
      assetId = null,
      title,
      payload = {},
      nowIso,
    },
  ) {
    await client.query(
      `SELECT pg_catalog.pg_advisory_xact_lock(
         pg_catalog.hashtextextended('market-events:' || ($1::uuid)::text, ${GAME_LEDGER_ADVISORY_SEED})
       )`,
      [recipientId],
    );
    const res = await client.query(
      `INSERT INTO game_ledger.market_events
         (recipient_id, actor_id, event_type, listing_id, barter_id, want_order_id, friend_code, alert_id, asset_id, title, payload, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
       RETURNING event_id`,
      [
        recipientId,
        actorId,
        eventType,
        listingId,
        barterId,
        wantOrderId,
        friendCode,
        alertId,
        assetId,
        String(title ?? eventType).slice(0, 140),
        JSON.stringify(payload),
        nowIso,
      ],
    );
    return Number(res.rows[0].event_id);
  }

  async _triggerMatchingPriceAlerts(client, { listingId, sellerId, asset, priceCoins, sellerPlatform, nowIso }) {
    const print = getPrintForCard(asset.template_id, asset.printing_id);
    const matches = await client.query(
      `SELECT alert_id, account_id, max_price_coins
       FROM game_ledger.price_alerts
       WHERE status = 'active'
         AND account_id <> $1
         AND template_id = $2
         AND (treatment IS NULL OR treatment = $3)
         AND min_level <= $4
         AND max_price_coins >= $5
       ORDER BY alert_id
       FOR UPDATE`,
      [sellerId, asset.template_id, print.treatment, asset.level, priceCoins],
    );
    if (!matches.rows.length) return 0;

    // Update all matched price_alerts rows before taking per-recipient event advisory locks.
    for (const row of matches.rows) {
      await client.query(
        `UPDATE game_ledger.price_alerts
         SET status = 'triggered', triggered_listing_id = $2, triggered_at = $3
         WHERE alert_id = $1`,
        [row.alert_id, listingId, nowIso],
      );
    }

    // Acquire all distinct recipients' event locks in ascending lock-key order to prevent deadlocks
    // when two concurrent listings trigger alerts for overlapping watchers.
    const uniqueRecipients = [...new Set(matches.rows.map(r => r.account_id))].sort();
    await client.query(
      `WITH lock_keys AS MATERIALIZED (
         SELECT DISTINCT pg_catalog.hashtextextended('market-events:' || r::text, ${GAME_LEDGER_ADVISORY_SEED}) AS k
         FROM pg_catalog.unnest($1::uuid[]) AS r
         ORDER BY 1
       )
       SELECT pg_catalog.pg_advisory_xact_lock(k) FROM lock_keys`,
      [uniqueRecipients],
    );

    const orderedMatches = [...matches.rows].sort(
      (a, b) => a.account_id.localeCompare(b.account_id) || a.alert_id.localeCompare(b.alert_id),
    );
    const card = getCard(asset.template_id);
    for (const row of orderedMatches) {
      await this._emitEvent(client, {
        recipientId: row.account_id,
        actorId: sellerId,
        eventType: 'price_alert_triggered',
        listingId,
        alertId: row.alert_id,
        assetId: asset.asset_id,
        title: `到價提醒：${card.name} Lv.${asset.level} 以 ${priceCoins} 靈幣上架（≤ ${row.max_price_coins}）`,
        payload: {
          templateId: asset.template_id,
          treatment: print.treatment,
          level: asset.level,
          priceCoins,
          maxPriceCoins: Number(row.max_price_coins),
          sellerPlatform,
        },
        nowIso,
      });
    }
    return matches.rows.length;
  }

  async _lockAndAssertTradableAssets(client, actorId, assetIds, nowMs) {
    const uniqueSorted = [...new Set(assetIds)].sort();
    if (uniqueSorted.length !== assetIds.length) {
      throw new MarketError('DUPLICATE_OFFER_ASSET', 'Offered cards must be distinct copies.');
    }
    for (const id of uniqueSorted) {
      if (/^card-\d+$/i.test(id)) {
        throw new MarketError('LOCAL_UID_REJECTED', 'Local offline card UIDs cannot enter P2P trading.', 400);
      }
    }
    const assetsRes = await client.query(
      `SELECT asset_id, template_id, printing_id, owner_id, custody, locked, for_trade, archived, xp, level, provenance, trade_lock_until
       FROM game_ledger.card_assets
       WHERE asset_id = ANY($1::text[])
       ORDER BY asset_id
       FOR UPDATE`,
      [uniqueSorted],
    );
    const byId = new Map(assetsRes.rows.map(r => [r.asset_id, r]));
    const acctRes = await client.query(
      'SELECT active_deck_asset_ids, status FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE',
      [actorId],
    );
    if (!acctRes.rows.length) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
    if (acctRes.rows[0].status === 'deleted') {
      throw new MarketError('ACCOUNT_DELETED', 'Deleted accounts cannot create market orders.', 403);
    }
    const deck = new Set(acctRes.rows[0].active_deck_asset_ids);

    const ordered = [];
    for (const id of uniqueSorted) {
      const a = byId.get(id);
      if (!a || a.owner_id !== actorId) {
        throw new MarketError('ASSET_NOT_OWNED', `This account does not own ${id}.`, 403);
      }
      if (a.custody !== 'owned') {
        throw new MarketError('ASSET_UNAVAILABLE', `Card ${id} is currently "${a.custody}".`, 409);
      }
      if (a.locked) {
        throw new MarketError('ASSET_LOCKED', `Unlock card ${id} before trading it.`, 409);
      }
      if (deck.has(id)) {
        throw new MarketError('ASSET_IN_ACTIVE_DECK', 'Remove card from active deck before trading.', 409);
      }
      if (a.trade_lock_until && new Date(a.trade_lock_until).getTime() > nowMs) {
        throw new MarketError('TRADE_COOLDOWN_ACTIVE', `Card ${id} is under post-trade re-list cooldown.`, 409);
      }
      ordered.push(a);
    }
    return ordered;
  }

  /** Refunds all open barter offers on a listing (except an accepted one) inside an active transaction. */
  async _refundCompetingBarters(client, listingId, nextStatus, exceptBarterId = null) {
    const offersRes = await client.query(
      `SELECT barter_id, proposer_id, offered_asset_ids, offered_coins
       FROM game_ledger.barter_offers
       WHERE listing_id = $1 AND status = 'open' AND ($2::text IS NULL OR barter_id <> $2)
       ORDER BY barter_id
       FOR UPDATE`,
      [listingId, exceptBarterId],
    );
    if (!offersRes.rows.length) return 0;

    const allAssetIds = offersRes.rows.flatMap(r => r.offered_asset_ids).sort();
    const coinRefundByUser = new Map();
    for (const row of offersRes.rows) {
      const coins = Number(row.offered_coins);
      if (coins > 0) {
        coinRefundByUser.set(row.proposer_id, (coinRefundByUser.get(row.proposer_id) ?? 0) + coins);
      }
    }

    if (allAssetIds.length) {
      await client.query(
        `UPDATE game_ledger.card_assets
         SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
         WHERE asset_id = ANY($1::text[]) AND custody = 'escrowed'`,
        [allAssetIds],
      );
    }

    const userIds = [...coinRefundByUser.keys()].sort();
    if (userIds.length) {
      await client.query(
        'SELECT player_id FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[]) ORDER BY player_id FOR UPDATE',
        [userIds],
      );
      for (const uid of userIds) {
        const refund = coinRefundByUser.get(uid);
        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [uid, refund],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (account_id, delta, reason)
           VALUES ($1, $2, $3)`,
          [uid, refund, `barter-refund:${listingId}`],
        );
      }
    }

    await client.query(
      `UPDATE game_ledger.barter_offers
       SET status = $2, resolved_at = pg_catalog.now()
       WHERE barter_id = ANY($1::text[])`,
      [offersRes.rows.map(r => r.barter_id), nextStatus],
    );
    return offersRes.rows.length;
  }

  /** 1. Fixed-Price Stall (with 5% burned sink, platform tag, cooldown check, and expiry). */
  async createListing({
    actorId,
    assetId,
    priceCoins,
    platform = 'web',
    durationHours = 72,
    note = '',
    idempotencyKey,
  }) {
    assertPlatform(platform);
    if (!Number.isInteger(priceCoins) || priceCoins < MIN_LISTING_PRICE || priceCoins > MAX_LISTING_PRICE) {
      throw new MarketError('INVALID_PRICE', `Price must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE} earned coins.`);
    }
    if (![24, 72, 168].includes(durationHours)) {
      throw new MarketError('INVALID_DURATION', 'Duration must be 24, 72, or 168 hours.');
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:createListing', assetId, priceCoins, platform, durationHours, note },
      async (client, actor) => {
        await this._assertTradeAccountAge(client, actor);
        const now = this.nowFn();
        const nowIso = now.toISOString();
        const [asset] = await this._lockAndAssertTradableAssets(client, actor, [assetId], now.getTime());
        const { feeCoins, netCoins } = calculateMarketFee(priceCoins);
        const listingId = await this._nextId(client, 'listing_serial_seq', 'ms-trade');
        const expiresAt = new Date(now.getTime() + durationHours * 3600 * 1000).toISOString();
        const cleanNote = String(note ?? '').trim().slice(0, 80);

        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'listed', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1`,
          [assetId],
        );
        await client.query(
          `INSERT INTO game_ledger.trade_listings
             (listing_id, asset_id, seller_id, price_coins, fee_coins, seller_net_coins, seller_platform, note, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open', $9)`,
          [listingId, assetId, actor, priceCoins, feeCoins, netCoins, platform, cleanNote, expiresAt],
        );
        const triggeredAlerts = await this._triggerMatchingPriceAlerts(client, {
          listingId,
          sellerId: actor,
          asset,
          priceCoins,
          sellerPlatform: platform,
          nowIso,
        });
        return {
          listingId,
          assetId,
          sellerId: actor,
          sellerPlatform: platform,
          priceCoins,
          feeCoins,
          sellerNetCoins: netCoins,
          note: cleanNote,
          status: 'open',
          expiresAt,
          triggeredAlerts,
        };
      },
    );
  }

  async buyListing({ actorId, listingId, buyerPlatform = 'web', idempotencyKey }) {
    assertPlatform(buyerPlatform);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:buyListing', listingId, buyerPlatform },
      async (client, buyerId) => {
        await this._assertTradeAccountAge(client, buyerId);
        const now = this.nowFn();
        const nowIso = now.toISOString();
        // 1) Lock listing first (matches acceptBarter lock order -> zero deadlocks!).
        const listRes = await client.query(
          `SELECT listing_id, asset_id, seller_id, price_coins, fee_coins, seller_net_coins, seller_platform, status, expires_at
           FROM game_ledger.trade_listings
           WHERE listing_id = $1
           FOR UPDATE`,
          [listingId],
        );
        if (!listRes.rows.length) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
        const listing = listRes.rows[0];
        if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);
        if (listing.expires_at && new Date(listing.expires_at).getTime() <= now.getTime()) {
          throw new MarketError('LISTING_EXPIRED', 'Listing has expired.', 409);
        }
        if (listing.seller_id === buyerId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Self-trading is forbidden.', 403);
        }

        // 2) Lock card asset.
        const assetRes = await client.query(
          `SELECT asset_id, template_id, printing_id, owner_id, custody, xp, level, provenance
           FROM game_ledger.card_assets
           WHERE asset_id = $1
           FOR UPDATE`,
          [listing.asset_id],
        );
        const asset = assetRes.rows[0];
        if (!asset || asset.owner_id !== listing.seller_id || asset.custody !== 'listed') {
          throw new MarketError('LISTING_STATE_CORRUPT', 'Listed asset is unavailable.', 409);
        }

        // 3) Lock accounts in canonical player_id order.
        const pair = [buyerId, listing.seller_id].sort();
        const acctsRes = await client.query(
          'SELECT player_id, coins FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[]) ORDER BY player_id FOR UPDATE',
          [pair],
        );
        const byUser = new Map(acctsRes.rows.map(r => [r.player_id, Number(r.coins)]));
        if (!byUser.has(buyerId)) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);

        const price = Number(listing.price_coins);
        const fee = Number(listing.fee_coins) || calculateMarketFee(price).feeCoins;
        const net = price - fee;
        if (byUser.get(buyerId) < price) {
          throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins.', 409);
        }

        const washFlag = await this._isReciprocalWash(client, listing.seller_id, buyerId, nowIso);
        const platformPair = `${listing.seller_platform}->${buyerPlatform}`;
        const print = getPrintForCard(asset.template_id, asset.printing_id);
        const tradeId = await this._nextId(client, 'trade_hist_serial_seq', 'ms-hist');
        const nextProv = [
          ...(Array.isArray(asset.provenance) ? asset.provenance : []),
          { type: 'stall-sale', listingId, platformPair, priceCoins: price, feeBurned: fee, xp: asset.xp, level: asset.level, at: nowIso },
        ];

        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins - $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [buyerId, price],
        );
        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [listing.seller_id, net],
        );
        await client.query(
          `UPDATE game_ledger.card_assets
           SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
               trade_lock_until = $3, provenance = $4::jsonb,
               revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1`,
          [asset.asset_id, buyerId, this._nextLockIso(now), JSON.stringify(nextProv)],
        );
        await this._postTransferCleanupAndWishlist(client, {
          assetId: asset.asset_id,
          templateId: asset.template_id,
          treatment: print.treatment,
          level: asset.level,
          previousOwnerId: listing.seller_id,
          newOwnerId: buyerId,
          tradeKind: 'stall',
          fromPlatform: listing.seller_platform,
          toPlatform: buyerPlatform,
          nowIso,
        });
        await client.query(
          `UPDATE game_ledger.trade_listings
           SET status = 'filled', buyer_id = $2, buyer_platform = $3, fee_coins = $4, seller_net_coins = $5, filled_at = pg_catalog.now()
           WHERE listing_id = $1`,
          [listingId, buyerId, buyerPlatform, fee, net],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
           VALUES ($1, $2, $3, $4), ($5, $6, $7, $8)`,
          [
            `stall-buy:${listingId}`,
            buyerId,
            -price,
            `stall-buy:${listingId}`,
            `stall-sell:${listingId}`,
            listing.seller_id,
            net,
            `stall-sell:${listingId}`,
          ],
        );
        await client.query(
          `INSERT INTO game_ledger.market_trade_history
             (trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned, wash_flag, created_at)
           VALUES ($1, 'stall', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            tradeId,
            asset.asset_id,
            asset.template_id,
            asset.printing_id,
            print.treatment,
            asset.level,
            asset.xp,
            listing.seller_id,
            buyerId,
            platformPair,
            price,
            fee,
            washFlag,
            nowIso,
          ],
        );

        // Refund any open competing barter offers on this listing!
        const refundedBarters = await this._refundCompetingBarters(client, listingId, 'declined');
        await this._emitEvent(client, {
          recipientId: listing.seller_id,
          actorId: buyerId,
          eventType: 'stall_sold',
          listingId,
          assetId: asset.asset_id,
          title: `${getCard(asset.template_id).name} 售出！實得 ${net} 靈幣（${platformPair}）`,
          payload: { priceCoins: price, feeBurned: fee, sellerNetCoins: net, platformPair },
          nowIso,
        });

        return {
          tradeId,
          kind: 'stall',
          listingId,
          assetId: asset.asset_id,
          sellerId: listing.seller_id,
          buyerId,
          platformPair,
          priceCoins: price,
          feeBurned: fee,
          sellerNetCoins: net,
          washFlag,
          refundedBarters,
        };
      },
    );
  }

  /** 2a. Direct Barter Swap Proposal on an open stall (atomic multi-card + coin escrow). */
  async proposeBarterOnListing({
    actorId,
    listingId,
    offeredAssetIds,
    offeredCoins = 0,
    platform = 'web',
    note = '',
    durationHours = 48,
    idempotencyKey,
  }) {
    assertPlatform(platform);
    if (!Array.isArray(offeredAssetIds) || offeredAssetIds.length < 1 || offeredAssetIds.length > MAX_BARTER_CARDS) {
      throw new MarketError('INVALID_OFFER', `Barter offer requires 1 to ${MAX_BARTER_CARDS} cards.`);
    }
    if (!Number.isInteger(offeredCoins) || offeredCoins < 0 || offeredCoins > MAX_LISTING_PRICE) {
      throw new MarketError('INVALID_PRICE', 'Optional coin sweetener must be a non-negative integer.');
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:proposeBarter', listingId, offeredAssetIds, offeredCoins, platform, note },
      async (client, proposerId) => {
        await this._assertTradeAccountAge(client, proposerId);
        const now = this.nowFn();
        const listRes = await client.query(
          'SELECT listing_id, asset_id, seller_id, status FROM game_ledger.trade_listings WHERE listing_id = $1 FOR UPDATE',
          [listingId],
        );
        if (!listRes.rows.length) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
        const listing = listRes.rows[0];
        if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);
        if (listing.seller_id === proposerId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot barter on your own listing.', 403);
        }

        const offeredAssets = await this._lockAndAssertTradableAssets(client, proposerId, offeredAssetIds, now.getTime());
        const acctRes = await client.query('SELECT coins FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE', [proposerId]);
        if (Number(acctRes.rows[0].coins) < offeredCoins) {
          throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins for sweetener escrow.', 409);
        }

        const { feeCoins } = calculateMarketFee(offeredCoins);
        const barterId = await this._nextId(client, 'barter_serial_seq', 'ms-barter');
        const expiresAt = new Date(now.getTime() + durationHours * 3600 * 1000).toISOString();
        const cleanNote = String(note ?? '').trim().slice(0, 80);

        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'escrowed', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[])`,
          [offeredAssets.map(a => a.asset_id)],
        );
        if (offeredCoins > 0) {
          await client.query(
            'UPDATE game_ledger.accounts SET coins = coins - $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
            [proposerId, offeredCoins],
          );
          await client.query(
            `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
             VALUES ($1, $2, $3, $4)`,
            [`barter-escrow:${barterId}`, proposerId, -offeredCoins, `barter-escrow:${barterId}`],
          );
        }
        await client.query(
          `INSERT INTO game_ledger.barter_offers
             (barter_id, listing_id, target_asset_id, seller_id, proposer_id, proposer_platform, offered_asset_ids, offered_coins, fee_coins, note, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'open', $11)`,
          [
            barterId,
            listingId,
            listing.asset_id,
            listing.seller_id,
            proposerId,
            platform,
            offeredAssets.map(a => a.asset_id),
            offeredCoins,
            feeCoins,
            cleanNote,
            expiresAt,
          ],
        );

        await this._emitEvent(client, {
          recipientId: listing.seller_id,
          actorId: proposerId,
          eventType: 'barter_received',
          listingId,
          barterId,
          assetId: listing.asset_id,
          title: `收到來自 ${platform} 的以契易契提案（${offeredAssets.length} 張卡牌 + ${offeredCoins} 靈幣）`,
          payload: { proposerPlatform: platform, offeredCount: offeredAssets.length, offeredCoins },
          nowIso: now.toISOString(),
        });

        return {
          barterId,
          listingId,
          targetAssetId: listing.asset_id,
          sellerId: listing.seller_id,
          proposerId,
          proposerPlatform: platform,
          offeredAssetIds: offeredAssets.map(a => a.asset_id),
          offeredCoins,
          feeCoins,
          status: 'open',
          expiresAt,
        };
      },
    );
  }

  /** Atomic Barter Acceptance — uses identical lock order to buyListing (listing -> barter -> assets -> accounts). */
  async acceptBarter({ actorId, barterId, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:acceptBarter', barterId },
      async (client, sellerId) => {
        await this._assertTradeAccountAge(client, sellerId);
        const now = this.nowFn();
        const nowIso = now.toISOString();

        // Peek listing_id first (immutable column) so we lock trade_listings BEFORE barter_offers -> ZERO deadlocks vs buyListing!
        const peek = await client.query('SELECT listing_id FROM game_ledger.barter_offers WHERE barter_id = $1', [barterId]);
        if (!peek.rows.length) throw new MarketError('UNKNOWN_BARTER', `Unknown barter offer ${barterId}`, 404);
        const listingId = peek.rows[0].listing_id;

        const listRes = await client.query(
          'SELECT listing_id, asset_id, seller_id, seller_platform, status FROM game_ledger.trade_listings WHERE listing_id = $1 FOR UPDATE',
          [listingId],
        );
        const listing = listRes.rows[0];
        if (!listing || listing.status !== 'open') {
          throw new MarketError('LISTING_NOT_OPEN', 'Target listing is no longer open.', 409);
        }

        const offerRes = await client.query(
          `SELECT barter_id, target_asset_id, seller_id, proposer_id, proposer_platform, offered_asset_ids, offered_coins, fee_coins, status, expires_at
           FROM game_ledger.barter_offers WHERE barter_id = $1 FOR UPDATE`,
          [barterId],
        );
        const offer = offerRes.rows[0];
        if (offer.seller_id !== sellerId) throw new MarketError('FORBIDDEN', 'Only the seller may accept.', 403);
        if (offer.status !== 'open') throw new MarketError('BARTER_NOT_OPEN', `Barter offer is ${offer.status}.`, 409);
        if (new Date(offer.expires_at).getTime() <= now.getTime()) {
          throw new MarketError('BARTER_EXPIRED', 'Barter offer has expired.', 409);
        }

        const allAssetIds = [offer.target_asset_id, ...offer.offered_asset_ids].sort();
        const assetsRes = await client.query(
          `SELECT asset_id, template_id, printing_id, owner_id, custody, xp, level, provenance
           FROM game_ledger.card_assets WHERE asset_id = ANY($1::text[]) ORDER BY asset_id FOR UPDATE`,
          [allAssetIds],
        );
        const byId = new Map(assetsRes.rows.map(r => [r.asset_id, r]));
        const target = byId.get(offer.target_asset_id);
        if (!target || target.owner_id !== sellerId || target.custody !== 'listed') {
          throw new MarketError('LISTING_STATE_CORRUPT', 'Target card is unavailable.', 409);
        }

        const pair = [sellerId, offer.proposer_id].sort();
        await client.query(
          'SELECT player_id FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[]) ORDER BY player_id FOR UPDATE',
          [pair],
        );

        const offeredCoins = Number(offer.offered_coins);
        const fee = Number(offer.fee_coins);
        const net = offeredCoins - fee;
        const lockIso = this._nextLockIso(now);
        const platformPair = `${listing.seller_platform}<->${offer.proposer_platform}`;
        const washFlag = await this._isReciprocalWash(client, sellerId, offer.proposer_id, nowIso);
        const tradeId = await this._nextId(client, 'trade_hist_serial_seq', 'ms-hist');

        if (net > 0) {
          await client.query(
            'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
            [sellerId, net],
          );
          await client.query(
            `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
             VALUES ($1, $2, $3, $4)`,
            [`barter-net:${barterId}`, sellerId, net, `barter-net:${barterId}`],
          );
        }

        const targetProv = [
          ...(Array.isArray(target.provenance) ? target.provenance : []),
          { type: 'barter-swap', barterId, platformPair, sweetenerCoins: offeredCoins, xp: target.xp, level: target.level, at: nowIso },
        ];
        const targetPrint = getPrintForCard(target.template_id, target.printing_id);
        await client.query(
          `UPDATE game_ledger.card_assets
           SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
               trade_lock_until = $3, provenance = $4::jsonb,
               revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1`,
          [target.asset_id, offer.proposer_id, lockIso, JSON.stringify(targetProv)],
        );
        await this._postTransferCleanupAndWishlist(client, {
          assetId: target.asset_id,
          templateId: target.template_id,
          treatment: targetPrint.treatment,
          level: target.level,
          previousOwnerId: sellerId,
          newOwnerId: offer.proposer_id,
          tradeKind: 'barter',
          fromPlatform: listing.seller_platform,
          toPlatform: offer.proposer_platform,
          nowIso,
        });

        for (const oid of offer.offered_asset_ids) {
          const oa = byId.get(oid);
          const oaPrint = getPrintForCard(oa.template_id, oa.printing_id);
          const oProv = [
            ...(Array.isArray(oa.provenance) ? oa.provenance : []),
            { type: 'barter-swap', barterId, platformPair, xp: oa.xp, level: oa.level, at: nowIso },
          ];
          await client.query(
            `UPDATE game_ledger.card_assets
             SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
                 trade_lock_until = $3, provenance = $4::jsonb,
                 revision = revision + 1, updated_at = pg_catalog.now()
             WHERE asset_id = $1`,
            [oid, sellerId, lockIso, JSON.stringify(oProv)],
          );
          await this._postTransferCleanupAndWishlist(client, {
            assetId: oid,
            templateId: oa.template_id,
            treatment: oaPrint.treatment,
            level: oa.level,
            previousOwnerId: offer.proposer_id,
            newOwnerId: sellerId,
            tradeKind: 'barter',
            fromPlatform: offer.proposer_platform,
            toPlatform: listing.seller_platform,
            nowIso,
          });
        }

        await client.query(
          `UPDATE game_ledger.barter_offers SET status = 'accepted', resolved_at = pg_catalog.now() WHERE barter_id = $1`,
          [barterId],
        );
        await client.query(
          `UPDATE game_ledger.trade_listings
           SET status = 'filled', buyer_id = $2, buyer_platform = $3, filled_at = pg_catalog.now()
           WHERE listing_id = $1`,
          [listingId, offer.proposer_id, offer.proposer_platform],
        );

        const print = getPrintForCard(target.template_id, target.printing_id);
        await client.query(
          `INSERT INTO game_ledger.market_trade_history
             (trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned, wash_flag, created_at)
           VALUES ($1, 'barter', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            tradeId,
            target.asset_id,
            target.template_id,
            target.printing_id,
            print.treatment,
            target.level,
            target.xp,
            sellerId,
            offer.proposer_id,
            platformPair,
            offeredCoins,
            fee,
            washFlag,
            nowIso,
          ],
        );

        const refundedBarters = await this._refundCompetingBarters(client, listingId, 'declined', barterId);
        await this._emitEvent(client, {
          recipientId: offer.proposer_id,
          actorId: sellerId,
          eventType: 'barter_accepted',
          listingId,
          barterId,
          assetId: target.asset_id,
          title: `以契易契成交！已換得 ${getCard(target.template_id).name} Lv.${target.level}（${platformPair}）`,
          payload: { platformPair, priceCoins: offeredCoins },
          nowIso,
        });
        return {
          tradeId,
          kind: 'barter',
          barterId,
          listingId,
          assetId: target.asset_id,
          offeredAssetIds: offer.offered_asset_ids,
          platformPair,
          priceCoins: offeredCoins,
          feeBurned: fee,
          washFlag,
          refundedBarters,
        };
      },
    );
  }

  /** 2b. Cross-Platform Friend Trade Codes (MS-XXXX-XXXX, 0% fee). */
  async createFriendTradeCode({
    actorId,
    offeredAssetIds,
    wantTemplateId = null,
    wantMinLevel = 1,
    platform = 'web',
    note = '',
    durationHours = 24,
    idempotencyKey,
  }) {
    assertPlatform(platform);
    if (!Array.isArray(offeredAssetIds) || offeredAssetIds.length < 1 || offeredAssetIds.length > MAX_BARTER_CARDS) {
      throw new MarketError('INVALID_OFFER', `Friend code requires 1 to ${MAX_BARTER_CARDS} offered cards.`);
    }
    if (wantTemplateId) getCard(wantTemplateId);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:createFriendCode', offeredAssetIds, wantTemplateId, wantMinLevel, platform, note },
      async (client, creatorId) => {
        await this._assertTradeAccountAge(client, creatorId);
        const now = this.nowFn();
        const offered = await this._lockAndAssertTradableAssets(client, creatorId, offeredAssetIds, now.getTime());
        const seqRes = await client.query(`SELECT nextval('game_ledger.friend_code_serial_seq') AS n`);
        const code = formatFriendCode(seqRes.rows[0].n);
        const expiresAt = new Date(now.getTime() + durationHours * 3600 * 1000).toISOString();

        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'escrowed', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[])`,
          [offered.map(a => a.asset_id)],
        );
        await client.query(
          `INSERT INTO game_ledger.friend_trade_codes
             (code, creator_id, creator_platform, offered_asset_ids, want_template_id, want_min_level, note, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)`,
          [
            code,
            creatorId,
            platform,
            offered.map(a => a.asset_id),
            wantTemplateId,
            wantMinLevel,
            String(note ?? '').trim().slice(0, 80),
            expiresAt,
          ],
        );
        return {
          code,
          creatorId,
          creatorPlatform: platform,
          offeredAssetIds: offered.map(a => a.asset_id),
          wantTemplateId,
          wantMinLevel,
          status: 'open',
          expiresAt,
        };
      },
    );
  }

  async redeemFriendTradeCode({ actorId, code, counterAssetIds, platform = 'web', idempotencyKey }) {
    assertPlatform(platform);
    const normalized = String(code ?? '').trim().toUpperCase();
    if (!Array.isArray(counterAssetIds) || counterAssetIds.length < 1 || counterAssetIds.length > MAX_BARTER_CARDS) {
      throw new MarketError('INVALID_OFFER', `Provide 1 to ${MAX_BARTER_CARDS} cards to complete swap.`);
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:redeemFriendCode', code: normalized, counterAssetIds, platform },
      async (client, redeemerId) => {
        await this._assertTradeAccountAge(client, redeemerId);
        const now = this.nowFn();
        const nowIso = now.toISOString();
        const fcRes = await client.query(
          `SELECT code, creator_id, creator_platform, offered_asset_ids, want_template_id, want_min_level, status, expires_at
           FROM game_ledger.friend_trade_codes WHERE code = $1 FOR UPDATE`,
          [normalized],
        );
        if (!fcRes.rows.length) throw new MarketError('UNKNOWN_CODE', `Trade code ${normalized} not found.`, 404);
        const fc = fcRes.rows[0];
        if (fc.status !== 'open') throw new MarketError('CODE_NOT_OPEN', `Trade code is ${fc.status}.`, 409);
        if (new Date(fc.expires_at).getTime() <= now.getTime()) {
          throw new MarketError('CODE_EXPIRED', 'Trade code has expired.', 409);
        }
        if (fc.creator_id === redeemerId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot redeem your own trade code.', 403);
        }

        const counterAssets = await this._lockAndAssertTradableAssets(client, redeemerId, counterAssetIds, now.getTime());
        if (fc.want_template_id) {
          const matched = counterAssets.some(
            a => a.template_id === fc.want_template_id && a.level >= fc.want_min_level,
          );
          if (!matched) {
            throw new MarketError('WANT_CRITERIA_UNMET', `Code requires ${fc.want_template_id} Lv.${fc.want_min_level}+.`);
          }
        }

        const offeredRes = await client.query(
          `SELECT asset_id, template_id, printing_id, xp, level, provenance
           FROM game_ledger.card_assets WHERE asset_id = ANY($1::text[]) ORDER BY asset_id FOR UPDATE`,
          [[...fc.offered_asset_ids].sort()],
        );
        const lockIso = this._nextLockIso(now);
        const platformPair = `${fc.creator_platform}<->${platform}`;
        const tradeId = await this._nextId(client, 'trade_hist_serial_seq', 'ms-hist');

        for (const oa of offeredRes.rows) {
          const oaPrint = getPrintForCard(oa.template_id, oa.printing_id);
          const prov = [
            ...(Array.isArray(oa.provenance) ? oa.provenance : []),
            { type: 'friend-code-swap', code: normalized, platformPair, xp: oa.xp, level: oa.level, at: nowIso },
          ];
          await client.query(
            `UPDATE game_ledger.card_assets
             SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
                 trade_lock_until = $3, provenance = $4::jsonb,
                 revision = revision + 1, updated_at = pg_catalog.now()
             WHERE asset_id = $1`,
            [oa.asset_id, redeemerId, lockIso, JSON.stringify(prov)],
          );
          await this._postTransferCleanupAndWishlist(client, {
            assetId: oa.asset_id,
            templateId: oa.template_id,
            treatment: oaPrint.treatment,
            level: oa.level,
            previousOwnerId: fc.creator_id,
            newOwnerId: redeemerId,
            tradeKind: 'friend-code',
            fromPlatform: fc.creator_platform,
            toPlatform: platform,
            nowIso,
          });
        }
        for (const ca of counterAssets) {
          const caPrint = getPrintForCard(ca.template_id, ca.printing_id);
          const prov = [
            ...(Array.isArray(ca.provenance) ? ca.provenance : []),
            { type: 'friend-code-swap', code: normalized, platformPair, xp: ca.xp, level: ca.level, at: nowIso },
          ];
          await client.query(
            `UPDATE game_ledger.card_assets
             SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
                 trade_lock_until = $3, provenance = $4::jsonb,
                 revision = revision + 1, updated_at = pg_catalog.now()
             WHERE asset_id = $1`,
            [ca.asset_id, fc.creator_id, lockIso, JSON.stringify(prov)],
          );
          await this._postTransferCleanupAndWishlist(client, {
            assetId: ca.asset_id,
            templateId: ca.template_id,
            treatment: caPrint.treatment,
            level: ca.level,
            previousOwnerId: redeemerId,
            newOwnerId: fc.creator_id,
            tradeKind: 'friend-code',
            fromPlatform: platform,
            toPlatform: fc.creator_platform,
            nowIso,
          });
        }

        await client.query(
          `UPDATE game_ledger.friend_trade_codes
           SET status = 'filled', redeemer_id = $2, redeemer_platform = $3, filled_at = pg_catalog.now()
           WHERE code = $1`,
          [normalized, redeemerId, platform],
        );

        const first = offeredRes.rows[0];
        const print = getPrintForCard(first.template_id, first.printing_id);
        await client.query(
          `INSERT INTO game_ledger.market_trade_history
             (trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned, wash_flag, created_at)
           VALUES ($1, 'friend-code', $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 0, false, $11)`,
          [
            tradeId,
            first.asset_id,
            first.template_id,
            first.printing_id,
            print.treatment,
            first.level,
            first.xp,
            fc.creator_id,
            redeemerId,
            platformPair,
            nowIso,
          ],
        );
        await this._emitEvent(client, {
          recipientId: fc.creator_id,
          actorId: redeemerId,
          eventType: 'friend_code_redeemed',
          friendCode: normalized,
          assetId: first.asset_id,
          title: `契書暗號 ${normalized} 已跨平台 0% 契稅完成互換（${platformPair}）`,
          payload: { platformPair, counterCount: counterAssets.length },
          nowIso,
        });
        return {
          tradeId,
          kind: 'friend-code',
          code: normalized,
          offeredAssetIds: fc.offered_asset_ids,
          counterAssetIds: counterAssets.map(a => a.asset_id),
          platformPair,
          priceCoins: 0,
          feeBurned: 0,
        };
      },
    );
  }

  /** 3. Escrowed Want Board (funded buy orders). */
  async postWantOrder({
    actorId,
    templateId,
    printingId = null,
    treatment = null,
    minLevel = 1,
    offerCoins,
    platform = 'web',
    durationHours = 72,
    note = '',
    idempotencyKey,
  }) {
    assertPlatform(platform);
    getCard(templateId);
    if (printingId) getPrintForCard(templateId, printingId);
    if (!Number.isInteger(offerCoins) || offerCoins < MIN_LISTING_PRICE || offerCoins > MAX_LISTING_PRICE) {
      throw new MarketError('INVALID_PRICE', `Bounty must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE} earned coins.`);
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:postWantOrder', templateId, printingId, treatment, minLevel, offerCoins, platform, note },
      async (client, seekerId) => {
        await this._assertTradeAccountAge(client, seekerId);
        const now = this.nowFn();
        const acctRes = await client.query('SELECT coins FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE', [seekerId]);
        if (!acctRes.rows.length) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
        if (Number(acctRes.rows[0].coins) < offerCoins) {
          throw new MarketError('INSUFFICIENT_COINS', 'Not enough earned coins to escrow bounty.', 409);
        }
        const { feeCoins, netCoins } = calculateMarketFee(offerCoins);
        const wantOrderId = await this._nextId(client, 'want_serial_seq', 'ms-want');
        const expiresAt = new Date(now.getTime() + durationHours * 3600 * 1000).toISOString();

        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins - $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [seekerId, offerCoins],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
           VALUES ($1, $2, $3, $4)`,
          [`want-escrow:${wantOrderId}`, seekerId, -offerCoins, `want-escrow:${wantOrderId}`],
        );
        await client.query(
          `INSERT INTO game_ledger.want_orders
             (want_order_id, seeker_id, seeker_platform, template_id, printing_id, treatment, min_level, offer_coins, fee_coins, note, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'open', $11)`,
          [
            wantOrderId,
            seekerId,
            platform,
            templateId,
            printingId,
            treatment,
            minLevel,
            offerCoins,
            feeCoins,
            String(note ?? '').trim().slice(0, 80),
            expiresAt,
          ],
        );
        return {
          wantOrderId,
          seekerId,
          seekerPlatform: platform,
          templateId,
          printingId,
          treatment,
          minLevel,
          offerCoins,
          feeCoins,
          sellerNetCoins: netCoins,
          status: 'open',
          expiresAt,
        };
      },
    );
  }

  async fulfillWantOrder({ actorId, wantOrderId, assetId, sellerPlatform = 'web', idempotencyKey }) {
    assertPlatform(sellerPlatform);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:fulfillWantOrder', wantOrderId, assetId, sellerPlatform },
      async (client, sellerId) => {
        await this._assertTradeAccountAge(client, sellerId);
        const now = this.nowFn();
        const nowIso = now.toISOString();
        const wantRes = await client.query(
          `SELECT want_order_id, seeker_id, seeker_platform, template_id, printing_id, treatment, min_level, offer_coins, fee_coins, status, expires_at
           FROM game_ledger.want_orders WHERE want_order_id = $1 FOR UPDATE`,
          [wantOrderId],
        );
        if (!wantRes.rows.length) throw new MarketError('UNKNOWN_WANT', `Unknown want order ${wantOrderId}`, 404);
        const want = wantRes.rows[0];
        if (want.status !== 'open') throw new MarketError('WANT_NOT_OPEN', `Want order is ${want.status}.`, 409);
        if (new Date(want.expires_at).getTime() <= now.getTime()) {
          throw new MarketError('WANT_EXPIRED', 'Want order has expired.', 409);
        }
        if (want.seeker_id === sellerId) {
          throw new MarketError('SELF_TRADE_FORBIDDEN', 'Cannot fulfill your own want order.', 403);
        }

        const [asset] = await this._lockAndAssertTradableAssets(client, sellerId, [assetId], now.getTime());
        const print = getPrintForCard(asset.template_id, asset.printing_id);
        if (
          asset.template_id !== want.template_id ||
          (want.printing_id && asset.printing_id !== want.printing_id) ||
          (want.treatment && print.treatment !== want.treatment) ||
          asset.level < want.min_level
        ) {
          throw new MarketError('WANT_MISMATCH', 'Card does not satisfy want order specification.');
        }

        const offerCoins = Number(want.offer_coins);
        const fee = Number(want.fee_coins);
        const net = offerCoins - fee;
        const platformPair = `${sellerPlatform}->${want.seeker_platform}`;
        const washFlag = await this._isReciprocalWash(client, sellerId, want.seeker_id, nowIso);
        const tradeId = await this._nextId(client, 'trade_hist_serial_seq', 'ms-hist');
        const nextProv = [
          ...(Array.isArray(asset.provenance) ? asset.provenance : []),
          { type: 'want-fulfill', wantOrderId, platformPair, priceCoins: offerCoins, feeBurned: fee, xp: asset.xp, level: asset.level, at: nowIso },
        ];

        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [sellerId, net],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
           VALUES ($1, $2, $3, $4)`,
          [`want-fill:${wantOrderId}`, sellerId, net, `want-fill:${wantOrderId}`],
        );
        await client.query(
          `UPDATE game_ledger.card_assets
           SET owner_id = $2, custody = 'owned', locked = false, for_trade = false, archived = false,
               trade_lock_until = $3, provenance = $4::jsonb,
               revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1`,
          [asset.asset_id, want.seeker_id, this._nextLockIso(now), JSON.stringify(nextProv)],
        );
        await this._postTransferCleanupAndWishlist(client, {
          assetId: asset.asset_id,
          templateId: asset.template_id,
          treatment: print.treatment,
          level: asset.level,
          previousOwnerId: sellerId,
          newOwnerId: want.seeker_id,
          tradeKind: 'want',
          fromPlatform: sellerPlatform,
          toPlatform: want.seeker_platform,
          nowIso,
        });
        await client.query(
          `UPDATE game_ledger.want_orders
           SET status = 'filled', seller_id = $2, fulfilled_asset_id = $3, filled_at = pg_catalog.now()
           WHERE want_order_id = $1`,
          [wantOrderId, sellerId, asset.asset_id],
        );
        await client.query(
          `INSERT INTO game_ledger.market_trade_history
             (trade_id, trade_kind, asset_id, template_id, printing_id, treatment, card_level, card_xp, seller_id, buyer_id, platform_pair, price_coins, fee_burned, wash_flag, created_at)
           VALUES ($1, 'want', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            tradeId,
            asset.asset_id,
            asset.template_id,
            asset.printing_id,
            print.treatment,
            asset.level,
            asset.xp,
            sellerId,
            want.seeker_id,
            platformPair,
            offerCoins,
            fee,
            washFlag,
            nowIso,
          ],
        );

        await this._emitEvent(client, {
          recipientId: want.seeker_id,
          actorId: sellerId,
          eventType: 'want_fulfilled',
          wantOrderId,
          assetId: asset.asset_id,
          title: `求購懸賞成交！已收到 ${getCard(asset.template_id).name} Lv.${asset.level}（${platformPair}）`,
          payload: { platformPair, priceCoins: offerCoins },
          nowIso,
        });

        return {
          tradeId,
          kind: 'want',
          wantOrderId,
          assetId: asset.asset_id,
          sellerId,
          buyerId: want.seeker_id,
          platformPair,
          priceCoins: offerCoins,
          feeBurned: fee,
          sellerNetCoins: net,
          washFlag,
        };
      },
    );
  }

  /** Lifecycle cancellations & refunds (preserves global lock ordering: listing -> barter -> code -> want -> assets -> accounts). */
  async cancelListing({ actorId, listingId, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:cancelListing', listingId },
      async (client, sellerId) => {
        const listRes = await client.query(
          'SELECT listing_id, asset_id, seller_id, status FROM game_ledger.trade_listings WHERE listing_id = $1 FOR UPDATE',
          [listingId],
        );
        if (!listRes.rows.length) throw new MarketError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
        const listing = listRes.rows[0];
        if (listing.seller_id !== sellerId) throw new MarketError('FORBIDDEN', 'Only the seller may cancel.', 403);
        if (listing.status !== 'open') throw new MarketError('LISTING_NOT_OPEN', `Listing is ${listing.status}.`, 409);

        const refundedBarters = await this._refundCompetingBarters(client, listingId, 'declined');
        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1 AND custody = 'listed'`,
          [listing.asset_id],
        );
        await client.query(
          `UPDATE game_ledger.trade_listings SET status = 'cancelled' WHERE listing_id = $1`,
          [listingId],
        );
        return { listingId, assetId: listing.asset_id, status: 'cancelled', refundedBarters };
      },
    );
  }

  async _resolveSingleBarter({ actorId, barterId, nextStatus, expectedRole, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: `pg:${nextStatus}Barter`, barterId },
      async (client, actor) => {
        const peek = await client.query('SELECT listing_id FROM game_ledger.barter_offers WHERE barter_id = $1', [barterId]);
        if (!peek.rows.length) throw new MarketError('UNKNOWN_BARTER', `Unknown barter offer ${barterId}`, 404);
        // Lock listing first so decline/withdraw NEVER deadlocks against buyListing/acceptBarter.
        await client.query('SELECT listing_id FROM game_ledger.trade_listings WHERE listing_id = $1 FOR UPDATE', [
          peek.rows[0].listing_id,
        ]);

        const offerRes = await client.query(
          `SELECT barter_id, seller_id, proposer_id, offered_asset_ids, offered_coins, status
           FROM game_ledger.barter_offers WHERE barter_id = $1 FOR UPDATE`,
          [barterId],
        );
        const offer = offerRes.rows[0];
        if (expectedRole === 'seller' && offer.seller_id !== actor) {
          throw new MarketError('FORBIDDEN', 'Only the listing seller may decline this offer.', 403);
        }
        if (expectedRole === 'proposer' && offer.proposer_id !== actor) {
          throw new MarketError('FORBIDDEN', 'Only the proposer may withdraw this offer.', 403);
        }
        if (offer.status !== 'open') throw new MarketError('BARTER_NOT_OPEN', `Barter offer is ${offer.status}.`, 409);

        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[]) AND custody = 'escrowed'`,
          [[...offer.offered_asset_ids].sort()],
        );
        const coins = Number(offer.offered_coins);
        if (coins > 0) {
          await client.query(
            'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
            [offer.proposer_id, coins],
          );
          await client.query(
            `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
             VALUES ($1, $2, $3, $4)`,
            [`barter-${nextStatus}:${barterId}`, offer.proposer_id, coins, `barter-${nextStatus}:${barterId}`],
          );
        }
        await client.query(
          `UPDATE game_ledger.barter_offers SET status = $2, resolved_at = pg_catalog.now() WHERE barter_id = $1`,
          [barterId, nextStatus],
        );
        if (nextStatus === 'declined') {
          await this._emitEvent(client, {
            recipientId: offer.proposer_id,
            actorId: actor,
            eventType: 'barter_declined',
            listingId: peek.rows[0].listing_id,
            barterId,
            title: `你的以契易契提案已被婉拒，託管卡牌與 ${coins} 靈幣已全額退還`,
            payload: { refundedCoins: coins, refundedAssetIds: offer.offered_asset_ids },
            nowIso: this.nowFn().toISOString(),
          });
        }
        return { barterId, status: nextStatus, refundedCoins: coins, refundedAssetIds: offer.offered_asset_ids };
      },
    );
  }

  async declineBarter({ actorId, barterId, idempotencyKey }) {
    return this._resolveSingleBarter({ actorId, barterId, nextStatus: 'declined', expectedRole: 'seller', idempotencyKey });
  }

  async withdrawBarter({ actorId, barterId, idempotencyKey }) {
    return this._resolveSingleBarter({ actorId, barterId, nextStatus: 'withdrawn', expectedRole: 'proposer', idempotencyKey });
  }

  async cancelFriendTradeCode({ actorId, code, idempotencyKey }) {
    const normalized = String(code ?? '').trim().toUpperCase();
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:cancelFriendCode', code: normalized },
      async (client, creatorId) => {
        const fcRes = await client.query(
          'SELECT code, creator_id, offered_asset_ids, status FROM game_ledger.friend_trade_codes WHERE code = $1 FOR UPDATE',
          [normalized],
        );
        if (!fcRes.rows.length) throw new MarketError('UNKNOWN_CODE', `Trade code ${normalized} not found.`, 404);
        const fc = fcRes.rows[0];
        if (fc.creator_id !== creatorId) throw new MarketError('FORBIDDEN', 'Only the creator may cancel this code.', 403);
        if (fc.status !== 'open') throw new MarketError('CODE_NOT_OPEN', `Trade code is ${fc.status}.`, 409);

        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[]) AND custody = 'escrowed'`,
          [[...fc.offered_asset_ids].sort()],
        );
        await client.query(`UPDATE game_ledger.friend_trade_codes SET status = 'cancelled' WHERE code = $1`, [normalized]);
        return { code: normalized, status: 'cancelled', refundedAssetIds: fc.offered_asset_ids };
      },
    );
  }

  async cancelWantOrder({ actorId, wantOrderId, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:cancelWantOrder', wantOrderId },
      async (client, seekerId) => {
        const wantRes = await client.query(
          'SELECT want_order_id, seeker_id, offer_coins, status FROM game_ledger.want_orders WHERE want_order_id = $1 FOR UPDATE',
          [wantOrderId],
        );
        if (!wantRes.rows.length) throw new MarketError('UNKNOWN_WANT', `Unknown want order ${wantOrderId}`, 404);
        const want = wantRes.rows[0];
        if (want.seeker_id !== seekerId) throw new MarketError('FORBIDDEN', 'Only the seeker may cancel.', 403);
        if (want.status !== 'open') throw new MarketError('WANT_NOT_OPEN', `Want order is ${want.status}.`, 409);

        const refund = Number(want.offer_coins);
        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [seekerId, refund],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
           VALUES ($1, $2, $3, $4)`,
          [`want-cancel:${wantOrderId}`, seekerId, refund, `want-cancel:${wantOrderId}`],
        );
        await client.query(`UPDATE game_ledger.want_orders SET status = 'cancelled' WHERE want_order_id = $1`, [wantOrderId]);
        return { wantOrderId, status: 'cancelled', refundedCoins: refund };
      },
    );
  }

  /** Atomically expires stale listings, barters, friend codes, and want orders, returning 100% of escrowed cards & coins. */
  async sweepExpired() {
    return this._withTx(async client => {
      const nowIso = this.nowFn().toISOString();
      let expiredListings = 0;
      let expiredBarters = 0;
      let expiredCodes = 0;
      let expiredWants = 0;

      // 1) Listings (and any open barter offers sitting on them)
      const listRes = await client.query(
        `SELECT listing_id, asset_id FROM game_ledger.trade_listings
         WHERE status = 'open' AND expires_at IS NOT NULL AND expires_at <= $1::timestamptz
         ORDER BY listing_id FOR UPDATE`,
        [nowIso],
      );
      for (const l of listRes.rows) {
        expiredBarters += await this._refundCompetingBarters(client, l.listing_id, 'expired');
        await client.query(
          `UPDATE game_ledger.card_assets SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1 AND custody = 'listed'`,
          [l.asset_id],
        );
        await client.query(`UPDATE game_ledger.trade_listings SET status = 'expired' WHERE listing_id = $1`, [l.listing_id]);
        expiredListings++;
      }

      // 2) Standalone expired barter offers on still-open listings
      const barterRes = await client.query(
        `SELECT barter_id, proposer_id, offered_asset_ids, offered_coins
         FROM game_ledger.barter_offers
         WHERE status = 'open' AND expires_at <= $1::timestamptz
         ORDER BY barter_id FOR UPDATE`,
        [nowIso],
      );
      for (const b of barterRes.rows) {
        await client.query(
          `UPDATE game_ledger.card_assets SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[]) AND custody = 'escrowed'`,
          [[...b.offered_asset_ids].sort()],
        );
        const coins = Number(b.offered_coins);
        if (coins > 0) {
          await client.query(
            'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
            [b.proposer_id, coins],
          );
          await client.query(
            `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
             VALUES ($1, $2, $3, $4)`,
            [`barter-expire:${b.barter_id}`, b.proposer_id, coins, `barter-expire:${b.barter_id}`],
          );
        }
        await client.query(
          `UPDATE game_ledger.barter_offers SET status = 'expired', resolved_at = pg_catalog.now() WHERE barter_id = $1`,
          [b.barter_id],
        );
        expiredBarters++;
      }

      // 3) Expired friend trade codes
      const fcRes = await client.query(
        `SELECT code, offered_asset_ids FROM game_ledger.friend_trade_codes
         WHERE status = 'open' AND expires_at <= $1::timestamptz
         ORDER BY code FOR UPDATE`,
        [nowIso],
      );
      for (const fc of fcRes.rows) {
        await client.query(
          `UPDATE game_ledger.card_assets SET custody = 'owned', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[]) AND custody = 'escrowed'`,
          [[...fc.offered_asset_ids].sort()],
        );
        await client.query(`UPDATE game_ledger.friend_trade_codes SET status = 'expired' WHERE code = $1`, [fc.code]);
        expiredCodes++;
      }

      // 4) Expired want orders
      const wantRes = await client.query(
        `SELECT want_order_id, seeker_id, offer_coins FROM game_ledger.want_orders
         WHERE status = 'open' AND expires_at <= $1::timestamptz
         ORDER BY want_order_id FOR UPDATE`,
        [nowIso],
      );
      for (const w of wantRes.rows) {
        const coins = Number(w.offer_coins);
        await client.query(
          'UPDATE game_ledger.accounts SET coins = coins + $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [w.seeker_id, coins],
        );
        await client.query(
          `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
           VALUES ($1, $2, $3, $4)`,
          [`want-expire:${w.want_order_id}`, w.seeker_id, coins, `want-expire:${w.want_order_id}`],
        );
        await client.query(`UPDATE game_ledger.want_orders SET status = 'expired' WHERE want_order_id = $1`, [w.want_order_id]);
        expiredWants++;
      }

      return { expiredListings, expiredBarters, expiredCodes, expiredWants };
    });
  }

  async listOpenWants({ limit = 50, viewerId = null } = {}) {
    const viewerAuthId = viewerId ? assertUuid(viewerId, 'viewerId') : null;
    return this._withTx(async client => {
      const viewer = await this._resolvePlayer(client, viewerAuthId);
      const res = await client.query(
        `SELECT w.want_order_id, acct.public_id AS seeker_public_id, acct.handle AS seeker_handle,
                w.seeker_platform, w.template_id, w.printing_id, w.treatment, w.min_level,
                w.offer_coins, w.fee_coins, w.note, w.created_at, w.expires_at
         FROM game_ledger.want_orders w
         JOIN game_ledger.accounts acct ON acct.player_id = w.seeker_id
         WHERE w.status = 'open'
           AND ($2::uuid IS NULL OR NOT EXISTS (
             SELECT 1 FROM game_ledger.blocked_traders bt
             WHERE bt.blocker_id = $2::uuid AND bt.blocked_user_id = w.seeker_id
           ))
         ORDER BY w.offer_coins DESC, w.created_at DESC
         LIMIT $1`,
        [Math.max(1, Math.min(100, Number(limit) || 50)), viewer],
      );
      return res.rows.map(w => ({
        wantOrderId: w.want_order_id,
        seekerPublicId: w.seeker_public_id,
        seekerHandle: w.seeker_handle || w.seeker_public_id,
        seekerPlatform: w.seeker_platform,
        templateId: w.template_id,
        printingId: w.printing_id,
        treatment: w.treatment,
        minLevel: w.min_level,
        offerCoins: Number(w.offer_coins),
        feeCoins: Number(w.fee_coins),
        sellerNetCoins: Number(w.offer_coins) - Number(w.fee_coins),
        note: w.note,
        createdAt: w.created_at,
        expiresAt: w.expires_at,
        status: 'open',
      }));
    });
  }

  /** 4. Real-Time Price-Watch Alerts & Notification Inbox (PostgreSQL 17 + ACID pg_notify). */
  async createPriceAlert({
    actorId,
    templateId,
    treatment = null,
    minLevel = 1,
    maxPriceCoins,
    idempotencyKey,
  }) {
    getCard(templateId);
    if (treatment && !['base', 'aa', 'leader', 'ink', 'treasure'].includes(treatment)) {
      throw new MarketError('INVALID_TREATMENT', `Unknown treatment: ${treatment}`);
    }
    if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 5) {
      throw new MarketError('INVALID_LEVEL', 'minLevel must be an integer 1..5.');
    }
    if (!Number.isInteger(maxPriceCoins) || maxPriceCoins < MIN_LISTING_PRICE || maxPriceCoins > MAX_LISTING_PRICE) {
      throw new MarketError('INVALID_PRICE', `maxPriceCoins must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE}.`);
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:createPriceAlert', templateId, treatment, minLevel, maxPriceCoins },
      async (client, accountId) => {
        const alertId = await this._nextId(client, 'alert_serial_seq', 'ms-alert');
        const createdAt = this.nowFn().toISOString();
        await client.query(
          `INSERT INTO game_ledger.price_alerts
             (alert_id, account_id, template_id, treatment, min_level, max_price_coins, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)`,
          [alertId, accountId, templateId, treatment, minLevel, maxPriceCoins, createdAt],
        );
        return {
          alertId,
          templateId,
          treatment,
          minLevel,
          maxPriceCoins,
          status: 'active',
          triggeredListingId: null,
          triggeredAt: null,
          createdAt,
        };
      },
    );
  }

  async cancelPriceAlert({ actorId, alertId, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:cancelPriceAlert', alertId },
      async (client, accountId) => {
        const res = await client.query(
          'SELECT alert_id, account_id, status FROM game_ledger.price_alerts WHERE alert_id = $1 FOR UPDATE',
          [alertId],
        );
        if (!res.rows.length) throw new MarketError('UNKNOWN_ALERT', `Unknown alert ${alertId}`, 404);
        const alert = res.rows[0];
        if (alert.account_id !== accountId) throw new MarketError('FORBIDDEN', 'Only the alert owner may cancel.', 403);
        if (alert.status !== 'active') throw new MarketError('ALERT_NOT_ACTIVE', `Alert is ${alert.status}.`, 409);
        await client.query(`UPDATE game_ledger.price_alerts SET status = 'cancelled' WHERE alert_id = $1`, [alertId]);
        return { alertId, status: 'cancelled' };
      },
    );
  }

  async getPriceAlerts(actorId) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const accountId = await this._resolvePlayer(client, authUserId);
      if (!accountId) return [];
      const res = await client.query(
        `SELECT alert_id, template_id, treatment, min_level, max_price_coins, status, triggered_listing_id, triggered_at, created_at
         FROM game_ledger.price_alerts
         WHERE account_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [accountId],
      );
      return res.rows.map(r => ({
        alertId: r.alert_id,
        templateId: r.template_id,
        treatment: r.treatment,
        minLevel: r.min_level,
        maxPriceCoins: Number(r.max_price_coins),
        status: r.status,
        triggeredListingId: r.triggered_listing_id,
        triggeredAt: r.triggered_at,
        createdAt: r.created_at,
      }));
    });
  }

  async getNotifications(actorId, { sinceEventId = 0, unreadOnly = false, limit = 50 } = {}) {
    const authUserId = assertUuid(actorId, 'actorId');
    const floor = Math.max(0, Number(sinceEventId) || 0);
    const cap = Math.max(1, Math.min(100, Number(limit) || 50));
    return this._withTx(async client => {
      const recipientId = await this._resolvePlayer(client, authUserId);
      if (!recipientId) return { items: [], unreadCount: 0 };
      // LG2: the counterparty is named by public id only, never by an internal or auth id.
      const itemsRes = await client.query(
        `SELECT e.event_id, actor.public_id AS actor_public_id, e.event_type, e.listing_id, e.barter_id, e.want_order_id,
                e.friend_code, e.alert_id, e.asset_id, e.title, e.payload, e.read_at, e.created_at
         FROM game_ledger.market_events e
         LEFT JOIN game_ledger.accounts actor ON actor.player_id = e.actor_id
         WHERE e.recipient_id = $1
           AND e.event_id > $2
           AND (NOT $3::boolean OR e.read_at IS NULL)
         ORDER BY e.event_id DESC
         LIMIT $4`,
        [recipientId, floor, Boolean(unreadOnly), cap],
      );
      const unreadRes = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM game_ledger.market_events WHERE recipient_id = $1 AND read_at IS NULL',
        [recipientId],
      );
      return {
        items: itemsRes.rows.map(r => ({
          eventId: Number(r.event_id),
          actorPublicId: r.actor_public_id ?? null,
          eventType: r.event_type,
          listingId: r.listing_id,
          barterId: r.barter_id,
          wantOrderId: r.want_order_id,
          friendCode: r.friend_code,
          alertId: r.alert_id,
          assetId: r.asset_id,
          title: r.title,
          payload: r.payload,
          readAt: r.read_at,
          createdAt: r.created_at,
        })),
        unreadCount: unreadRes.rows[0].cnt,
      };
    });
  }

  /** Cursor-based polling read of game_ledger.market_events (Decision 5 (a) / LG9: Workers + Hyperdrive).
   *  Returns committed events strictly after afterEventId in ascending event_id order; _emitEvent holds a
   *  per-recipient pg_advisory_xact_lock before INSERT so per-recipient event_id order equals commit order. */
  async getEventsAfter(actorId, { afterEventId = 0, limit = 50 } = {}) {
    const authUserId = assertUuid(actorId, 'actorId');
    const floor = Math.max(0, Number.isSafeInteger(afterEventId) ? afterEventId : Number(afterEventId) || 0);
    const cap = Math.max(1, Math.min(100, Number(limit) || 50));
    return this._withTx(async client => {
      const recipientId = await this._resolvePlayer(client, authUserId);
      if (!recipientId) return { events: [], cursor: String(floor) };
      // LG2: the counterparty is named by public id only, never by an internal or auth id.
      const itemsRes = await client.query(
        `SELECT e.event_id, actor.public_id AS actor_public_id, e.event_type, e.listing_id, e.barter_id, e.want_order_id,
                e.friend_code, e.alert_id, e.asset_id, e.title, e.payload, e.read_at, e.created_at
         FROM game_ledger.market_events e
         LEFT JOIN game_ledger.accounts actor ON actor.player_id = e.actor_id
         WHERE e.recipient_id = $1
           AND e.event_id > $2
         ORDER BY e.event_id ASC
         LIMIT $3`,
        [recipientId, floor, cap],
      );
      const events = itemsRes.rows.map(r => ({
        eventId: Number(r.event_id),
        actorPublicId: r.actor_public_id ?? null,
        eventType: r.event_type,
        listingId: r.listing_id,
        barterId: r.barter_id,
        wantOrderId: r.want_order_id,
        friendCode: r.friend_code,
        alertId: r.alert_id,
        assetId: r.asset_id,
        title: r.title,
        payload: r.payload,
        readAt: r.read_at,
        createdAt: r.created_at,
      }));
      const cursor = events.length ? String(events[events.length - 1].eventId) : String(floor);
      return { events, cursor };
    });
  }

  async markNotificationsRead({ actorId, upToEventId = null }) {
    const authUserId = assertUuid(actorId, 'actorId');
    const nowIso = this.nowFn().toISOString();
    return this._withTx(async client => {
      const recipientId = await this._resolvePlayer(client, authUserId);
      if (!recipientId) return { updated: 0, unreadCount: 0 };
      const upd =
        upToEventId == null
          ? await client.query(
              'UPDATE game_ledger.market_events SET read_at = $2 WHERE recipient_id = $1 AND read_at IS NULL',
              [recipientId, nowIso],
            )
          : await client.query(
              'UPDATE game_ledger.market_events SET read_at = $2 WHERE recipient_id = $1 AND read_at IS NULL AND event_id <= $3',
              [recipientId, nowIso, Number(upToEventId)],
            );
      const unreadRes = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM game_ledger.market_events WHERE recipient_id = $1 AND read_at IS NULL',
        [recipientId],
      );
      return { updated: upd.rowCount, unreadCount: unreadRes.rows[0].cnt };
    });
  }

  /** Honest non-wash median price computed directly inside Postgres via percentile_cont(0.5)
   *  with symmetric 72h reciprocal pair quarantine (excludes BOTH opening and return legs of A<->B ping-pongs
   *  without mutating append-only market_trade_history rows). */
  async getReferenceBand(templateId, treatment = null) {
    return this._withTx(async client => {
      const res = await client.query(
        `SELECT
           COUNT(*)::int AS cnt,
           MIN(h.price_coins)::bigint AS min_price,
           ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY h.price_coins))::bigint AS median_price,
           MAX(h.price_coins)::bigint AS max_price
         FROM game_ledger.market_trade_history h
         WHERE NOT h.wash_flag
           AND h.price_coins > 0
           AND h.template_id = $1
           AND ($2::text IS NULL OR h.treatment = $2)
           AND NOT EXISTS (
             SELECT 1
             FROM game_ledger.market_trade_history r
             WHERE r.seller_id = h.buyer_id
               AND r.buyer_id = h.seller_id
               AND r.created_at BETWEEN h.created_at - interval '72 hours' AND h.created_at + interval '72 hours'
           )`,
        [templateId, treatment],
      );
      const row = res.rows[0];
      if (!row || row.cnt === 0) return null;
      return {
        count: row.cnt,
        min: Number(row.min_price),
        median: Number(row.median_price),
        max: Number(row.max_price),
      };
    });
  }

  async browseListings({ faction = 'all', treatment = 'all', minLevel = 1, limit = 50, viewerId = null } = {}) {
    const viewerAuthId = viewerId ? assertUuid(viewerId, 'viewerId') : null;
    return this._withTx(async client => {
      const viewer = await this._resolvePlayer(client, viewerAuthId);
      const res = await client.query(
        `SELECT l.listing_id, l.asset_id, acct.public_id AS seller_public_id, acct.handle AS seller_handle,
                l.seller_platform, l.price_coins, l.fee_coins, l.seller_net_coins, l.note, l.created_at, l.expires_at,
                a.template_id, a.printing_id, a.xp, a.level, a.appearances, a.wins, a.provenance
         FROM game_ledger.trade_listings l
         JOIN game_ledger.card_assets a ON a.asset_id = l.asset_id
         JOIN game_ledger.accounts acct ON acct.player_id = l.seller_id
         WHERE l.status = 'open' AND a.level >= $1
           AND ($3::uuid IS NULL OR NOT EXISTS (
             SELECT 1 FROM game_ledger.blocked_traders bt
             WHERE bt.blocker_id = $3::uuid AND bt.blocked_user_id = l.seller_id
           ))
         ORDER BY l.created_at DESC
         LIMIT $2`,
        [Number(minLevel) || 1, Math.max(1, Math.min(100, Number(limit) || 50)), viewer],
      );
      return res.rows
        .map(r => {
          const card = getCard(r.template_id);
          const print = getPrintForCard(r.template_id, r.printing_id);
          return {
            listingId: r.listing_id,
            assetId: r.asset_id,
            sellerPublicId: r.seller_public_id,
            sellerHandle: r.seller_handle || r.seller_public_id,
            sellerPlatform: r.seller_platform,
            priceCoins: Number(r.price_coins),
            feeCoins: Number(r.fee_coins),
            sellerNetCoins: Number(r.seller_net_coins),
            note: r.note,
            createdAt: r.created_at,
            expiresAt: r.expires_at,
            card: {
              assetId: r.asset_id,
              templateId: r.template_id,
              printingId: r.printing_id,
              treatment: print.treatment,
              rarity: CARD_RARITIES[r.template_id] ?? 'common',
              xp: r.xp,
              level: r.level,
              appearances: r.appearances,
              wins: r.wins,
              provenance: r.provenance,
            },
            cardMeta: {
              name: card.name,
              faction: card.faction,
              factionName: FACTIONS[card.faction].name,
              stars: card.stars,
            },
          };
        })
        .filter(item => (faction === 'all' || item.cardMeta.faction === faction) && (treatment === 'all' || item.card.treatment === treatment));
    });
  }

  /** Preserves Birth DNA + Living History, stamps journey ribbons/ownerHistory, resets Bond, cleans showcase, and auto-fulfills wishlists. */
  async _postTransferCleanupAndWishlist(
    client,
    { assetId, templateId, treatment, level, previousOwnerId, newOwnerId, tradeKind = 'stall', fromPlatform = null, toPlatform = null, nowIso },
  ) {
    const prevRes = await client.query('SELECT platform FROM game_ledger.accounts WHERE player_id = $1', [previousOwnerId]);
    const srcPlat = fromPlatform || prevRes.rows[0]?.platform || 'web';
    const dstPlat = toPlatform || 'web';

    const curRes = await client.query(
      `SELECT asset_id, template_id, printing_id, origin, original_owner_id, original_owner_handle,
              birth_platform, temperament, xp, lifetime_xp, level, appearances, wins, clutch_wins,
              ribbons, epithet, trade_count, owner_history
       FROM game_ledger.card_assets WHERE asset_id = $1 FOR UPDATE`,
      [assetId],
    );
    if (curRes.rows.length) {
      const cur = curRes.rows[0];
      const nextTradeCount = Number(cur.trade_count || 0) + 1;
      const nextHistory = [
        ...(Array.isArray(cur.owner_history) ? cur.owner_history : []),
        {
          // The pseudonymous player_id, resolved to the owner's live handle or public id when read and
          // never served; a deleted owner then shows as the tombstone (LG1/LG2).
          ownerId: previousOwnerId,
          platform: srcPlat,
          tradeKind,
          levelAtTransfer: cur.level,
          xpAtTransfer: cur.xp,
          lifetimeXpAtTransfer: cur.lifetime_xp,
          winsAtTransfer: cur.wins,
          at: nowIso,
        },
      ];
      const extraRibbons = [];
      if (tradeKind === 'friend-code') extraRibbons.push('oathbound-traveler');
      if (srcPlat && dstPlat && srcPlat !== dstPlat) extraRibbons.push('cross-realm-voyager');
      const nextRibbons = [...new Set([...(Array.isArray(cur.ribbons) ? cur.ribbons : []), ...extraRibbons])];
      const nextBond = tradeKind === 'friend-code' ? FRIEND_TRADE_BOND : MARKET_TRADE_BOND;
      const digest = computeCardStateDigest({
        assetId: cur.asset_id,
        templateId: cur.template_id,
        printingId: cur.printing_id,
        origin: cur.origin,
        originalOwnerId: cur.original_owner_id,
        birthPlatform: cur.birth_platform,
        temperament: cur.temperament,
        xp: cur.xp,
        lifetimeXp: cur.lifetime_xp,
        level: cur.level,
        appearances: cur.appearances,
        wins: cur.wins,
        clutchWins: cur.clutch_wins,
        ribbons: nextRibbons,
        epithet: cur.epithet,
        tradeCount: nextTradeCount,
      });
      await client.query(
        `UPDATE game_ledger.card_assets
         SET trade_count = $2, owner_history = $3::jsonb, ribbons = $4, bond = $5, state_digest = $6, updated_at = pg_catalog.now()
         WHERE asset_id = $1`,
        [assetId, nextTradeCount, JSON.stringify(nextHistory), nextRibbons, nextBond, digest],
      );
    }

    await client.query(
      `UPDATE game_ledger.accounts
       SET leader_asset_id = CASE WHEN leader_asset_id = $2 THEN NULL ELSE leader_asset_id END,
           showcase_asset_ids = array_remove(showcase_asset_ids, $2),
           updated_at = pg_catalog.now()
       WHERE player_id = $1`,
      [previousOwnerId, assetId],
    );
    const fulfilledRes = await client.query(
      `UPDATE game_ledger.wishlists
       SET status = 'fulfilled', fulfilled_at = $5
       WHERE account_id = $1
         AND status = 'active'
         AND auto_remove = true
         AND template_id = $2
         AND (treatment IS NULL OR treatment = $3)
         AND min_level <= $4
       RETURNING linked_alert_id`,
      [newOwnerId, templateId, treatment, level, nowIso],
    );
    const alertIds = fulfilledRes.rows.map(r => r.linked_alert_id).filter(Boolean);
    if (alertIds.length) {
      await client.query(
        `UPDATE game_ledger.price_alerts SET status = 'cancelled' WHERE alert_id = ANY($1::text[]) AND status = 'active'`,
        [alertIds],
      );
    }
    return fulfilledRes.rowCount;
  }

  /** Settles authoritative per-card battle XP (Pokémon 1.5x Traded Boost, monotonic lifetimeXp/ribbons, holder Bond) in Postgres 17. */
  async recordCardBattle({
    actorId,
    assetId,
    mode = 'expedition',
    won = true,
    roundsWonByCard = 1,
    clutchWin = false,
    fireMountainClear = false,
    idempotencyKey,
  }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'recordCardBattle', assetId, mode, won: Boolean(won), roundsWonByCard, clutchWin: Boolean(clutchWin), fireMountainClear: Boolean(fireMountainClear) },
      async (client, actor) => {
        const res = await client.query(
          `SELECT asset_id, template_id, printing_id, owner_id, custody, origin,
                  original_owner_id, original_owner_handle, birth_platform, temperament,
                  xp, lifetime_xp, level, appearances, wins, clutch_wins, ribbons, epithet,
                  trade_count, owner_history, bond
           FROM game_ledger.card_assets WHERE asset_id = $1 FOR UPDATE`,
          [assetId],
        );
        if (!res.rows.length || res.rows[0].owner_id !== actor) {
          throw new MarketError('ASSET_NOT_OWNED', `This account does not own ${assetId}.`, 403);
        }
        const cur = res.rows[0];
        if (cur.custody !== 'owned') {
          throw new MarketError('ASSET_UNAVAILABLE', `Cannot record battle while card is ${cur.custody}.`, 409);
        }

        const isTradedCard = cur.owner_id !== cur.original_owner_id;
        const xpBreakdown = computeCardBattleXp({ mode, won: Boolean(won), roundsWonByCard, clutchWin: Boolean(clutchWin), isTradedCard });
        const previousLevel = cur.level;
        const nextAppearances = cur.appearances + 1;
        const nextWins = cur.wins + (won ? 1 : 0);
        const nextClutchWins = cur.clutch_wins + (won && clutchWin ? 1 : 0);
        const nextLifetimeXp = Math.max(cur.lifetime_xp, cur.xp) + xpBreakdown.gainedXp;
        const nextXp = Math.min(MAX_CARD_XP, cur.xp + xpBreakdown.gainedXp);
        const nextLevel = getInstanceLevel(nextXp);
        const nextBond = Math.min(MAX_CARD_BOND, cur.bond + (won ? 6 : 3));

        const prevSet = new Set(cur.ribbons || []);
        const earned = [];
        if (nextLevel >= 5) {
          earned.push('lv5-perfected');
          if (!isTradedCard) earned.push('orig-master');
        }
        if (nextWins >= 10) earned.push('veteran-10');
        if (nextWins >= 50) earned.push('legend-50');
        if (won && clutchWin) earned.push('clutch-hero');
        if (won && fireMountainClear) earned.push('fire-mountain-victor');
        const nextRibbons = [...new Set([...(cur.ribbons || []), ...earned])];
        const newRibbons = nextRibbons.filter(r => !prevSet.has(r));

        const digest = computeCardStateDigest({
          assetId: cur.asset_id,
          templateId: cur.template_id,
          printingId: cur.printing_id,
          origin: cur.origin,
          originalOwnerId: cur.original_owner_id,
          birthPlatform: cur.birth_platform,
          temperament: cur.temperament,
          xp: nextXp,
          lifetimeXp: nextLifetimeXp,
          level: nextLevel,
          appearances: nextAppearances,
          wins: nextWins,
          clutchWins: nextClutchWins,
          ribbons: nextRibbons,
          epithet: cur.epithet,
          tradeCount: cur.trade_count,
        });

        await client.query(
          `UPDATE game_ledger.card_assets
           SET xp = $2, lifetime_xp = $3, level = $4, appearances = $5, wins = $6, clutch_wins = $7,
               ribbons = $8, bond = $9, state_digest = $10, revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = $1`,
          [assetId, nextXp, nextLifetimeXp, nextLevel, nextAppearances, nextWins, nextClutchWins, nextRibbons, nextBond, digest],
        );

        return {
          assetId,
          xp: nextXp,
          lifetimeXp: nextLifetimeXp,
          previousLevel,
          newLevel: nextLevel,
          leveledUp: nextLevel > previousLevel,
          masteryRank: getMasteryRank(nextLifetimeXp),
          bond: nextBond,
          isTradedCard,
          xpBreakdown,
          ribbons: nextRibbons,
          newRibbons,
          stateDigest: digest,
        };
      },
    );
  }

  /** Reads the full PostgreSQL Card Passport (Birth DNA, Living History, Holder State, Realm Cap & verified digest). */
  async getCardPassport(assetId, { viewerClearedChapters = 5 } = {}) {
    return this._withTx(async client => {
      const res = await client.query(
        `SELECT ca.asset_id, ca.template_id, ca.printing_id, ca.owner_id, ca.custody, ca.origin,
                ca.original_owner_id, ca.original_owner_handle, ca.birth_platform, ca.temperament,
                ca.xp, ca.lifetime_xp, ca.level, ca.appearances, ca.wins, ca.clutch_wins,
                ca.ribbons, ca.epithet, ca.trade_count, ca.owner_history, ca.bond, ca.locked,
                ca.for_trade, ca.archived, ca.trade_lock_until, ca.state_digest, ca.provenance, ca.created_at,
                a.public_id AS owner_public_id, a.handle AS owner_handle, a.platform AS owner_platform,
                ot.public_id AS original_owner_public_id, ot.handle AS original_owner_live_handle
         FROM game_ledger.card_assets ca
         JOIN game_ledger.accounts a ON a.player_id = ca.owner_id
         LEFT JOIN game_ledger.accounts ot ON ot.player_id = ca.original_owner_id
         WHERE ca.asset_id = $1`,
        [assetId],
      );
      if (!res.rows.length) throw new MarketError('UNKNOWN_ASSET', `Unknown card asset: ${assetId}`, 404);
      const r = res.rows[0];
      // LG2: previous owners are shown by their live handle or public id; internal ids stay on the server.
      const history = Array.isArray(r.owner_history) ? r.owner_history : [];
      const historyOwnerIds = [...new Set(history.map(e => e?.ownerId).filter(id => typeof id === 'string' && UUID_RE.test(id)))];
      const historyOwners = new Map();
      if (historyOwnerIds.length) {
        const ownersRes = await client.query(
          'SELECT player_id, public_id, handle FROM game_ledger.accounts WHERE player_id = ANY($1::uuid[])',
          [historyOwnerIds],
        );
        for (const row of ownersRes.rows) historyOwners.set(row.player_id, row.handle || row.public_id);
      }
      const ownerHistory = history.map(entry => {
        const { ownerId, handle, ...rest } = entry && typeof entry === 'object' ? entry : {};
        return { ...rest, handle: historyOwners.get(ownerId) || '' };
      });
      const print = getPrintForCard(r.template_id, r.printing_id);
      const isTradedCard = r.owner_id !== r.original_owner_id;
      const digest = computeCardStateDigest({
        assetId: r.asset_id,
        templateId: r.template_id,
        printingId: r.printing_id,
        origin: r.origin,
        originalOwnerId: r.original_owner_id,
        birthPlatform: r.birth_platform,
        temperament: r.temperament,
        xp: r.xp,
        lifetimeXp: r.lifetime_xp,
        level: r.level,
        appearances: r.appearances,
        wins: r.wins,
        clutchWins: r.clutch_wins,
        ribbons: r.ribbons,
        epithet: r.epithet,
        tradeCount: r.trade_count,
      });
      return {
        assetId: r.asset_id,
        templateId: r.template_id,
        printingId: r.printing_id,
        treatment: print.treatment,
        birthDna: {
          originalOwnerPublicId: r.original_owner_public_id || null,
          originalOwnerHandle: r.original_owner_handle || r.original_owner_live_handle || r.original_owner_public_id || '',
          birthPlatform: r.birth_platform,
          origin: r.origin,
          temperament: r.temperament,
          createdAt: r.created_at,
        },
        livingHistory: {
          xp: r.xp,
          lifetimeXp: r.lifetime_xp,
          level: r.level,
          masteryRank: getMasteryRank(r.lifetime_xp),
          appearances: r.appearances,
          wins: r.wins,
          clutchWins: r.clutch_wins,
          ribbons: (r.ribbons || []).map(id => CARD_RIBBONS[id] || { id, name: id, icon: '✦', desc: '' }),
          epithet: r.epithet || '',
          tradeCount: r.trade_count,
          ownerHistory,
        },
        holderState: {
          ownerPublicId: r.owner_public_id,
          ownerHandle: r.owner_handle || r.owner_public_id,
          ownerPlatform: r.owner_platform,
          custody: r.custody,
          bond: r.bond,
          isTradedCard,
          xpMultiplier: isTradedCard ? TRADED_XP_MULTIPLIER : 1.0,
          effectiveExpeditionLevel: computeEffectiveExpeditionLevel(r.level, viewerClearedChapters),
          locked: r.locked,
          forTrade: r.for_trade,
          archived: r.archived,
          tradeLockUntil: r.trade_lock_until,
        },
        stateDigest: digest,
        digestValid: !r.state_digest || r.state_digest === digest,
        provenance: r.provenance || [],
      };
    });
  }

  /** 5. Storage Hygiene (Lock / Trade Binder / Archive), Public Wishlist, Collector Showcase & Mutual Matchmaking. */
  async setAssetTag({ actorId, assetId, locked, forTrade, archived }) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      const aRes = await client.query(
        `SELECT asset_id, owner_id, custody, locked, for_trade, archived
         FROM game_ledger.card_assets WHERE asset_id = $1 FOR UPDATE`,
        [assetId],
      );
      if (!actor || !aRes.rows.length || aRes.rows[0].owner_id !== actor) {
        throw new MarketError('ASSET_NOT_OWNED', `This account does not own ${assetId}.`, 403);
      }
      const cur = aRes.rows[0];
      if (cur.custody !== 'owned') {
        throw new MarketError('ASSET_UNAVAILABLE', `Cannot change tags while card is ${cur.custody}.`, 409);
      }
      if (locked === true && forTrade === true) {
        throw new MarketError('INVALID_TAG', 'A card cannot be both locked and marked for trade.');
      }
      const nextLocked = locked === undefined ? cur.locked : Boolean(locked);
      let nextForTrade = forTrade === undefined ? cur.for_trade : Boolean(forTrade);
      let nextArchived = archived === undefined ? cur.archived : Boolean(archived);
      if (nextLocked) {
        nextForTrade = false;
        nextArchived = false;
      }
      if (nextForTrade) {
        const acctRes = await client.query('SELECT active_deck_asset_ids FROM game_ledger.accounts WHERE player_id = $1', [actor]);
        if (acctRes.rows[0]?.active_deck_asset_ids?.includes(assetId)) {
          throw new MarketError('ASSET_IN_ACTIVE_DECK', 'Remove card from active deck before placing in Trade Binder.', 409);
        }
        nextArchived = false;
      }
      await client.query(
        `UPDATE game_ledger.card_assets
         SET locked = $2, for_trade = $3, archived = $4, revision = revision + 1, updated_at = pg_catalog.now()
         WHERE asset_id = $1`,
        [assetId, nextLocked, nextForTrade, nextArchived],
      );
      return { assetId, locked: nextLocked, forTrade: nextForTrade, archived: nextArchived };
    });
  }

  async setProfileShowcase({ actorId, handle, platform, leaderAssetId, showcaseAssetIds, bio, playmatId, sleeveId }) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (platform !== undefined) assertPlatform(platform);
    if (playmatId !== undefined && !COSMETIC_ID_RE.test(String(playmatId ?? '').trim())) {
      throw new MarketError('INVALID_COSMETIC', `Invalid playmatId: ${playmatId}`);
    }
    if (sleeveId !== undefined && !COSMETIC_ID_RE.test(String(sleeveId ?? '').trim())) {
      throw new MarketError('INVALID_COSMETIC', `Invalid sleeveId: ${sleeveId}`);
    }
    return this._withTx(async client => {
      const curRes = await client.query(
        `SELECT player_id, public_id, handle, platform, leader_asset_id, showcase_asset_ids, bio, playmat_id, sleeve_id
         FROM game_ledger.accounts WHERE user_id = $1 FOR UPDATE`,
        [authUserId],
      );
      if (!curRes.rows.length) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const actor = curRes.rows[0].player_id;
      const cur = curRes.rows[0];

      const nextHandle = handle === undefined ? cur.handle : String(handle ?? '').trim().slice(0, 48);
      const nextPlatform = platform === undefined ? cur.platform : platform;
      const nextBio = bio === undefined ? cur.bio : String(bio ?? '').trim().slice(0, 120);
      const nextPlaymat = playmatId === undefined ? cur.playmat_id : String(playmatId).trim();
      const nextSleeve = sleeveId === undefined ? cur.sleeve_id : String(sleeveId).trim();
      let nextLeader = cur.leader_asset_id;
      let nextShowcase = cur.showcase_asset_ids;

      if (leaderAssetId !== undefined) {
        if (leaderAssetId !== null) {
          const own = await client.query('SELECT owner_id FROM game_ledger.card_assets WHERE asset_id = $1', [leaderAssetId]);
          if (!own.rows.length || own.rows[0].owner_id !== actor) {
            throw new MarketError('ASSET_NOT_OWNED', 'Leader portrait must be owned by account.', 403);
          }
        }
        nextLeader = leaderAssetId;
      }
      if (showcaseAssetIds !== undefined) {
        if (!Array.isArray(showcaseAssetIds) || showcaseAssetIds.length > MAX_SHOWCASE_CARDS) {
          throw new MarketError('INVALID_SHOWCASE', `Showcase holds at most ${MAX_SHOWCASE_CARDS} cards.`);
        }
        const unique = [...new Set(showcaseAssetIds)];
        if (unique.length) {
          const ownRes = await client.query(
            'SELECT asset_id FROM game_ledger.card_assets WHERE asset_id = ANY($1::text[]) AND owner_id = $2',
            [unique, actor],
          );
          if (ownRes.rows.length !== unique.length) {
            throw new MarketError('ASSET_NOT_OWNED', 'All showcase cards must be owned by account.', 403);
          }
        }
        nextShowcase = unique;
      }

      await client.query(
        `UPDATE game_ledger.accounts
         SET handle = $2, platform = $3, leader_asset_id = $4, showcase_asset_ids = $5, bio = $6,
             playmat_id = $7, sleeve_id = $8, updated_at = pg_catalog.now()
         WHERE player_id = $1`,
        [actor, nextHandle, nextPlatform, nextLeader, nextShowcase, nextBio, nextPlaymat, nextSleeve],
      );
      return {
        publicId: cur.public_id,
        handle: nextHandle,
        platform: nextPlatform,
        leaderAssetId: nextLeader,
        showcaseAssetIds: nextShowcase,
        playmatId: nextPlaymat,
        sleeveId: nextSleeve,
        bio: nextBio,
      };
    });
  }

  async setBetaAccess({ accountId, enabled = true, cohort = 'beta-wave-1', inviteCode = null }) {
    const authUserId = assertUuid(accountId, 'accountId');
    const cleanCohort = String(cohort || 'beta-wave-1').trim().slice(0, 48);
    const cleanCode = inviteCode === null || inviteCode === undefined ? null : String(inviteCode).trim().slice(0, 48);
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const res = await client.query(
        `INSERT INTO game_ledger.market_beta_allowlist (account_id, cohort, invite_code, enabled, revoked_at)
         VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN NULL ELSE pg_catalog.now() END)
         ON CONFLICT (account_id) DO UPDATE
           SET cohort = EXCLUDED.cohort,
               invite_code = EXCLUDED.invite_code,
               enabled = EXCLUDED.enabled,
               revoked_at = CASE WHEN EXCLUDED.enabled THEN NULL ELSE pg_catalog.now() END
         RETURNING cohort, invite_code, enabled, granted_at, revoked_at`,
        [actor, cleanCohort, cleanCode, Boolean(enabled)],
      );
      const r = res.rows[0];
      return {
        cohort: r.cohort,
        inviteCode: r.invite_code,
        enabled: r.enabled,
        grantedAt: r.granted_at,
        revokedAt: r.revoked_at,
      };
    });
  }

  async isBetaAllowed(accountId) {
    const authUserId = assertUuid(accountId, 'accountId');
    return this._withTx(async client => {
      const res = await client.query(
        `SELECT b.enabled
         FROM game_ledger.market_beta_allowlist b
         JOIN game_ledger.accounts a ON a.player_id = b.account_id
         WHERE a.user_id = $1`,
        [authUserId],
      );
      return Boolean(res.rows.length && res.rows[0].enabled);
    });
  }

  async addWishlistItem({
    actorId,
    templateId,
    treatment = null,
    minLevel = 1,
    featured = false,
    autoRemove = true,
    maxAlertPrice = null,
    idempotencyKey,
  }) {
    getCard(templateId);
    if (treatment && !['base', 'aa', 'leader', 'ink', 'treasure'].includes(treatment)) {
      throw new MarketError('INVALID_TREATMENT', `Unknown treatment: ${treatment}`);
    }
    if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 5) {
      throw new MarketError('INVALID_LEVEL', 'minLevel must be 1..5.');
    }
    if (maxAlertPrice !== null && maxAlertPrice !== undefined) {
      if (!Number.isInteger(maxAlertPrice) || maxAlertPrice < MIN_LISTING_PRICE || maxAlertPrice > MAX_LISTING_PRICE) {
        throw new MarketError('INVALID_PRICE', `maxAlertPrice must be ${MIN_LISTING_PRICE}..${MAX_LISTING_PRICE}.`);
      }
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:addWishlist', templateId, treatment, minLevel, featured, autoRemove, maxAlertPrice },
      async (client, accountId) => {
        await client.query('SELECT player_id FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE', [accountId]);

        const activeRes = await client.query(
          `SELECT wishlist_id, template_id, treatment, featured, created_at
           FROM game_ledger.wishlists
           WHERE account_id = $1 AND status = 'active'
           ORDER BY created_at ASC`,
          [accountId],
        );
        if (activeRes.rows.some(r => r.template_id === templateId && (r.treatment ?? null) === (treatment ?? null))) {
          throw new MarketError('WISHLIST_DUPLICATE', 'That card & treatment is already on your wishlist.', 409);
        }
        if (activeRes.rows.length >= MAX_WISHLIST_ITEMS) {
          throw new MarketError('WISHLIST_FULL', `Wishlist holds at most ${MAX_WISHLIST_ITEMS} active entries.`, 409);
        }
        const activeFeatured = activeRes.rows.filter(r => r.featured);
        const shouldFeature = Boolean(featured) || activeFeatured.length < MAX_FEATURED_WISHLIST;
        if (featured && activeFeatured.length >= MAX_FEATURED_WISHLIST) {
          await client.query(`UPDATE game_ledger.wishlists SET featured = false WHERE wishlist_id = $1`, [
            activeFeatured[0].wishlist_id,
          ]);
        }

        const nowIso = this.nowFn().toISOString();
        let linkedAlertId = null;
        if (maxAlertPrice !== null && maxAlertPrice !== undefined) {
          linkedAlertId = await this._nextId(client, 'alert_serial_seq', 'ms-alert');
          await client.query(
            `INSERT INTO game_ledger.price_alerts
               (alert_id, account_id, template_id, treatment, min_level, max_price_coins, status, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, 'active', $7)`,
            [linkedAlertId, accountId, templateId, treatment, minLevel, maxAlertPrice, nowIso],
          );
        }

        const wishlistId = await this._nextId(client, 'wishlist_serial_seq', 'ms-wish');
        await client.query(
          `INSERT INTO game_ledger.wishlists
             (wishlist_id, account_id, template_id, treatment, min_level, featured, auto_remove, max_alert_price, linked_alert_id, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10)`,
          [
            wishlistId,
            accountId,
            templateId,
            treatment,
            minLevel,
            shouldFeature,
            Boolean(autoRemove),
            maxAlertPrice ?? null,
            linkedAlertId,
            nowIso,
          ],
        );
        return {
          wishlistId,
          templateId,
          treatment,
          minLevel,
          featured: shouldFeature,
          autoRemove: Boolean(autoRemove),
          maxAlertPrice: maxAlertPrice ?? null,
          linkedAlertId,
          status: 'active',
          createdAt: nowIso,
        };
      },
    );
  }

  async removeWishlistItem({ actorId, wishlistId, idempotencyKey }) {
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'pg:removeWishlist', wishlistId },
      async (client, accountId) => {
        const res = await client.query(
          'SELECT wishlist_id, account_id, status, linked_alert_id FROM game_ledger.wishlists WHERE wishlist_id = $1 FOR UPDATE',
          [wishlistId],
        );
        if (!res.rows.length) throw new MarketError('UNKNOWN_WISHLIST', `Unknown wishlist item ${wishlistId}`, 404);
        const w = res.rows[0];
        if (w.account_id !== accountId) throw new MarketError('FORBIDDEN', 'Only the owner may remove a wishlist item.', 403);
        if (w.status !== 'active') throw new MarketError('WISHLIST_NOT_ACTIVE', `Wishlist item is ${w.status}.`, 409);

        await client.query(`UPDATE game_ledger.wishlists SET status = 'removed' WHERE wishlist_id = $1`, [wishlistId]);
        if (w.linked_alert_id) {
          await client.query(
            `UPDATE game_ledger.price_alerts SET status = 'cancelled' WHERE alert_id = $1 AND status = 'active'`,
            [w.linked_alert_id],
          );
        }
        return { wishlistId, status: 'removed' };
      },
    );
  }

  async getWishlist(actorId, { activeOnly = true } = {}) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const accountId = await this._resolvePlayer(client, authUserId);
      if (!accountId) return [];
      const res = await client.query(
        `SELECT wishlist_id, template_id, treatment, min_level, featured, auto_remove, max_alert_price, linked_alert_id, status, created_at, fulfilled_at
         FROM game_ledger.wishlists
         WHERE account_id = $1 AND (NOT $2::boolean OR status = 'active')
         ORDER BY featured DESC, created_at DESC`,
        [accountId, Boolean(activeOnly)],
      );
      return res.rows.map(r => ({
        wishlistId: r.wishlist_id,
        templateId: r.template_id,
        treatment: r.treatment,
        minLevel: r.min_level,
        featured: r.featured,
        autoRemove: r.auto_remove,
        maxAlertPrice: r.max_alert_price === null ? null : Number(r.max_alert_price),
        linkedAlertId: r.linked_alert_id,
        status: r.status,
        createdAt: r.created_at,
        fulfilledAt: r.fulfilled_at,
      }));
    });
  }

  async getPublicProfile(targetRef, { viewerId = null } = {}) {
    const isPublicLookup = typeof targetRef === 'string' && PUBLIC_ID_RE.test(targetRef);
    // The HTTP route accepts only public ids (LG2); an auth-id lookup remains for server-side tools.
    const lookupValue = isPublicLookup ? targetRef : assertUuid(targetRef, 'targetAccountId');
    const viewerAuthId = viewerId ? assertUuid(viewerId, 'viewerId') : null;
    return this._withTx(async client => {
      const nowIso = this.nowFn().toISOString();
      const viewer = await this._resolvePlayer(client, viewerAuthId);
      const acctRes = await client.query(
        isPublicLookup
          ? `SELECT player_id, public_id, handle, platform, bio, arena_points, leader_asset_id, showcase_asset_ids, playmat_id, sleeve_id
             FROM game_ledger.accounts WHERE public_id = $1`
          : `SELECT player_id, public_id, handle, platform, bio, arena_points, leader_asset_id, showcase_asset_ids, playmat_id, sleeve_id
             FROM game_ledger.accounts WHERE user_id = $1`,
        [lookupValue],
      );
      if (!acctRes.rows.length) {
        throw new MarketError('UNKNOWN_ACCOUNT', isPublicLookup ? `Unknown trader: ${targetRef}` : 'Unknown trader.', 404);
      }
      const acct = acctRes.rows[0];
      const targetId = acct.player_id;

      const ownedRes = await client.query(
        `SELECT asset_id, template_id, printing_id, custody, locked, for_trade, archived, xp, level, appearances, wins, trade_lock_until
         FROM game_ledger.card_assets WHERE owner_id = $1`,
        [targetId],
      );
      const mapAsset = r => {
        const print = getPrintForCard(r.template_id, r.printing_id);
        return {
          assetId: r.asset_id,
          templateId: r.template_id,
          printingId: r.printing_id,
          treatment: print.treatment,
          custody: r.custody,
          locked: r.locked,
          forTrade: r.for_trade,
          archived: r.archived,
          xp: r.xp,
          level: r.level,
          appearances: r.appearances,
          wins: r.wins,
          tradeLockUntil: r.trade_lock_until,
        };
      };
      const owned = ownedRes.rows.map(mapAsset);
      const byId = new Map(owned.map(a => [a.assetId, a]));
      const uniqueTemplates = new Set(owned.map(a => a.templateId));

      const tradesRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM game_ledger.market_trade_history
         WHERE NOT wash_flag AND (seller_id = $1 OR buyer_id = $1)`,
        [targetId],
      );
      const wishRes = await client.query(
        `SELECT wishlist_id, template_id, treatment, min_level, featured, auto_remove, max_alert_price, linked_alert_id, status
         FROM game_ledger.wishlists
         WHERE account_id = $1 AND status = 'active'
         ORDER BY featured DESC, created_at DESC`,
        [targetId],
      );
      const targetWishlist = wishRes.rows.map(r => ({
        wishlistId: r.wishlist_id,
        templateId: r.template_id,
        treatment: r.treatment,
        minLevel: r.min_level,
        featured: r.featured,
        autoRemove: r.auto_remove,
        maxAlertPrice: r.max_alert_price === null ? null : Number(r.max_alert_price),
        linkedAlertId: r.linked_alert_id,
        status: r.status,
      }));
      const tradeBinder = owned.filter(
        a => a.forTrade && a.custody === 'owned' && !a.locked && (!a.tradeLockUntil || Date.parse(a.tradeLockUntil) <= Date.parse(nowIso)),
      );

      let mutualMatch = null;
      if (viewer && viewer !== targetId) {
        const vAcctRes = await client.query('SELECT active_deck_asset_ids FROM game_ledger.accounts WHERE player_id = $1', [viewer]);
        if (vAcctRes.rows.length) {
          const deckSet = new Set(vAcctRes.rows[0].active_deck_asset_ids);
          const vOwnedRes = await client.query(
            `SELECT asset_id, template_id, printing_id, custody, locked, for_trade, archived, xp, level, appearances, wins, trade_lock_until
             FROM game_ledger.card_assets
             WHERE owner_id = $1 AND custody = 'owned' AND NOT locked
               AND (trade_lock_until IS NULL OR trade_lock_until <= $2::timestamptz)`,
            [viewer, nowIso],
          );
          const vTradable = vOwnedRes.rows.map(mapAsset).filter(a => !deckSet.has(a.assetId));
          const vWishRes = await client.query(
            `SELECT wishlist_id, template_id, treatment, min_level, featured
             FROM game_ledger.wishlists WHERE account_id = $1 AND status = 'active'`,
            [viewer],
          );
          const matchesWish = (asset, w) =>
            asset.templateId === w.template_id && (!w.treatment || asset.treatment === w.treatment) && asset.level >= w.min_level;

          const youCanOffer = [];
          for (const w of targetWishlist) {
            const hits = vTradable
              .filter(a => a.templateId === w.templateId && (!w.treatment || a.treatment === w.treatment) && a.level >= w.minLevel)
              .sort((a, b) => Number(b.forTrade) - Number(a.forTrade) || b.level - a.level);
            if (hits.length) youCanOffer.push({ wishlistItem: w, asset: hits[0], fromTradeBinder: hits[0].forTrade });
          }

          const theyCanOffer = [];
          for (const vw of vWishRes.rows) {
            const hit = tradeBinder.find(a => matchesWish(a, vw));
            if (hit) theyCanOffer.push({ wishlistItem: { wishlistId: vw.wishlist_id, templateId: vw.template_id, treatment: vw.treatment, minLevel: vw.min_level }, asset: hit, source: 'trade-binder' });
          }

          mutualMatch = {
            youCanOffer,
            theyCanOffer,
            isMutual: youCanOffer.length > 0 && theyCanOffer.length > 0,
          };
        }
      }

      return {
        publicId: acct.public_id,
        handle: acct.handle || acct.public_id,
        platform: acct.platform,
        bio: acct.bio,
        playmatId: acct.playmat_id,
        sleeveId: acct.sleeve_id,
        arenaPoints: acct.arena_points,
        verifiedTrades: tradesRes.rows[0].cnt,
        totalCards: owned.length,
        codexCollected: uniqueTemplates.size,
        codexTotal: CARDS.length,
        leaderCard: acct.leader_asset_id ? byId.get(acct.leader_asset_id) ?? null : owned[0] ?? null,
        showcaseCards: acct.showcase_asset_ids.map(id => byId.get(id)).filter(Boolean),
        featuredWishlist: targetWishlist.filter(w => w.featured).slice(0, MAX_FEATURED_WISHLIST),
        wishlist: targetWishlist,
        tradeBinder,
        mutualMatch,
      };
    });
  }

  /** Apple 1.2 UGC Moderation (LG11): append-only trader/listing report queue + per-viewer trader blocks. */
  async reportUgc({ actorId, targetPublicId, listingId = null, reason = 'spam' }) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (typeof targetPublicId !== 'string' || !PUBLIC_ID_RE.test(targetPublicId)) {
      throw new MarketError('INVALID_TARGET', 'Provide a valid public trader id (ms-trd-...).', 400);
    }
    if (!UGC_REPORT_REASONS.includes(reason)) {
      throw new MarketError('INVALID_REASON', `Reason must be one of: ${UGC_REPORT_REASONS.join(', ')}.`, 400);
    }
    const reportId = `ms-rep-${randomBytes(12).toString('hex')}`;
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const targetRes = await client.query('SELECT player_id FROM game_ledger.accounts WHERE public_id = $1', [targetPublicId]);
      if (!targetRes.rows.length) throw new MarketError('UNKNOWN_ACCOUNT', 'Unknown trader public id.', 404);
      const res = await client.query(
        `INSERT INTO game_ledger.ugc_reports (report_id, reporter_id, target_public_id, listing_id, reason)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING report_id, target_public_id, listing_id, reason, created_at`,
        [reportId, actor, targetPublicId, listingId ? String(listingId) : null, reason],
      );
      const r = res.rows[0];
      return {
        reportId: r.report_id,
        targetPublicId: r.target_public_id,
        listingId: r.listing_id,
        reason: r.reason,
        createdAt: r.created_at,
      };
    });
  }

  async blockTrader({ actorId, targetPublicId }) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (typeof targetPublicId !== 'string' || !PUBLIC_ID_RE.test(targetPublicId)) {
      throw new MarketError('INVALID_TARGET', 'Provide a valid public trader id (ms-trd-...).', 400);
    }
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const targetRes = await client.query('SELECT player_id FROM game_ledger.accounts WHERE public_id = $1', [targetPublicId]);
      if (!targetRes.rows.length) throw new MarketError('UNKNOWN_ACCOUNT', 'Unknown trader public id.', 404);
      const blockedUserId = targetRes.rows[0].player_id;
      if (blockedUserId === actor) throw new MarketError('SELF_BLOCK_FORBIDDEN', 'Cannot block yourself.', 400);
      await client.query(
        `INSERT INTO game_ledger.blocked_traders (blocker_id, blocked_user_id)
         VALUES ($1, $2)
         ON CONFLICT (blocker_id, blocked_user_id) DO NOTHING`,
        [actor, blockedUserId],
      );
      return { blocked: true, targetPublicId };
    });
  }

  async unblockTrader({ actorId, targetPublicId }) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (typeof targetPublicId !== 'string' || !PUBLIC_ID_RE.test(targetPublicId)) {
      throw new MarketError('INVALID_TARGET', 'Provide a valid public trader id (ms-trd-...).', 400);
    }
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      const targetRes = await client.query('SELECT player_id FROM game_ledger.accounts WHERE public_id = $1', [targetPublicId]);
      if (actor && targetRes.rows.length) {
        await client.query(
          'DELETE FROM game_ledger.blocked_traders WHERE blocker_id = $1 AND blocked_user_id = $2',
          [actor, targetRes.rows[0].player_id],
        );
      }
      return { blocked: false, targetPublicId };
    });
  }

  async listBlockedTraders(actorId) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) return [];
      const res = await client.query(
        `SELECT acct.public_id
         FROM game_ledger.blocked_traders bt
         JOIN game_ledger.accounts acct ON acct.player_id = bt.blocked_user_id
         WHERE bt.blocker_id = $1
         ORDER BY bt.created_at DESC`,
        [actor],
      );
      return res.rows.map(r => r.public_id);
    });
  }

  /** Decision 4 (c): whether today's claim (UTC, by the database clock) is taken, and when the next one opens. */
  async getDailyClaimStatus(actorId) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const res = await client.query(
        `SELECT (pg_catalog.now() AT TIME ZONE 'UTC')::date::text AS claim_day,
                pg_catalog.now() AS db_now,
                EXISTS (
                  SELECT 1 FROM game_ledger.daily_claims
                  WHERE player_id = $1 AND claim_day = (pg_catalog.now() AT TIME ZONE 'UTC')::date
                ) AS claimed,
                game_ledger.daily_claim_coins() AS coins,
                game_ledger.daily_claim_card_count() AS card_count,
                game_ledger.daily_claim_pool() AS pool`,
        [actor],
      );
      const row = res.rows[0];
      return {
        claimDay: row.claim_day,
        claimedToday: row.claimed,
        nextClaimAt: row.claimed ? nextUtcMidnightIso(row.db_now) : new Date(row.db_now).toISOString(),
        coins: Number(row.coins),
        cardsPerClaim: Number(row.card_count),
        cardPool: [...row.pool],
      };
    });
  }

  /**
   * Decision 4 (c): once per UTC day (database clock), DAILY_CLAIM_COINS coins and DAILY_CLAIM_CARD_COUNT
   * base-printing cards of distinct characters from DAILY_CLAIM_CARD_POOL, picked by pickDailyClaimTemplates from
   * the claim key (player_id and UTC day) and minted outside the active deck so they trade under the normal
   * rules. The game_ledger.daily_claims triggers fix the day, check the amount and credit the coins with a
   * matching currency entry; the game_ledger.daily_claim_cards triggers check each card's pool membership,
   * printing, character and copy; a deferred check refuses to commit a claim without exactly
   * game_ledger.daily_claim_card_count() cards; the (player_id, claim_day) key refuses a second claim. Mirrors
   * CrossPlatformMarket.claimDaily.
   */
  async claimDaily({ actorId, idempotencyKey }) {
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'pg:claimDaily' }, async (client, actor) => {
      const acctRes = await client.query(
        `SELECT status, (pg_catalog.now() AT TIME ZONE 'UTC')::date::text AS claim_day, pg_catalog.now() AS db_now
         FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE`,
        [actor],
      );
      const acct = acctRes.rows[0];
      if (!acct) throw new MarketError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      if (acct.status !== 'active') throw new MarketError('ACCOUNT_DELETED', 'Deleted accounts cannot claim.', 403);
      const claimDay = acct.claim_day;
      const taken = await client.query(
        'SELECT 1 FROM game_ledger.daily_claims WHERE player_id = $1 AND claim_day = $2::date',
        [actor, claimDay],
      );
      if (taken.rows.length) throw dailyClaimTakenError(acct.db_now);

      let inserted;
      try {
        inserted = await client.query(
          `INSERT INTO game_ledger.daily_claims (player_id, claim_day, coins)
           VALUES ($1, $2::date, $3)
           RETURNING claim_day::text AS claim_day, coins`,
          [actor, claimDay, DAILY_CLAIM_COINS],
        );
      } catch (err) {
        if (err?.code === '23505') throw dailyClaimTakenError(acct.db_now);
        throw err;
      }
      const at = new Date(acct.db_now).toISOString();
      const cards = [];
      for (const [index, templateId] of pickDailyClaimTemplates(actor, claimDay, DAILY_CLAIM_CARD_POOL, DAILY_CLAIM_CARD_COUNT).entries()) {
        const printingId = defaultPrintId(templateId);
        const print = getPrintForCard(templateId, printingId);
        const assetId = await this._nextId(client, 'asset_serial_seq', 'ms-asset');
        // LG2: provenance is public; it names no account.
        const provenance = [{ type: 'mint', origin: DAILY_CLAIM_ORIGIN, claimDay, at }];
        await client.query(
          `INSERT INTO game_ledger.card_assets (asset_id, template_id, printing_id, owner_id, custody, origin, provenance)
           VALUES ($1, $2, $3, $4, 'owned', $5, $6::jsonb)`,
          [assetId, templateId, printingId, actor, DAILY_CLAIM_ORIGIN, JSON.stringify(provenance)],
        );
        await client.query(
          `INSERT INTO game_ledger.daily_claim_cards (player_id, claim_day, slot, template_id, printing_id, asset_id)
           VALUES ($1, $2::date, $3, $4, $5, $6)`,
          [actor, inserted.rows[0].claim_day, index + 1, templateId, printingId, assetId],
        );
        cards.push({ assetId, templateId, printingId, treatment: print.treatment });
      }
      const coinsRes = await client.query('SELECT coins FROM game_ledger.accounts WHERE player_id = $1', [actor]);
      return {
        claimDay: inserted.rows[0].claim_day,
        coins: Number(inserted.rows[0].coins),
        accountCoins: Number(coinsRes.rows[0].coins),
        cards,
        nextClaimAt: nextUtcMidnightIso(acct.db_now),
      };
    });
  }

  /** Returns the opaque public_id ('ms-trd-...') for a verified auth UUID, or null. */
  async getPublicId(accountId) {
    const authUserId = assertUuid(accountId, 'accountId');
    return this._withTx(async client => {
      const res = await client.query('SELECT public_id FROM game_ledger.accounts WHERE user_id = $1', [authUserId]);
      return res.rows[0]?.public_id ?? null;
    });
  }

  /** Server-side only: the pseudonymous player_id that market events carry as recipientId, or null. */
  async getPlayerId(accountId) {
    const authUserId = assertUuid(accountId, 'accountId');
    return this._withTx(client => this._resolvePlayer(client, authUserId));
  }

  /**
   * G-T / OD9: flags the verified review account's ledger row as review-sandboxed. The flag is
   * monotonic (a trigger refuses to clear it). Returns true when the account exists and is flagged.
   */
  async markReviewSandbox(accountId) {
    const authUserId = assertUuid(accountId, 'accountId');
    return this._withTx(async client => {
      const res = await client.query(
        `UPDATE game_ledger.accounts SET review_sandbox = true, updated_at = pg_catalog.now()
         WHERE user_id = $1 AND NOT review_sandbox`,
        [authUserId],
      );
      if (res.rowCount) return true;
      const cur = await client.query('SELECT review_sandbox FROM game_ledger.accounts WHERE user_id = $1', [authUserId]);
      return Boolean(cur.rows[0]?.review_sandbox);
    });
  }

  /** G-T / OD9: public ids of every account the App Review sign-in has used (current or deleted). */
  async listReviewSandboxPublicIds() {
    return this._withTx(async client => {
      const res = await client.query('SELECT public_id FROM game_ledger.accounts WHERE review_sandbox ORDER BY public_id');
      return res.rows.map(r => r.public_id);
    });
  }

  /**
   * Resolves owner/counterparty/coin metadata for a trade target (OD9 review sandbox guard). Parties are
   * named by public id with their review_sandbox flag; internal ids never leave the engine.
   */
  async getTradeTargetMeta({ listingId = null, barterId = null, wantOrderId = null, friendCode = null } = {}) {
    const party = (prefix, alias) =>
      `${alias}.public_id AS ${prefix}_public_id, ${alias}.review_sandbox AS ${prefix}_review_sandbox`;
    const shape = (kind, row, coins) => ({
      kind,
      ownerPublicId: row.owner_public_id,
      ownerReviewSandbox: Boolean(row.owner_review_sandbox),
      counterpartyPublicId: row.counterparty_public_id ?? null,
      counterpartyReviewSandbox: Boolean(row.counterparty_review_sandbox),
      coins,
    });
    return this._withTx(async client => {
      if (listingId) {
        const res = await client.query(
          `SELECT l.price_coins, ${party('owner', 'o')}
           FROM game_ledger.trade_listings l JOIN game_ledger.accounts o ON o.player_id = l.seller_id
           WHERE l.listing_id = $1`,
          [listingId],
        );
        return res.rows.length ? shape('listing', res.rows[0], Number(res.rows[0].price_coins)) : null;
      }
      if (barterId) {
        const res = await client.query(
          `SELECT b.offered_coins, ${party('owner', 'o')}, ${party('counterparty', 'c')}
           FROM game_ledger.barter_offers b
           JOIN game_ledger.accounts o ON o.player_id = b.seller_id
           JOIN game_ledger.accounts c ON c.player_id = b.proposer_id
           WHERE b.barter_id = $1`,
          [barterId],
        );
        return res.rows.length ? shape('barter', res.rows[0], Number(res.rows[0].offered_coins)) : null;
      }
      if (wantOrderId) {
        const res = await client.query(
          `SELECT w.offer_coins, ${party('owner', 'o')}
           FROM game_ledger.want_orders w JOIN game_ledger.accounts o ON o.player_id = w.seeker_id
           WHERE w.want_order_id = $1`,
          [wantOrderId],
        );
        return res.rows.length ? shape('want', res.rows[0], Number(res.rows[0].offer_coins)) : null;
      }
      if (friendCode) {
        const res = await client.query(
          `SELECT ${party('owner', 'o')}
           FROM game_ledger.friend_trade_codes f JOIN game_ledger.accounts o ON o.player_id = f.creator_id
           WHERE f.code = $1`,
          [friendCode],
        );
        return res.rows.length ? shape('friend-code', res.rows[0], 0) : null;
      }
      return null;
    });
  }

  /** Live SQL coin + card conservation audit (LG6) across accounts, open listings/escrows, and burned market fees. */
  async getEconomyAudit() {
    return this._withTx(async client => {
      const acctRes = await client.query('SELECT COALESCE(SUM(coins), 0)::bigint AS s FROM game_ledger.accounts');
      const barterEscrow = await client.query(
        `SELECT COALESCE(SUM(offered_coins), 0)::bigint AS s FROM game_ledger.barter_offers WHERE status = 'open'`,
      );
      const wantEscrow = await client.query(
        `SELECT COALESCE(SUM(offer_coins), 0)::bigint AS s FROM game_ledger.want_orders WHERE status = 'open'`,
      );
      const histRes = await client.query(
        `SELECT COUNT(*)::int AS total, COALESCE(SUM(fee_burned), 0)::bigint AS burned, COUNT(*) FILTER (WHERE wash_flag)::int AS washes FROM game_ledger.market_trade_history`,
      );
      const ledgerRes = await client.query('SELECT COALESCE(SUM(delta), 0)::bigint AS net_entries FROM game_ledger.currency_entries');
      const cardAuditRes = await client.query(
        `WITH open_escrows AS (
           SELECT unnest(offered_asset_ids) AS asset_id FROM game_ledger.barter_offers WHERE status = 'open'
           UNION ALL
           SELECT unnest(offered_asset_ids) AS asset_id FROM game_ledger.friend_trade_codes WHERE status = 'open'
         ),
         open_all_locks AS (
           SELECT asset_id FROM game_ledger.trade_listings WHERE status = 'open'
           UNION ALL
           SELECT asset_id FROM open_escrows
         ),
         dup_locks AS (
           SELECT asset_id FROM open_all_locks GROUP BY asset_id HAVING COUNT(*) > 1
         )
         SELECT
           (SELECT COUNT(*)::int FROM game_ledger.card_assets) AS total_cards,
           (SELECT COUNT(*)::int FROM game_ledger.card_assets WHERE custody = 'listed') AS listed_cards,
           (SELECT COUNT(*)::int FROM game_ledger.trade_listings WHERE status = 'open') AS open_listing_cards,
           (SELECT COUNT(*)::int FROM game_ledger.card_assets WHERE custody = 'escrowed') AS escrowed_cards,
           (SELECT COUNT(DISTINCT asset_id)::int FROM open_escrows) AS open_escrow_cards,
           (SELECT COUNT(*)::int FROM dup_locks) AS duplicate_escrow_cards`,
      );
      const accountCoinsSum = Number(acctRes.rows[0].s);
      const escrowedCoinsTotal = Number(barterEscrow.rows[0].s) + Number(wantEscrow.rows[0].s);
      const burnedCoinsTotal = Number(histRes.rows[0].burned);
      const netCurrencyEntries = Number(ledgerRes.rows[0].net_entries);
      const ca = cardAuditRes.rows[0];
      const totalCardAssets = ca.total_cards;
      const listedCardAssets = ca.listed_cards;
      const openListingAssets = ca.open_listing_cards;
      const escrowedCardAssets = ca.escrowed_cards;
      const openEscrowAssets = ca.open_escrow_cards;
      const duplicateEscrowAssets = ca.duplicate_escrow_cards;
      const cardsConserved =
        listedCardAssets === openListingAssets &&
        escrowedCardAssets === openEscrowAssets &&
        duplicateEscrowAssets === 0;
      return {
        accountCoinsSum,
        escrowedCoinsTotal,
        burnedCoinsTotal,
        netCurrencyEntries,
        ledgerBalanced: accountCoinsSum === netCurrencyEntries,
        totalCardAssets,
        listedCardAssets,
        openListingAssets,
        escrowedCardAssets,
        openEscrowAssets,
        duplicateEscrowAssets,
        cardsConserved,
        completedTrades: histRes.rows[0].total,
        washExcludedTrades: histRes.rows[0].washes,
      };
    });
  }
}
