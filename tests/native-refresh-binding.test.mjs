// Account review N1 and Supabase configuration check U4: every refresh on the native door
// needs the device's refresh binding (bk), including the refresh supabase-js makes by itself
// inside getUser() in a token's last 90 s; and the refresh margin scales with the token's
// lifetime, so a short JWT expiry cannot make every write ask for a refresh.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAccountHandler } from '../server/account-api.mjs';
import {
  DEFAULT_REFRESH_MARGIN_SECONDS,
  accessTokenRefreshDue,
  parseNativeSessionKeys,
  refreshMarginSeconds,
  refreshMayRotate,
  sealNativeEnvelope,
  signDeviceSignature,
  unsealNativeEnvelope,
} from '../server/native-carrier.mjs';
import { base64UrlEncode } from '../server/auth-proofs.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createSupabaseMock, makeJwt } from './support/supabase-mock.mjs';

const ORIGIN = 'https://mythseal.com';
const IOS_ORIGIN = 'capacitor://localhost';
const USER = { id: 'de73b050-00b6-4f47-966c-abcd00000011', email: 'player@example.com' };
const SID = '11111111-2222-4333-8444-555555555555';
const NATIVE_KEYS = JSON.stringify({ 'stg-1': '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff' });
const KEYS = parseNativeSessionKeys(NATIVE_KEYS);

const nowSeconds = () => Math.floor(Date.now() / 1000);

function nativeEnv(extra = {}) {
  const limiter = { limit: async () => ({ success: true }) };
  return {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: IOS_ORIGIN,
    NATIVE_SESSION_KEYS: NATIVE_KEYS,
    NATIVE_SESSION_KID: 'stg-1',
    AUTH_RATE_LIMIT: limiter,
    BACKUP_RATE_LIMIT: limiter,
    ...extra,
  };
}

async function generateP256Pair() {
  const pair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: base64UrlEncode(raw) };
}

async function sealFor({ access, bk = null }) {
  const { envelope } = await sealNativeEnvelope(KEYS, 'stg-1', { a: access, r: 'refresh_token_1', u: USER.id, p: 'ios', bk }, { nowSeconds: nowSeconds() });
  return envelope;
}

async function bindingFor(bk, { method = 'GET', pathAndQuery, envelope, body = '' }) {
  const { header } = await signDeviceSignature(bk.privateKey, {
    kind: 'binding',
    method,
    pathAndQuery,
    ts: nowSeconds(),
    bodyBytes: new TextEncoder().encode(body),
    envelope,
  });
  return header;
}

function nativeRequest(path, { envelope, binding, method = 'GET', body, headers = {} } = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      origin: IOS_ORIGIN,
      'mythseal-client': 'ios/0.7.0',
      'x-mythseal-account': USER.id,
      ...(envelope ? { authorization: `Mythseal ${envelope}` } : {}),
      ...(binding ? { 'x-mythseal-binding': binding } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body } : {}),
  });
}

test('N1: with the real supabase-js, a bk-bound envelope 60 s from expiry cannot refresh without X-Mythseal-Binding', async () => {
  const supabase = createSupabaseMock({ user: USER, sessionId: SID });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const bk = await generateP256Pair();
  const access = makeJwt({ sub: USER.id, sessionId: SID, exp: nowSeconds() + 60 });
  const envelope = await sealFor({ access, bk: bk.publicKey });

  // GET journey has no refresh-ahead and no rate limit; before the fix it refreshed inside
  // getUser() and handed back a fresh envelope with no binding asked.
  const res = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope }), nativeEnv());
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error.code, 'sign_in_required');
  assert.equal(res.headers.get('x-mythseal-session'), null, 'nothing is resealed');
  assert.deepEqual(supabase.upstream('POST /auth/v1/token'), [], 'the refresh token is never spent');

  // The same request with the device's binding signature refreshes and reseals, keeping bk.
  const binding = await bindingFor(bk, { pathAndQuery: '/api/native/v1/journey?format=1', envelope });
  const bound = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope, binding }), nativeEnv());
  assert.equal(bound.status, 200);
  assert.equal(supabase.upstream('POST /auth/v1/token').length, 1, 'supabase-js refreshed inside getUser()');
  const rotated = bound.headers.get('x-mythseal-session');
  assert.ok(rotated?.startsWith('ms1.stg-1.'));
  const unsealed = await unsealNativeEnvelope(KEYS, rotated, { nowSeconds: nowSeconds() });
  assert.equal(unsealed.valid, true);
  assert.equal(unsealed.payload.r, 'rotated_refresh_1');
  assert.equal(unsealed.payload.bk, bk.publicKey);
});

