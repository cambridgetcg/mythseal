import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createAccountHandler } from '../server/account-api.mjs';
import {
  base64UrlEncode,
  computeReviewCodeHmac,
  mintRpcDeletionProof,
  mintStepUpProof,
  normalizeIpBucket,
  sha256Hex,
  verifyRpcDeletionProof,
  verifyStepUpProof,
} from '../server/auth-proofs.mjs';
import {
  createInMemoryAuthGuardNamespace,
  createMythsealOps,
} from '../server/auth-guard.mjs';
import { ALLOWED_APEX_SECRETS, RELEASE_FENCE_COMMIT, runDeploy } from '../tools/deploy.mjs';
import { buildErasureSql, parseErasureKeys, runErasureReapply } from '../tools/erasure-reapply.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createMailerBinding } from './support/mailer-binding.mjs';

const ORIGIN = 'https://mythseal.com';
const USER = {
  id: 'de73b050-00b6-4f47-966c-abcd00000011',
  email: 'player@example.com',
  created_at: '2026-09-01T00:00:00Z',
};
const SID = '11111111-2222-4333-8444-555555555555';
const KEYS = {
  STEPUP_KEY: 'mythseal-test-stepup-key-v1-do-not-use-in-prod',
  RPC_PROOF_KEY: 'mythseal-test-rpc-proof-key-v1-do-not-use-in-prod',
  EMAIL_HMAC_KEY: 'mythseal-test-email-hmac-key-v1-do-not-use-in-prod',
};

function makeFakeJwt({ sub = USER.id, session_id = SID, exp = Math.floor(Date.now() / 1000) + 3600 } = {}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id, exp }));
  return `${header}.${payload}.signature_placeholder`;
}

function makeSnapshotV3() {
  return createSnapshot(createProfile({ now: '2026-12-03T12:00:00Z' }));
}

function extractCookieValue(setCookies, name) {
  for (const header of setCookies) {
    if (header.startsWith(`${name}=`)) {
      return header.slice(name.length + 1).split(';')[0];
    }
  }
  return null;
}

function createHarness({ nowMs = Date.UTC(2026, 11, 3, 18, 0, 0), envOverrides = {}, authOverrides = {}, rpcImpl, authGuardTimeoutMs = 2000 } = {}) {
  let clock = nowMs;
  const now = () => clock;
  const advanceMs = delta => { clock += delta; };

  const calls = [];
  const mailer = createMailerBinding();
  const mailSent = mailer.sent;
  const erasureKv = new Map();
  const guardEnv = { AUTH_GUARD_PLAN: 'free', ...envOverrides };
  const authGuard = createInMemoryAuthGuardNamespace(guardEnv, { now });

  const defaultAccess = makeFakeJwt({ exp: Math.floor(clock / 1000) + 3600 });
  const defaultSession = { access_token: defaultAccess, refresh_token: 'refresh_token_1' };

  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => {
      calls.push(['setSession', value]);
      return { data: { session: { access_token: value.access_token, refresh_token: value.refresh_token } }, error: null };
    },
    refreshSession: async value => {
      calls.push(['refreshSession', value]);
      const freshAccess = makeFakeJwt({ exp: Math.floor(clock / 1000) + 3600 });
      return { data: { session: { access_token: freshAccess, refresh_token: 'rotated_refresh_2' } }, error: null };
    },
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async value => { calls.push(['signInWithOtp', value]); return { data: {}, error: null }; },
    verifyOtp: async value => { calls.push(['verifyOtp', value]); return { data: { user: USER, session: defaultSession }, error: null }; },
    signInWithPassword: async value => { calls.push(['signInWithPassword', value]); return { data: { user: USER, session: defaultSession }, error: null }; },
    signOut: async value => { calls.push(['signOut', value]); return { error: null }; },
    ...authOverrides,
  };

  const rpc = rpcImpl ?? (async (name, params) => {
    calls.push(['rpc', name, params]);
    if (name === 'mythseal_health') return { data: { ok: true }, error: null };
    if (name === 'mythseal_db_usage') return { data: { percent: 12 }, error: null };
    if (name === 'mythseal_account_delete') return { data: { deleted: true, receipt: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }, error: null };
    if (name === 'mythseal_deletion_status') return { data: { completed: false, receipt: null }, error: null };
    return { data: { revision: 1, updatedAt: '2026-12-03T18:00:00Z', snapshot: makeSnapshotV3() }, error: null };
  });

  const handle = createAccountHandler({
    createClient: () => ({ auth, rpc }),
    now,
    authGuardTimeoutMs,
  });

  const env = {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://staging.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    AUTH_OTP_IP: { limit: async v => { calls.push(['limit:otp', v]); return { success: true }; } },
    AUTH_VERIFY_IP: { limit: async v => { calls.push(['limit:verify', v]); return { success: true }; } },
    BACKUP_RATE_LIMIT: { limit: async v => { calls.push(['limit:backup', v]); return { success: true }; } },
    ACCOUNT_SENSITIVE: { limit: async v => { calls.push(['limit:sensitive', v]); return { success: true }; } },
    PUBLIC_IP: { limit: async v => { calls.push(['limit:public', v]); return { success: true }; } },
    AUTH_GUARD: authGuard,
    MAILER: mailer.binding,
    ERASURE_LIST: {
      async put(key, value, opts) {
        erasureKv.set(key, { value, opts });
      },
    },
    ...KEYS,
    ...envOverrides,
  };

  const send = (path, { method = 'GET', body, cookie = '', ip = '192.0.2.10', headers = {} } = {}) => handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        'cf-connecting-ip': ip,
        ...(body !== undefined ? { 'content-type': 'application/json', origin: ORIGIN } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    env,
  );

  return { send, env, calls, mailSent, mailer, erasureKv, authGuard, advanceMs, now, defaultAccess };
}

