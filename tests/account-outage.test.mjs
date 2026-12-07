// Supabase configuration check A1: when Supabase itself cannot be reached (DNS or network
// failure, timeout, 5xx, a paused project), sign-in routes answer 503 auth_service_unavailable
// and a signed-in player's account routes 503 account_service_unavailable, never
// email_unavailable ("sign-in is not open yet"), and never a sign-out. email_unavailable stays
// for a Worker whose email sign-in is off by configuration.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAccountHandler } from '../server/account-api.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createSupabaseMock, makeJwt } from './support/supabase-mock.mjs';
import { createAccountHarness } from './support/account-harness.mjs';

const ORIGIN = 'https://mythseal.com';
const USER = { id: 'de73b050-00b6-4f47-966c-abcd00000011', email: 'player@example.com' };
const SID = '11111111-2222-4333-8444-555555555555';

// Production's configuration today: two limiters and the publishable key.
function productionEnv(extra = {}) {
  const limiter = { limit: async () => ({ success: true }) };
  return {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    AUTH_RATE_LIMIT: limiter,
    BACKUP_RATE_LIMIT: limiter,
    ...extra,
  };
}

const post = (path, body, headers = {}) => new Request(`${ORIGIN}${path}`, {
  method: 'POST',
  headers: { origin: ORIGIN, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.7', ...headers },
  body: JSON.stringify(body),
});

const signedInCookie = (exp = Math.floor(Date.now() / 1000) + 1800) => `__Host-mythseal-access=${makeJwt({ sub: USER.id, sessionId: SID, exp })}; __Host-mythseal-refresh=refresh_token_1`;

for (const [label, mode] of [['DNS failure', 'network'], ['503', 503], ['paused project (540)', 540], ['Cloudflare 522', 522]]) {
  test(`A1: sign-in with the real supabase-js during a ${label} answers 503 auth_service_unavailable`, async () => {
    const supabase = createSupabaseMock({ user: USER, sessionId: SID, mode });
    const handle = createAccountHandler({ createClient: supabase.createClient });
    const otp = await handle(post('/api/v1/auth/otp', { email: USER.email }), productionEnv());
    assert.equal(otp.status, 503);
    assert.equal((await otp.json()).error.code, 'auth_service_unavailable');
    const verify = await handle(post('/api/v1/auth/verify', { email: USER.email, token: '123456' }), productionEnv());
    assert.equal(verify.status, 503);
    assert.equal((await verify.json()).error.code, 'auth_service_unavailable');
    assert.equal(verify.headers.get('set-cookie'), null);
  });

  test(`A1: a signed-in player during a ${label} gets 503 account_service_unavailable and keeps the session`, async () => {
    const supabase = createSupabaseMock({ user: USER, sessionId: SID, mode });
    const handle = createAccountHandler({ createClient: supabase.createClient });
    for (const path of ['/api/v1/account', '/api/v1/journey']) {
      const res = await handle(new Request(`${ORIGIN}${path}`, { headers: { cookie: signedInCookie(), 'x-mythseal-account': USER.id } }), productionEnv());
      assert.equal(res.status, 503, path);
      assert.equal((await res.json()).error.code, 'account_service_unavailable', path);
      assert.equal(res.headers.get('set-cookie'), null, `${path} keeps the cookies`);
    }
  });
}

test('A1: the real supabase-js separates a refused sign-in (4xx) from an outage', async () => {
  const supabase = createSupabaseMock({
    user: USER,
    sessionId: SID,
    routes: {
      'POST /auth/v1/otp': () => new Response(JSON.stringify({ code: 'signup_disabled', message: 'Signups not allowed for otp' }), { status: 422, headers: { 'content-type': 'application/json' } }),
      'POST /auth/v1/verify': () => new Response(JSON.stringify({ code: 'otp_expired', message: 'Token has expired or is invalid' }), { status: 403, headers: { 'content-type': 'application/json' } }),
    },
  });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const otp = await handle(post('/api/v1/auth/otp', { email: USER.email }), productionEnv());
  assert.equal(otp.status, 503);
  assert.equal((await otp.json()).error.code, 'email_unavailable');
  const verify = await handle(post('/api/v1/auth/verify', { email: USER.email, token: '123456' }), productionEnv());
  assert.equal(verify.status, 400);
  assert.equal((await verify.json()).error.code, 'invalid_code');
});

test('A1: email_unavailable stays for a Worker whose email sign-in is off by configuration', async () => {
  const supabase = createSupabaseMock({ user: USER, sessionId: SID, mode: 'network' });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const res = await handle(post('/api/v1/auth/otp', { email: USER.email }), productionEnv({ OTP_ENABLED: 'false' }));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'email_unavailable');
  assert.deepEqual(supabase.calls, []);
});

