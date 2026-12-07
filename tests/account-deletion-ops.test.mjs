// Account review D2, D4, D5 and config W1 (server side): deletion fails closed without the
// erasure list, recovers a committed deletion whose reply or erasure write was lost, and tells
// a Worker/Vault key mismatch apart from a missing step-up.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createInMemoryAuthGuardNamespace, createMythsealOps } from '../server/auth-guard.mjs';
import { sha256Hex, verifyRpcDeletionProof } from '../server/auth-proofs.mjs';
import { KEYS, USER, createAccountHarness, signedInWithStepUp } from './support/account-harness.mjs';

const DAY = 24 * 60 * 60 * 1000;
const RECEIPT = '12345678-1234-4123-8123-123456789abc';
const D = 'AbCdEfGhIjKlMnOpQrStUv';

/** A database whose delete RPC checks the proof against `vaultKey`, like the real migration. */
function deletionDatabase({ vaultKey = KEYS.RPC_PROOF_KEY, loseReply = false, failWith = null } = {}) {
  const receipts = new Map();
  return {
    receipts,
    rpc: {
      async mythseal_account_delete(params, h) {
        if (failWith) return { data: null, error: failWith };
        const checked = await verifyRpcDeletionProof(vaultKey, params.p_proof, {
          uid: USER.id,
          reqHash: params.p_request_hash,
          nowSeconds: Math.floor(h.now() / 1000),
        });
        if (!checked.valid) return { data: null, error: { code: '42501', message: 'Step-up proof required' } };
        receipts.set(params.p_request_hash, RECEIPT);
        if (loseReply) return { data: null, error: { message: 'AbortError: The operation was aborted.' } };
        return { data: { deleted: true, receipt: RECEIPT }, error: null };
      },
      async mythseal_deletion_status(params) {
        const receipt = receipts.get(params.p_request_hash) ?? null;
        return { data: { completed: Boolean(receipt), receipt }, error: null };
      },
    },
  };
}

async function deleteAccount(h, cookie, d = D) {
  return h.send('/api/v1/account/delete', { method: 'POST', cookie, body: { d, confirm: 'delete-account' } });
}

async function opsFor(h, db) {
  return createMythsealOps(h.env, { createClient: () => ({ rpc: (name, params) => db.rpc[name](params, h) }), now: h.now });
}

test('D2: deletion refuses to start (503 deletion_unavailable) when ERASURE_LIST is not bound', async () => {
  const db = deletionDatabase();
  const h = createAccountHarness({ env: { ERASURE_LIST: undefined }, rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);
  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'deletion_unavailable');
  assert.equal(h.rpcCalls('mythseal_account_delete').length, 0, 'the account was not deleted');
  assert.equal(h.authGuard.inspect(`i:${await sha256Hex(D)}`), null, 'no intent was opened');
});

test('D5 / config W1: a Worker/Vault key mismatch is a 503 with an owner alert, not a step-up loop', async () => {
  const db = deletionDatabase({ vaultKey: `${KEYS.RPC_PROOF_KEY}\n` });
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);

  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'deletion_unavailable');
  assert.equal(db.receipts.size, 0);

  const counters = await createMythsealOps(h.env).counters();
  assert.equal(counters.alerts.deletionProofRejected, 1);
  assert.equal(counters.deletionIntents.open, 1);

  // The intent was released, so the same d can be retried at once with the same proof.
  const status = await h.send(`/api/v1/account/delete/status?d=${D}`);
  assert.deepEqual(await status.json(), { state: 'pending' });
  const retry = await deleteAccount(h, cookie);
  assert.equal(retry.status, 503);
  assert.equal((await retry.json()).error.code, 'deletion_unavailable');
});

test('D5: a privilege 42501 from Postgres is a 503 with its own alert; only the Worker\'s own check says step_up_required', async () => {
  const db = deletionDatabase({ failWith: { code: '42501', message: 'permission denied for table users' } });
  const h = createAccountHarness({ rpc: db.rpc });

  // Without any step-up proof the Worker itself answers 403 step_up_required.
  const noProof = await deleteAccount(h, h.cookie);
  assert.equal(noProof.status, 403);
  assert.equal((await noProof.json()).error.code, 'step_up_required');
  assert.equal(h.rpcCalls('mythseal_account_delete').length, 0);

  const cookie = await signedInWithStepUp(h);
  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'deletion_unavailable');
  const { alerts } = await createMythsealOps(h.env).counters();
  assert.equal(alerts.deletionRpcRefused, 1);
  assert.equal(alerts.deletionProofRejected, 0);
});

