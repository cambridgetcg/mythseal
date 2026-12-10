import assert from 'node:assert/strict';
import test from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import { AuthoritativeLedger } from '../server/authoritative-ledger.mjs';
import { createLedgerHandler } from '../server/ledger-api.mjs';
import { buildSepoliaDeployPlan, BASE_SEPOLIA_CHAIN_ID } from '../tools/deploy-sepolia-plan.mjs';
import { NATIVE_EXCLUDED, PUBLIC_FILES } from '../tools/build.mjs';

const ENV_ON = Object.freeze({
  LEDGER_ENABLED: 'true',
  APP_ORIGIN: 'https://mythseal.com',
});

function req(path, { method = 'GET', origin = 'https://mythseal.com', actor = 'acct-a', key, body } = {}) {
  const headers = new Headers();
  if (actor) headers.set('x-test-actor', actor);
  if (key) headers.set('idempotency-key', key);
  if (method !== 'GET') {
    if (origin) headers.set('origin', origin);
    if (body !== undefined) headers.set('content-type', 'application/json');
  }
  return new Request(`https://mythseal.com${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

test('ledger HTTP API fails closed when disabled, cross-origin, unauthenticated, or sent untrusted fields', async () => {
  const ledger = new AuthoritativeLedger();
  const handle = createLedgerHandler({
    ledger,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      return id ? { id } : null;
    },
  });

  // Disabled by default -> 503.
  const disabled = await handle(req('/api/v1/ledger/account'), { APP_ORIGIN: 'https://mythseal.com' });
  assert.equal(disabled.status, 503);

  // Unauthenticated -> 401.
  const unauth = await handle(req('/api/v1/ledger/account', { actor: null }), ENV_ON);
  assert.equal(unauth.status, 401);

  // Cross-origin mutation -> 403.
  const cross = await handle(
    req('/api/v1/ledger/starter', { method: 'POST', origin: 'https://evil.example', key: 'k1', body: {} }),
    ENV_ON,
  );
  assert.equal(cross.status, 403);

  // Missing Idempotency-Key -> 400.
  const noKey = await handle(req('/api/v1/ledger/starter', { method: 'POST', body: {} }), ENV_ON);
  assert.equal(noKey.status, 400);

  // Caller-supplied actorId or offline save -> 400 fail-closed.
  const forgedActor = await handle(
    req('/api/v1/ledger/starter', { method: 'POST', key: 'k-forged', body: { actorId: 'acct-other' } }),
    ENV_ON,
  );
  assert.equal(forgedActor.status, 400);
  assert.equal((await forgedActor.json()).error.code, 'UNTRUSTED_IDENTITY_FIELD');

  const forgedSave = await handle(
    req('/api/v1/ledger/starter', {
      method: 'POST',
      key: 'k-save',
      body: { format: 'mythseal.offline-journey', profile: {} },
    }),
    ENV_ON,
  );
  assert.equal(forgedSave.status, 400);
  assert.equal((await forgedSave.json()).error.code, 'UNTRUSTED_LOCAL_SAVE');
});

test('ledger HTTP API executes starter -> T0 P2P trade -> SIWE wallet link -> one-way seal over Request/Response', async () => {
  const walletA = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
  const ledger = new AuthoritativeLedger({
    chainId: BASE_SEPOLIA_CHAIN_ID,
    nowFn: () => new Date('2026-12-01T22:15:00Z'),
    editions: [
      {
        editionId: 'pilot-sepolia-wukong-v1',
        templateId: 'wukong',
        artManifestUri: 'ipfs://bafybeipilotwukongmanifestv1',
        cap: 10,
      },
    ],
  });
  const handle = createLedgerHandler({
    ledger,
    authenticate: async request => {
      const id = request.headers.get('x-test-actor');
      return id ? { id } : null;
    },
  });

  // Starter grants via API.
  const rA = await handle(req('/api/v1/ledger/starter', { method: 'POST', actor: 'acct-a', key: 'st-a', body: {} }), ENV_ON);
  assert.equal(rA.status, 201);
  assert.equal(rA.headers.get('cache-control'), 'no-store, private');
  const rB = await handle(req('/api/v1/ledger/starter', { method: 'POST', actor: 'acct-b', key: 'st-b', body: {} }), ENV_ON);
  assert.equal(rB.status, 201);

  // Give buyer earned coins (simulated server win) and seller a spare earned wukong copy.
  ledger.accounts.get('acct-b').coins = 300;
  const wk = ledger.grantEarnedAsset({
    actorId: 'acct-a',
    templateId: 'wukong',
    origin: 'campaign-clear',
    idempotencyKey: 'wk-earned',
  });

  // LG4: Legacy zero-fee POST /api/v1/ledger/listings & /fill routes are removed (must return 404).
  const legacyListRes = await handle(
    req('/api/v1/ledger/listings', {
      method: 'POST',
      actor: 'acct-a',
      key: 'list-wk',
      body: { assetId: wk.assetId, priceCoins: 150 },
    }),
    ENV_ON,
  );
  assert.equal(legacyListRes.status, 404);

  const openRes = await handle(req('/api/v1/ledger/listings', { actor: null }), ENV_ON);
  assert.equal(openRes.status, 200);
  assert.equal((await openRes.json()).listings.length, 0);

  // Grant earned copy directly to acct-b for SIWE wallet link + one-way seal test.
  const wkB = ledger.grantEarnedAsset({
    actorId: 'acct-b',
    templateId: 'wukong',
    origin: 'campaign-clear',
    idempotencyKey: 'wk-earned-b',
  });

  // C17: wallet and seal routes have their own default-off flag; LEDGER_ENABLED alone never exposes them.
  for (const [path, body] of [
    ['/api/v1/ledger/wallet/challenge', { address: walletA.address }],
    ['/api/v1/ledger/wallet/link', { nonce: 'n', message: 'm', signature: '0x00' }],
    ['/api/v1/ledger/seal', { assetId: wkB.assetId }],
  ]) {
    const off = await handle(req(path, { method: 'POST', actor: 'acct-b', key: `off-${path}`, body }), ENV_ON);
    assert.equal(off.status, 503, path);
    assert.equal((await off.json()).error.code, 'WALLET_SEAL_DISABLED');
  }
  const WALLET_ENV = { ...ENV_ON, WALLET_SEAL_ENABLED: 'true' };

  // Buyer links wallet via SIWE endpoints and seals the copy one-way (LG2: SIWE text embeds zero auth UUID).
  const chRes = await handle(
    req('/api/v1/ledger/wallet/challenge', {
      method: 'POST',
      actor: 'acct-b',
      body: { address: walletA.address },
    }),
    WALLET_ENV,
  );
  assert.equal(chRes.status, 200);
  const { nonce, message } = await chRes.json();
  assert.equal(message.includes('acct-b'), false, 'LG2: SIWE link message must never embed account/auth IDs');
  const signature = await walletA.signMessage({ message });

  const linkRes = await handle(
    req('/api/v1/ledger/wallet/link', {
      method: 'POST',
      actor: 'acct-b',
      body: { nonce, message, signature },
    }),
    WALLET_ENV,
  );
  assert.equal(linkRes.status, 200);
  assert.equal((await linkRes.json()).address, walletA.address);

  const sealRes = await handle(
    req('/api/v1/ledger/seal', {
      method: 'POST',
      actor: 'acct-b',
      key: 'seal-wk',
      body: {
        assetId: wkB.assetId,
        editionId: 'pilot-sepolia-wukong-v1',
        recipientWallet: walletA.address,
        initialMetadataUri: 'ipfs://bafybeisealapi001/metadata.json',
      },
    }),
    WALLET_ENV,
  );
  assert.equal(sealRes.status, 201);
  const sealed = await sealRes.json();
  assert.equal(sealed.status, 'reserved');
  assert.equal(sealed.claim.recipient, walletA.address);
});

test('Base Sepolia deployment planner refuses mainnet & shared hot roles and keeps store bundles isolated', () => {
  const roles = {
    admin: '0x1000000000000000000000000000000000000001',
    guardian: '0x1000000000000000000000000000000000000002',
    issuer: '0x1000000000000000000000000000000000000003',
    publisher: '0x1000000000000000000000000000000000000004',
  };
  const plan = buildSepoliaDeployPlan(roles);
  assert.equal(plan.mode, 'dry-run');
  assert.equal(plan.chainId, 84532);
  assert.equal(plan.totalReleaseCap, 200);
  assert.equal(plan.royaltyBps, 0);

  assert.throws(() => buildSepoliaDeployPlan({ ...roles, chainId: 8453 }), /Mainnet/);
  assert.throws(() => buildSepoliaDeployPlan({ ...roles, publisher: roles.issuer }), /distinct keys/);
  assert.throws(() => buildSepoliaDeployPlan({ ...roles, issuer: roles.admin }), /separate/);

  const shippedNative = PUBLIC_FILES.filter(p => !NATIVE_EXCLUDED.includes(p));
  assert.equal(shippedNative.some(p => p.includes('ledger-postgres') || p.includes('ledger-api')), false);
});
