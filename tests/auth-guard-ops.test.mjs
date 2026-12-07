// AuthGuard's owner-side state (account review D1, D4, S2): send refunds, named alert counters
// with read/ack, and the index of open deletion intents behind the 7-day stale alert.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALERT_KINDS,
  AuthGuardUnavailableError,
  ERASURE_LIST_TTL_SECONDS,
  completeErasureFromIntent,
  createAuthGuardClient,
  createInMemoryAuthGuardNamespace,
  createMythsealOps,
} from '../server/auth-guard.mjs';
import { computeStepUpCodeHmac, sha256Hex } from '../server/auth-proofs.mjs';

const DAY = 24 * 60 * 60 * 1000;
const UID = 'de73b050-00b6-4f47-966c-abcd00000011';
const KEY = 'mythseal-test-email-hmac-key-v1-do-not-use-in-prod';
const STEPUP_KEY = 'mythseal-test-stepup-key-v1-do-not-use-in-prod';

function setup({ start = Date.UTC(2026, 11, 3, 18, 0, 0), env: extra = {} } = {}) {
  let clock = start;
  const now = () => clock;
  const namespace = createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'free', ...extra }, { now });
  const env = { AUTH_GUARD: namespace, EMAIL_HMAC_KEY: KEY, ...extra };
  return { env, namespace, guard: createAuthGuardClient(env), now, advance: ms => { clock += ms; } };
}

test('step-up refund voids the undelivered code and returns its daily slot, keeping the cooldown', async () => {
  const { guard, advance } = setup();
  const hmacs = [];
  for (let i = 0; i < 5; i += 1) {
    const hmac = await computeStepUpCodeHmac(STEPUP_KEY, UID, 'delete', String(100000 + i));
    hmacs.push(hmac);
    assert.equal((await guard.issueStepUpCode(UID, 'delete', hmac)).allowed, true);
    if (i < 4) advance(61_000);
  }
  // The fifth code was never delivered.
  assert.deepEqual(await guard.refundStepUpCode(UID, hmacs[4]), { refunded: true });
  assert.equal((await guard.verifyStepUpCode(UID, 'delete', hmacs[4])).verified, false);
  // A refund for a code that is no longer the active one changes nothing.
  assert.deepEqual(await guard.refundStepUpCode(UID, hmacs[3]), { refunded: false });

  const tooSoon = await guard.issueStepUpCode(UID, 'delete', hmacs[0]);
  assert.equal(tooSoon.code, 'rate_limited');
  advance(61_000);
  assert.equal((await guard.issueStepUpCode(UID, 'delete', hmacs[0])).allowed, true, 'five delivered codes now, not six');
  advance(61_000);
  assert.equal((await guard.issueStepUpCode(UID, 'delete', hmacs[1])).code, 'step_up_budget');
});

test('global send refund removes exactly the refunded send', async () => {
  const { guard, advance } = setup();
  const first = await guard.consumeGlobalSend('stepup', '192.0.2.1');
  advance(1000);
  const second = await guard.consumeGlobalSend('stepup', '192.0.2.1');
  assert.ok(Number.isSafeInteger(first.at) && second.at === first.at + 1000);
  assert.deepEqual(await guard.refundGlobalSend('stepup', second.at), { refunded: true });
  assert.deepEqual(await guard.refundGlobalSend('stepup', second.at), { refunded: false });
  assert.deepEqual(await guard.refundGlobalSend('signin', first.at), { refunded: false }, 'kind must match');
  const counters = await guard.counters();
  assert.equal(counters.sendsLastDay, 1);
  assert.equal(counters.stepUpLastDay, 1);
});

test('alert counters: every kind has a counter, unknown kinds are refused, ack subtracts and keeps later events', async () => {
  const { guard, env } = setup();
  for (const kind of Object.keys(ALERT_KINDS)) assert.deepEqual(await guard.recordAlert(kind), { ok: true });
  const unknown = await guard.recordAlert('anything_else');
  assert.equal(unknown.ok, false);

  const read = await guard.counters();
  for (const counter of Object.values(ALERT_KINDS)) assert.equal(read.alerts[counter], 1, counter);
  assert.equal(read.alerts.globalBudgetTrips, 0);

  await guard.recordAlert('address_lockout');
  const acked = await createMythsealOps(env).ackAlerts(read.alerts);
  assert.equal(acked.ok, true);
  assert.equal(acked.alerts.addressLockouts, 1, 'the lockout after the read is kept');
  assert.equal(Object.values(acked.alerts).reduce((a, b) => a + b, 0), 1);
  assert.equal((await guard.ackAlerts('nope')).ok, false);
});

