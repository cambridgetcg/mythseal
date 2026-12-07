// Account review C3 and C6 (server side): the device list never presents "no registry" as "no
// other device", web sessions are registered (no Mythseal-Client needed), the asking device
// always appears, and signing out removes the matching rows through mythseal_session_end
// (migration 20261213000500) before Supabase ends the sessions.

import assert from 'node:assert/strict';
import test from 'node:test';

import { USER, createAccountHarness } from './support/account-harness.mjs';

const REGISTRY = Object.freeze({ ACCOUNT_CONTROLS_ENABLED: 'true', SESSION_REGISTRY_ENABLED: 'true' });

function registryHarness({ env = REGISTRY, rpc = {}, auth = {} } = {}) {
  const signOuts = [];
  const h = createAccountHarness({
    env,
    rpc: {
      mythseal_session_touch: async () => ({ data: { revoked: false }, error: null }),
      mythseal_session_list: async () => ({ data: { sessions: [{ id: 'current', platform: 'web', device: 'web-browser', current: true }] }, error: null }),
      mythseal_session_end: async () => ({ data: { ended: 1 }, error: null }),
      ...rpc,
    },
    auth: {
      signOut: async value => { signOuts.push(value); return { error: null }; },
      ...auth,
    },
  });
  return Object.assign(h, { signOuts });
}

test('C3: with the registry off the device list fails closed instead of answering an empty list', async () => {
  for (const env of [{}, { ACCOUNT_CONTROLS_ENABLED: 'true' }, { SESSION_REGISTRY_ENABLED: 'true' }]) {
    const h = registryHarness({ env });
    const res = await h.send('/api/v1/account/sessions', { cookie: h.cookie });
    assert.equal(res.status, 503, JSON.stringify(env));
    assert.equal((await res.json()).error.code, 'account_unavailable');
    assert.deepEqual(h.rpcCalls('mythseal_session_list'), []);
    const account = await h.send('/api/v1/account', { cookie: h.cookie });
    assert.equal((await account.json()).accountFeatures.sessions, false);
  }
});

test('C3: a web sign-in is registered without Mythseal-Client, and the list registers the asking session first', async () => {
  const h = registryHarness();
  const verify = await h.send('/api/v1/auth/verify', { method: 'POST', body: { email: USER.email, token: '123456' } });
  assert.equal(verify.status, 200);
  assert.deepEqual(h.rpcCalls('mythseal_session_touch').map(call => call[2]), [{ p_platform: 'web', p_device_code: 'web-browser' }]);

  const list = await h.send('/api/v1/account/sessions', { cookie: h.cookie });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).sessions.length, 1);
  const names = h.calls.filter(call => call[0] === 'rpc').map(call => call[1]);
  assert.deepEqual(names.slice(-2), ['mythseal_session_touch', 'mythseal_session_list']);
});

test('C3: a session revoked through the §4.6 fallback is signed out when it opens the list', async () => {
  const h = registryHarness({ rpc: { mythseal_session_touch: async () => ({ data: { revoked: true }, error: null }) } });
  const res = await h.send('/api/v1/account/sessions', { cookie: h.cookie });
  assert.equal(res.status, 401);
  assert.ok(res.headers.getSetCookie().every(value => value.includes('Max-Age=0')));
  assert.deepEqual(h.signOuts, [{ scope: 'local' }]);
  assert.deepEqual(h.rpcCalls('mythseal_session_list'), []);
});

test('C6: each sign-out scope ends its registry rows before Supabase ends the sessions', async () => {
  for (const [scope, supabaseScope] of [['others', 'others'], ['this', 'local'], ['all', 'global']]) {
    const h = registryHarness({
      auth: {
        signOut: async value => {
          // By the time Supabase is asked, the rows are already gone.
          assert.deepEqual(h.rpcCalls('mythseal_session_end').map(call => call[2]), [{ p_scope: scope }]);
          h.signOuts.push(value);
          return { error: null };
        },
      },
    });
    const res = await h.send('/api/v1/auth/logout', { method: 'POST', cookie: h.cookie, body: { scope } });
    assert.equal(res.status, 200, scope);
    assert.deepEqual(h.signOuts, [{ scope: supabaseScope }], scope);
  }
});

test('C6: sign-out never depends on the registry: a missing RPC or a registry that is off still signs out', async () => {
  const missing = registryHarness({ rpc: { mythseal_session_end: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }) } });
  const res = await missing.send('/api/v1/auth/logout', { method: 'POST', cookie: missing.cookie, body: { scope: 'all' } });
  assert.equal(res.status, 200);
  assert.deepEqual(missing.signOuts, [{ scope: 'global' }]);

  const off = registryHarness({ env: {} });
  const offRes = await off.send('/api/v1/auth/logout', { method: 'POST', cookie: off.cookie, body: { scope: 'others' } });
  assert.equal(offRes.status, 200);
  assert.deepEqual(off.rpcCalls('mythseal_session_end'), []);
});
