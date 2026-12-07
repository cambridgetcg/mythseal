// Account review D1: step-up codes reach the player through the real mailer Worker, and a send
// that fails gives back the player's daily code and the global budget.

import assert from 'node:assert/strict';
import test from 'node:test';

import mailerWorker from '../server/mailer-worker.mjs';
import { createMythsealOps } from '../server/auth-guard.mjs';
import { USER, createAccountHarness } from './support/account-harness.mjs';
import { TEST_MAILER_ENV, defaultExportMailerBinding } from './support/mailer-binding.mjs';

const MINUTE = 60_000;

function codeFromResendBody(body) {
  return /六位確認碼：(\d{6})/.exec(body.text)?.[1] ?? null;
}

test('the mailer Worker exports only fetch, so the apex must never call an RPC method on MAILER', () => {
  assert.deepEqual(Object.keys(mailerWorker), ['fetch']);
});

test('D1: the real mailer default export, bound like workerd binds it, delivers the step-up code end to end', async () => {
  const rpcCalls = [];
  const resend = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    resend.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ id: 're_test' }), { status: 200 });
  };
  try {
    const sent = [];
    const binding = defaultExportMailerBinding({ env: TEST_MAILER_ENV, sent, rpcCalls });
    // Every property of a service binding looks callable; that is what broke D1.
    assert.equal(typeof binding.sendStepUpCode, 'function');
    await assert.rejects(binding.sendStepUpCode({}), /does not implement the method "sendStepUpCode"/);
    rpcCalls.length = 0;

    const h = createAccountHarness({ env: { MAILER: binding } });
    const res = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { sent: true, retryAfter: 60 });
    assert.deepEqual(rpcCalls, [], 'the apex called no RPC method on MAILER');

    assert.equal(resend.length, 1);
    assert.equal(resend[0].url, 'https://api.resend.com/emails');
    assert.equal(resend[0].headers.Authorization, `Bearer ${TEST_MAILER_ENV.RESEND_SEND_KEY}`);
    assert.deepEqual(resend[0].body.to, [USER.email]);
    const code = codeFromResendBody(resend[0].body);
    assert.match(code, /^\d{6}$/);
    assert.equal(sent[0].code, code);

    const verified = await h.send('/api/v1/account/step-up/verify', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete', code } });
    assert.equal(verified.status, 200);
    assert.equal((await verified.json()).stepUp.purpose, 'delete');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('D1: failed sends refund the player\'s 5/day codes and the global budget, void the undelivered code and alert the owner', async () => {
  const h = createAccountHarness();
  h.mailer.upstream.status = 502;

  for (let i = 0; i < 6; i += 1) {
    if (i) h.advanceMs(61_000);
    const res = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
    assert.equal(res.status, 503, `attempt ${i + 1}`);
    assert.equal((await res.json()).error.code, 'email_unavailable');
  }
  assert.equal(h.mailer.sent.length, 0);

  // The code the mailer tried to send was never delivered, so it no longer verifies.
  const undelivered = codeFromResendBody(h.mailer.upstream.requests.at(-1).body);
  const stale = await h.send('/api/v1/account/step-up/verify', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete', code: undelivered } });
  assert.equal(stale.status, 400);
  assert.equal((await stale.json()).error.code, 'invalid_code');

  // The 60 s resend cooldown still applies after a failure.
  h.mailer.upstream.status = 200;
  const tooSoon = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
  assert.equal(tooSoon.status, 429);
  assert.equal((await tooSoon.json()).error.code, 'rate_limited');

  // Six failures did not spend the 5/day budget: the mailer recovers and the code works.
  h.advanceMs(61_000);
  const ok = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
  assert.equal(ok.status, 200);
  const code = h.mailer.sent.at(-1).code;
  const verified = await h.send('/api/v1/account/step-up/verify', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete', code } });
  assert.equal(verified.status, 200);

  const counters = await createMythsealOps(h.env).counters();
  assert.equal(counters.stepUpLastDay, 1, 'only the delivered send counts against the global budget');
  assert.equal(counters.sendsLastDay, 1);
  assert.equal(counters.alerts.stepUpMailFailures, 6);
});

test('D1: a mailer that throws (network) is refunded the same way', async () => {
  const h = createAccountHarness();
  h.mailer.upstream.throws = true;
  const res = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'email_unavailable');
  const counters = await createMythsealOps(h.env).counters();
  assert.equal(counters.stepUpLastDay, 0);
  assert.equal(counters.alerts.stepUpMailFailures, 1);
});

test('D1: a global-budget refusal gives the player\'s daily code back', async () => {
  // One send an hour in total: the first step-up spends it, the next five are refused.
  const h = createAccountHarness({ env: { AUTH_GUARD_HOURLY_LIMIT: '1', AUTH_GUARD_DAILY_LIMIT: '100' } });
  const first = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
  assert.equal(first.status, 200);
  for (let i = 0; i < 5; i += 1) {
    h.advanceMs(61_000);
    const refused = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
    assert.equal(refused.status, 503);
    assert.equal((await refused.json()).error.code, 'email_unavailable');
  }
  // Without the refund these five would have used the player's whole 5/day budget.
  h.advanceMs(60 * MINUTE);
  const again = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
  assert.equal(again.status, 200);
  assert.equal(h.mailer.sent.length, 2);
  assert.equal((await createMythsealOps(h.env).counters()).alerts.globalBudgetTrips, 5);
});

test('D1: MAILER missing or without fetch fails closed with email_unavailable and spends nothing', async () => {
  for (const MAILER of [undefined, { sendStepUpCode: async () => ({ ok: true }) }]) {
    const h = createAccountHarness({ env: { MAILER } });
    const res = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie: h.cookie, body: { purpose: 'delete' } });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, 'email_unavailable');
    assert.equal((await createMythsealOps(h.env).counters()).stepUpLastDay, 0);
  }
});
