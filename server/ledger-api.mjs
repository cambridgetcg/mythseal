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
const DEFAULT_REVIEW_COIN_CAP = 500;
const INTERNAL_ID_KEYS = new Set([
  'sellerId',
  'buyerId',
  'seekerId',
  'proposerId',
  'creatorId',
  'accountId',
  'ownerId',
  'originalOwnerId',
  'actorId',
  'recipientId',
  'userId',
]);

/** Strips raw internal auth.users UUID fields from public market projections (Phase T Gate LG2). */
function stripInternalIds(value) {
  if (Array.isArray(value)) return value.map(stripInternalIds);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (INTERNAL_ID_KEYS.has(k)) continue;
    out[k] = stripInternalIds(v);
  }
  return out;
}

/** Derives platform strictly from the authenticated door/session, never from request body (Phase T Gate LG3). */
function deriveSessionPlatform(user) {
  return typeof user?.platform === 'string' && PLATFORMS.includes(user.platform) ? user.platform : 'web';
}

/**
 * Resolves the OD9 / G-T App Review trading sandbox policy from Worker/server env vars.
 * When REVIEW_TRADER_USER_ID is configured, the reviewer may ONLY trade with the configured
 * owner-run counterparty (REVIEW_TRADER_COUNTERPARTY_ID) and within REVIEW_TRADER_COIN_CAP.
 * Misconfiguration fails closed (503) rather than exposing real players to the reviewer.
 */
function resolveReviewSandbox(env) {
  const reviewerId = typeof env?.REVIEW_TRADER_USER_ID === 'string' ? env.REVIEW_TRADER_USER_ID.trim() : '';
  if (!reviewerId) return null;
  const counterpartyId = typeof env?.REVIEW_TRADER_COUNTERPARTY_ID === 'string' ? env.REVIEW_TRADER_COUNTERPARTY_ID.trim() : '';
  const rawCap = env?.REVIEW_TRADER_COIN_CAP;
  const coinCap = rawCap === undefined || rawCap === '' ? DEFAULT_REVIEW_COIN_CAP : Number(rawCap);
  const misconfigured = !counterpartyId || counterpartyId === reviewerId || !Number.isSafeInteger(coinCap) || coinCap < 0;
  return { reviewerId, counterpartyId, coinCap, misconfigured };
}

function assertReviewSandboxTrade({ sandbox, actorId, targetOwnerId = null, coins = 0 }) {
  if (!sandbox) return;
  const actorIsReviewer = actorId === sandbox.reviewerId;
  const targetIsReviewer = targetOwnerId !== null && targetOwnerId === sandbox.reviewerId;
  if (!actorIsReviewer && !targetIsReviewer) return;
  if (sandbox.misconfigured) {
    throw new LedgerError(
      'REVIEW_SANDBOX_MISCONFIGURED',
      'App Review trading sandbox requires a distinct configured counterparty and valid coin cap.',
      503,
    );
  }
  if (actorIsReviewer && targetOwnerId !== null && targetOwnerId !== sandbox.counterpartyId) {
    throw new LedgerError(
      'REVIEW_COUNTERPARTY_REQUIRED',
      'Review accounts may only trade with the designated review counterparty.',
      403,
    );
  }
  if (targetIsReviewer && actorId !== sandbox.counterpartyId) {
    throw new LedgerError(
      'REVIEW_COUNTERPARTY_REQUIRED',
      'Only the designated review counterparty may trade with this review listing.',
      403,
    );
  }
  const numericCoins = Number(coins || 0);
  if (numericCoins > sandbox.coinCap) {
    throw new LedgerError(
      'REVIEW_COIN_CAP_EXCEEDED',
      `Review trading is capped at ${sandbox.coinCap} coins per transaction.`,
      403,
    );
  }
}

async function resolvePublicId(market, ledger, accountId) {
  if (!accountId) return null;
  if (market && typeof market.getPublicId === 'function') {
    const pid = await market.getPublicId(accountId);
    if (pid) return pid;
  }
  if (ledger && typeof ledger.getAccountSnapshot === 'function') {
    try {
      const snap = await ledger.getAccountSnapshot(accountId);
      if (snap?.publicId) return snap.publicId;
    } catch {
      // Account may not exist in ledger yet.
    }
  }
  return null;
}