test('contract vectors: tests/contracts/auth-proof-vectors.json match Worker verifiers and IP bucketing', async () => {
  const vectors = JSON.parse(await readFile(new URL('./contracts/auth-proof-vectors.json', import.meta.url), 'utf8'));

  for (const c of vectors.stepUpCases) {
    const res = await verifyStepUpProof(vectors.keys.stepUpKey, c.proof, {
      uid: c.uid,
      sid: c.sid,
      requiredPurpose: c.requiredPurpose,
      nowSeconds: c.now,
    });
    assert.equal(res.valid, c.expectValid, c.name);
    if (c.reason) assert.equal(res.reason, c.reason, c.name);
  }

  for (const c of vectors.rpcProofCases) {
    const res = await verifyRpcDeletionProof(vectors.keys.rpcProofKey, c.proof, {
      nowSeconds: c.now,
    });
    assert.equal(res.valid, c.expectValid, c.name);
    if (c.expectValid) {
      assert.equal(res.claim.platform, c.expectedPlatform, c.name);
      assert.equal(res.claim.method, c.expectedMethod, c.name);
    }
  }

  for (const entry of vectors.ipBuckets) {
    assert.equal(normalizeIpBucket(entry.input), entry.expected, entry.input);
  }

  const reviewHmac = await computeReviewCodeHmac(
    vectors.keys.emailHmacKey,
    vectors.reviewCode.email,
    vectors.reviewCode.code,
  );
  assert.equal(reviewHmac, vectors.reviewCode.hmac);
});