test('D4: a committed deletion whose RPC reply was lost still returns the receipt and writes the erasure entry', async () => {
  const db = deletionDatabase({ loseReply: true });
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);

  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { deleted: true, receipt: RECEIPT });
  const uidHash = await sha256Hex(USER.id);
  assert.equal(h.erasure.entries.get(uidHash)?.opts.expirationTtl, 10 * 24 * 60 * 60);
  assert.equal(h.authGuard.inspect(`i:${await sha256Hex(D)}`).size, 0, 'intent closed');
  assert.equal((await createMythsealOps(h.env).counters()).deletionIntents.open, 0);
});

test('D4: a failed erasure write keeps the intent; the status route finishes it once KV works', async () => {
  const db = deletionDatabase();
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);
  h.erasure.failing = true;

  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 200, 'the account is gone, so the player gets the receipt');
  assert.deepEqual(await res.json(), { deleted: true, receipt: RECEIPT });
  assert.equal(h.erasure.entries.size, 0);

  const ops = createMythsealOps(h.env);
  let counters = await ops.counters();
  assert.equal(counters.alerts.erasureWriteFailures, 1);
  assert.equal(counters.deletionIntents.open, 1);

  // While KV still fails, the status route answers and the intent (holding the uid) stays.
  const stillFailing = await h.send(`/api/v1/account/delete/status?d=${D}`);
  assert.deepEqual(await stillFailing.json(), { state: 'completed', receipt: RECEIPT });
  assert.equal((await ops.counters()).deletionIntents.open, 1);

  h.erasure.failing = false;
  const status = await h.send(`/api/v1/account/delete/status?d=${D}`);
  assert.deepEqual(await status.json(), { state: 'completed', receipt: RECEIPT });
  assert.equal(h.erasure.entries.has(await sha256Hex(USER.id)), true);
  counters = await ops.counters();
  assert.equal(counters.deletionIntents.open, 0);
  assert.equal(counters.alerts.deletionsRecovered, 1);
  assert.equal(counters.alerts.erasureWriteFailures, 2);
});

test('D4: the status route never closes an intent when ERASURE_LIST is unbound', async () => {
  const db = deletionDatabase();
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);
  h.erasure.failing = true;
  assert.equal((await deleteAccount(h, cookie)).status, 200);

  delete h.env.ERASURE_LIST;
  const status = await h.send(`/api/v1/account/delete/status?d=${D}`);
  assert.deepEqual(await status.json(), { state: 'completed', receipt: RECEIPT });
  const intent = await createMythsealOps(h.env).intent(await sha256Hex(D));
  assert.equal(intent.open, true);
  assert.equal(intent.intent.uid, USER.id);
});

test('D4: an intent still open after 7 days shows as stale, and MythsealOps.recoverIntent finishes it', async () => {
  const db = deletionDatabase();
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);
  h.erasure.failing = true;
  assert.equal((await deleteAccount(h, cookie)).status, 200);
  const reqHash = await sha256Hex(D);
  const ops = await opsFor(h, db);

  h.advanceMs(6 * DAY);
  assert.deepEqual((await ops.counters()).deletionIntents, { open: 1, stale: 0 });
  h.advanceMs(DAY);
  assert.deepEqual((await ops.counters()).deletionIntents, { open: 1, stale: 1 });
  const { intents } = await ops.staleIntents();
  assert.deepEqual(intents.map(row => [row.reqHash, row.ageDays]), [[reqHash, 7]]);
  assert.equal(JSON.stringify(intents).includes(USER.id), false, 'the stale list carries no uid');

  h.erasure.failing = false;
  assert.deepEqual(await ops.recoverIntent(reqHash), { state: 'recovered' });
  assert.equal(h.erasure.entries.has(await sha256Hex(USER.id)), true);
  assert.deepEqual((await ops.counters()).deletionIntents, { open: 0, stale: 0 });
  assert.deepEqual(await ops.recoverIntent(reqHash), { state: 'not_open' });
});

