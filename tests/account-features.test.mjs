// Account review L2 and C2 (server side): GET account reports `accountFeatures`, computed from
// the same configuration checks the routes use to fail closed, and Phase 4 RPCs are called only
// where the owner has declared the controls migration applied, never because the client sends
// Mythseal-Client (the web will).

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAccountHandler } from '../server/account-api.mjs';
import { ACCOUNT_FEATURES, accountFeatureGaps, accountFeatures } from '../server/capabilities.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { USER, createAccountHarness } from './support/account-harness.mjs';

const ORIGIN = 'https://mythseal.com';
const ALL_OFF = Object.freeze({ deletion: false, sessions: false, export: false, shelf: false });
const ALL_ON = Object.freeze({ deletion: true, sessions: true, export: true, shelf: true });
const PHASE4 = Object.freeze({ ACCOUNT_CONTROLS_ENABLED: 'true', SESSION_REGISTRY_ENABLED: 'true' });

// The production Worker today (e04e740): two limiters, the publishable key, nothing else.
function productionWorker({ rpc, extra = {} } = {}) {
  const calls = [];
  const limiter = name => ({ limit: async () => { calls.push(['limit', name]); return { success: true }; } });
  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => ({ data: { session: { ...value } }, error: null }),
    getUser: async () => ({ data: { user: USER }, error: null }),
  };
  const handle = createAccountHandler({
    createClient: () => ({
      auth,
      rpc: async (name, params) => {
        calls.push(['rpc', name, params]);
        if (rpc?.[name]) return rpc[name](params);
        return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 };
      },
    }),
  });
  const env = {
    APP_ORIGIN: ORIGIN,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    AUTH_RATE_LIMIT: limiter('auth'),
    BACKUP_RATE_LIMIT: limiter('backup'),
    ...extra,
  };
  const cookie = '__Host-mythseal-access=a.b.c; __Host-mythseal-refresh=refresh_token_1';
  const send = (path, { method = 'GET', body, headers = {} } = {}) => handle(new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      cookie,
      'cf-connecting-ip': '192.0.2.9',
      'x-mythseal-account': USER.id,
      ...(body !== undefined ? { origin: ORIGIN, 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }), env);
  return { send, calls, env, rpcNames: () => calls.filter(call => call[0] === 'rpc').map(call => call[1]) };
}

test('L2: production\'s configuration reports every account control off, signed in or not', async () => {
  const prod = productionWorker();
  for (const headers of [{}, { 'mythseal-client': 'web/0.7.0' }]) {
    const res = await prod.send('/api/v1/account', { headers });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.authenticated, true);
    assert.deepEqual(body.accountFeatures, ALL_OFF);
  }
  const anonymous = await createAccountHandler()(new Request(`${ORIGIN}/api/v1/account`), prod.env);
  assert.deepEqual((await anonymous.json()).accountFeatures, ALL_OFF);
});

test('L2: a fully configured Worker (staging shape) reports every control on, natively too', async () => {
  const h = createAccountHarness({ env: PHASE4 });
  const res = await h.send('/api/v1/account', { cookie: h.cookie });
  assert.deepEqual((await res.json()).accountFeatures, ALL_ON);
  assert.deepEqual(accountFeatures(h.env, 'ios'), ALL_ON);
  assert.deepEqual(accountFeatures(h.env, 'android'), ALL_ON);
});