async function filterSandboxPublicItems(items, { sandbox, actorId, market, ledger, ownerField }) {
  if (!sandbox || !Array.isArray(items) || !items.length) return items;
  const reviewerPublicId = await resolvePublicId(market, ledger, sandbox.reviewerId);
  const counterpartyPublicId = sandbox.misconfigured
    ? null
    : await resolvePublicId(market, ledger, sandbox.counterpartyId);
  if (actorId === sandbox.reviewerId) {
    if (sandbox.misconfigured) return [];
    const allowed = new Set([reviewerPublicId, counterpartyPublicId].filter(Boolean));
    return items.filter(item => allowed.has(item?.[ownerField]));
  }
  if (actorId === sandbox.counterpartyId) {
    return items;
  }
  if (!reviewerPublicId) return items;
  return items.filter(item => item?.[ownerField] !== reviewerPublicId);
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
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    throw new LedgerError('REQUEST_TOO_LARGE', 'Request exceeds 16 KiB ledger limit.', 413);
  }
  let parsed;
  try {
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

/**
 * Creates a same-origin Request -> Response handler for `/api/v1/ledger/*`.
 * @param {object} deps
 * @param {object} deps.ledger - PostgresAuthoritativeLedger or AuthoritativeLedger instance
 * @param {(request: Request, env: object) => Promise<{id: string} | null>} deps.authenticate
 */
export function createLedgerHandler({ ledger, market = null, authenticate, allowNativeOrigin = false }) {
  if (!ledger) throw new TypeError('createLedgerHandler requires a ledger instance.');
  if (typeof authenticate !== 'function') throw new TypeError('createLedgerHandler requires an authenticate function.');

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
          actorId: null,
          market,
          ledger,
          ownerField: 'sellerPublicId',
        });
        return jsonReply({ listings: visible }, 200);
      }

      const user = await authenticate(request, env);
      if (!user || typeof user.id !== 'string' || !user.id.trim()) {
        throw new LedgerError('UNAUTHORIZED', 'Verified session sign-in is required.', 401);
      }
      const actorId = user.id;
      const sessionPlatform = deriveSessionPlatform(user);

      if (method === 'GET' && path === '/api/v1/ledger/account') {
        const snapshot = await ledger.getAccountSnapshot(actorId);
        return jsonReply(snapshot, 200);
      }

      if (method === 'POST' && path === '/api/v1/ledger/starter') {
        const idempotencyKey = requireIdempotencyKey(request);
        const body = await readJsonObject(request);
        const res = await ledger.grantStarterRoster({ actorId, idempotencyKey, payload: body });
        return jsonReply(res, 201);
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
        return jsonReply(res, 201);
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
        return jsonReply(res, 200);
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
        return jsonReply(res, 200);
      }

      // Legacy zero-fee /api/v1/ledger/listings POST/DELETE/fill routes removed per Phase T Gate LG4.
      // All P2P listings & fills execute exclusively through /api/v1/ledger/market/listings (5% burned sink).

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
        return jsonReply(res, 200);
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
        return jsonReply(res, 200);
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
        return jsonReply(res, 201);
      }

      // Optional P2P Market v2 endpoints (supports both in-memory CrossPlatformMarket and async PostgresMarketEngine).
      if (market) {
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
            actorId,
            market,
            ledger,
            ownerField: 'sellerPublicId',
          });
          const visibleWants = await filterSandboxPublicItems(stripInternalIds(wants), {
            sandbox,
            actorId,
            market,
            ledger,
            ownerField: 'seekerPublicId',
          });
          return jsonReply(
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
          return jsonReply({ templateId: refMatch[1], treatment, band }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/listings') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          assertReviewSandboxTrade({ sandbox, actorId, coins: body.priceCoins });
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
          return jsonReply(stripInternalIds(res), 201);
        }

        const buyMarketListing = path.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})\/buy$/);
        if (method === 'POST' && buyMarketListing) {
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          if (sandbox && typeof market.getTradeTargetMeta === 'function') {
            const target = await market.getTradeTargetMeta({ listingId: buyMarketListing[1] });
            if (target) {
              assertReviewSandboxTrade({ sandbox, actorId, targetOwnerId: target.ownerId, coins: target.coins });
            }
          }
          return jsonReply(
            stripInternalIds(
              await market.buyListing({
                actorId,
                listingId: buyMarketListing[1],
                buyerPlatform: sessionPlatform,
                idempotencyKey,
              }),
            ),
            200,
          );
        }

        const cancelMarketListing = path.match(/^\/api\/v1\/ledger\/market\/listings\/(ms-trade-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelMarketListing) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(
            stripInternalIds(await market.cancelListing({ actorId, listingId: cancelMarketListing[1], idempotencyKey })),
            200,
          );
        }

        if (method === 'POST' && path === '/api/v1/ledger/barters') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          if (sandbox && typeof market.getTradeTargetMeta === 'function') {
            const target = await market.getTradeTargetMeta({ listingId: body.listingId });
            assertReviewSandboxTrade({
              sandbox,
              actorId,
              targetOwnerId: target?.ownerId ?? null,
              coins: body.offeredCoins ?? 0,
            });
          } else {
            assertReviewSandboxTrade({ sandbox, actorId, coins: body.offeredCoins ?? 0 });
          }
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
          return jsonReply(stripInternalIds(res), 201);
        }

        const acceptBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})\/accept$/);
        if (method === 'POST' && acceptBarter) {
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          if (sandbox && typeof market.getTradeTargetMeta === 'function') {
            const target = await market.getTradeTargetMeta({ barterId: acceptBarter[1] });
            if (target) {
              assertReviewSandboxTrade({ sandbox, actorId, targetOwnerId: target.counterpartyId, coins: target.coins });
            }
          }
          return jsonReply(stripInternalIds(await market.acceptBarter({ actorId, barterId: acceptBarter[1], idempotencyKey })), 200);
        }

        const declineBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})\/decline$/);
        if (method === 'POST' && declineBarter) {
          const idempotencyKey = requireIdempotencyKey(request);
          await readJsonObject(request);
          return jsonReply(stripInternalIds(await market.declineBarter({ actorId, barterId: declineBarter[1], idempotencyKey })), 200);
        }

        const withdrawBarter = path.match(/^\/api\/v1\/ledger\/barters\/(ms-barter-[0-9]{6,})$/);
        if (method === 'DELETE' && withdrawBarter) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(stripInternalIds(await market.withdrawBarter({ actorId, barterId: withdrawBarter[1], idempotencyKey })), 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/wants') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          assertReviewSandboxTrade({ sandbox, actorId, coins: body.offerCoins });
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
          return jsonReply(stripInternalIds(res), 201);
        }

        const fulfillWant = path.match(/^\/api\/v1\/ledger\/wants\/(ms-want-[0-9]{6,})\/fulfill$/);
        if (method === 'POST' && fulfillWant) {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          if (sandbox && typeof market.getTradeTargetMeta === 'function') {
            const target = await market.getTradeTargetMeta({ wantOrderId: fulfillWant[1] });
            if (target) {
              assertReviewSandboxTrade({ sandbox, actorId, targetOwnerId: target.ownerId, coins: target.coins });
            }
          }
          return jsonReply(
            stripInternalIds(
              await market.fulfillWantOrder({
                actorId,
                wantOrderId: fulfillWant[1],
                assetId: body.assetId,
                sellerPlatform: sessionPlatform,
                idempotencyKey,
              }),
            ),
            200,
          );
        }

        const cancelWant = path.match(/^\/api\/v1\/ledger\/wants\/(ms-want-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelWant) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(stripInternalIds(await market.cancelWantOrder({ actorId, wantOrderId: cancelWant[1], idempotencyKey })), 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/friend-codes') {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          assertReviewSandboxTrade({ sandbox, actorId, coins: 0 });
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
          return jsonReply(stripInternalIds(res), 201);
        }

        const redeemCode = path.match(/^\/api\/v1\/ledger\/friend-codes\/(MS-[A-Z0-9]{4}-[A-Z0-9]{4})\/redeem$/);
        if (method === 'POST' && redeemCode) {
          const idempotencyKey = requireIdempotencyKey(request);
          const body = await readJsonObject(request);
          if (sandbox && typeof market.getTradeTargetMeta === 'function') {
            const target = await market.getTradeTargetMeta({ friendCode: redeemCode[1] });
            if (target) {
              assertReviewSandboxTrade({ sandbox, actorId, targetOwnerId: target.ownerId, coins: 0 });
            }
          }
          return jsonReply(
            stripInternalIds(
              await market.redeemFriendTradeCode({
                actorId,
                code: redeemCode[1],
                counterAssetIds: body.counterAssetIds,
                platform: sessionPlatform,
                idempotencyKey,
              }),
            ),
            200,
          );
        }

        const cancelCode = path.match(/^\/api\/v1\/ledger\/friend-codes\/(MS-[A-Z0-9]{4}-[A-Z0-9]{4})$/);
        if (method === 'DELETE' && cancelCode) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(await market.cancelFriendTradeCode({ actorId, code: cancelCode[1], idempotencyKey }), 200);
        }

        // Real-time Price-Watch Alerts & Notification Inbox endpoints.
        if (method === 'GET' && path === '/api/v1/ledger/market/alerts') {
          const alerts = await market.getPriceAlerts(actorId);
          return jsonReply({ alerts }, 200);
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
          return jsonReply(alert, 201);
        }

        const cancelAlert = path.match(/^\/api\/v1\/ledger\/market\/alerts\/(ms-alert-[0-9]{6,})$/);
        if (method === 'DELETE' && cancelAlert) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(await market.cancelPriceAlert({ actorId, alertId: cancelAlert[1], idempotencyKey }), 200);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/notifications') {
          const sinceEventId = Number(url.searchParams.get('since') ?? 0);
          const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
          const limit = Number(url.searchParams.get('limit') ?? 50);
          const inbox = await market.getNotifications(actorId, { sinceEventId, unreadOnly, limit });
          return jsonReply(inbox, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/notifications/read') {
          const body = await readJsonObject(request);
          const res = await market.markNotificationsRead({
            actorId,
            upToEventId: body.upToEventId ?? null,
          });
          return jsonReply(res, 200);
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
          return jsonReply(res, 200);
        }

        const passportMatch = path.match(/^\/api\/v1\/ledger\/market\/assets\/(ms-asset-[0-9]{6,})\/passport$/);
        if (method === 'GET' && passportMatch) {
          const chapters = Number(url.searchParams.get('chapters') ?? 5);
          const passport = await market.getCardPassport(passportMatch[1], { viewerClearedChapters: chapters });
          return jsonReply(stripInternalIds(passport), 200);
        }

        // Client-reported POST /api/v1/ledger/market/assets/:id/battle removed per Phase T Gate LG4.
        // Card XP & ribbons advance strictly via server-settled matches (/api/v1/ledger/matches/*).

        if (method === 'GET' && path === '/api/v1/ledger/market/wishlist') {
          const items = await market.getWishlist(actorId);
          return jsonReply({ items }, 200);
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
          return jsonReply(item, 201);
        }

        const delWish = path.match(/^\/api\/v1\/ledger\/market\/wishlist\/(ms-wish-[0-9]{6,})$/);
        if (method === 'DELETE' && delWish) {
          const idempotencyKey = requireIdempotencyKey(request);
          return jsonReply(await market.removeWishlistItem({ actorId, wishlistId: delWish[1], idempotencyKey }), 200);
        }

        const profMatch = path.match(/^\/api\/v1\/ledger\/market\/profile\/([a-zA-Z0-9_-]{1,64})$/);
        if (method === 'GET' && profMatch) {
          const profile = await market.getPublicProfile(profMatch[1], { viewerId: actorId });
          return jsonReply(stripInternalIds(profile), 200);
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
          return jsonReply(stripInternalIds(res), 200);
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
          return jsonReply(report, 201);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/blocks') {
          const blockedPublicIds = await market.listBlockedTraders(actorId);
          return jsonReply({ blockedPublicIds }, 200);
        }

        if (method === 'POST' && path === '/api/v1/ledger/market/blocks') {
          const body = await readJsonObject(request);
          const res = await market.blockTrader({ actorId, targetPublicId: body.targetPublicId });
          return jsonReply(res, 200);
        }

        const unblockMatch = path.match(/^\/api\/v1\/ledger\/market\/blocks\/(ms-trd-[0-9a-f]{12})$/);
        if (method === 'DELETE' && unblockMatch) {
          const res = await market.unblockTrader({ actorId, targetPublicId: unblockMatch[1] });
          return jsonReply(res, 200);
        }

        if (method === 'GET' && path === '/api/v1/ledger/market/beta-health') {
          const [audit, listings] = await Promise.all([
            market.getEconomyAudit(),
            market.browseListings({}),
          ]);
          const coinsOk = audit.ledgerBalanced ?? Boolean(audit.coinsConserved);
          const cardsOk = audit.cardsConserved !== undefined ? Boolean(audit.cardsConserved) : true;
          const balanced = Boolean(coinsOk && cardsOk);
          return jsonReply(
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
        return jsonReply({ error: { code: err.code, message: err.message } }, err.status);
      }
      return jsonReply({ error: { code: 'LEDGER_ERROR', message: 'Ledger request could not be completed.' } }, 500);
    }
  };
}
