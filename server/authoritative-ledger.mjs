/** Authoritative game ledger, server-settled battles, off-chain P2P trading (T0/M1-M3),
 * opt-in one-way sealing to collectible identities, and reorg-safe chain ownership index.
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
import { defaultPrintId } from '../printing-catalogue.mjs';
import { TRADE_ACCOUNT_MIN_AGE_MS, tradeAccountTooNewError } from '../market-core.mjs';
import {
  buildCanonicalCardMetadata,
  computeCheckpointDigest,
  computeGenesisDigest,
  formatSiweLinkMessage,
  keccak256String,
  sha256Canonical,
  verifySiweLink,
} from './collectible-protocol.mjs';

export const BATTLE_XP_WIN = 40;
export const BATTLE_XP_LOSS = 15;
export const BATTLE_XP_DRAW = 25;
export const BATTLE_COINS_WIN = 80;
export const BATTLE_COINS_DRAW = 40;
export const BATTLE_COINS_LOSS = 20;

export class LedgerError extends Error {
  /** `details` holds extra public fields for the error body (numbers and timestamps only, never ids). */
  constructor(code, message, status = 400, details = null) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
    this.status = status;
    if (details && typeof details === 'object') this.details = Object.freeze({ ...details });
  }
}

/** Rejects local offline saves, local card-000001 UIDs, or client-claimed outcomes as authority. */
export function assertNotUntrustedClientSave(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (payload.format === 'mythseal.offline-journey' || payload.profile || payload.instances) {
    throw new LedgerError(
      'UNTRUSTED_LOCAL_SAVE',
      'Offline saves and client profile snapshots cannot grant authoritative cards, XP, coins, or mint rights.',
      400,
    );
  }
  for (const key of ['winner', 'xp', 'level', 'coins', 'localUid']) {
    if (Object.hasOwn(payload, key)) {
      throw new LedgerError(
        'UNTRUSTED_CLIENT_CLAIM',
        `Client-supplied field "${key}" is never accepted by the authoritative ledger.`,
        400,
      );
    }
  }
  if (typeof payload.assetId === 'string' && /^card-\d+$/i.test(payload.assetId)) {
    throw new LedgerError(
      'LOCAL_UID_REJECTED',
      'Local offline UIDs (card-000001) are never authoritative server asset IDs or mint claims.',
      400,
    );
  }
}

/** Reorg-safe on-chain ownership index separating provisional vs finalized state. */
/** Shape checks shared by both ledgers' setActiveDeck (review T4); ownership is checked under lock. */
export function assertDeckAssetIds(assetIds) {
  if (!Array.isArray(assetIds) || assetIds.length !== 8) {
    throw new LedgerError('INVALID_DECK', 'Active deck must contain exactly 8 asset IDs.');
  }
  for (const id of assetIds) {
    if (typeof id === 'string' && /^card-\d+$/i.test(id)) {
      throw new LedgerError('LOCAL_UID_REJECTED', 'Local offline UIDs cannot enter the online deck.');
    }
    if (typeof id !== 'string' || !/^ms-asset-[0-9]{6,}$/.test(id)) {
      throw new LedgerError('INVALID_DECK', 'Active deck asset IDs must be server card ids.');
    }
  }
  if (new Set(assetIds).size !== assetIds.length) {
    throw new LedgerError('INVALID_DECK', 'Active deck cards must be distinct copies.');
  }
  return [...assetIds];
}

export class ChainOwnershipIndex {
  constructor({ chainId, contractAddress, deploymentBlock = 0 }) {
    this.chainId = Number(chainId);
    this.contractAddress = getAddress(contractAddress);
    this.deploymentBlock = Number(deploymentBlock);
    this.finalizedBlock = this.deploymentBlock;
    this.latestBlock = this.deploymentBlock;
    this.logs = [];
    this.seenLogKeys = new Set();
    this.finalizedOwners = new Map(); // tokenId(string) -> { owner, blockNumber, blockHash, assetId }
    this.provisionalOwners = new Map();
    this.assetToToken = new Map(); // collectibleAssetId -> tokenId(string)
    this.tokenToAsset = new Map(); // tokenId(string) -> collectibleAssetId
  }

  _logKey(entry) {
    return `${entry.blockHash.toLowerCase()}:${entry.txHash.toLowerCase()}:${entry.logIndex}`;
  }

  ingestLog(entry) {
    const blockNumber = Number(entry.blockNumber);
    const logIndex = Number(entry.logIndex);
    const tokenId = BigInt(entry.tokenId).toString(10);
    if (!Number.isInteger(blockNumber) || blockNumber < this.deploymentBlock) {
      throw new LedgerError('INVALID_BLOCK', 'Log blockNumber is below deploymentBlock');
    }
    const normalized = {
      blockNumber,
      blockHash: String(entry.blockHash).toLowerCase(),
      parentHash: String(entry.parentHash).toLowerCase(),
      txHash: String(entry.txHash).toLowerCase(),
      logIndex,
      eventType: entry.eventType, // 'CardMinted' | 'Transfer'
      tokenId,
      from: entry.from ? getAddress(entry.from) : null,
      to: getAddress(entry.to),
      collectibleAssetId: entry.collectibleAssetId ?? null,
    };
    const key = this._logKey(normalized);
    if (this.seenLogKeys.has(key)) return { deduplicated: true };

    if (blockNumber <= this.finalizedBlock) {
      const existing = this.logs.find(
        l => l.blockNumber === blockNumber && l.blockHash !== normalized.blockHash,
      );
      if (existing) {
        throw new LedgerError(
          'FINALIZED_CONFLICT',
          `Conflicting block hash at already-finalized height ${blockNumber}; halting projection updates.`,
          409,
        );
      }
    }

    this.seenLogKeys.add(key);
    this.logs.push(normalized);
    if (blockNumber > this.latestBlock) this.latestBlock = blockNumber;
    this._rebuildProjections();
    return { deduplicated: false };
  }