test('D4: recoverIntent leaves an uncommitted deletion pending; closeIntent clears it and its index row', async () => {
  const db = deletionDatabase({ failWith: { code: '57014', message: 'canceling statement due to statement timeout' } });
  const h = createAccountHarness({ rpc: db.rpc });
  const cookie = await signedInWithStepUp(h);
  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 503);
  assert.equal(h.rpcCalls('mythseal_deletion_status').length, 1, 'the receipt was checked before giving up');

  const reqHash = await sha256Hex(D);
  const ops = await opsFor(h, db);
  assert.deepEqual(await ops.recoverIntent(reqHash), { state: 'pending' });
  assert.equal(h.erasure.entries.size, 0);
  await ops.closeIntent(reqHash);
  assert.deepEqual((await ops.counters()).deletionIntents, { open: 0, stale: 0 });
});

test('D4: when the global intent index cannot be written, deletion fails closed and releases the intent', async () => {
  const inner = createInMemoryAuthGuardNamespace({}, { now: () => Date.UTC(2026, 11, 3, 18, 0, 0) });
  const namespace = {
    idFromName: name => inner.idFromName(name),
    get(id) {
      const object = inner.get(id);
      if (id !== 'global') return object;
      return {
        fetch: request => (new URL(request.url).pathname === '/global/intent-track'
          ? Promise.resolve(new Response('{}', { status: 500 }))
          : object.fetch(request)),
      };
    },
    inspect: name => inner.inspect(name),
  };
  const db = deletionDatabase();
  const h = createAccountHarness({ rpc: db.rpc, guardNamespace: namespace });
  const cookie = await signedInWithStepUp(h);
  const res = await deleteAccount(h, cookie);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'guard_unavailable');
  assert.equal(h.rpcCalls('mythseal_account_delete').length, 0);
  const intent = await createMythsealOps(h.env).intent(await sha256Hex(D));
  assert.equal(intent.intent.inFlight, false, 'released, so a retry is not blocked for 30 s');
});

test('production-shaped Worker: email sign-in and v1 backup keep working; Phase 3 routes fail closed with 503', async () => {
  const snapshotRow = { revision: 1, updatedAt: '2026-12-03T18:00:00Z', snapshot: null };
  const h = createAccountHarness({
    env: {
      AUTH_GUARD: undefined,
      ACCOUNT_SENSITIVE: undefined,
      PUBLIC_IP: undefined,
      AUTH_OTP_IP: undefined,
      AUTH_VERIFY_IP: undefined,
      MAILER: undefined,
      ERASURE_LIST: undefined,
      JOURNEY_V3_ENABLED: undefined,
      STEPUP_KEY: undefined,
      RPC_PROOF_KEY: undefined,
      EMAIL_HMAC_KEY: undefined,
      AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    },
    rpc: { mythseal_backup_read: async () => ({ data: snapshotRow, error: null }) },
  });
  const otp = await h.send('/api/v1/auth/otp', { method: 'POST', body: { email: USER.email } });
  assert.equal(otp.status, 200);
  const verify = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } });
  assert.equal(verify.status, 200);
  const read = await h.send('/api/v1/journey', { cookie: h.cookie, headers: { 'x-mythseal-account': USER.id } });
  assert.equal(read.status, 200);

  for (const [path, init] of [
    ['/api/v1/account/delete', { method: 'POST', body: { d: D, confirm: 'delete-account' } }],
    ['/api/v1/account/step-up/otp', { method: 'POST', body: { purpose: 'delete' } }],
    ['/api/v1/account/export', {}],
    [`/api/v1/account/delete/status?d=${D}`, {}],
  ]) {
    const res = await h.send(path, { cookie: h.cookie, ...init });
    assert.equal(res.status, 503, path);
  }
  assert.equal(h.rpcCalls('mythseal_account_delete').length, 0);
  assert.equal(h.rpcCalls('mythseal_backup_v3_read').length, 0);
  assert.equal(h.rpcCalls('mythseal_shelf_get').length, 0);
});
