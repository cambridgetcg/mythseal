// Account review S2: AuthGuard's owner alerts are readable and acknowledgeable through the
// apex's MythsealOps named entrypoint, and review-code failures are counted.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { MythsealOps } from '../server/account-api.mjs';
import { ALERT_KINDS, createInMemoryAuthGuardNamespace, createMythsealOps } from '../server/auth-guard.mjs';
import { computeReviewCodeHmac } from '../server/auth-proofs.mjs';
import { KEYS, USER, createAccountHarness } from './support/account-harness.mjs';

test('S2: MythsealOps is a named entrypoint whose counters and acks cover lockouts, budget trips and review sign-ins', async () => {
  assert.equal(typeof MythsealOps, 'function');
  for (const method of ['counters', 'ackAlerts', 'staleIntents', 'recoverIntent', 'diskUsage', 'intent', 'closeIntent', 'configCheck']) {
    assert.equal(typeof MythsealOps.prototype[method], 'function', method);
  }

  const reviewEmail = 'review-bot@example.invalid';
  const h = createAccountHarness({
    env: {
      AUTH_GUARD_HOURLY_LIMIT: '3',
      REVIEW_EMAIL: reviewEmail,
      REVIEW_CODE_HMAC: await computeReviewCodeHmac(KEYS.EMAIL_HMAC_KEY, reviewEmail, '482913'),
      REVIEW_PASSWORD: 'review-password-for-tests-only',
    },
    auth: { verifyOtp: async () => ({ data: null, error: { status: 400, message: 'invalid' } }) },
  });

  // Review sign-in failures and successes.
  for (const token of ['000000', '111111']) {
    assert.equal((await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: reviewEmail, token } })).status, 400);
  }
  assert.equal((await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: reviewEmail, token: '482913' } })).status, 200);
  // An unknown-device lockout (8 wrong codes).
  for (let i = 0; i < 8; i += 1) {
    await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '999999' } });
  }
  // A global budget trip: the sign-in share of 3/h is 2.
  for (let i = 0; i < 3; i += 1) {
    await h.send('/api/v1/auth/otp', { method: 'POST', ip: `192.0.2.${i + 1}`, body: { email: `p${i}@example.com` } });
  }

  const ops = new MythsealOps({}, h.env);
  const first = await ops.counters();
  assert.equal(first.alerts.reviewCodeFailures, 2);
  assert.equal(first.alerts.reviewSignIns, 1);
  assert.equal(first.alerts.addressLockouts, 1);
  assert.equal(first.alerts.globalBudgetTrips, 1);
  assert.deepEqual(first.deletionIntents, { open: 0, stale: 0 });

  // A new event after the read survives the ack of what was read.
  await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: reviewEmail, token: '222222' } });
  const acked = await ops.ackAlerts(first.alerts);
  assert.equal(acked.ok, true);
  const after = await ops.counters();
  assert.equal(after.alerts.reviewCodeFailures, 1);
  assert.equal(after.alerts.reviewSignIns, 0);
  assert.equal(after.alerts.addressLockouts, 0);
  assert.equal(after.alerts.globalBudgetTrips, 0);
});

test('S2: every alert kind the apex records is a known counter, and unknown kinds are refused', async () => {
  const guard = createInMemoryAuthGuardNamespace();
  const env = { AUTH_GUARD: guard, EMAIL_HMAC_KEY: KEYS.EMAIL_HMAC_KEY };
  const source = await readFile(new URL('../server/account-api.mjs', import.meta.url), 'utf8');
  const recorded = new Set([...source.matchAll(/recordAlert\(\s*'([a-z_]+)'/g)].map(match => match[1]));
  for (const match of source.matchAll(/'(deletion_proof_rejected|deletion_rpc_refused)'/g)) recorded.add(match[1]);
  for (const kind of recorded) assert.ok(Object.prototype.hasOwnProperty.call(ALERT_KINDS, kind), kind);

  const response = await guard.get('global').fetch(new Request('https://auth-guard.internal/global/record-alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'made_up' }),
  }));
  assert.equal(response.status, 400);
  const counters = await createMythsealOps(env).counters();
  assert.equal(Object.values(counters.alerts).every(value => value === 0), true);
});

test('S2: MythsealOps fails closed without AUTH_GUARD (production today binds none)', async () => {
  const ops = new MythsealOps({}, { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' });
  await assert.rejects(ops.counters(), { code: 'guard_unavailable' });
  await assert.rejects(ops.staleIntents(), { code: 'guard_unavailable' });
  await assert.rejects(ops.recoverIntent('not-a-hash'), /Invalid request hash/);
});