  markFinalized(blockNumber) {
    const height = Number(blockNumber);
    if (!Number.isInteger(height) || height < this.finalizedBlock) {
      throw new LedgerError('FINALIZED_ROLLBACK', 'Finalized block height cannot move backwards.', 409);
    }
    this.finalizedBlock = height;
    this._rebuildProjections();
  }

  /** Reverts unfinalized provisional logs strictly above commonAncestorBlock and rebuilds deterministically. */
  reorgTo(commonAncestorBlock) {
    const ancestor = Number(commonAncestorBlock);
    if (!Number.isInteger(ancestor) || ancestor < this.finalizedBlock) {
      throw new LedgerError(
        'FINALIZED_CONFLICT',
        `Cannot reorg to block ${ancestor} below finalized block ${this.finalizedBlock}.`,
        409,
      );
    }
    this.logs = this.logs.filter(l => l.blockNumber <= ancestor);
    this.seenLogKeys = new Set(this.logs.map(l => this._logKey(l)));
    this.latestBlock = ancestor;
    this._rebuildProjections();
  }

  _rebuildProjections() {
    const sorted = [...this.logs].sort(
      (a, b) => a.blockNumber - b.blockNumber || a.txHash.localeCompare(b.txHash) || a.logIndex - b.logIndex,
    );
    this.provisionalOwners.clear();
    this.finalizedOwners.clear();
    this.assetToToken.clear();
    this.tokenToAsset.clear();

    for (const log of sorted) {
      if (log.collectibleAssetId) {
        this.assetToToken.set(log.collectibleAssetId, log.tokenId);
        this.tokenToAsset.set(log.tokenId, log.collectibleAssetId);
      }
      const record = {
        tokenId: log.tokenId,
        owner: log.to,
        blockNumber: log.blockNumber,
        blockHash: log.blockHash,
        collectibleAssetId: log.collectibleAssetId ?? this.tokenToAsset.get(log.tokenId) ?? null,
      };
      this.provisionalOwners.set(log.tokenId, record);
      if (log.blockNumber <= this.finalizedBlock) {
        this.finalizedOwners.set(log.tokenId, record);
      }
    }
  }

  getFinalizedOwner(tokenId) {
    return this.finalizedOwners.get(BigInt(tokenId).toString(10)) ?? null;
  }

  getProvisionalOwner(tokenId) {
    return this.provisionalOwners.get(BigInt(tokenId).toString(10)) ?? null;
  }

  getFinalizedOwnerByAsset(collectibleAssetId) {
    const tokenId = this.assetToToken.get(collectibleAssetId);
    if (!tokenId) return null;
    return this.getFinalizedOwner(tokenId);
  }
}

export class AuthoritativeLedger {
  constructor({
    rulesVersion = 'v0.6.1',
    chainId = 84532,
    contractAddress = '0x0000000000000000000000000000000000000001',
    editions = [],
    chainIndex = null,
    nowFn = () => new Date(),
    tradeAccountMinAgeMs = TRADE_ACCOUNT_MIN_AGE_MS,
  } = {}) {
    this.tradeAccountMinAgeMs = tradeAccountMinAgeMs;
    this.rulesVersion = rulesVersion;
    this.rulesHash = keccak256String(`mythseal-rules-${rulesVersion}`);
    this.chainId = Number(chainId);
    this.contractAddress = getAddress(contractAddress);
    this.nowFn = nowFn;

    this.assetSerial = 0;
    this.collectibleSerial = 0;
    this.matchSerial = 0;
    this.listingSerial = 0;
    this.claimSerial = 0;

    this.accounts = new Map(); // accountId -> { accountId, coins, revision, activeDeckAssetIds }
    this.assets = new Map(); // assetId -> ordinary server asset
    this.collectibles = new Map(); // collectibleAssetId -> sealed collectible record
    this.matches = new Map(); // matchId -> server match
    this.activeMatchByAsset = new Map(); // assetId | collectibleAssetId -> matchId
    this.listings = new Map(); // listingId -> off-chain P2P listing
    this.receipts = new Map(); // `${actorId}:${idempotencyKey}` -> { requestHash, response }
    this.settlementKeys = new Set(); // unique matchId:assetId:rewardType
    this.growthEvents = [];
    this.currencyLedger = [];
    this.editions = new Map();
    this.sealOutbox = new Map(); // claimId -> outbox entry
    this.walletChallenges = new Map(); // nonce -> { accountId, domain, uri, chainId, address, expiresAt, used }
    this.linkedWalletsByAccount = new Map(); // accountId -> Set<checksumAddress>
    this.walletOwnerByChainAddress = new Map(); // `${chainId}:${lower}` -> accountId

    for (const ed of editions) {
      if (!ed.editionId || !ed.templateId || !ed.artManifestUri || !Number.isInteger(ed.cap) || ed.cap <= 0) {
        throw new LedgerError('INVALID_EDITION', 'Edition requires editionId, templateId, artManifestUri, positive cap');
      }
      this.editions.set(ed.editionId, {
        editionId: ed.editionId,
        editionIdHash: keccak256String(ed.editionId),
        templateId: ed.templateId,
        templateIdHash: keccak256String(ed.templateId),
        artManifestUri: ed.artManifestUri,
        artManifestHash: keccak256String(ed.artManifestUri),
        imageUri: ed.imageUri ?? ed.artManifestUri,
        cap: ed.cap,
        reserved: 0,
        mintedEver: 0,
      });
    }

    this.chainIndex =
      chainIndex ??
      new ChainOwnershipIndex({
        chainId: this.chainId,
        contractAddress: this.contractAddress,
      });
  }