test('Phase 2: GET /api/v1/health uses PUBLIC_IP with IPv6 /64 bucketing and caches 30s when healthy', async () => {
  const h = createHarness();
  const ok = await h.send('/api/v1/health', { ip: '2001:db8:85a3:1:aaaa:bbbb:cccc:dddd' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
  assert.equal(ok.headers.get('cache-control'), 'public, max-age=30');
  assert.deepEqual(h.calls[0], ['limit:public', { key: 'public:2001:0db8:85a3:0001::/64' }]);

  const down = createHarness({ rpcImpl: async () => ({ data: null, error: { message: 'db down' } }) });
  const bad = await down.send('/api/v1/health');
  assert.equal(bad.status, 503);
  assert.deepEqual(await bad.json(), { ok: false });
  assert.match(bad.headers.get('cache-control'), /no-store/);
});

test('Phase 2: split AUTH_OTP_IP and AUTH_VERIFY_IP isolate mistyped verifies from OTP requests', async () => {
  const h = createHarness({
    envOverrides: {
      AUTH_VERIFY_IP: { limit: async () => ({ success: false }) },
    },
  });
  const otp = await h.send('/api/v1/auth/otp', { method: 'POST', body: { email: USER.email } });
  assert.equal(otp.status, 200);
  const verify = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } });
  assert.equal(verify.status, 429);
  assert.equal((await verify.json()).error.code, 'rate_limited');
});

test('Phase 2: refresh margin returns 401 session_refresh_required without mutating cookies; GET /api/v1/account refreshes ahead', async () => {
  const h = createHarness();
  const nearExpiryJwt = makeFakeJwt({ exp: Math.floor(h.now() / 1000) + 120 });
  const cookie = `__Host-mythseal-access=${nearExpiryJwt}; __Host-mythseal-refresh=refresh_token_1`;

  // Write with Mythseal-Client header returns retryable 401 session_refresh_required without touching tokens.
  const putRes = await h.send('/api/v3/journey', {
    method: 'PUT',
    cookie,
    headers: { 'x-mythseal-account': USER.id, 'mythseal-client': 'web/0.7.0' },
    body: { expectedRevision: 0, snapshot: makeSnapshotV3() },
  });
  assert.equal(putRes.status, 401);
  assert.equal((await putRes.json()).error.code, 'session_refresh_required');
  assert.equal(putRes.headers.get('set-cookie'), null);
  assert.equal(h.calls.some(c => c[0] === 'setSession'), false);

  // Client then calls GET /api/v1/account with Mythseal-Client -> refreshes ahead and rotates cookies.
  const accRes = await h.send('/api/v1/account', {
    cookie,
    headers: { 'mythseal-client': 'web/0.7.0' },
  });
  assert.equal(accRes.status, 200);
  assert.equal(h.calls.some(c => c[0] === 'refreshSession'), true);
  assert.ok(accRes.headers.getSetCookie().some(v => v.includes('__Host-mythseal-refresh=rotated_refresh_2')));
});

test('Phase 2: AuthSessionMissingError (status 400, no code) maps cleanly to 401 and clears cookies', async () => {
  const h = createHarness({
    authOverrides: {
      getUser: async () => ({ error: { name: 'AuthSessionMissingError', status: 400 } }),
    },
  });
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const res = await h.send('/api/v3/journey', {
    cookie,
    headers: { 'x-mythseal-account': USER.id },
  });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error.code, 'sign_in_required');
  assert.ok(res.headers.getSetCookie().every(v => v.includes('Max-Age=0')));
});

test('Phase 2: CAP_OFF_BACKUP_WRITES pauses PUT/DELETE with 503 while GET restores continue', async () => {
  const h = createHarness({ envOverrides: { CAP_OFF_BACKUP_WRITES: 'true' } });
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;

  const read = await h.send('/api/v3/journey', { cookie, headers: { 'x-mythseal-account': USER.id } });
  assert.equal(read.status, 200);

  const write = await h.send('/api/v3/journey', {
    method: 'PUT',
    cookie,
    headers: { 'x-mythseal-account': USER.id },
    body: { expectedRevision: 1, snapshot: makeSnapshotV3() },
  });
  assert.equal(write.status, 503);
  assert.equal((await write.json()).error.code, 'cloud_unavailable');

  const del = await h.send('/api/v3/journey', {
    method: 'DELETE',
    cookie,
    headers: { 'x-mythseal-account': USER.id },
    body: { expectedRevision: 1 },
  });
  assert.equal(del.status, 503);
});

