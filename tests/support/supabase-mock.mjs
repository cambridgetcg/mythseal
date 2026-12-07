// A zero-socket stand-in for Supabase's HTTP API, so tests can drive the real pinned
// @supabase/supabase-js (auth-js 2.116.0, postgrest-js) through the apex Worker. Requests are
// answered from `routes`; nothing leaves the process.

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { base64UrlEncode } from '../../server/auth-proofs.mjs';

export function makeJwt({ sub, sessionId, exp, iat = exp - 3600 }) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id: sessionId, exp, iat, aud: 'authenticated', role: 'authenticated' }));
  return `${header}.${payload}.c2lnbmF0dXJl`;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json' },
});

/**
 * `mode`: 'ok' answers every route; 'network' throws like a DNS failure; a number answers that
 * HTTP status with a JSON error body on every route. `routes` overrides single answers by
 * "METHOD /path" (query string excluded), e.g. 'POST /rest/v1/rpc/mythseal_backup_read'.
 */
export function createSupabaseMock({ user, sessionId, mode = 'ok', routes = {}, lifetimeSeconds = 3600 } = {}) {
  const calls = [];
  let rotations = 0;
  const state = { mode };

  const freshSession = () => {
    rotations += 1;
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + lifetimeSeconds;
    return {
      access_token: makeJwt({ sub: user.id, sessionId, exp, iat }),
      refresh_token: `rotated_refresh_${rotations}`,
      expires_in: lifetimeSeconds,
      expires_at: exp,
      token_type: 'bearer',
      user: { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' },
    };
  };

  const defaults = {
    'GET /auth/v1/user': () => json({ id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated', created_at: '2026-09-01T00:00:00Z' }),
    'POST /auth/v1/token': () => json(freshSession()),
    'POST /auth/v1/otp': () => json({}),
    'POST /auth/v1/verify': () => json(freshSession()),
    'POST /auth/v1/logout': () => new Response(null, { status: 204 }),
  };

  async function fetchMock(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    const key = `${method} ${url.pathname}`;
    calls.push(`${key}${url.search}`);
    if (state.mode === 'network') throw new TypeError('fetch failed: getaddrinfo ENOTFOUND');
    if (typeof state.mode === 'number') return json({ message: 'No active services available' }, state.mode);
    const handler = routes[key] ?? defaults[key];
    if (handler) return handler({ url, init });
    if (url.pathname.startsWith('/rest/v1/rpc/')) return json(null);
    return json({ message: 'not found' }, 404);
  }

  const createClient = (url, key, options = {}) => createSupabaseClient(url, key, {
    ...options,
    global: { ...(options.global ?? {}), fetch: fetchMock },
  });

  return {
    calls,
    createClient,
    fetch: fetchMock,
    setMode(next) { state.mode = next; },
    upstream: prefix => calls.filter(call => call.startsWith(prefix)),
  };
}
