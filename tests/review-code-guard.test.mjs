// Account review S1 and Supabase configuration check W6: the OD9(b) fixed App Review code is
// guarded by AuthGuard (wrong codes counted across every IP, a lockout, owner alerts, no
// sign-in at all without AuthGuard), and a misconfigured review path (a REVIEW_CODE_HMAC left
// stale by an EMAIL_HMAC_KEY rotation, missing secrets, a review user whose password does not
// match) fails closed and shows up in MythsealOps.configCheck instead of failing silently.

import assert from 'node:assert/strict';
import test from 'node:test';

import { MythsealOps } from '../server/account-api.mjs';
import {
  AUTH_GUARD_DEFAULTS,
  computeReviewKeyCheck,
  formatReviewCodeSecret,
  reviewPathConfig,
} from '../server/auth-guard.mjs';
import { computeReviewCodeHmac } from '../server/auth-proofs.mjs';
import { KEYS, USER, createAccountHarness } from './support/account-harness.mjs';

const REVIEW_EMAIL = 'review-bot@example.invalid';
const REVIEW_CODE = '482913';
const REVIEW_PASSWORD = 'review-password-for-tests-only';
const MAX = AUTH_GUARD_DEFAULTS.reviewMaxWrongCodes;

async function reviewEnv({ code = REVIEW_CODE, key = KEYS.EMAIL_HMAC_KEY, withKeyCheck = true, ...extra } = {}) {
  return {
    REVIEW_EMAIL,
    REVIEW_CODE_HMAC: withKeyCheck ? await formatReviewCodeSecret(key, REVIEW_EMAIL, code) : await computeReviewCodeHmac(key, REVIEW_EMAIL, code),
    REVIEW_PASSWORD,
    ...extra,
  };
}

function reviewHarness(env, options = {}) {
  const h = createAccountHarness({
    env,
    auth: {
      signInWithPassword: async value => {
        h.calls.push(['signInWithPassword', value.email]);
        return { data: { user: USER, session: { access_token: h.defaultAccess, refresh_token: 'refresh_token_1' } }, error: null };
      },
      ...options.auth,
    },
  });
  h.verify = (token, ip = '192.0.2.10') => h.send('/api/v1/auth/verify', { method: 'POST', ip, body: { email: REVIEW_EMAIL, token } });
  h.otp = (email = REVIEW_EMAIL, ip = '192.0.2.10') => h.send('/api/v1/auth/otp', { method: 'POST', ip, body: { email } });
  h.passwordSignIns = () => h.calls.filter(call => call[0] === 'signInWithPassword').length;
  h.otpSends = () => h.calls.filter(call => call[0] === 'signInWithOtp').length;
  h.alerts = async () => (await new MythsealOps({}, h.env).counters()).alerts;
  return h;
}

test(`S1: ${MAX} wrong review codes from ${MAX} different IPs close the review path for everyone, and alert`, async () => {
  const h = reviewHarness(await reviewEnv());
  for (let i = 0; i < MAX; i += 1) {
    const res = await h.verify(String(100000 + i), `2001:db8:${i}::1`);
    assert.equal(res.status, i === MAX - 1 ? 429 : 400, `attempt ${i + 1}`);
  }
  // Even the right code is refused now, from a fresh IP, and never reaches Supabase.
  const right = await h.verify(REVIEW_CODE, '198.51.100.77');
  assert.equal(right.status, 429);
  assert.equal((await right.json()).error.code, 'code_window_closed');
  assert.equal(h.passwordSignIns(), 0);

  const alerts = await h.alerts();
  assert.equal(alerts.reviewCodeFailures, MAX);
  assert.equal(alerts.reviewLockouts, 1);

  // The window is 24 h, and asking for another email code does not reopen it.
  assert.equal((await h.otp()).status, 200);
  assert.equal((await h.verify(REVIEW_CODE)).status, 429);
  h.advanceMs(AUTH_GUARD_DEFAULTS.reviewWindowMs + 1000);
  assert.equal((await h.verify(REVIEW_CODE)).status, 200);
  assert.equal(h.passwordSignIns(), 1);
});

test('S1: a correct code gives its slot back; a rotated code starts a fresh window', async () => {
  const h = reviewHarness(await reviewEnv());
  for (let i = 0; i < MAX - 1; i += 1) assert.equal((await h.verify(String(200000 + i))).status, 400);
  assert.equal((await h.verify(REVIEW_CODE)).status, 200, 'the reviewer still gets in');
  assert.equal((await h.verify('299999')).status, 429, 'the last wrong code closes the window');

  // The owner rotates the code: a new value, a new window.
  Object.assign(h.env, await reviewEnv({ code: '135790' }));
  assert.equal((await h.verify('135790')).status, 200);
});

test('S1: the review address gets the same OTP cooldown as any address, and no email is sent', async () => {
  const h = reviewHarness(await reviewEnv());
  const first = await h.otp();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { sent: true });
  const again = await h.otp();
  const ordinaryFirst = await h.otp('someone@example.com');
  const ordinaryAgain = await h.otp('someone@example.com');
  assert.equal(ordinaryFirst.status, 200);
  assert.equal(again.status, ordinaryAgain.status);
  assert.deepEqual(await again.json(), await ordinaryAgain.json());
  assert.equal(h.otpSends(), 1, 'only the ordinary address got real mail');
});

