// Review C5 / config check D6 (Worker side): the global retention purge from migration
// 20261213000400 is triggered by the Worker only when the owner declares that migration
// applied (ACCOUNT_PURGE_ENABLED with ACCOUNT_CONTROLS_ENABLED). It runs after the reply
// through ctx.waitUntil, with a signed-in player's access token on a client that holds no
// session (so it can never rotate tokens after the cookies were sent), at most once per 15
// minutes per isolate, and never changes or delays what GET account answers.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { MythsealOps, createAccountHandler } from '../server/account-api.mjs';
import { accountPurgeActive } from '../server/capabilities.mjs';
import { USER, SID, createAccountHarness, waitUntilContext } from './support/account-harness.mjs';
import { createSupabaseMock, makeJwt } from './support/supabase-mock.mjs';

const PURGE = Object.freeze({ ACCOUNT_CONTROLS_ENABLED: 'true', ACCOUNT_PURGE_ENABLED: 'true' });
const FIFTEEN_MINUTES = 15 * 60 * 1000;

function purgeHarness({ env = PURGE, purge = async () => ({ data: { ran: true }, error: null }) } = {}) {
  return createAccountHarness({ env, rpc: { mythseal_purge_expired: purge } });
}

test('C5: the flag needs the controls declaration too', () => {
  assert.equal(accountPurgeActive({}), false);
  assert.equal(accountPurgeActive({ ACCOUNT_PURGE_ENABLED: 'true' }), false);
  assert.equal(accountPurgeActive({ ACCOUNT_CONTROLS_ENABLED: 'true' }), false);
  assert.equal(accountPurgeActive({ ACCOUNT_CONTROLS_ENABLED: 'true', ACCOUNT_PURGE_ENABLED: '1' }), false);
  assert.equal(accountPurgeActive(PURGE), true);
});

test('C5: a signed-in GET account asks for the purge after the reply, once per 15 minutes', async () => {
  const h = purgeHarness();
  const ctx = waitUntilContext();
  const res = await h.send('/api/v1/account', { cookie: h.cookie, ctx });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).authenticated, true);
  assert.equal(ctx.pending.length, 1, 'deferred with ctx.waitUntil');
  await ctx.settle();
  // A token-only client with the player's current access token: it has no session, so it
  // can never rotate (and spend) the refresh token after the cookies were sent.
  assert.deepEqual(h.rpcCalls('mythseal_purge_expired'), [['rpc', 'mythseal_purge_expired', {}, { accessToken: h.defaultAccess }]]);
  assert.deepEqual(h.clients.filter(kind => kind === 'token'), ['token']);

  h.advanceMs(FIFTEEN_MINUTES - 1);
  await h.send('/api/v1/account', { cookie: h.cookie, ctx });
  await ctx.settle();
  assert.equal(h.rpcCalls('mythseal_purge_expired').length, 1, 'throttled within the interval');

  h.advanceMs(1);
  await h.send('/api/v1/account', { cookie: h.cookie, ctx });
  await ctx.settle();
  assert.equal(h.rpcCalls('mythseal_purge_expired').length, 2, 'asked again after the interval');
});

test('C5: with the real supabase-js, the deferred purge sends the rotated access token and never refreshes after the reply', async () => {
  // Sessions that live 60 s sit inside supabase-js's 90 s refresh margin, so a session client
  // used after the reply would refresh (spending the refresh token the cookies still hold).
  const seen = [];
  const mock = createSupabaseMock({
    user: USER,
    sessionId: SID,
    lifetimeSeconds: 60,
    routes: {
      'POST /rest/v1/rpc/mythseal_purge_expired': ({ init }) => {
        seen.push(new Headers(init.headers).get('authorization'));
        return new Response(JSON.stringify({ ran: true }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
  });
  const handle = createAccountHandler({ createClient: mock.createClient });
  const env = {
    APP_ORIGIN: 'https://mythseal.com',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    ...PURGE,
  };
  const access = makeJwt({ sub: USER.id, sessionId: SID, exp: Math.floor(Date.now() / 1000) + 60 });
  const ctx = waitUntilContext();
  const res = await handle(new Request('https://mythseal.com/api/v1/account', {
    headers: { cookie: `__Host-mythseal-access=${access}; __Host-mythseal-refresh=refresh_token_1`, 'cf-connecting-ip': '192.0.2.7' },
  }), env, ctx);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).authenticated, true);
  const sentAccess = res.headers.getSetCookie().find(value => value.startsWith('__Host-mythseal-access='))?.split(';')[0].split('=')[1] ?? access;
  const refreshesBeforeReply = mock.upstream('POST /auth/v1/token').length;
  await ctx.settle();
  assert.equal(mock.upstream('POST /auth/v1/token').length, refreshesBeforeReply, 'no token refresh after the reply');
  assert.deepEqual(seen, [`Bearer ${sentAccess}`], 'the purge used the access token the player now holds');
});

test('C5: production bindings (no flags) and partial flags never ask the database for the purge', async () => {
  for (const env of [
    { ACCOUNT_CONTROLS_ENABLED: undefined, ACCOUNT_PURGE_ENABLED: undefined },
    { ACCOUNT_PURGE_ENABLED: 'true' },
    { ACCOUNT_CONTROLS_ENABLED: 'true', SESSION_REGISTRY_ENABLED: 'true' },
  ]) {
    const h = purgeHarness({ env });
    const ctx = waitUntilContext();
    const res = await h.send('/api/v1/account', { cookie: h.cookie, ctx });
    assert.equal(res.status, 200, JSON.stringify(env));
    await ctx.settle();
    assert.equal(ctx.pending.length, 0);
    assert.deepEqual(h.rpcCalls('mythseal_purge_expired'), [], JSON.stringify(env));
  }
});

test('C5: no purge for a signed-out visitor or without an execution context', async () => {
  const h = purgeHarness();
  const ctx = waitUntilContext();
  const anonymous = await h.send('/api/v1/account', { ctx });
  assert.equal((await anonymous.json()).authenticated, false);
  await ctx.settle();
  assert.deepEqual(h.rpcCalls('mythseal_purge_expired'), []);

  const noCtx = await h.send('/api/v1/account', { cookie: h.cookie });
  assert.equal(noCtx.status, 200);
  assert.deepEqual(h.rpcCalls('mythseal_purge_expired'), []);
});

test('C5: a failing or missing purge RPC never changes the reply or rejects the deferred work', async () => {
  for (const purge of [
    async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }),
    async () => { throw new Error('network down'); },
  ]) {
    const h = purgeHarness({ purge });
    const ctx = waitUntilContext();
    const res = await h.send('/api/v1/account', { cookie: h.cookie, ctx });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).authenticated, true);
    await assert.doesNotReject(ctx.settle());
    assert.equal(h.rpcCalls('mythseal_purge_expired').length, 1);
  }
});

test('C5: configCheck reports whether this Worker triggers the purge', async () => {
  const on = await new MythsealOps({}, { ...PURGE }).configCheck();
  assert.deepEqual(on.retentionPurge, { fromWorker: true });
  const off = await new MythsealOps({}, {}).configCheck();
  assert.deepEqual(off.retentionPurge, { fromWorker: false });
});

test('C5: the Worker entry passes its execution context to the account handler', async () => {
  const source = await readFile(new URL('../server/account-api.mjs', import.meta.url), 'utf8');
  const entry = source.slice(source.indexOf('export default {'));
  assert.match(entry, /async fetch\(request, env, ctx\)/);
  assert.match(entry, /handleAccount\(request, env, ctx\)/);
});
