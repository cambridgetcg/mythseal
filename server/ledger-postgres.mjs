/** Transactional PostgreSQL repository for Mythseal's authoritative online game ledger
 * (game_ledger schema, least-privilege game_api role, single-tx command authority).
 * Server-only module (excluded from dist/ web and native store bundles). */
import { randomBytes } from 'node:crypto';
import { getAddress } from 'viem';
import {
  chooseAIMove,
  createMatch,
  defaultDeckIds,
  getCard,
  resolveRound,
  validateDeck,
} from '../engine.mjs';
import { getInstanceLevel, MAX_CARD_XP } from '../collection.mjs';
import { defaultPrintId, getPrintForCard } from '../printing-catalogue.mjs';
import {
  assertDeckAssetIds,
  assertNotUntrustedClientSave,
  BATTLE_COINS_DRAW,
  BATTLE_COINS_LOSS,
  BATTLE_COINS_WIN,
  BATTLE_XP_DRAW,
  BATTLE_XP_LOSS,
  BATTLE_XP_WIN,
  LedgerError,
} from './authoritative-ledger.mjs';
import {
  buildCanonicalCardMetadata,
  computeGenesisDigest,
  formatSiweLinkMessage,
  keccak256String,
  sha256Canonical,
  verifySiweLink,
} from './collectible-protocol.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Shared advisory-lock namespace across PostgresAuthoritativeLedger and PostgresMarketEngine (LG5). */
export const GAME_LEDGER_ADVISORY_SEED = 20261201;

function assertUuid(value, label = 'actorId') {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new LedgerError('INVALID_ACTOR', `${label} must be a valid UUID.`, 400);
  }
  return value.toLowerCase();
}

export class PostgresAuthoritativeLedger {
  /**
   * @param {object} opts
   * @param {import('pg').Pool} opts.pool - Connected pg Pool (Hyperdrive / local PG)
   * @param {boolean} [opts.useGameApiRole=true] - Executes SET LOCAL ROLE game_api inside every tx
   * @param {string} [opts.rulesVersion='v0.6.1']
   * @param {number} [opts.chainId=84532]
   * @param {() => Date} [opts.nowFn]
   */
  constructor({
    pool,
    useGameApiRole = true,
    rulesVersion = 'v0.6.1',
    chainId = 84532,
    nowFn = () => new Date(),
  }) {
    if (!pool || typeof pool.connect !== 'function') {
      throw new TypeError('PostgresAuthoritativeLedger requires a pg Pool instance.');
    }
    this.pool = pool;
    this.useGameApiRole = useGameApiRole;
    this.rulesVersion = rulesVersion;
    this.rulesHash = keccak256String(`mythseal-rules-${rulesVersion}`);
    this.chainId = Number(chainId);
    this.nowFn = nowFn;
  }

  async _withTx(fn) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (this.useGameApiRole) {
        await client.query('SET LOCAL ROLE game_api');
      }
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {}
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Maps a verified auth.users id to the pseudonymous game_ledger player_id (LG1). Only
   * game_ledger.accounts.user_id holds the auth id; every other ledger row, receipt and response
   * uses player_id, so deleting the account (which nulls user_id) leaves no auth id behind.
   */
  async _resolvePlayer(client, authUserId) {
    const res = await client.query('SELECT player_id FROM game_ledger.accounts WHERE user_id = $1', [authUserId]);
    return res.rows[0]?.player_id ?? null;
  }