test('S1: without AuthGuard the review path refuses to run; ordinary sign-in is unaffected', async () => {
  const h = reviewHarness({ ...(await reviewEnv()), AUTH_GUARD: undefined });
  for (const res of [await h.otp(), await h.verify(REVIEW_CODE)]) {
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, 'guard_unavailable');
  }
  assert.equal(h.passwordSignIns(), 0);
  assert.equal((await h.otp('someone@example.com')).status, 200);
});

test('W6: a REVIEW_CODE_HMAC left behind by an EMAIL_HMAC_KEY rotation fails closed, alerts, and never sends real mail', async () => {
  const stale = await reviewEnv({ key: 'mythseal-old-email-hmac-key-before-rotation' });
  const h = reviewHarness(stale);
  assert.equal((await reviewPathConfig(h.env)).state, 'stale');
  for (const res of [await h.otp(), await h.verify(REVIEW_CODE)]) {
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, 'email_unavailable');
  }
  assert.equal(h.otpSends(), 0);
  assert.equal(h.passwordSignIns(), 0);
  assert.equal((await h.alerts()).reviewConfigInvalid, 2);

  const report = await new MythsealOps({}, h.env).configCheck();
  assert.equal(report.review.state, 'stale');
  assert.ok(report.problems.some(problem => problem.startsWith('review_code_stale')));
});

test('W6: incomplete or malformed review secrets fail closed for the review address instead of mailing it', async () => {
  const complete = await reviewEnv();
  for (const [label, env, state] of [
    ['no password', { REVIEW_EMAIL, REVIEW_CODE_HMAC: complete.REVIEW_CODE_HMAC }, 'incomplete'],
    ['no code', { REVIEW_EMAIL, REVIEW_PASSWORD }, 'incomplete'],
    ['bad code value', { ...complete, REVIEW_CODE_HMAC: 'not-hex' }, 'malformed'],
  ]) {
    const h = reviewHarness(env);
    assert.equal((await reviewPathConfig(h.env)).state, state, label);
    const res = await h.otp();
    assert.equal(res.status, 503, label);
    assert.equal((await res.json()).error.code, 'email_unavailable', label);
    assert.equal(h.otpSends(), 0, label);
  }
});

test('W6: the older bare-hex REVIEW_CODE_HMAC still works but is reported as unverifiable', async () => {
  const h = reviewHarness(await reviewEnv({ withKeyCheck: false }));
  assert.equal((await h.verify(REVIEW_CODE)).status, 200);
  const report = await new MythsealOps({}, h.env).configCheck();
  assert.equal(report.review.state, 'unverified');
  assert.ok(report.problems.some(problem => problem.startsWith('review_code_unverified')));
});

test('W6: a right code with a REVIEW_PASSWORD that does not match the review user is an owner alert, not "wrong code"', async () => {
  const h = reviewHarness(await reviewEnv(), {
    auth: { signInWithPassword: async () => ({ data: null, error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } }) },
  });
  const res = await h.verify(REVIEW_CODE);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'email_unavailable');
  const alerts = await h.alerts();
  assert.equal(alerts.reviewConfigInvalid, 1);
  assert.equal(alerts.reviewCodeFailures, 0);
});

test('W6: configCheck needs no binding, names what is missing, reports a locked window, and returns no secret', async () => {
  // Production today: no AuthGuard, no review secrets.
  const production = await new MythsealOps({}, {
    APP_ORIGIN: 'https://mythseal.com',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
  }).configCheck();
  assert.equal(production.emailSignIn.enabled, true);
  assert.deepEqual(production.accountFeatures, { deletion: false, sessions: false, export: false, shelf: false, tradingPost: false });
  assert.deepEqual(production.featureGaps.tradingPost, ['MARKET_BETA_ENABLED', 'HYPERDRIVE']);
  assert.equal(production.review.state, 'off');
  assert.ok(production.problems.some(problem => problem.startsWith('deletion_off: missing ') && problem.includes('AUTH_GUARD')));
  // Closed on purpose until the owner opens it, so it is not a problem.
  assert.ok(!production.problems.some(problem => problem.startsWith('tradingPost')));

  const h = reviewHarness(await reviewEnv());
  const ready = await new MythsealOps({}, h.env).configCheck();
  assert.equal(ready.review.state, 'ready');
  assert.deepEqual(ready.review.window, { closed: false, wrongCodes: 0, remaining: MAX });
  for (let i = 0; i < MAX; i += 1) await h.verify(String(300000 + i));
  const locked = await new MythsealOps({}, h.env).configCheck();
  assert.equal(locked.review.window.closed, true);
  assert.ok(locked.problems.some(problem => problem.startsWith('review_locked')));

  const text = JSON.stringify(locked);
  for (const secret of [REVIEW_PASSWORD, KEYS.EMAIL_HMAC_KEY, KEYS.STEPUP_KEY, KEYS.RPC_PROOF_KEY, h.env.REVIEW_CODE_HMAC, await computeReviewKeyCheck(KEYS.EMAIL_HMAC_KEY), REVIEW_EMAIL]) {
    assert.equal(text.includes(secret), false, 'configCheck never echoes a secret');
  }
});
