// A zero-socket harness for the apex account Worker (server/account-api.mjs): an in-memory
// AuthGuard namespace, the real mailer code behind a workerd-shaped MAILER binding, an
// in-memory ERASURE_LIST, a scripted Supabase client and a controllable clock.

import { createAccountHandler } from '../../server/account-api.mjs';
import { createInMemoryAuthGuardNamespace } from '../../server/auth-guard.mjs';
import { base64UrlEncode } from '../../server/auth-proofs.mjs';
import { createMailerBinding } from './mailer-binding.mjs';

export const ORIGIN = 'https://mythseal.com';
export const USER = Object.freeze({
  id: 'de73b050-00b6-4f47-966c-abcd00000011',
  email: 'player@example.com',
  created_at: '2026-09-01T00:00:00Z',
});
export const SID = '11111111-2222-4333-8444-555555555555';
export const KEYS = Object.freeze({
  STEPUP_KEY: 'mythseal-test-stepup-key-v1-do-not-use-in-prod',
  RPC_PROOF_KEY: 'mythseal-test-rpc-proof-key-v1-do-not-use-in-prod',
  EMAIL_HMAC_KEY: 'mythseal-test-email-hmac-key-v1-do-not-use-in-prod',
});

export function makeFakeJwt({ sub = USER.id, session_id = SID, exp } = {}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id, exp }));
  return `${header}.${payload}.signature_placeholder`;
}

export function memoryKv() {
  const entries = new Map();
  return {
    entries,
    failing: false,
    async put(key, value, opts) {
      if (this.failing) throw new Error('KV write failed');
      entries.set(key, { value, opts });
    },
  };
}

/**
 * `rpc` maps RPC names to `async (params, h) => ({ data, error })`; unknown names answer
 * `{ data: null, error: null }`. `env` overrides are applied last; set a key to undefined to
 * remove a binding.
 */
export function createAccountHarness({ nowMs = Date.UTC(2026, 11, 3, 18, 0, 0), env: envOverrides = {}, rpc = {}, auth: authOverrides = {}, guardNamespace } = {}) {
  let clock = nowMs;
  const now = () => clock;
  const calls = [];
  const mailer = createMailerBinding();
  const erasure = memoryKv();
  const authGuard = guardNamespace ?? createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'free', ...envOverrides }, { now });
  const access = () => makeFakeJwt({ exp: Math.floor(clock / 1000) + 3600 });
  const defaultAccess = access();

  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => {
      calls.push(['setSession']);
      return { data: { session: { access_token: value.access_token, refresh_token: value.refresh_token } }, error: null };
    },
    refreshSession: async () => ({ data: { session: { access_token: access(), refresh_token: 'rotated_refresh_2' } }, error: null }),
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async value => { calls.push(['signInWithOtp', value]); return { data: {}, error: null }; },
    verifyOtp: async () => ({ data: { user: USER, session: { access_token: defaultAccess, refresh_token: 'refresh_token_1' } }, error: null }),
    signInWithPassword: async () => ({ data: { user: USER, session: { access_token: defaultAccess, refresh_token: 'refresh_token_1' } }, error: null }),
    signOut: async () => ({ error: null }),
    ...authOverrides,
  };

  const h = { calls, mailer, erasure, authGuard, now, defaultAccess };
  const rpcHandler = async (name, params) => {
    calls.push(['rpc', name, params]);
    if (Object.prototype.hasOwnProperty.call(rpc, name)) return rpc[name](params, h);
    return { data: null, error: null };
  };

  const limiter = name => ({ limit: async value => { calls.push([`limit:${name}`, value]); return { success: true }; } });
  const env = {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://staging.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    AUTH_OTP_IP: limiter('otp'),
    AUTH_VERIFY_IP: limiter('verify'),
    BACKUP_RATE_LIMIT: limiter('backup'),
    ACCOUNT_SENSITIVE: limiter('sensitive'),
    PUBLIC_IP: limiter('public'),
    AUTH_GUARD: authGuard,
    MAILER: mailer.binding,
    ERASURE_LIST: erasure,
    ...KEYS,
  };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }

  const handle = createAccountHandler({ createClient: () => ({ auth, rpc: rpcHandler }), now });
  const cookie = `__Host-mythseal-access=${defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const send = (path, { method = 'GET', body, cookie: cookieHeader = '', ip = '192.0.2.10', headers = {} } = {}) => handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        'cf-connecting-ip': ip,
        ...(body !== undefined ? { 'content-type': 'application/json', origin: ORIGIN } : {}),
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    env,
  );

  return Object.assign(h, {
    env,
    send,
    cookie,
    advanceMs: delta => { clock += delta; },
    rpcCalls: name => calls.filter(call => call[0] === 'rpc' && call[1] === name),
  });
}

export function cookieFrom(response, name) {
  for (const header of response.headers.getSetCookie()) {
    if (header.startsWith(`${name}=`)) return header.slice(name.length + 1).split(';')[0];
  }
  return null;
}

/** Signs in on the web and returns a cookie header carrying the recent-sign-in step-up proof. */
export async function signedInWithStepUp(h) {
  const res = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status}`);
  const access = cookieFrom(res, '__Host-mythseal-access');
  const refresh = cookieFrom(res, '__Host-mythseal-refresh');
  const stepUp = cookieFrom(res, '__Host-mythseal-stepup');
  return `__Host-mythseal-access=${access}; __Host-mythseal-refresh=${refresh}; __Host-mythseal-stepup=${stepUp}`;
}