test('open deletion intents are indexed; stale at 7 days; gone when closed or after 30 days', async () => {
  const { guard, env, namespace, advance } = setup();
  const reqA = await sha256Hex('request-a-0123456789ab');
  const reqB = await sha256Hex('request-b-0123456789ab');
  assert.equal((await guard.openDeletionIntent({ uid: UID, reqHash: reqA, platform: 'web', method: 'email_code' })).ok, true);
  advance(3 * DAY);
  assert.equal((await guard.openDeletionIntent({ uid: UID, reqHash: reqB, platform: 'web', method: 'email_code' })).ok, true);
  // Resuming keeps the first opening time.
  await guard.releaseDeletionIntent(reqA);
  assert.equal((await guard.openDeletionIntent({ uid: UID, reqHash: reqA, platform: 'web', method: 'email_code' })).resumed, true);

  advance(4 * DAY);
  assert.deepEqual((await guard.counters()).deletionIntents, { open: 2, stale: 1 });
  const stale = await guard.staleDeletionIntents();
  assert.deepEqual(stale.intents.map(row => [row.reqHash, row.ageDays]), [[reqA, 7]]);

  await guard.closeDeletionIntent(reqA);
  assert.deepEqual((await guard.counters()).deletionIntents, { open: 1, stale: 0 });

  advance(22 * DAY); // reqB is 26 days old
  assert.deepEqual((await guard.counters()).deletionIntents, { open: 1, stale: 1 });
  advance(4 * DAY); // 30 days
  assert.deepEqual((await guard.counters()).deletionIntents, { open: 0, stale: 0 }, 'expired with the intent at 30 days');
  await namespace.triggerAllAlarms();
  assert.equal((await createMythsealOps(env).intent(reqB)).open, false);
});

test('an intent whose index row cannot be written is released and the open call fails closed', async () => {
  const inner = setup();
  const namespace = {
    idFromName: name => inner.namespace.idFromName(name),
    get(id) {
      const object = inner.namespace.get(id);
      if (id !== 'global') return object;
      return { fetch: () => Promise.resolve(new Response('{}', { status: 503 })) };
    },
  };
  const guard = createAuthGuardClient({ AUTH_GUARD: namespace, EMAIL_HMAC_KEY: KEY });
  const reqHash = await sha256Hex('request-c-0123456789ab');
  await assert.rejects(
    guard.openDeletionIntent({ uid: UID, reqHash, platform: 'web', method: 'email_code' }),
    error => error instanceof AuthGuardUnavailableError,
  );
  const status = await inner.guard.getDeletionIntent(reqHash);
  assert.equal(status.open, true);
  assert.equal(status.intent.inFlight, false);
});

test('completeErasureFromIntent writes sha256(uid) for 10 days, then closes; it never closes without a written entry', async () => {
  const { guard, env } = setup();
  const reqHash = await sha256Hex('request-d-0123456789ab');
  await guard.openDeletionIntent({ uid: UID, reqHash, platform: 'ios', method: 'device_presence' });

  assert.deepEqual(await completeErasureFromIntent({ guard, env, reqHash }), { state: 'erasure_unavailable' });
  const failing = { put: async () => { throw new Error('KV down'); } };
  assert.deepEqual(await completeErasureFromIntent({ guard, env: { ...env, ERASURE_LIST: failing }, reqHash }), { state: 'erasure_failed' });
  assert.equal((await guard.getDeletionIntent(reqHash)).open, true);

  const written = new Map();
  const kv = { put: async (key, value, opts) => { written.set(key, { value, opts }); } };
  const nowMs = Date.UTC(2026, 11, 7, 9, 0, 0);
  assert.deepEqual(await completeErasureFromIntent({ guard, env: { ...env, ERASURE_LIST: kv }, reqHash, nowMs }), { state: 'recovered' });
  assert.deepEqual(written.get(await sha256Hex(UID)), { value: '2026-12-07', opts: { expirationTtl: ERASURE_LIST_TTL_SECONDS } });
  assert.equal((await guard.getDeletionIntent(reqHash)).open, false);
  assert.deepEqual(await completeErasureFromIntent({ guard, env: { ...env, ERASURE_LIST: kv }, reqHash }), { state: 'not_open' });

  const { alerts, deletionIntents } = await guard.counters();
  assert.equal(alerts.erasureWriteFailures, 1);
  assert.equal(alerts.deletionsRecovered, 1);
  assert.deepEqual(deletionIntents, { open: 0, stale: 0 });
});

test('MythsealOps.recoverIntent checks the receipt first and only then finishes the erasure', async () => {
  const { guard, env } = setup();
  const reqHash = await sha256Hex('request-e-0123456789ab');
  await guard.openDeletionIntent({ uid: UID, reqHash, platform: 'web', method: 'email_code' });
  let completed = false;
  const written = new Map();
  const ops = createMythsealOps(
    { ...env, SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', ERASURE_LIST: { put: async key => { written.set(key, true); } } },
    { createClient: () => ({ rpc: async (name, params) => (name === 'mythseal_deletion_status' && params.p_request_hash === reqHash
      ? { data: { completed, receipt: completed ? 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' : null }, error: null }
      : { data: null, error: { message: 'unexpected' } }) }) },
  );
  assert.deepEqual(await ops.recoverIntent(reqHash), { state: 'pending' });
  assert.equal(written.size, 0);
  completed = true;
  assert.deepEqual(await ops.recoverIntent(reqHash), { state: 'recovered' });
  assert.equal(written.has(await sha256Hex(UID)), true);
  await assert.rejects(ops.recoverIntent('xyz'), /Invalid request hash/);
});