test('Phase 3 AuthGuard: known device bypasses unknown-device lockout & daily exhaustion', async () => {
  const h = createHarness({
    authOverrides: {
      verifyOtp: async ({ token }) => (token === '654321'
        ? { data: { user: USER, session: { access_token: h.defaultAccess, refresh_token: 'r1' } }, error: null }
        : { error: { status: 400, message: 'invalid' } }),
    },
  });

  // Legitimate device signs in once and earns __Host-mythseal-device cookie.
  const firstVerify = await h.send('/api/v1/auth/verify', {
    method: 'POST',
    body: { email: USER.email, token: '654321' },
  });
  assert.equal(firstVerify.status, 200);
  const deviceToken = extractCookieValue(firstVerify.headers.getSetCookie(), '__Host-mythseal-device');
  assert.ok(deviceToken && deviceToken.length >= 20);

  // Attacker on unknown devices triggers 8 wrong verifies to close the unknown bucket window.
  for (let i = 0; i < 7; i += 1) {
    const r = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '000000' } });
    assert.equal(r.status, 400);
  }
  const eighth = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '000000' } });
  assert.equal(eighth.status, 429);
  assert.equal((await eighth.json()).error.code, 'code_window_closed');

  // Unknown device is now blocked even for the right code.
  const blockedUnknown = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '654321' } });
  assert.equal(blockedUnknown.status, 429);
  assert.equal((await blockedUnknown.json()).error.code, 'code_window_closed');

  // Known device STILL requests a code and verifies cleanly!
  const knownOtp = await h.send('/api/v1/auth/otp', {
    method: 'POST',
    cookie: `__Host-mythseal-device=${deviceToken}`,
    body: { email: USER.email },
  });
  assert.equal(knownOtp.status, 200);

  const knownVerify = await h.send('/api/v1/auth/verify', {
    method: 'POST',
    cookie: `__Host-mythseal-device=${deviceToken}`,
    body: { email: USER.email, token: '654321' },
  });
  assert.equal(knownVerify.status, 200);

  // MythsealOps reports the address lockout alert counter with zero PII.
  const ops = createMythsealOps(h.env, { createClient: () => ({ rpc: async () => ({ data: { percent: 14 }, error: null }) }) });
  const counters = await ops.counters();
  assert.equal(counters.alerts.addressLockouts, 1);
  assert.deepEqual(await ops.diskUsage(), { percent: 14 });
});

test('Phase 3 AuthGuard: global budget reserves 20% for step-up even when sign-in budget trips', async () => {
  // Small synthetic budget: hourly=5, daily=10 -> sign-in share = 4/h, 1 reserved for step-up.
  const h = createHarness({
    envOverrides: {
      AUTH_GUARD_HOURLY_LIMIT: '5',
      AUTH_GUARD_DAILY_LIMIT: '10',
    },
  });
  for (let i = 0; i < 4; i += 1) {
    const res = await h.send('/api/v1/auth/otp', {
      method: 'POST',
      ip: `192.0.2.${i + 1}`,
      body: { email: `p${i}@example.com` },
    });
    assert.equal(res.status, 200);
  }
  // 5th sign-in trips global sign-in share -> 503 email_unavailable.
  const tripped = await h.send('/api/v1/auth/otp', {
    method: 'POST',
    ip: '192.0.2.99',
    body: { email: 'p99@example.com' },
  });
  assert.equal(tripped.status, 503);
  assert.equal((await tripped.json()).error.code, 'email_unavailable');

  // Step-up STILL succeeds from its 20% reserved share!
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const stepUp = await h.send('/api/v1/account/step-up/otp', {
    method: 'POST',
    cookie,
    body: { purpose: 'delete' },
  });
  assert.equal(stepUp.status, 200);
  assert.equal(h.mailSent.length, 1);
});

test('Phase 3 AuthGuard: 2s timeout fails closed with 503 guard_unavailable while backups continue', async () => {
  const hangingGuard = {
    idFromName: name => name,
    get: () => ({ fetch: () => new Promise(() => {}) }),
  };
  const h = createHarness({
    envOverrides: { AUTH_GUARD: hangingGuard },
    authGuardTimeoutMs: 40,
  });

  const otp = await h.send('/api/v1/auth/otp', { method: 'POST', body: { email: USER.email } });
  assert.equal(otp.status, 503);
  assert.equal((await otp.json()).error.code, 'guard_unavailable');

  // Backup read NEVER calls AuthGuard and keeps working!
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const backup = await h.send('/api/v3/journey', { cookie, headers: { 'x-mythseal-account': USER.id } });
  assert.equal(backup.status, 200);
});