test('A1: a bad session is still a sign-out, not an outage', async () => {
  const supabase = createSupabaseMock({
    user: USER,
    sessionId: SID,
    routes: {
      'GET /auth/v1/user': () => new Response(JSON.stringify({ code: 'session_not_found', message: 'Session from session_id claim in JWT does not exist' }), { status: 403, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } }),
    },
  });
  const handle = createAccountHandler({ createClient: supabase.createClient });
  const res = await handle(new Request(`${ORIGIN}/api/v1/journey`, { headers: { cookie: signedInCookie(), 'x-mythseal-account': USER.id } }), productionEnv());
  assert.equal(res.status, 401);
  assert.ok(res.headers.getSetCookie().every(value => value.includes('Max-Age=0')));

  // A cookie that is not a JWT at all is a bad session too.
  const garbage = await handle(new Request(`${ORIGIN}/api/v1/journey`, {
    headers: { cookie: '__Host-mythseal-access=not-a-jwt; __Host-mythseal-refresh=refresh_token_1', 'x-mythseal-account': USER.id },
  }), productionEnv());
  assert.equal(garbage.status, 401);
});

test('A1: a Supabase call that hangs is cut off with a clear 503 before the client gives up', async () => {
  const never = () => new Promise(() => {});
  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: never,
    verifyOtp: never,
    signInWithOtp: never,
  };
  const handle = createAccountHandler({ createClient: () => ({ auth, rpc: never }), authUpstreamTimeoutMs: 20 });
  const account = await handle(new Request(`${ORIGIN}/api/v1/account`, { headers: { cookie: signedInCookie() } }), productionEnv());
  assert.equal(account.status, 503);
  assert.equal((await account.json()).error.code, 'account_service_unavailable');
  for (const [path, body] of [['/api/v1/auth/otp', { email: USER.email }], ['/api/v1/auth/verify', { email: USER.email, token: '123456' }]]) {
    const res = await handle(post(path, body), productionEnv());
    assert.equal(res.status, 503, path);
    assert.equal((await res.json()).error.code, 'auth_service_unavailable', path);
  }
});

test('A1: RPC outages on account routes answer account_service_unavailable; RPC refusals keep their codes', async () => {
  const down = { data: null, error: { code: '', message: 'TypeError: fetch failed' }, status: 0 };
  const fiveHundred = { data: null, error: { code: 'PGRST002', message: 'Could not query the database for the schema cache' }, status: 503 };
  for (const outage of [down, fiveHundred]) {
    const h = createAccountHarness({
      env: { ACCOUNT_CONTROLS_ENABLED: 'true', SESSION_REGISTRY_ENABLED: 'true' },
      rpc: {
        mythseal_backup_v3_read: async () => outage,
        mythseal_shelf_list: async () => outage,
        mythseal_session_list: async () => outage,
        mythseal_backup_read: async () => outage,
      },
    });
    for (const path of ['/api/v3/journey', '/api/v3/shelf', '/api/v1/account/sessions', '/api/v1/account/export']) {
      const res = await h.send(path, { cookie: h.cookie, headers: { 'x-mythseal-account': 'de73b050-00b6-4f47-966c-abcd00000011' } });
      assert.equal(res.status, 503, path);
      assert.equal((await res.json()).error.code, 'account_service_unavailable', path);
    }
  }
  const refused = createAccountHarness({ rpc: { mythseal_backup_v3_read: async () => ({ data: null, error: { code: '42501', message: 'denied' }, status: 403 }) } });
  const res = await refused.send('/api/v3/journey', { cookie: refused.cookie, headers: { 'x-mythseal-account': 'de73b050-00b6-4f47-966c-abcd00000011' } });
  assert.equal(res.status, 401);
});

test('A1: a mapped SQLSTATE that PostgREST answers with a 5xx keeps its meaning (40001 is a revision conflict)', async () => {
  const h = createAccountHarness({
    rpc: { mythseal_backup_v3_write: async () => ({ data: null, error: { code: '40001', message: 'could not serialize access' }, status: 500 }) },
  });
  const res = await h.send('/api/v3/journey', {
    method: 'PUT',
    cookie: h.cookie,
    headers: { 'x-mythseal-account': 'de73b050-00b6-4f47-966c-abcd00000011' },
    body: { expectedRevision: 0, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })) },
  });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, 'revision_conflict');
});