test('N1: far from expiry no binding is needed, and the real SDK does not refresh', async () => {
  const supabase = createSupabaseMock({ user: USER, sessionId: SID });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const bk = await generateP256Pair();
  const envelope = await sealFor({ access: makeJwt({ sub: USER.id, sessionId: SID, exp: nowSeconds() + 1800 }), bk: bk.publicKey });
  const res = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope }), nativeEnv());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mythseal-session'), null);
  assert.deepEqual(supabase.upstream('POST /auth/v1/token'), []);
});

test('N1: an access token with no exp needs the binding, because supabase-js refreshes it in setSession', async () => {
  const supabase = createSupabaseMock({ user: USER, sessionId: SID });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const bk = await generateP256Pair();
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const noExp = `${header}.${base64UrlEncode(JSON.stringify({ sub: USER.id, session_id: SID }))}.c2ln`;
  const envelope = await sealFor({ access: noExp, bk: bk.publicKey });
  const res = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope }), nativeEnv());
  assert.equal(res.status, 401);
  assert.deepEqual(supabase.upstream('POST /auth/v1/token'), []);
});

test('N1: an envelope with no bk (Simulator, no Secure Enclave) still refreshes unbound, as designed', async () => {
  const supabase = createSupabaseMock({ user: USER, sessionId: SID });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const envelope = await sealFor({ access: makeJwt({ sub: USER.id, sessionId: SID, exp: nowSeconds() + 60 }) });
  const res = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope }), nativeEnv());
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('x-mythseal-session')?.startsWith('ms1.'));
});

test('N1: if tokens rotate on a request that did not prove the binding, the session ends and nothing is resealed', async () => {
  // A stand-in SDK that refreshes even far from expiry (as a future auth-js with a larger
  // margin might): the Worker must not hand out the rotated pair.
  const calls = [];
  let listener = null;
  const fakeAuth = {
    onAuthStateChange: callback => { listener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    setSession: async value => ({ data: { session: { access_token: value.access_token, refresh_token: value.refresh_token } }, error: null }),
    getUser: async () => {
      listener('TOKEN_REFRESHED', { access_token: makeJwt({ sub: USER.id, sessionId: SID, exp: nowSeconds() + 3600 }), refresh_token: 'sneaky_rotation' });
      return { data: { user: USER }, error: null };
    },
    signOut: async value => { calls.push(['signOut', value]); return { error: null }; },
  };
  const handle = createAccountHandler({ createClient: () => ({ auth: fakeAuth, rpc: async () => ({ data: null, error: null }) }) });
  const bk = await generateP256Pair();
  const envelope = await sealFor({ access: makeJwt({ sub: USER.id, sessionId: SID, exp: nowSeconds() + 1800 }), bk: bk.publicKey });

  const read = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope }), nativeEnv());
  assert.equal(read.status, 401);
  assert.equal(read.headers.get('x-mythseal-session'), 'cleared');
  assert.deepEqual(calls, [['signOut', { scope: 'local' }]]);

  const account = await handle(nativeRequest('/api/native/v1/account', { envelope }), nativeEnv());
  assert.equal(account.status, 200);
  assert.equal((await account.json()).authenticated, false);
  assert.equal(account.headers.get('x-mythseal-session'), 'cleared');

  // With a valid binding the same rotation is trusted and resealed.
  const binding = await bindingFor(bk, { pathAndQuery: '/api/native/v1/journey?format=1', envelope });
  const bound = await handle(nativeRequest('/api/native/v1/journey?format=1', { envelope, binding }), nativeEnv());
  assert.equal(bound.status, 200);
  const unsealed = await unsealNativeEnvelope(KEYS, bound.headers.get('x-mythseal-session'), { nowSeconds: nowSeconds() });
  assert.equal(unsealed.payload.r, 'sneaky_rotation');
});