test('Phase 3 Deletion end-to-end: step-up code -> delete -> receipt + ERASURE_LIST KV + idempotent status', async () => {
  let deletedReceipt = null;
  let capturedRpcArgs = null;
  const h = createHarness({
    rpcImpl: async (name, params) => {
      if (name === 'mythseal_account_delete') {
        capturedRpcArgs = params;
        const verified = await verifyRpcDeletionProof(KEYS.RPC_PROOF_KEY, params.p_proof, {
          uid: USER.id,
          reqHash: params.p_request_hash,
          nowSeconds: Math.floor(h.now() / 1000),
        });
        assert.equal(verified.valid, true);
        assert.equal(verified.claim.method, 'email_code');
        assert.equal(verified.claim.platform, 'web');
        deletedReceipt = '12345678-1234-4123-8123-123456789abc';
        return { data: { deleted: true, receipt: deletedReceipt }, error: null };
      }
      if (name === 'mythseal_deletion_status') {
        return { data: { completed: Boolean(deletedReceipt), receipt: deletedReceipt }, error: null };
      }
      return { data: null, error: null };
    },
  });

  const baseCookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const d = 'AbCdEfGhIjKlMnOpQrStUv';

  // Without step-up cookie -> 403 step_up_required.
  const noStepUp = await h.send('/api/v1/account/delete', {
    method: 'POST',
    cookie: baseCookie,
    body: { d, confirm: 'delete-account' },
  });
  assert.equal(noStepUp.status, 403);
  assert.equal((await noStepUp.json()).error.code, 'step_up_required');

  // Request Worker-issued step-up code (sent via MAILER, never GoTrue /otp).
  const reqStepUp = await h.send('/api/v1/account/step-up/otp', {
    method: 'POST',
    cookie: baseCookie,
    body: { purpose: 'delete' },
  });
  assert.equal(reqStepUp.status, 200);
  assert.deepEqual(await reqStepUp.json(), { sent: true, retryAfter: 60 });
  assert.equal(h.mailSent.length, 1);
  assert.equal(h.mailSent[0].to, USER.email);
  assert.equal(h.mailSent[0].purpose, 'delete');
  assert.match(h.mailSent[0].code, /^\d{6}$/);
  assert.equal(h.calls.some(c => c[0] === 'signInWithOtp'), false);

  // Verify step-up code -> sets __Host-mythseal-stepup cookie.
  const verStepUp = await h.send('/api/v1/account/step-up/verify', {
    method: 'POST',
    cookie: baseCookie,
    body: { purpose: 'delete', code: h.mailSent[0].code },
  });
  assert.equal(verStepUp.status, 200);
  const verBody = await verStepUp.json();
  assert.equal(verBody.stepUp.purpose, 'delete');
  const stepUpProof = extractCookieValue(verStepUp.headers.getSetCookie(), '__Host-mythseal-stepup');
  assert.ok(stepUpProof && stepUpProof.startsWith('su1.'));

  // Complete deletion with step-up cookie.
  const delRes = await h.send('/api/v1/account/delete', {
    method: 'POST',
    cookie: `${baseCookie}; __Host-mythseal-stepup=${stepUpProof}`,
    body: { d, confirm: 'delete-account' },
  });
  assert.equal(delRes.status, 200);
  assert.deepEqual(await delRes.json(), { deleted: true, receipt: deletedReceipt });
  assert.ok(capturedRpcArgs.p_proof.startsWith('rp1.'));

  // Cookies cleared (access, refresh, stepup).
  const cleared = delRes.headers.getSetCookie();
  assert.equal(cleared.length, 3);
  assert.ok(cleared.every(c => c.includes('Max-Age=0')));

  // ERASURE_LIST KV holds sha256(uid) with 10-day TTL and zero raw uid.
  const expectedUidHash = await sha256Hex(USER.id);
  assert.equal(h.erasureKv.has(expectedUidHash), true);
  assert.equal(h.erasureKv.get(expectedUidHash).opts.expirationTtl, 10 * 24 * 60 * 60);
  assert.equal(h.erasureKv.get(expectedUidHash).value, '2026-12-03');

  // Intent was closed and cleaned up via deleteAll().
  const reqHash = await sha256Hex(d);
  assert.equal(h.authGuard.inspect(`i:${reqHash}`).size, 0);
  assert.equal(h.authGuard.inspect(`i:${reqHash}`).deletedAllCount, 1);

  // Sessionless status route confirms completion without cookies.
  const statusRes = await h.send(`/api/v1/account/delete/status?d=${d}`);
  assert.equal(statusRes.status, 200);
  assert.deepEqual(await statusRes.json(), { state: 'completed', receipt: deletedReceipt });
});