  async _executeIdempotent(actorId, idempotencyKey, payload, fn, { createAccount = false } = {}) {
    const authUserId = assertUuid(actorId, 'actorId');
    if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length > 128) {
      throw new LedgerError('MISSING_IDEMPOTENCY_KEY', 'An idempotencyKey (1..128 chars) is required.', 400);
    }
    const requestHash = sha256Canonical(payload);
    return this._withTx(async client => {
      // Serialize concurrent retries of the exact same (actor, idempotencyKey) on the unified LG5 namespace.
      await client.query(
        `SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, ${GAME_LEDGER_ADVISORY_SEED}))`,
        [`${authUserId}:${idempotencyKey}`],
      );
      if (createAccount) {
        // Account creation also serializes across different idempotency keys for the same player.
        await client.query(
          `SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, ${GAME_LEDGER_ADVISORY_SEED}))`,
          [`create-account:${authUserId}`],
        );
      }
      let player = await this._resolvePlayer(client, authUserId);
      if (player) {
        const existing = await client.query(
          'SELECT request_hash, response FROM game_ledger.command_receipts WHERE actor_id = $1 AND idempotency_key = $2',
          [player, idempotencyKey],
        );
        if (existing.rows.length) {
          if (existing.rows[0].request_hash !== requestHash) {
            throw new LedgerError(
              'IDEMPOTENCY_CONFLICT',
              'Idempotency key was already used with a different request payload.',
              409,
            );
          }
          return existing.rows[0].response;
        }
      } else if (!createAccount) {
        throw new LedgerError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      }
      const response = await fn(client, player, authUserId);
      player = player ?? (await this._resolvePlayer(client, authUserId));
      if (!player) throw new LedgerError('LEDGER_ERROR', 'Ledger account could not be created.', 500);
      await client.query(
        `INSERT INTO game_ledger.command_receipts (actor_id, idempotency_key, request_hash, response)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [player, idempotencyKey, requestHash, JSON.stringify(response)],
      );
      return response;
    });
  }

  async _nextId(client, seqName, prefix) {
    const res = await client.query(`SELECT nextval('game_ledger.${seqName}') AS n`);
    return `${prefix}-${String(res.rows[0].n).padStart(6, '0')}`;
  }

  async registerEdition({ editionId, templateId, artManifestUri, imageUri, cap }) {
    getCard(templateId);
    if (!Number.isInteger(cap) || cap <= 0) {
      throw new LedgerError('INVALID_EDITION', 'Edition cap must be a positive integer.');
    }
    return this._withTx(async client => {
      const hash = keccak256String(editionId);
      const res = await client.query(
        `INSERT INTO game_ledger.collectible_editions
           (edition_id, edition_id_hash, template_id, art_manifest_uri, image_uri, cap)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (edition_id) DO NOTHING
         RETURNING edition_id, edition_id_hash, template_id, cap, reserved, minted_ever`,
        [editionId, hash, templateId, artManifestUri, imageUri ?? artManifestUri, cap],
      );
      if (!res.rows.length) {
        const existing = await client.query(
          'SELECT edition_id, edition_id_hash, template_id, cap, reserved, minted_ever FROM game_ledger.collectible_editions WHERE edition_id = $1',
          [editionId],
        );
        return existing.rows[0];
      }
      return res.rows[0];
    });
  }

  async grantStarterRoster({ actorId, idempotencyKey, startingCoins = 0, payload }) {
    if (payload !== undefined) assertNotUntrustedClientSave(payload);
    if (!Number.isInteger(startingCoins) || startingCoins < 0) {
      throw new LedgerError('INVALID_AMOUNT', 'startingCoins must be a non-negative integer.');
    }
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'grantStarterRoster', startingCoins },
      async (client, existingPlayer, authUserId) => {
        if (existingPlayer) {
          throw new LedgerError('STARTER_ALREADY_GRANTED', 'Starter roster already granted for this account.', 409);
        }
        // The account gets a fresh random player_id; only user_id links it to auth.users (LG1).
        const inserted = await client.query(
          `INSERT INTO game_ledger.accounts (user_id, coins, active_deck_asset_ids) VALUES ($1, $2, $3)
           RETURNING player_id, public_id`,
          [authUserId, startingCoins, []],
        );
        const actor = inserted.rows[0].player_id;
        const publicId = inserted.rows[0].public_id ?? null;
        const nowIso = this.nowFn().toISOString();
        const created = [];
        for (const templateId of defaultDeckIds) {
          const assetId = await this._nextId(client, 'asset_serial_seq', 'ms-asset');
          const printingId = defaultPrintId(templateId);
          // LG2: provenance is public (passports, listings); it names no account.
          const provenance = [{ type: 'mint', origin: 'server-starter', at: nowIso }];
          await client.query(
            `INSERT INTO game_ledger.card_assets
               (asset_id, template_id, printing_id, owner_id, custody, origin, provenance)
             VALUES ($1, $2, $3, $4, 'owned', 'server-starter', $5::jsonb)`,
            [assetId, templateId, printingId, actor, JSON.stringify(provenance)],
          );
          created.push({ assetId, templateId, printingId, xp: 0, level: 1 });
        }
        const deckIds = created.map(c => c.assetId);
        await client.query(
          'UPDATE game_ledger.accounts SET active_deck_asset_ids = $2, updated_at = pg_catalog.now() WHERE player_id = $1',
          [actor, deckIds],
        );
        if (startingCoins > 0) {
          await client.query(
            `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
             VALUES ($1, $2, $3, 'starter-grant')`,
            [`starter:${actor}`, actor, startingCoins],
          );
        }
        return { publicId, coins: startingCoins, activeDeckAssetIds: deckIds, assets: created };
      },
      { createAccount: true },
    );
  }

  async grantEarnedAsset({ actorId, templateId, printingId = null, origin, idempotencyKey }) {
    getCard(templateId);
    const resolvedPrintId = printingId ? getPrintForCard(templateId, printingId).id : defaultPrintId(templateId);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'grantEarnedAsset', templateId, printingId: resolvedPrintId, origin },
      async (client, actor) => {
        await client.query('SELECT player_id FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE', [actor]);
        const assetId = await this._nextId(client, 'asset_serial_seq', 'ms-asset');
        const nowIso = this.nowFn().toISOString();
        const provenance = [{ type: 'mint', origin, at: nowIso }];
        await client.query(
          `INSERT INTO game_ledger.card_assets
             (asset_id, template_id, printing_id, owner_id, custody, origin, provenance)
           VALUES ($1, $2, $3, $4, 'owned', $5, $6::jsonb)`,
          [assetId, templateId, resolvedPrintId, actor, origin, JSON.stringify(provenance)],
        );
        return { assetId, templateId, printingId: resolvedPrintId, custody: 'owned' };
      },
    );
  }

  async getAccountSnapshot(actorId) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const acctRes = await client.query(
        'SELECT player_id, public_id, coins, active_deck_asset_ids, revision FROM game_ledger.accounts WHERE user_id = $1',
        [authUserId],
      );
      if (!acctRes.rows.length) throw new LedgerError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      const acct = acctRes.rows[0];
      const actor = acct.player_id;
      const assetsRes = await client.query(
        `SELECT asset_id, template_id, printing_id, custody, xp, level, appearances, wins, origin, provenance, revision
         FROM game_ledger.card_assets WHERE owner_id = $1 ORDER BY asset_id`,
        [actor],
      );
      const walletsRes = await client.query(
        'SELECT address_checksum FROM game_ledger.linked_wallets WHERE account_id = $1 AND chain_id = $2 ORDER BY verified_at',
        [actor, this.chainId],
      );
      // The snapshot names the player only by public id; the internal player_id never leaves the server.
      return {
        publicId: acct.public_id,
        coins: Number(acct.coins),
        revision: Number(acct.revision),
        activeDeckAssetIds: acct.active_deck_asset_ids,
        assets: assetsRes.rows.map(r => ({
          assetId: r.asset_id,
          templateId: r.template_id,
          printingId: r.printing_id,
          custody: r.custody,
          xp: r.xp,
          level: r.level,
          appearances: r.appearances,
          wins: r.wins,
          origin: r.origin,
          provenance: r.provenance,
          revision: Number(r.revision),
        })),
        linkedWallets: walletsRes.rows.map(r => r.address_checksum),
      };
    });
  }

  async listOpenListings({ limit = 50 } = {}) {
    const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    return this._withTx(async client => {
      const res = await client.query(
        `SELECT l.listing_id, l.asset_id, acct.public_id AS seller_public_id, acct.handle AS seller_handle,
                l.price_coins, l.status, l.created_at,
                a.template_id, a.printing_id, a.xp, a.level, a.appearances, a.wins, a.provenance
         FROM game_ledger.trade_listings l
         JOIN game_ledger.card_assets a ON a.asset_id = l.asset_id
         JOIN game_ledger.accounts acct ON acct.player_id = l.seller_id
         WHERE l.status = 'open'
         ORDER BY l.created_at DESC
         LIMIT $1`,
        [boundedLimit],
      );
      return res.rows.map(r => ({
        listingId: r.listing_id,
        assetId: r.asset_id,
        sellerPublicId: r.seller_public_id,
        sellerHandle: r.seller_handle || r.seller_public_id,
        priceCoins: Number(r.price_coins),
        status: r.status,
        createdAt: r.created_at,
        card: {
          templateId: r.template_id,
          printingId: r.printing_id,
          xp: r.xp,
          level: r.level,
          appearances: r.appearances,
          wins: r.wins,
          provenance: r.provenance,
        },
      }));
    });
  }

  /**
   * Replaces the player's active 8-card deck with server-validated cards they own (review T4).
   * The Trading Post refuses every card in the active deck, so this is how a player frees a card
   * to trade once they hold more than the 8-card starter roster.
   */
  async setActiveDeck({ actorId, assetIds, idempotencyKey }) {
    const deckIds = assertDeckAssetIds(assetIds);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'setActiveDeck', assetIds: deckIds }, async (client, actor) => {
      // Canonical lock order shared with the market engine: card_assets(id) before accounts.
      const assetRows = await client.query(
        `SELECT asset_id, template_id, owner_id, custody
         FROM game_ledger.card_assets
         WHERE asset_id = ANY($1::text[])
         ORDER BY asset_id
         FOR UPDATE`,
        [[...deckIds].sort()],
      );
      const byId = new Map(assetRows.rows.map(r => [r.asset_id, r]));
      const templateIds = [];
      for (const id of deckIds) {
        const row = byId.get(id);
        if (!row || row.owner_id !== actor) {
          throw new LedgerError('ASSET_NOT_OWNED', `This account does not own asset ${id}.`, 403);
        }
        if (row.custody !== 'owned') {
          throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${id} cannot join the deck while "${row.custody}".`, 409);
        }
        templateIds.push(row.template_id);
      }
      const deckCheck = validateDeck(templateIds);
      if (!deckCheck.valid) throw new LedgerError('INVALID_DECK', deckCheck.errors.join(' '));
      await client.query(
        `UPDATE game_ledger.accounts
         SET active_deck_asset_ids = $2, revision = revision + 1, updated_at = pg_catalog.now()
         WHERE player_id = $1`,
        [actor, deckIds],
      );
      return { activeDeckAssetIds: [...deckIds] };
    });
  }

  async startMatch({ actorId, deckAssetIds, mode = 'expedition', idempotencyKey, rng = Math.random, rawPayload }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'startMatch', deckAssetIds: deckAssetIds ?? null, mode },
      async (client, actor) => {
        const acctRes = await client.query(
          'SELECT player_id, active_deck_asset_ids FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE',
          [actor],
        );
        if (!acctRes.rows.length) throw new LedgerError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
        const selectedIds = deckAssetIds ?? acctRes.rows[0].active_deck_asset_ids;
        if (!Array.isArray(selectedIds) || selectedIds.length !== 8) {
          throw new LedgerError('INVALID_DECK', 'Match deck must contain exactly 8 asset IDs.');
        }
        for (const id of selectedIds) {
          if (typeof id === 'string' && /^card-\d+$/i.test(id)) {
            throw new LedgerError('LOCAL_UID_REJECTED', 'Local offline UIDs cannot enter authoritative matches.');
          }
        }
        const sortedIds = [...selectedIds].sort();
        const assetRows = await client.query(
          `SELECT asset_id, template_id, owner_id, custody, level
           FROM game_ledger.card_assets
           WHERE asset_id = ANY($1::text[])
           ORDER BY asset_id
           FOR UPDATE`,
          [sortedIds],
        );
        const byId = new Map(assetRows.rows.map(r => [r.asset_id, r]));
        const frozenAssets = [];
        const templateIds = [];
        const playerLevels = {};

        for (const id of selectedIds) {
          const row = byId.get(id);
          if (!row || row.owner_id !== actor) {
            throw new LedgerError('ASSET_NOT_OWNED', `This account does not own asset ${id}.`, 403);
          }
          if (row.custody !== 'owned') {
            throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${id} cannot enter a match while "${row.custody}".`, 409);
          }
          frozenAssets.push({ kind: 'ordinary', id: row.asset_id, templateId: row.template_id, level: row.level });
          templateIds.push(row.template_id);
          playerLevels[row.template_id] = row.level;
        }

        const deckCheck = validateDeck(templateIds);
        if (!deckCheck.valid) throw new LedgerError('INVALID_DECK', deckCheck.errors.join(' '));

        const engineState = createMatch({
          deckIds: templateIds,
          opponentDeckIds: defaultDeckIds,
          mode,
          playerLevels,
          rng,
        });
        const matchId = await this._nextId(client, 'match_serial_seq', 'ms-match');
        await client.query(
          `INSERT INTO game_ledger.matches
             (match_id, actor_id, mode, rules_version, status, winner, turn_count, frozen_assets, engine_state)
           VALUES ($1, $2, $3, $4, $5, $6, 0, $7::jsonb, $8::jsonb)`,
          [
            matchId,
            actor,
            mode,
            this.rulesVersion,
            engineState.status,
            engineState.winner,
            JSON.stringify(frozenAssets),
            JSON.stringify(engineState),
          ],
        );
        for (const item of frozenAssets) {
          try {
            await client.query(
              'INSERT INTO game_ledger.match_asset_locks (asset_id, match_id) VALUES ($1, $2)',
              [item.id, matchId],
            );
          } catch (err) {
            if (err.code === '23505') {
              throw new LedgerError('ASSET_IN_MATCH', `Asset ${item.id} is already locked in an active match.`, 409);
            }
            throw err;
          }
        }
        await client.query(
          `UPDATE game_ledger.card_assets
           SET custody = 'in_match', revision = revision + 1, updated_at = pg_catalog.now()
           WHERE asset_id = ANY($1::text[])`,
          [sortedIds],
        );
        return {
          matchId,
          round: engineState.round,
          status: engineState.status,
          initiative: engineState.initiative,
          playerHand: [...engineState.player.hand],
          opponentHand: [...engineState.opponent.hand],
          frozenAssetIds: frozenAssets.map(f => f.id),
        };
      },
    );
  }

  async submitTurn({ actorId, matchId, move, idempotencyKey, rng = Math.random, rawPayload }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'submitTurn', matchId, move }, async (client, actor) => {
      const res = await client.query(
        'SELECT match_id, actor_id, status, turn_count, engine_state FROM game_ledger.matches WHERE match_id = $1 FOR UPDATE',
        [matchId],
      );
      if (!res.rows.length) throw new LedgerError('UNKNOWN_MATCH', `Unknown match ${matchId}`, 404);
      const row = res.rows[0];
      if (row.actor_id !== actor) throw new LedgerError('FORBIDDEN', 'Match belongs to another account.', 403);
      if (row.status !== 'playing') throw new LedgerError('MATCH_FINISHED', 'Match has already finished.', 409);

      const state = row.engine_state;
      const aiMove = chooseAIMove(state, rng);
      let nextState;
      try {
        nextState = resolveRound(state, move, aiMove);
      } catch (err) {
        throw new LedgerError('INVALID_MOVE', err.message, 400);
      }
      const nextTurn = row.turn_count + 1;
      await client.query(
        `UPDATE game_ledger.matches
         SET status = $2, winner = $3, turn_count = $4, engine_state = $5::jsonb, updated_at = pg_catalog.now()
         WHERE match_id = $1`,
        [matchId, nextState.status, nextState.winner, nextTurn, JSON.stringify(nextState)],
      );
      return {
        matchId,
        round: nextState.round,
        turnCount: nextTurn,
        status: nextState.status,
        winner: nextState.winner,
        playerHp: nextState.player.hp,
        opponentHp: nextState.opponent.hp,
        playerPills: nextState.player.pills,
        usedCards: [...nextState.player.used],
        lastResult: nextState.lastResult,
      };
    });
  }

  async settleMatch({ actorId, matchId, idempotencyKey, rawPayload }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'settleMatch', matchId }, async (client, actor) => {
      const res = await client.query(
        'SELECT match_id, actor_id, status, winner, frozen_assets, engine_state, settled, settlement FROM game_ledger.matches WHERE match_id = $1 FOR UPDATE',
        [matchId],
      );
      if (!res.rows.length) throw new LedgerError('UNKNOWN_MATCH', `Unknown match ${matchId}`, 404);
      const row = res.rows[0];
      if (row.actor_id !== actor) throw new LedgerError('FORBIDDEN', 'Match belongs to another account.', 403);
      if (row.status !== 'finished') throw new LedgerError('MATCH_NOT_FINISHED', 'Cannot settle an unfinished match.', 409);
      if (row.settled) return row.settlement;

      const acctRes = await client.query(
        'SELECT coins FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE',
        [actor],
      );
      const outcome = row.winner;
      const xpDelta = outcome === 'player' ? BATTLE_XP_WIN : outcome === 'draw' ? BATTLE_XP_DRAW : BATTLE_XP_LOSS;
      const coinDelta =
        outcome === 'player' ? BATTLE_COINS_WIN : outcome === 'draw' ? BATTLE_COINS_DRAW : BATTLE_COINS_LOSS;

      const playedTemplates = new Set(row.engine_state.player.used);
      const frozenIds = row.frozen_assets.map(f => f.id).sort();
      const assetsRes = await client.query(
        'SELECT asset_id, template_id, xp, appearances, wins FROM game_ledger.card_assets WHERE asset_id = ANY($1::text[]) ORDER BY asset_id FOR UPDATE',
        [frozenIds],
      );
      const assetsById = new Map(assetsRes.rows.map(r => [r.asset_id, r]));
      const awardedAssets = [];

      await client.query('DELETE FROM game_ledger.match_asset_locks WHERE match_id = $1', [matchId]);

      for (const item of row.frozen_assets) {
        const asset = assetsById.get(item.id);
        if (!asset) continue;
        if (!playedTemplates.has(item.templateId)) {
          await client.query(
            `UPDATE game_ledger.card_assets SET custody = 'owned', updated_at = pg_catalog.now() WHERE asset_id = $1 AND custody = 'in_match'`,
            [item.id],
          );
          continue;
        }
        const settleKey = `${matchId}:${item.id}:battle_xp`;
        const newXp = Math.min(MAX_CARD_XP, asset.xp + xpDelta);
        const newLevel = getInstanceLevel(newXp);
        const newApp = asset.appearances + 1;
        const newWins = asset.wins + (outcome === 'player' ? 1 : 0);

        const ins = await client.query(
          `INSERT INTO game_ledger.growth_events
             (settlement_key, match_id, asset_id, asset_kind, xp_delta, new_xp, new_level, rules_version)
           VALUES ($1, $2, $3, 'ordinary', $4, $5, $6, $7)
           ON CONFLICT (settlement_key) DO NOTHING
           RETURNING settlement_key`,
          [settleKey, matchId, item.id, xpDelta, newXp, newLevel, this.rulesVersion],
        );
        if (ins.rows.length) {
          await client.query(
            `UPDATE game_ledger.card_assets
             SET custody = 'owned', xp = $2, level = $3, appearances = $4, wins = $5,
                 revision = revision + 1, updated_at = pg_catalog.now()
             WHERE asset_id = $1`,
            [item.id, newXp, newLevel, newApp, newWins],
          );
          awardedAssets.push({ id: item.id, xpDelta, xp: newXp, level: newLevel });
        }
      }

      const coinKey = `${matchId}:${actor}:battle_coins`;
      const coinIns = await client.query(
        `INSERT INTO game_ledger.currency_entries (settlement_key, account_id, delta, reason)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (settlement_key) DO NOTHING
         RETURNING entry_id`,
        [coinKey, actor, coinDelta, `match-${outcome}`],
      );
      let newCoins = Number(acctRes.rows[0].coins);
      if (coinIns.rows.length) {
        newCoins += coinDelta;
        await client.query(
          'UPDATE game_ledger.accounts SET coins = $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [actor, newCoins],
        );
      }

      const settlement = {
        matchId,
        outcome,
        coinDelta,
        accountCoins: newCoins,
        awardedAssets,
        voidedAssets: [],
      };
      await client.query(
        'UPDATE game_ledger.matches SET settled = true, settlement = $2::jsonb, updated_at = pg_catalog.now() WHERE match_id = $1',
        [matchId, JSON.stringify(settlement)],
      );
      return settlement;
    });
  }

  // Legacy zero-fee createTradeListing / cancelTradeListing / fillTradeListing paths removed per Phase T Gate LG4.
  // All P2P trades execute exclusively through PostgresMarketEngine (5% coin sink, cooldown, wash-trade SQL guard).

  async issueWalletLinkChallenge({ actorId, address, domain, uri, ttlSeconds = 300 }) {
    const authUserId = assertUuid(actorId, 'actorId');
    const checksum = getAddress(address);
    const nonce = randomBytes(16).toString('hex');
    const issued = this.nowFn();
    const expires = new Date(issued.getTime() + ttlSeconds * 1000);
    let message = null;
    await this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new LedgerError('UNKNOWN_ACCOUNT', 'This account has no Trading Post ledger yet.', 404);
      // LG2: the signed SIWE text names no account id (formatSiweLinkMessage ignores accountId).
      message = formatSiweLinkMessage({
        domain,
        address: checksum,
        uri,
        chainId: this.chainId,
        nonce,
        issuedAt: issued.toISOString(),
        expirationTime: expires.toISOString(),
      });
      await client.query(
        `INSERT INTO game_ledger.wallet_challenges (nonce, account_id, chain_id, address_checksum, domain, uri, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [nonce, actor, this.chainId, checksum, domain, uri, expires.toISOString()],
      );
    });
    return { nonce, message, expiresAt: expires.toISOString() };
  }

  async confirmWalletLink({ actorId, nonce, message, signature, verifySignatureImpl }) {
    const authUserId = assertUuid(actorId, 'actorId');
    return this._withTx(async client => {
      const actor = await this._resolvePlayer(client, authUserId);
      if (!actor) throw new LedgerError('UNKNOWN_CHALLENGE', 'Invalid or unrecognized wallet link challenge.', 400);
      const chRes = await client.query(
        'SELECT nonce, account_id, chain_id, address_checksum, domain, uri, expires_at, used FROM game_ledger.wallet_challenges WHERE nonce = $1 FOR UPDATE',
        [nonce],
      );
      if (!chRes.rows.length || chRes.rows[0].account_id !== actor) {
        throw new LedgerError('UNKNOWN_CHALLENGE', 'Invalid or unrecognized wallet link challenge.', 400);
      }
      const ch = chRes.rows[0];
      if (ch.used) throw new LedgerError('NONCE_ALREADY_USED', 'SIWE linking nonce has already been consumed.', 409);

      let parsed;
      try {
        parsed = await verifySiweLink({
          message,
          signature,
          expectedDomain: ch.domain,
          expectedUri: ch.uri,
          expectedChainId: ch.chain_id,
          expectedNonce: nonce,
          now: this.nowFn(),
          verifySignatureImpl,
        });
      } catch (err) {
        throw new LedgerError('SIWE_VERIFICATION_FAILED', err.message, 401);
      }

      const lower = parsed.address.toLowerCase();
      const existing = await client.query(
        'SELECT account_id FROM game_ledger.linked_wallets WHERE chain_id = $1 AND address_lower = $2 FOR UPDATE',
        [ch.chain_id, lower],
      );
      if (existing.rows.length && existing.rows[0].account_id !== actor) {
        throw new LedgerError('WALLET_ALREADY_LINKED', 'Wallet is already linked to another account.', 409);
      }

      await client.query('UPDATE game_ledger.wallet_challenges SET used = true WHERE nonce = $1', [nonce]);
      if (!existing.rows.length) {
        await client.query(
          `INSERT INTO game_ledger.linked_wallets (chain_id, address_lower, address_checksum, account_id, method)
           VALUES ($1, $2, $3, $4, 'siwe')`,
          [ch.chain_id, lower, parsed.address, actor],
        );
      }
      return { chainId: ch.chain_id, address: parsed.address };
    });
  }

  /** Atomic one-way Seal to Chain with FOR UPDATE edition cap reservation. */
  async requestSealToCollectible({
    actorId,
    assetId,
    editionId,
    recipientWallet,
    initialMetadataUri,
    issuerEpoch = 1,
    deadlineSeconds = 3600,
    idempotencyKey,
  }) {
    assertNotUntrustedClientSave({ assetId });
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'requestSealToCollectible', assetId, editionId, recipientWallet, initialMetadataUri, issuerEpoch },
      async (client, actor) => {
        const recipient = getAddress(recipientWallet);
        const walletRes = await client.query(
          'SELECT account_id FROM game_ledger.linked_wallets WHERE chain_id = $1 AND address_lower = $2',
          [this.chainId, recipient.toLowerCase()],
        );
        if (!walletRes.rows.length || walletRes.rows[0].account_id !== actor) {
          throw new LedgerError('WALLET_NOT_LINKED', `Wallet ${recipient} is not linked to this account.`, 403);
        }

        const edRes = await client.query(
          'SELECT edition_id, edition_id_hash, template_id, art_manifest_uri, image_uri, cap, reserved, minted_ever FROM game_ledger.collectible_editions WHERE edition_id = $1 FOR UPDATE',
          [editionId],
        );
        if (!edRes.rows.length) throw new LedgerError('UNKNOWN_EDITION', `Unknown collectible edition ${editionId}`, 404);
        const ed = edRes.rows[0];
        if (ed.reserved + ed.minted_ever >= ed.cap) {
          throw new LedgerError('EDITION_CAP_REACHED', `Edition ${editionId} cap (${ed.cap}) reached.`, 409);
        }

        const acctRes = await client.query(
          'SELECT active_deck_asset_ids FROM game_ledger.accounts WHERE player_id = $1 FOR UPDATE',
          [actor],
        );
        const assetRes = await client.query(
          'SELECT asset_id, template_id, owner_id, custody, xp, level, appearances, wins FROM game_ledger.card_assets WHERE asset_id = $1 FOR UPDATE',
          [assetId],
        );
        if (!assetRes.rows.length || assetRes.rows[0].owner_id !== actor) {
          throw new LedgerError('ASSET_NOT_OWNED', `This account does not own asset ${assetId}.`, 403);
        }
        const asset = assetRes.rows[0];
        if (asset.custody !== 'owned') {
          throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${assetId} cannot be sealed while "${asset.custody}".`, 409);
        }
        if (asset.template_id !== ed.template_id) {
          throw new LedgerError(
            'EDITION_TEMPLATE_MISMATCH',
            `Edition ${editionId} is for ${ed.template_id}, not ${asset.template_id}.`,
            400,
          );
        }
        if (!initialMetadataUri?.startsWith('ipfs://')) {
          throw new LedgerError('INVALID_URI', 'initialMetadataUri must be a canonical ipfs:// URI.');
        }

        const collectibleAssetId = await this._nextId(client, 'collectible_serial_seq', 'ms-collectible');
        const claimIdStr = await this._nextId(client, 'claim_serial_seq', 'ms-claim');
        const claimIdHash = keccak256String(claimIdStr);
        const assetIdHash = keccak256String(collectibleAssetId);
        const initialMetadataUriHash = keccak256String(initialMetadataUri);
        const genesisDigest = computeGenesisDigest({
          assetIdHash,
          editionIdHash: ed.edition_id_hash,
          initialXp: asset.xp,
          initialLevel: asset.level,
          rulesHash: this.rulesHash,
        });
        const deadline = Math.floor(this.nowFn().getTime() / 1000) + deadlineSeconds;

        // One-way exit from ordinary playable inventory & active deck.
        await client.query(
          `UPDATE game_ledger.card_assets SET custody = 'sealed', revision = revision + 1, updated_at = pg_catalog.now() WHERE asset_id = $1`,
          [assetId],
        );
        const nextDeck = acctRes.rows[0].active_deck_asset_ids.filter(id => id !== assetId);
        await client.query(
          'UPDATE game_ledger.accounts SET active_deck_asset_ids = $2, revision = revision + 1, updated_at = pg_catalog.now() WHERE player_id = $1',
          [actor, nextDeck],
        );
        await client.query(
          'UPDATE game_ledger.collectible_editions SET reserved = reserved + 1 WHERE edition_id = $1',
          [editionId],
        );
        await client.query(
          `INSERT INTO game_ledger.collectible_assets
             (collectible_asset_id, asset_id_hash, source_asset_id, edition_id, template_id, xp, level, appearances, wins, latest_digest)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            collectibleAssetId,
            assetIdHash,
            assetId,
            editionId,
            asset.template_id,
            asset.xp,
            asset.level,
            asset.appearances,
            asset.wins,
            genesisDigest,
          ],
        );

        const claim = {
          claimId: claimIdHash,
          assetId: assetIdHash,
          editionId: ed.edition_id_hash,
          recipient,
          initialMetadataUriHash,
          genesisDigest,
          initialXp: asset.xp,
          initialLevel: asset.level,
          rulesHash: this.rulesHash,
          issuerEpoch,
          deadline,
        };
        const metadata = buildCanonicalCardMetadata({
          editionId: ed.edition_id,
          templateId: ed.template_id,
          artManifestUri: ed.art_manifest_uri,
          imageUri: ed.image_uri,
          collectibleAssetId,
          xp: asset.xp,
          level: asset.level,
          appearances: asset.appearances,
          wins: asset.wins,
          sequence: 0,
          rulesVersion: this.rulesVersion,
          asOf: this.nowFn().toISOString(),
          previousDigest: '0x' + '0'.repeat(64),
          reason: 'genesis-seal',
        });

        await client.query(
          `INSERT INTO game_ledger.seal_outbox
             (claim_id_hash, claim_id_str, collectible_asset_id, edition_id, status, initial_metadata_uri, claim_payload, metadata_payload)
           VALUES ($1, $2, $3, $4, 'reserved', $5, $6::jsonb, $7::jsonb)`,
          [
            claimIdHash,
            claimIdStr,
            collectibleAssetId,
            editionId,
            initialMetadataUri,
            JSON.stringify(claim),
            JSON.stringify(metadata),
          ],
        );

        return {
          claimIdStr,
          claimIdHash,
          collectibleAssetId,
          editionId,
          status: 'reserved',
          initialMetadataUri,
          claim,
          metadata,
        };
      },
    );
  }
}