test('L2: each prerequisite switches off exactly the features whose routes need it', async () => {
  const h = createAccountHarness({ env: PHASE4 });
  const cases = [
    ['ACCOUNT_SENSITIVE', undefined, ['deletion', 'sessions', 'export']],
    ['AUTH_GUARD', undefined, ['deletion']],
    ['EMAIL_HMAC_KEY', undefined, ['deletion']],
    ['RPC_PROOF_KEY', undefined, ['deletion']],
    ['ERASURE_LIST', undefined, ['deletion']],
    ['STEPUP_KEY', undefined, ['deletion']],
    ['MAILER', undefined, ['deletion']],
    ['PUBLIC_IP', undefined, ['deletion']],
    ['CAP_OFF_ACCOUNT_DELETION', 'true', ['deletion']],
    ['ACCOUNT_CONTROLS_ENABLED', undefined, ['sessions', 'export', 'shelf']],
    ['SESSION_REGISTRY_ENABLED', undefined, ['sessions']],
    ['BACKUP_RATE_LIMIT', undefined, ['shelf']],
    ['CAP_OFF_SHELF_WRITES', 'true', ['shelf']],
    ['SUPABASE_PUBLISHABLE_KEY', undefined, ACCOUNT_FEATURES],
  ];
  for (const [name, value, off] of cases) {
    const env = { ...h.env, [name]: value };
    if (value === undefined) delete env[name];
    const features = accountFeatures(env, 'web');
    for (const feature of ACCOUNT_FEATURES) {
      assert.equal(features[feature], !off.includes(feature), `${name}: ${feature}`);
    }
    for (const feature of off) assert.ok(accountFeatureGaps(env, 'web')[feature].length > 0, `${name}: ${feature} names a gap`);
  }
});

test('L2: the CAP_OFF_BACKUP_WRITES freeze keeps shelf on: list and open work, put and discard answer 503', async () => {
  const shelved = { id: 7, format: 3, reason: 'chooser', createdAt: '2026-12-07T12:00:00Z', expiresAt: '2027-01-06T12:00:00Z' };
  const h = createAccountHarness({
    env: { ...PHASE4, CAP_OFF_BACKUP_WRITES: 'true' },
    rpc: {
      mythseal_shelf_list: async () => ({ data: { items: [shelved], used: 5139, max: 8388608 }, error: null }),
      mythseal_shelf_get: async () => ({ data: { ...shelved, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })) }, error: null }),
    },
  });
  // Only shelf writes pause, so no feature changes; GET account reports the same as accountFeatures.
  assert.deepEqual(accountFeatures(h.env, 'web'), ALL_ON);
  assert.deepEqual(accountFeatureGaps(h.env, 'web').shelf, []);
  const account = await h.send('/api/v1/account', { cookie: h.cookie });
  assert.deepEqual((await account.json()).accountFeatures, ALL_ON);

  const list = await h.send('/api/v3/shelf', { cookie: h.cookie });
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).items, [shelved]);
  const open = await h.send('/api/v3/shelf/7', { cookie: h.cookie });
  assert.equal(open.status, 200);
  assert.equal((await open.json()).id, 7);

  const put = await h.send('/api/v3/shelf', {
    method: 'POST',
    cookie: h.cookie,
    body: { format: 3, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })), clientKey: '11111111-2222-4333-8444-555555555555', reason: 'chooser' },
  });
  assert.equal(put.status, 503);
  assert.deepEqual((await put.json()).error, { code: 'cloud_unavailable', message: 'Cloud shelf writes are temporarily paused.' });
  const discard = await h.send('/api/v3/shelf/7', { method: 'DELETE', cookie: h.cookie, headers: { origin: ORIGIN } });
  assert.equal(discard.status, 503);
  assert.deepEqual((await discard.json()).error, { code: 'cloud_unavailable', message: 'Cloud shelf writes are temporarily paused.' });
  assert.deepEqual(h.rpcCalls('mythseal_shelf_put'), []);
  assert.deepEqual(h.rpcCalls('mythseal_shelf_delete'), []);
});

test('L2: without the controls migration flag the shelf, export and device routes fail closed before any RPC', async () => {
  const prod = productionWorker();
  const snapshot = createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' }));
  const routes = [
    ['/api/v1/account/sessions', {}, 'account_unavailable'],
    ['/api/v1/account/sessions/revoke', { method: 'POST', body: { sessionId: '11111111-2222-4333-8444-555555555555' } }, 'account_unavailable'],
    ['/api/v1/account/export', {}, 'account_unavailable'],
    ['/api/v3/shelf', {}, 'cloud_unavailable'],
    ['/api/v3/shelf', { method: 'POST', body: { format: 3, snapshot, clientKey: '11111111-2222-4333-8444-555555555555', reason: 'chooser' } }, 'cloud_unavailable'],
    ['/api/v3/shelf/7', {}, 'cloud_unavailable'],
    ['/api/v3/shelf/7', { method: 'DELETE', headers: { origin: ORIGIN } }, 'cloud_unavailable'],
  ];
  for (const [path, options, code] of routes) {
    const res = await prod.send(path, options);
    assert.equal(res.status, 503, `${options.method ?? 'GET'} ${path}`);
    assert.equal((await res.json()).error.code, code, path);
  }
  assert.deepEqual(prod.rpcNames(), [], 'no RPC from the 20261212 migration is ever called');
});