test('Phase 3 OD9(b): fixed App Review code signs in via signInWithPassword ONLY for REVIEW_EMAIL', async () => {
  const reviewEmail = 'review-bot@example.invalid';
  const reviewCode = '482913';
  const reviewHmac = await computeReviewCodeHmac(KEYS.EMAIL_HMAC_KEY, reviewEmail, reviewCode);

  const h = createHarness({
    envOverrides: {
      REVIEW_EMAIL: reviewEmail,
      REVIEW_CODE_HMAC: reviewHmac,
      REVIEW_PASSWORD: 'secret-review-password-never-in-git',
    },
  });

  // Review address OTP returns {sent: true} without calling GoTrue signInWithOtp.
  const reviewOtp = await h.send('/api/v1/auth/otp', { method: 'POST', body: { email: ' Review-Bot@Example.Invalid ' } });
  assert.equal(reviewOtp.status, 200);
  assert.deepEqual(await reviewOtp.json(), { sent: true });
  assert.equal(h.calls.some(c => c[0] === 'signInWithOtp'), false);

  // Wrong code on review address is rejected and never calls signInWithPassword.
  const wrongReview = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: reviewEmail, token: '000000' } });
  assert.equal(wrongReview.status, 400);
  assert.equal(h.calls.some(c => c[0] === 'signInWithPassword'), false);

  // Any OTHER address supplying the exact fixed review code NEVER enters signInWithPassword!
  const otherVerify = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: 'other@example.com', token: reviewCode } });
  assert.equal(otherVerify.status, 200);
  assert.equal(h.calls.some(c => c[0] === 'signInWithPassword'), false);
  assert.equal(h.calls.some(c => c[0] === 'verifyOtp'), true);

  // Review address with exact fixed review code signs in via signInWithPassword.
  const okReview = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: reviewEmail, token: reviewCode } });
  assert.equal(okReview.status, 200);
  assert.equal(h.calls.some(c => c[0] === 'signInWithPassword'), true);
});