test('U4: the refresh margin is 5 minutes, capped at half the token lifetime', () => {
  const at = 1_800_000_000;
  const token = lifetime => makeJwt({ sub: USER.id, sessionId: SID, iat: at, exp: at + lifetime });
  assert.equal(DEFAULT_REFRESH_MARGIN_SECONDS, 300);
  assert.equal(refreshMarginSeconds(token(3600)), 300);
  assert.equal(refreshMarginSeconds(token(900)), 300);
  assert.equal(refreshMarginSeconds(token(300)), 150);
  assert.equal(refreshMarginSeconds(token(120)), 60);
  // Without iat the lifetime is unknown and the old 5-minute margin applies.
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256' }));
  assert.equal(refreshMarginSeconds(`${header}.${base64UrlEncode(JSON.stringify({ exp: at + 300 }))}.c2ln`), 300);

  // A freshly issued token is never already due, whatever its lifetime.
  for (const lifetime of [120, 300, 600, 3600]) {
    assert.equal(accessTokenRefreshDue(token(lifetime), at), false, `lifetime ${lifetime}`);
    assert.equal(accessTokenRefreshDue(token(lifetime), at + lifetime - refreshMarginSeconds(token(lifetime))), true);
  }
  // The binding window covers the SDK's own 90 s refresh plus slack, and the refresh margin.
  assert.equal(refreshMayRotate(token(3600), at + 3600 - 300), true);
  assert.equal(refreshMayRotate(token(3600), at + 3600 - 301), false);
  assert.equal(refreshMayRotate(token(300), at + 300 - 150), true);
  assert.equal(refreshMayRotate(token(300), at + 300 - 151), false);
  assert.equal(refreshMayRotate(token(120), at + 120 - 120), true, 'never narrower than the SDK margin plus slack');
});

test('U4: with a 300 s JWT expiry a fresh token writes at once, and an older one refreshes once and then writes', async () => {
  let clock = Date.UTC(2026, 11, 7, 12, 0, 0);
  const at = () => Math.floor(clock / 1000);
  const calls = [];
  let current = { access_token: makeJwt({ sub: USER.id, sessionId: SID, iat: at(), exp: at() + 300 }), refresh_token: 'refresh_token_1' };
  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => ({ data: { session: { ...value } }, error: null }),
    refreshSession: async () => {
      calls.push('refresh');
      current = { access_token: makeJwt({ sub: USER.id, sessionId: SID, iat: at(), exp: at() + 300 }), refresh_token: `rotated_${calls.length}` };
      return { data: { session: current }, error: null };
    },
    getUser: async () => ({ data: { user: USER }, error: null }),
  };
  const rpc = async (name, params) => {
    calls.push(name);
    return { data: { revision: params.p_expected_revision + 1, updatedAt: '2026-12-07T12:00:00Z', snapshot: params.p_snapshot }, error: null };
  };
  const handle = createAccountHandler({ createClient: () => ({ auth, rpc }), now: () => clock });
  const env = {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    JOURNEY_V3_ENABLED: 'true',
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const cookie = () => `__Host-mythseal-access=${current.access_token}; __Host-mythseal-refresh=${current.refresh_token}`;
  const put = () => handle(new Request(`${ORIGIN}/api/v3/journey`, {
    method: 'PUT',
    headers: { cookie: cookie(), origin: ORIGIN, 'content-type': 'application/json', 'x-mythseal-account': USER.id, 'mythseal-client': 'web/0.7.0' },
    body: JSON.stringify({ expectedRevision: 0, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })) }),
  }), env);

  clock += 10_000;
  assert.equal((await put()).status, 200, 'a token with 290 s left is outside the 150 s margin');

  clock += 150_000; // 140 s left: inside the margin.
  const due = await put();
  assert.equal(due.status, 401);
  assert.equal((await due.json()).error.code, 'session_refresh_required');

  // The client's one GET account refreshes ahead; the new 300 s token is not due, so the retry writes.
  const account = await handle(new Request(`${ORIGIN}/api/v1/account`, { headers: { cookie: cookie(), 'mythseal-client': 'web/0.7.0' } }), env);
  assert.equal(account.status, 200);
  assert.deepEqual(calls.filter(call => call === 'refresh'), ['refresh']);
  assert.equal((await put()).status, 200);
});