  _executeIdempotent(actorId, idempotencyKey, payload, fn) {
    if (!actorId || typeof actorId !== 'string') throw new LedgerError('UNAUTHORIZED', 'Verified actorId is required', 401);
    if (!idempotencyKey || typeof idempotencyKey !== 'string') {
      throw new LedgerError('MISSING_IDEMPOTENCY_KEY', 'An idempotencyKey is required for every mutation', 400);
    }
    const key = `${actorId}:${idempotencyKey}`;
    const requestHash = sha256Canonical(payload);
    const existing = this.receipts.get(key);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new LedgerError(
          'IDEMPOTENCY_CONFLICT',
          'Idempotency key was already used with a different request payload.',
          409,
        );
      }
      return structuredClone(existing.response);
    }
    const response = fn();
    this.receipts.set(key, { requestHash, response: structuredClone(response) });
    return structuredClone(response);
  }

  _mintServerAsset({ ownerId, templateId, printingId, origin }) {
    getCard(templateId);
    const assetId = `ms-asset-${String(++this.assetSerial).padStart(6, '0')}`;
    const record = {
      assetId,
      templateId,
      printingId: printingId ?? defaultPrintId(templateId),
      ownerId,
      custody: 'owned', // 'owned' | 'listed' | 'in_match' | 'sealed'
      xp: 0,
      level: 1,
      appearances: 0,
      wins: 0,
      revision: 1,
      origin,
      createdAt: this.nowFn().toISOString(),
      provenance: [{ type: 'mint', to: ownerId, origin, at: this.nowFn().toISOString() }],
    };
    this.assets.set(assetId, record);
    return record;
  }

  _requireAccount(accountId) {
    const account = this.accounts.get(accountId);
    if (!account) throw new LedgerError('UNKNOWN_ACCOUNT', `Account not initialized: ${accountId}`, 404);
    return account;
  }

  /** Decision 3 (b): the same 24 h account-age rule as the market engines, for the legacy in-memory trade path. */
  _assertTradeAccountAge(account) {
    const createdMs = Date.parse(account.createdAt);
    const nowMs = this.nowFn().getTime();
    const tradableAtMs = (Number.isFinite(createdMs) ? createdMs : nowMs) + this.tradeAccountMinAgeMs;
    if (tradableAtMs - nowMs > 0) {
      const err = tradeAccountTooNewError(tradableAtMs - nowMs, tradableAtMs);
      throw new LedgerError(err.code, err.message, err.status, err.details);
    }
  }

  grantStarterRoster({ actorId, idempotencyKey, startingCoins = 0, payload }) {
    if (payload !== undefined) assertNotUntrustedClientSave(payload);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'grantStarterRoster', startingCoins }, () => {
      if (this.accounts.has(actorId)) {
        throw new LedgerError('STARTER_ALREADY_GRANTED', 'Starter roster already granted for this account.', 409);
      }
      if (!Number.isInteger(startingCoins) || startingCoins < 0) {
        throw new LedgerError('INVALID_AMOUNT', 'startingCoins must be a non-negative integer');
      }
      const created = defaultDeckIds.map(templateId =>
        this._mintServerAsset({ ownerId: actorId, templateId, origin: 'server-starter' }),
      );
      const account = {
        accountId: actorId,
        coins: startingCoins,
        revision: 1,
        activeDeckAssetIds: created.map(a => a.assetId),
        createdAt: this.nowFn().toISOString(),
      };
      this.accounts.set(actorId, account);
      if (startingCoins > 0) {
        this.currencyLedger.push({
          accountId: actorId,
          delta: startingCoins,
          reason: 'starter-grant',
          at: this.nowFn().toISOString(),
        });
      }
      return {
        accountId: actorId,
        coins: account.coins,
        activeDeckAssetIds: [...account.activeDeckAssetIds],
        assets: created.map(a => ({ assetId: a.assetId, templateId: a.templateId, xp: a.xp, level: a.level })),
      };
    });
  }

  /** Grants a server-verified earned ordinary card (e.g. campaign/seal redemption; never client-supplied). */
  grantEarnedAsset({ actorId, templateId, origin, idempotencyKey }) {
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'grantEarnedAsset', templateId, origin }, () => {
      this._requireAccount(actorId);
      const asset = this._mintServerAsset({ ownerId: actorId, templateId, origin });
      return { assetId: asset.assetId, templateId: asset.templateId, custody: asset.custody };
    });
  }

  getAccountSnapshot(accountId) {
    const account = this._requireAccount(accountId);
    const assets = [...this.assets.values()]
      .filter(a => a.ownerId === accountId)
      .map(a => structuredClone(a));
    const linkedWallets = [...(this.linkedWalletsByAccount.get(accountId) ?? [])];
    return {
      accountId,
      coins: account.coins,
      revision: account.revision,
      activeDeckAssetIds: [...account.activeDeckAssetIds],
      assets,
      linkedWallets,
    };
  }

  /** Replaces the active 8-card deck with validated owned cards (review T4; mirrors PostgresAuthoritativeLedger). */
  setActiveDeck({ actorId, assetIds, idempotencyKey }) {
    const deckIds = assertDeckAssetIds(assetIds);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'setActiveDeck', assetIds: deckIds }, () => {
      const account = this._requireAccount(actorId);
      const templateIds = [];
      for (const id of deckIds) {
        const asset = this.assets.get(id);
        if (!asset || asset.ownerId !== actorId) {
          throw new LedgerError('ASSET_NOT_OWNED', `This account does not own asset ${id}.`, 403);
        }
        if (asset.custody !== 'owned') {
          throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${id} cannot join the deck while "${asset.custody}".`, 409);
        }
        templateIds.push(asset.templateId);
      }
      const deckCheck = validateDeck(templateIds);
      if (!deckCheck.valid) throw new LedgerError('INVALID_DECK', deckCheck.errors.join(' '));
      account.activeDeckAssetIds = [...deckIds];
      account.revision += 1;
      return { activeDeckAssetIds: [...deckIds] };
    });
  }

  /** Verifies that actorId currently holds finalized on-chain ownership of a sealed collectible. */
  _assertFinalizedCollectibleOwnership(actorId, collectibleAssetId) {
    const col = this.collectibles.get(collectibleAssetId);
    if (!col) throw new LedgerError('UNKNOWN_COLLECTIBLE', `Unknown collectible ${collectibleAssetId}`, 404);
    const finalized = this.chainIndex.getFinalizedOwnerByAsset(collectibleAssetId);
    if (!finalized) {
      throw new LedgerError(
        'COLLECTIBLE_NOT_FINALIZED',
        `Collectible ${collectibleAssetId} has no finalized on-chain owner yet.`,
        409,
      );
    }
    const wallets = this.linkedWalletsByAccount.get(actorId);
    if (!wallets || !wallets.has(getAddress(finalized.owner))) {
      throw new LedgerError(
        'NOT_COLLECTIBLE_OWNER',
        `Account ${actorId} does not control finalized owner ${finalized.owner} for ${collectibleAssetId}.`,
        403,
      );
    }
    return { collectible: col, finalized };
  }

  /** Starts an authoritative 4-round battle, freezing exact asset IDs, levels, and ownership. */
  startMatch({
    actorId,
    deckAssetIds,
    collectibleOverrides = {},
    mode = 'expedition',
    idempotencyKey,
    rng = Math.random,
    rawPayload,
  }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(
      actorId,
      idempotencyKey,
      { op: 'startMatch', deckAssetIds, collectibleOverrides, mode },
      () => {
        const account = this._requireAccount(actorId);
        const selectedIds = deckAssetIds ?? account.activeDeckAssetIds;
        if (!Array.isArray(selectedIds) || selectedIds.length !== 8) {
          throw new LedgerError('INVALID_DECK', 'Match deck must contain exactly 8 asset IDs.');
        }
        const frozenAssets = [];
        const templateIds = [];
        const playerLevels = {};

        for (const id of selectedIds) {
          if (typeof id === 'string' && /^card-\d+$/i.test(id)) {
            throw new LedgerError('LOCAL_UID_REJECTED', 'Local offline UIDs cannot enter authoritative matches.');
          }
          if (this.activeMatchByAsset.has(id)) {
            throw new LedgerError('ASSET_IN_MATCH', `Asset ${id} is already locked in an active match.`, 409);
          }
          if (this.collectibles.has(id)) {
            const { collectible, finalized } = this._assertFinalizedCollectibleOwnership(actorId, id);
            frozenAssets.push({
              kind: 'collectible',
              id: collectible.collectibleAssetId,
              templateId: collectible.templateId,
              level: collectible.level,
              observedBlock: finalized.blockNumber,
              observedOwner: finalized.owner,
            });
            templateIds.push(collectible.templateId);
            playerLevels[collectible.templateId] = collectible.level;
          } else {
            const asset = this.assets.get(id);
            if (!asset || asset.ownerId !== actorId) {
              throw new LedgerError('ASSET_NOT_OWNED', `Account ${actorId} does not own asset ${id}.`, 403);
            }
            if (asset.custody !== 'owned') {
              throw new LedgerError(
                'ASSET_UNAVAILABLE',
                `Asset ${id} cannot enter a match while custody is "${asset.custody}".`,
                409,
              );
            }
            frozenAssets.push({
              kind: 'ordinary',
              id: asset.assetId,
              templateId: asset.templateId,
              level: asset.level,
            });
            templateIds.push(asset.templateId);
            playerLevels[asset.templateId] = asset.level;
          }
        }

        const deckCheck = validateDeck(templateIds);
        if (!deckCheck.valid) {
          throw new LedgerError('INVALID_DECK', deckCheck.errors.join(' '));
        }

        const engineState = createMatch({
          deckIds: templateIds,
          opponentDeckIds: defaultDeckIds,
          mode,
          playerLevels,
          rng,
        });

        const matchId = `ms-match-${String(++this.matchSerial).padStart(6, '0')}`;
        for (const item of frozenAssets) {
          this.activeMatchByAsset.set(item.id, matchId);
          if (item.kind === 'ordinary') {
            this.assets.get(item.id).custody = 'in_match';
          }
        }

        const match = {
          matchId,
          actorId,
          mode,
          rulesVersion: this.rulesVersion,
          frozenAssets,
          state: engineState,
          turnCount: 0,
          settled: false,
          settlement: null,
        };
        this.matches.set(matchId, match);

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

  submitTurn({ actorId, matchId, move, idempotencyKey, rng = Math.random, rawPayload }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'submitTurn', matchId, move }, () => {
      const match = this.matches.get(matchId);
      if (!match) throw new LedgerError('UNKNOWN_MATCH', `Unknown match ${matchId}`, 404);
      if (match.actorId !== actorId) throw new LedgerError('FORBIDDEN', 'Match belongs to another account', 403);
      if (match.state.status !== 'playing') {
        throw new LedgerError('MATCH_FINISHED', 'Match has already finished', 409);
      }

      // Recheck collectible finalized ownership mid-match before accepting move for a sealed card.
      const movingFrozen = match.frozenAssets.find(f => f.templateId === move?.cardId);
      if (movingFrozen?.kind === 'collectible') {
        this._assertFinalizedCollectibleOwnership(actorId, movingFrozen.id);
      }

      const aiMove = chooseAIMove(match.state, rng);
      try {
        match.state = resolveRound(match.state, move, aiMove);
      } catch (err) {
        throw new LedgerError('INVALID_MOVE', err.message, 400);
      }
      match.turnCount += 1;

      return {
        matchId,
        round: match.state.round,
        turnCount: match.turnCount,
        status: match.state.status,
        winner: match.state.winner,
        playerHp: match.state.player.hp,
        opponentHp: match.state.opponent.hp,
        playerPills: match.state.player.pills,
        usedCards: [...match.state.player.used],
      };
    });
  }

  settleMatch({ actorId, matchId, idempotencyKey, rawPayload }) {
    if (rawPayload !== undefined) assertNotUntrustedClientSave(rawPayload);
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'settleMatch', matchId }, () => {
      const match = this.matches.get(matchId);
      if (!match) throw new LedgerError('UNKNOWN_MATCH', `Unknown match ${matchId}`, 404);
      if (match.actorId !== actorId) throw new LedgerError('FORBIDDEN', 'Match belongs to another account', 403);
      if (match.state.status !== 'finished') {
        throw new LedgerError('MATCH_NOT_FINISHED', 'Cannot settle an unfinished match.', 409);
      }
      if (match.settled) return structuredClone(match.settlement);

      const account = this._requireAccount(actorId);
      const outcome = match.state.winner;
      const xpDelta = outcome === 'player' ? BATTLE_XP_WIN : outcome === 'draw' ? BATTLE_XP_DRAW : BATTLE_XP_LOSS;
      const coinDelta =
        outcome === 'player' ? BATTLE_COINS_WIN : outcome === 'draw' ? BATTLE_COINS_DRAW : BATTLE_COINS_LOSS;

      const playedTemplates = new Set(match.state.player.used);
      const awardedAssets = [];
      const voidedAssets = [];

      for (const item of match.frozenAssets) {
        // Release match lock for all frozen assets unconditionally on settlement.
        this.activeMatchByAsset.delete(item.id);
        if (item.kind === 'ordinary') {
          const asset = this.assets.get(item.id);
          if (asset && asset.custody === 'in_match') asset.custody = 'owned';
        }
        if (!playedTemplates.has(item.templateId)) continue;

        const settleKey = `${matchId}:${item.id}:battle_xp`;
        if (this.settlementKeys.has(settleKey)) continue;

        if (item.kind === 'collectible') {
          const col = this.collectibles.get(item.id);
          const finalized = this.chainIndex.getFinalizedOwnerByAsset(item.id);
          const wallets = this.linkedWalletsByAccount.get(actorId);
          const stillOwned = finalized && wallets && wallets.has(getAddress(finalized.owner));
          if (!stillOwned) {
            // Battle-vs-transfer race: card transferred out before settlement -> void unsettled reward.
            this.settlementKeys.add(settleKey);
            voidedAssets.push({
              id: item.id,
              reason: 'transferred-before-settlement',
              observedOwner: finalized?.owner ?? null,
              observedBlock: finalized?.blockNumber ?? null,
            });
            continue;
          }
          this.settlementKeys.add(settleKey);
          col.xp = Math.min(MAX_CARD_XP, col.xp + xpDelta);
          col.level = getInstanceLevel(col.xp);
          col.appearances += 1;
          if (outcome === 'player') col.wins += 1;
          col.revision += 1;
          this.growthEvents.push({
            key: settleKey,
            matchId,
            assetId: col.collectibleAssetId,
            kind: 'collectible',
            xpDelta,
            newXp: col.xp,
            newLevel: col.level,
            rulesVersion: this.rulesVersion,
            observedBlock: finalized.blockNumber,
            at: this.nowFn().toISOString(),
          });
          awardedAssets.push({ id: col.collectibleAssetId, xpDelta, xp: col.xp, level: col.level });
        } else {
          const asset = this.assets.get(item.id);
          this.settlementKeys.add(settleKey);
          asset.xp = Math.min(MAX_CARD_XP, asset.xp + xpDelta);
          asset.level = getInstanceLevel(asset.xp);
          asset.appearances += 1;
          if (outcome === 'player') asset.wins += 1;
          asset.revision += 1;
          this.growthEvents.push({
            key: settleKey,
            matchId,
            assetId: asset.assetId,
            kind: 'ordinary',
            xpDelta,
            newXp: asset.xp,
            newLevel: asset.level,
            rulesVersion: this.rulesVersion,
            at: this.nowFn().toISOString(),
          });
          awardedAssets.push({ id: asset.assetId, xpDelta, xp: asset.xp, level: asset.level });
        }
      }

      const coinKey = `${matchId}:${actorId}:battle_coins`;
      if (!this.settlementKeys.has(coinKey)) {
        this.settlementKeys.add(coinKey);
        account.coins += coinDelta;
        account.revision += 1;
        this.currencyLedger.push({
          key: coinKey,
          accountId: actorId,
          delta: coinDelta,
          reason: `match-${outcome}`,
          at: this.nowFn().toISOString(),
        });
      }

      match.settled = true;
      match.settlement = {
        matchId,
        outcome,
        coinDelta,
        accountCoins: account.coins,
        awardedAssets,
        voidedAssets,
      };
      return structuredClone(match.settlement);
    });
  }

  /** T0 / M3: List an earned ordinary card for earned-only in-game coins. */
  createTradeListing({ actorId, assetId, priceCoins, idempotencyKey }) {
    assertNotUntrustedClientSave({ assetId });
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'createTradeListing', assetId, priceCoins }, () => {
      const account = this._requireAccount(actorId);
      this._assertTradeAccountAge(account);
      if (!Number.isInteger(priceCoins) || priceCoins <= 0) {
        throw new LedgerError('INVALID_PRICE', 'Listing price must be a positive integer in earned coins.');
      }
      const asset = this.assets.get(assetId);
      if (!asset || asset.ownerId !== actorId) {
        throw new LedgerError('ASSET_NOT_OWNED', `Account ${actorId} does not own asset ${assetId}.`, 403);
      }
      if (asset.custody !== 'owned' || this.activeMatchByAsset.has(assetId)) {
        throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${assetId} cannot be listed while "${asset.custody}".`, 409);
      }
      if (account.activeDeckAssetIds.includes(assetId)) {
        throw new LedgerError(
          'ASSET_IN_ACTIVE_DECK',
          'Remove the card from your active deck before listing it for trade.',
          409,
        );
      }
      const listingId = `ms-trade-${String(++this.listingSerial).padStart(6, '0')}`;
      asset.custody = 'listed';
      asset.revision += 1;
      const listing = {
        listingId,
        assetId,
        sellerId: actorId,
        buyerId: null,
        priceCoins,
        status: 'open',
        createdAt: this.nowFn().toISOString(),
        filledAt: null,
      };
      this.listings.set(listingId, listing);
      return structuredClone(listing);
    });
  }

  cancelTradeListing({ actorId, listingId, idempotencyKey }) {
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'cancelTradeListing', listingId }, () => {
      const listing = this.listings.get(listingId);
      if (!listing) throw new LedgerError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
      if (listing.sellerId !== actorId) throw new LedgerError('FORBIDDEN', 'Only the seller can cancel a listing', 403);
      if (listing.status !== 'open') throw new LedgerError('LISTING_NOT_OPEN', `Listing is ${listing.status}`, 409);

      const asset = this.assets.get(listing.assetId);
      listing.status = 'cancelled';
      asset.custody = 'owned';
      asset.revision += 1;
      return structuredClone(listing);
    });
  }

  /** T0 / M3: Atomic earned-coin P2P trade preserving exact assetId, XP, level, and provenance. */
  fillTradeListing({ actorId, listingId, idempotencyKey }) {
    return this._executeIdempotent(actorId, idempotencyKey, { op: 'fillTradeListing', listingId }, () => {
      const buyer = this._requireAccount(actorId);
      this._assertTradeAccountAge(buyer);
      const listing = this.listings.get(listingId);
      if (!listing) throw new LedgerError('UNKNOWN_LISTING', `Unknown listing ${listingId}`, 404);
      if (listing.status !== 'open') throw new LedgerError('LISTING_NOT_OPEN', `Listing is ${listing.status}`, 409);
      if (listing.sellerId === actorId) {
        throw new LedgerError('SELF_TRADE_FORBIDDEN', 'Self-trading is forbidden.', 403);
      }
      if (buyer.coins < listing.priceCoins) {
        throw new LedgerError('INSUFFICIENT_COINS', 'Not enough earned coins to complete trade.', 409);
      }

      const seller = this._requireAccount(listing.sellerId);
      const asset = this.assets.get(listing.assetId);
      if (!asset || asset.ownerId !== listing.sellerId || asset.custody !== 'listed') {
        throw new LedgerError('LISTING_STATE_CORRUPT', 'Listed asset is no longer available.', 409);
      }

      const at = this.nowFn().toISOString();
      buyer.coins -= listing.priceCoins;
      buyer.revision += 1;
      seller.coins += listing.priceCoins;
      seller.revision += 1;

      asset.ownerId = actorId;
      asset.custody = 'owned';
      asset.revision += 1;
      asset.provenance.push({
        type: 'p2p-trade',
        listingId,
        from: listing.sellerId,
        to: actorId,
        priceCoins: listing.priceCoins,
        xpAtTrade: asset.xp,
        levelAtTrade: asset.level,
        at,
      });

      listing.status = 'filled';
      listing.buyerId = actorId;
      listing.filledAt = at;

      this.currencyLedger.push(
        { accountId: actorId, delta: -listing.priceCoins, reason: `trade-buy:${listingId}`, at },
        { accountId: listing.sellerId, delta: listing.priceCoins, reason: `trade-sell:${listingId}`, at },
      );

      return {
        listingId,
        assetId: asset.assetId,
        sellerId: listing.sellerId,
        buyerId: actorId,
        priceCoins: listing.priceCoins,
        preservedXp: asset.xp,
        preservedLevel: asset.level,
        buyerCoins: buyer.coins,
        sellerCoins: seller.coins,
      };
    });
  }

  /** Issues a short-lived, single-use SIWE wallet-linking challenge bound to accountId. */
  issueWalletLinkChallenge({ actorId, address, domain, uri, ttlSeconds = 300 }) {
    this._requireAccount(actorId);
    const checksum = getAddress(address);
    const nonce = randomBytes(16).toString('hex');
    const issued = this.nowFn();
    const expires = new Date(issued.getTime() + ttlSeconds * 1000);
    const message = formatSiweLinkMessage({
      domain,
      address: checksum,
      uri,
      chainId: this.chainId,
      nonce,
      issuedAt: issued.toISOString(),
      expirationTime: expires.toISOString(),
      accountId: actorId,
    });
    this.walletChallenges.set(nonce, {
      accountId: actorId,
      address: checksum,
      domain,
      uri,
      chainId: this.chainId,
      expiresAt: expires.toISOString(),
      used: false,
    });
    return { nonce, message, expiresAt: expires.toISOString() };
  }

  /** Server-only wallet linking path (never writable by player-scoped RLS). */
  async confirmWalletLink({ actorId, nonce, message, signature, verifySignatureImpl }) {
    this._requireAccount(actorId);
    const challenge = this.walletChallenges.get(nonce);
    if (!challenge || challenge.accountId !== actorId) {
      throw new LedgerError('UNKNOWN_CHALLENGE', 'Invalid or unrecognized wallet link challenge.', 400);
    }
    if (challenge.used) {
      throw new LedgerError('NONCE_ALREADY_USED', 'SIWE linking nonce has already been consumed.', 409);
    }
    let parsed;
    try {
      parsed = await verifySiweLink({
        message,
        signature,
        expectedDomain: challenge.domain,
        expectedUri: challenge.uri,
        expectedChainId: challenge.chainId,
        expectedNonce: nonce,
        now: this.nowFn(),
        verifySignatureImpl,
      });
    } catch (err) {
      throw new LedgerError('SIWE_VERIFICATION_FAILED', err.message, 401);
    }

    const chainKey = `${challenge.chainId}:${parsed.address.toLowerCase()}`;
    const existingOwner = this.walletOwnerByChainAddress.get(chainKey);
    if (existingOwner && existingOwner !== actorId) {
      throw new LedgerError('WALLET_ALREADY_LINKED', 'Wallet is already linked to another account.', 409);
    }

    challenge.used = true;
    this.walletOwnerByChainAddress.set(chainKey, actorId);
    if (!this.linkedWalletsByAccount.has(actorId)) {
      this.linkedWalletsByAccount.set(actorId, new Set());
    }
    this.linkedWalletsByAccount.get(actorId).add(parsed.address);
    return { accountId: actorId, chainId: challenge.chainId, address: parsed.address };
  }

  /** One-way opt-in sealing: removes ordinary copy from playable inventory and reserves a collectible MintClaim. */
  requestSealToCollectible({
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
      () => {
        const account = this._requireAccount(actorId);
        const asset = this.assets.get(assetId);
        if (!asset || asset.ownerId !== actorId) {
          throw new LedgerError('ASSET_NOT_OWNED', `Account ${actorId} does not own asset ${assetId}.`, 403);
        }
        if (asset.custody !== 'owned' || this.activeMatchByAsset.has(assetId)) {
          throw new LedgerError('ASSET_UNAVAILABLE', `Asset ${assetId} cannot be sealed while "${asset.custody}".`, 409);
        }
        const wallets = this.linkedWalletsByAccount.get(actorId);
        const recipient = getAddress(recipientWallet);
        if (!wallets || !wallets.has(recipient)) {
          throw new LedgerError(
            'WALLET_NOT_LINKED',
            `Recipient wallet ${recipient} is not cryptographically linked to account ${actorId}.`,
            403,
          );
        }
        const ed = this.editions.get(editionId);
        if (!ed) throw new LedgerError('UNKNOWN_EDITION', `Unknown collectible edition ${editionId}`, 404);
        if (ed.templateId !== asset.templateId) {
          throw new LedgerError(
            'EDITION_TEMPLATE_MISMATCH',
            `Edition ${editionId} is for ${ed.templateId}, not ${asset.templateId}.`,
            400,
          );
        }
        if (ed.mintedEver + ed.reserved >= ed.cap) {
          throw new LedgerError('EDITION_CAP_REACHED', `Edition ${editionId} cap (${ed.cap}) reached.`, 409);
        }
        if (!initialMetadataUri?.startsWith('ipfs://')) {
          throw new LedgerError('INVALID_URI', 'initialMetadataUri must be a canonical ipfs:// URI.');
        }

        // One-way conversion: ordinary copy exits playable inventory & active deck permanently.
        asset.custody = 'sealed';
        asset.revision += 1;
        account.activeDeckAssetIds = account.activeDeckAssetIds.filter(id => id !== assetId);

        const collectibleAssetId = `ms-collectible-${String(++this.collectibleSerial).padStart(6, '0')}`;
        const claimIdStr = `ms-claim-${String(++this.claimSerial).padStart(6, '0')}`;
        const claimIdHash = keccak256String(claimIdStr);
        const assetIdHash = keccak256String(collectibleAssetId);
        const initialMetadataUriHash = keccak256String(initialMetadataUri);
        const genesisDigest = computeGenesisDigest({
          assetIdHash,
          editionIdHash: ed.editionIdHash,
          initialXp: asset.xp,
          initialLevel: asset.level,
          rulesHash: this.rulesHash,
        });
        const deadline = Math.floor(this.nowFn().getTime() / 1000) + deadlineSeconds;

        ed.reserved += 1;
        const collectible = {
          collectibleAssetId,
          assetIdHash,
          sourceAssetId: asset.assetId,
          editionId: ed.editionId,
          editionIdHash: ed.editionIdHash,
          templateId: asset.templateId,
          xp: asset.xp,
          level: asset.level,
          appearances: asset.appearances,
          wins: asset.wins,
          sequence: 0,
          latestDigest: genesisDigest,
          revision: 1,
          tokenId: null,
        };
        this.collectibles.set(collectibleAssetId, collectible);

        const claim = {
          claimId: claimIdHash,
          assetId: assetIdHash,
          editionId: ed.editionIdHash,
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
          editionId: ed.editionId,
          templateId: ed.templateId,
          artManifestUri: ed.artManifestUri,
          imageUri: ed.imageUri,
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

        const outboxEntry = {
          claimIdStr,
          claimIdHash,
          collectibleAssetId,
          editionId: ed.editionId,
          status: 'reserved',
          initialMetadataUri,
          claim,
          metadata,
        };
        this.sealOutbox.set(claimIdHash, outboxEntry);
        return structuredClone(outboxEntry);
      },
    );
  }

  /** Marks a reserved seal claim confirmed once indexed on-chain (prevents reservation leak). */
  confirmSealMinted({ claimIdHash, tokenId }) {
    const outbox = this.sealOutbox.get(claimIdHash);
    if (!outbox) throw new LedgerError('UNKNOWN_CLAIM', 'Unknown seal claimIdHash', 404);
    if (outbox.status === 'confirmed') return structuredClone(outbox);
    const ed = this.editions.get(outbox.editionId);
    const col = this.collectibles.get(outbox.collectibleAssetId);
    ed.reserved = Math.max(0, ed.reserved - 1);
    ed.mintedEver += 1;
    col.tokenId = BigInt(tokenId).toString(10);
    outbox.status = 'confirmed';
    outbox.tokenId = col.tokenId;
    return structuredClone(outbox);
  }

  /** Builds a sequenced, hash-chained GrowthCheckpoint struct + canonical metadata for MythsealCardsV1. */
  prepareGrowthCheckpoint({
    collectibleAssetId,
    newMetadataUri,
    publisherEpoch = 1,
    deadlineSeconds = 3600,
    reason = 'verified-battle-xp',
  }) {
    const col = this.collectibles.get(collectibleAssetId);
    if (!col) throw new LedgerError('UNKNOWN_COLLECTIBLE', `Unknown collectible ${collectibleAssetId}`, 404);
    if (!col.tokenId) throw new LedgerError('NOT_MINTED', 'Collectible has no confirmed tokenId yet.', 409);
    if (!newMetadataUri?.startsWith('ipfs://')) {
      throw new LedgerError('INVALID_URI', 'newMetadataUri must be a canonical ipfs:// URI.');
    }
    const ed = this.editions.get(col.editionId);
    const nextSequence = col.sequence + 1;
    const metadataUriHash = keccak256String(newMetadataUri);
    const checkpointDigest = computeCheckpointDigest({
      tokenId: col.tokenId,
      editionIdHash: col.editionIdHash,
      assetIdHash: col.assetIdHash,
      sequence: nextSequence,
      previousDigest: col.latestDigest,
      xp: col.xp,
      level: col.level,
      rulesHash: this.rulesHash,
      metadataUriHash,
      reason,
    });
    const deadline = Math.floor(this.nowFn().getTime() / 1000) + deadlineSeconds;
    const checkpoint = {
      tokenId: col.tokenId,
      editionId: col.editionIdHash,
      assetId: col.assetIdHash,
      sequence: nextSequence,
      previousDigest: col.latestDigest,
      checkpointDigest,
      metadataUriHash,
      xp: col.xp,
      level: col.level,
      rulesHash: this.rulesHash,
      publisherEpoch,
      deadline,
    };
    const metadata = buildCanonicalCardMetadata({
      editionId: ed.editionId,
      templateId: ed.templateId,
      artManifestUri: ed.artManifestUri,
      imageUri: ed.imageUri,
      collectibleAssetId: col.collectibleAssetId,
      xp: col.xp,
      level: col.level,
      appearances: col.appearances,
      wins: col.wins,
      sequence: nextSequence,
      rulesVersion: this.rulesVersion,
      asOf: this.nowFn().toISOString(),
      previousDigest: col.latestDigest,
      reason,
    });
    return { checkpoint, newMetadataUri, metadata };
  }

  commitPublishedCheckpoint({ collectibleAssetId, sequence, checkpointDigest }) {
    const col = this.collectibles.get(collectibleAssetId);
    if (!col) throw new LedgerError('UNKNOWN_COLLECTIBLE', `Unknown collectible ${collectibleAssetId}`, 404);
    if (sequence !== col.sequence + 1) {
      throw new LedgerError('INVALID_SEQUENCE', `Expected sequence ${col.sequence + 1}, got ${sequence}`, 409);
    }
    col.sequence = sequence;
    col.latestDigest = checkpointDigest;
    return structuredClone(col);
  }
}