test('L2: the CAP_OFF_ACCOUNT_DELETION kill switch stops the delete route before any intent or RPC', async () => {
  const h = createAccountHarness({ env: { CAP_OFF_ACCOUNT_DELETION: 'true' } });
  const res = await h.send('/api/v1/account/delete', { method: 'POST', cookie: h.cookie, body: { d: 'AbCdEfGhIjKlMnOpQrStUv', confirm: 'delete-account' } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, 'deletion_unavailable');
  assert.deepEqual(h.rpcCalls('mythseal_account_delete'), []);
});

test('C2: production with V3 on and a web client sending Mythseal-Client keeps v1/v3 backup on the original RPCs', async () => {
  const row = (params, version) => ({ data: { revision: (params?.p_expected_revision ?? 0) + 1, updatedAt: '2026-12-07T12:00:00Z', snapshot: params?.p_snapshot ?? null }, error: null, status: 200, version });
  const prod = productionWorker({
    extra: { JOURNEY_V3_ENABLED: 'true' },
    rpc: {
      mythseal_backup_read: () => ({ data: null, error: null, status: 200 }),
      mythseal_backup_v3_read: () => ({ data: null, error: null, status: 200 }),
      mythseal_backup_v3_write: params => row(params, 3),
      mythseal_backup_write: params => row(params, 1),
    },
  });
  const headers = { 'mythseal-client': 'web/0.7.0' };
  const account = await prod.send('/api/v1/account', { headers });
  assert.deepEqual((await account.json()).journeyVersions, [1, 3]);

  for (const path of ['/api/v1/journey', '/api/v3/journey']) {
    const read = await prod.send(path, { headers });
    assert.equal(read.status, 200, path);
    assert.equal('formatsWithData' in (await read.json()), false, `${path}: no mythseal_backup_formats call`);
  }
  const put = await prod.send('/api/v3/journey', {
    method: 'PUT',
    headers,
    body: { expectedRevision: 0, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })) },
  });
  assert.equal(put.status, 200);
  assert.deepEqual(prod.rpcNames(), ['mythseal_backup_read', 'mythseal_backup_v3_read', 'mythseal_backup_v3_write']);
});

test('C2: with the controls migration declared, a web write uses replace with a writer label, header or not', async () => {
  for (const headers of [{}, { 'mythseal-client': 'web/0.7.0' }]) {
    const h = createAccountHarness({
      env: { ACCOUNT_CONTROLS_ENABLED: 'true' },
      rpc: {
        mythseal_backup_v3_replace: async params => ({ data: { revision: 1, updatedAt: '2026-12-07T12:00:00Z', snapshot: params.p_snapshot, writerPlatform: 'web', writerCode: params.p_writer_code }, error: null }),
        mythseal_backup_v3_read: async () => ({ data: null, error: null }),
        mythseal_backup_formats: async () => ({ data: [3], error: null }),
      },
    });
    const put = await h.send('/api/v3/journey', {
      method: 'PUT',
      cookie: h.cookie,
      headers: { 'x-mythseal-account': USER.id, ...headers },
      body: { expectedRevision: 0, snapshot: createSnapshot(createProfile({ now: '2026-12-07T12:00:00Z' })) },
    });
    assert.equal(put.status, 200);
    assert.equal(h.rpcCalls('mythseal_backup_v3_replace')[0][2].p_writer_platform, 'web');
    const read = await h.send('/api/v3/journey', { cookie: h.cookie, headers: { 'x-mythseal-account': USER.id, ...headers } });
    assert.deepEqual((await read.json()).formatsWithData, [3]);
  }
});