test('Phase 2-3 Deploy & Edge guards: HSTS header, Q1 release fence, and I7 secret allowlist', async () => {
  const headersText = await readFile(new URL('../hosting/_headers', import.meta.url), 'utf8');
  assert.match(headersText, /Strict-Transport-Security:\s*max-age=31536000/);
  assert.doesNotMatch(headersText, /preload/i);

  const ACCOUNT_ID = 'cf4198e651bf3009877d49f688c9d88e';
  const release = { clientVersion: '0.7.0', gitCommit: 'b'.repeat(40) };

  // Missing 7a7d03e fence stops real deploy before Wrangler checks.
  await assert.rejects(
    runDeploy({
      env: { PATH: '/shared/tools' },
      log: () => {},
      buildProject: async () => release,
      execute(command, args) {
        if (command === 'git' && args[0] === 'status') return '';
        if (command === 'git' && args[0] === 'merge-base') throw new Error('not ancestor');
        return '';
      },
    }),
    new RegExp(RELEASE_FENCE_COMMIT),
  );

  // Non-allowlisted secret (e.g. SUPABASE_SERVICE_ROLE_KEY) fails closed before build/deploy (I7).
  assert.equal(ALLOWED_APEX_SECRETS.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
  await assert.rejects(
    runDeploy({
      env: { PATH: '/shared/tools' },
      log: () => {},
      buildProject: async () => release,
      execute(command, args) {
        const cli = command === 'git' ? args : args.slice(1);
        if (command === 'git') return cli[0] === 'status' ? '' : release.gitCommit;
        if (cli[0] === '--version') return '4.136.1';
        if (cli[0] === 'whoami') return JSON.stringify({ loggedIn: true, accounts: [{ id: ACCOUNT_ID }] });
        if (cli[0] === 'secret') {
          return JSON.stringify([
            { name: 'SUPABASE_PUBLISHABLE_KEY', type: 'secret_text' },
            { name: 'SUPABASE_SERVICE_ROLE_KEY', type: 'secret_text' },
          ]);
        }
        return '';
      },
    }),
    /Unexpected privileged secret binding/,
  );
});

test('Phase 3 tools/erasure-reapply.mjs: refuses CI, validates sha256 keys, builds safe SQL, prints counts only', async () => {
  await assert.rejects(
    runErasureReapply({ env: { CI: 'true' }, args: ['--db-url', 'postgres://u:p@127.0.0.1:5432/db', '--keys-file', 'x.json'] }),
    /owner-only/,
  );

  const hash = await sha256Hex(USER.id);
  assert.deepEqual(parseErasureKeys([{ name: hash }, hash]), [hash]);
  assert.throws(() => parseErasureKeys(['not-a-sha256']), /invalid sha256/);

  const drySql = buildErasureSql([hash], { dryRun: true });
  assert.match(drySql, /select count\(\*\)::bigint as affected/i);
  assert.doesNotMatch(drySql, /delete from/i);

  const realSql = buildErasureSql([hash], { dryRun: false });
  assert.match(realSql, /delete from auth\.users/i);

  let capturedInput = '';
  const summary = await runErasureReapply({
    env: {},
    args: ['--db-url', 'postgres://owner:pw@127.0.0.1:5432/mythseal_test', '--keys-file', '/tmp/keys.json'],
    readText: async () => JSON.stringify([{ name: hash }]),
    execute: (_cmd, _args, opts) => {
      capturedInput = opts.input;
      return '1\n';
    },
  });
  assert.deepEqual(summary, { checkedKeys: 1, affectedUsers: 1, dryRun: false });
  assert.match(capturedInput, new RegExp(hash));
});

test('Phase 3 Deletion R7 & recovery: recent-sign-in authorizes delete; transient failure releases lock and reports pending status', async () => {
  let failOnce = true;
  const h = createHarness({
    rpcImpl: async (name) => {
      if (name === 'mythseal_account_delete') {
        if (failOnce) {
          failOnce = false;
          return { data: null, error: { code: '57014', message: 'timeout' } };
        }
        return { data: { deleted: true, receipt: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }, error: null };
      }
      if (name === 'mythseal_deletion_status') {
        return { data: { completed: false, receipt: null }, error: null };
      }
      return { data: null, error: null };
    },
  });

  // Sign in via /api/v1/auth/verify -> receives recent-sign-in __Host-mythseal-stepup cookie.
  const ver = await h.send('/api/v1/auth/verify', {
    method: 'POST',
    body: { email: USER.email, token: '123456' },
  });
  assert.equal(ver.status, 200);
  const setCookies = ver.headers.getSetCookie();
  const access = extractCookieValue(setCookies, '__Host-mythseal-access');
  const refresh = extractCookieValue(setCookies, '__Host-mythseal-refresh');
  const stepUp = extractCookieValue(setCookies, '__Host-mythseal-stepup');
  assert.ok(stepUp && stepUp.startsWith('su1.'));

  const cookie = `__Host-mythseal-access=${access}; __Host-mythseal-refresh=${refresh}; __Host-mythseal-stepup=${stepUp}`;
  const d = 'ZxCvBnMaSdFgHjKlQwErTy';

  // First attempt hits transient DB error -> 503 deletion_unavailable, intent stays open (not in-flight).
  const firstDel = await h.send('/api/v1/account/delete', {
    method: 'POST',
    cookie,
    body: { d, confirm: 'delete-account' },
  });
  assert.equal(firstDel.status, 503);
  assert.equal((await firstDel.json()).error.code, 'deletion_unavailable');

  // Sessionless status reports 'pending' while intent is open!
  const pendingStatus = await h.send(`/api/v1/account/delete/status?d=${d}`);
  assert.equal(pendingStatus.status, 200);
  assert.deepEqual(await pendingStatus.json(), { state: 'pending' });

  // Retrying with the exact same d succeeds using the recent-sign-in proof (R7)!
  const retryDel = await h.send('/api/v1/account/delete', {
    method: 'POST',
    cookie,
    body: { d, confirm: 'delete-account' },
  });
  assert.equal(retryDel.status, 200);
  assert.deepEqual(await retryDel.json(), { deleted: true, receipt: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
});

test('Phase 3 Step-up limits & alarm cleanup: 8 wrong codes close window, 5/day trips step_up_budget, alarm calls deleteAll', async () => {
  const h = createHarness();
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;

  // Issue 1st code, enter 8 wrong guesses -> 8th closes window (429 code_window_closed).
  assert.equal((await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie, body: { purpose: 'delete' } })).status, 200);
  for (let i = 0; i < 7; i += 1) {
    const r = await h.send('/api/v1/account/step-up/verify', { method: 'POST', cookie, body: { purpose: 'delete', code: '999999' } });
    assert.equal(r.status, 400);
  }
  const eighth = await h.send('/api/v1/account/step-up/verify', { method: 'POST', cookie, body: { purpose: 'delete', code: '999999' } });
  assert.equal(eighth.status, 429);
  assert.equal((await eighth.json()).error.code, 'code_window_closed');

  // Issue 4 more codes (total 5/day), advancing 61s between requests.
  for (let i = 0; i < 4; i += 1) {
    h.advanceMs(61_000);
    const r = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie, body: { purpose: 'delete' } });
    assert.equal(r.status, 200);
  }
  // 6th step-up code in 24h trips 429 step_up_budget.
  h.advanceMs(61_000);
  const sixth = await h.send('/api/v1/account/step-up/otp', { method: 'POST', cookie, body: { purpose: 'delete' } });
  assert.equal(sixth.status, 429);
  assert.equal((await sixth.json()).error.code, 'step_up_budget');

  // Advance past 48h and trigger alarms -> AuthGuard purges expired rows and calls deleteAll().
  h.advanceMs(49 * 3600 * 1000);
  await h.authGuard.triggerAllAlarms();
  assert.equal(h.authGuard.inspect('global').size, 0);
  assert.ok(h.authGuard.inspect('global').deletedAllCount >= 1);
});

test('Phase 2 New-account 1 MiB snapshot cap applies for accounts created < 24h ago', async () => {
  const recentUser = { ...USER, created_at: '2026-12-03T17:00:00Z' };
  const h = createHarness({
    authOverrides: {
      getUser: async () => ({ data: { user: recentUser }, error: null }),
    },
  });
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const bigSnap = makeSnapshotV3();
  // Create a valid >1 MiB snapshot via many card instances (within 4 MiB v3 limit).
  const baseCard = bigSnap.profile.instances[0];
  for (let i = 0; i < 6500; i += 1) {
    bigSnap.profile.instances.push({ ...baseCard, uid: `card-fill-${i}-${'x'.repeat(60)}` });
  }
  const res = await h.send('/api/v3/journey', {
    method: 'PUT',
    cookie,
    headers: { 'x-mythseal-account': USER.id },
    body: { expectedRevision: 0, snapshot: bigSnap },
  });
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error.code, 'request_too_large');
});

