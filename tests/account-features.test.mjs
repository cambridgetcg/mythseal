// Account review L2 and C2 (server side): GET account reports `accountFeatures`, computed from
// the same configuration checks the routes use to fail closed, and Phase 4 RPCs are called only
// where the owner has declared the controls migration applied, never because the client sends
// Mythseal-Client (the web will). Its fifth flag, tradingPost, makes the Trading Post routes'
// own checks (server/trading-worker.mjs), so 萬象集市's entry shows only when they would answer
// (the owner, 2026-12-10).

import assert from 'node:assert/strict';
import test from 'node:test';

import { readFileSync } from 'node:fs';
import { createAccountHandler } from '../server/account-api.mjs';
import { ACCOUNT_FEATURES, accountFeatureGaps, accountFeatures, tradingPostGaps } from '../server/capabilities.mjs';
import { createWorkersTradingHandler } from '../server/trading-worker.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { USER, createAccountHarness } from './support/account-harness.mjs';

const ORIGIN = 'https://mythseal.com';
const ALL_OFF = Object.freeze({ deletion: false, sessions: false, export: false, shelf: false, tradingPost: false });
const ALL_ON = Object.freeze({ deletion: true, sessions: true, export: true, shelf: true, tradingPost: true });
// The four account controls on, the Trading Post off: staging's shape while MARKET_BETA_ENABLED is "false".
const CONTROLS_ON = Object.freeze({ ...ALL_ON, tradingPost: false });
const PHASE4 = Object.freeze({ ACCOUNT_CONTROLS_ENABLED: 'true', SESSION_REGISTRY_ENABLED: 'true' });
const IOS_ORIGIN = 'capacitor://localhost';
const ANDROID_ORIGIN = 'https://localhost';
// What the Trading Post routes need to answer: the flag, a Hyperdrive binding, and for native callers the native channel.
const TRADING = Object.freeze({
  MARKET_BETA_ENABLED: 'true',
  HYPERDRIVE: Object.freeze({ connectionString: 'postgresql://game:secret@hyperdrive.invalid:5432/mythseal' }),
  NATIVE_ENABLED: 'true',
  NATIVE_ORIGINS: `${IOS_ORIGIN},${ANDROID_ORIGIN}`,
});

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
  assert.deepEqual((await res.json()).accountFeatures, CONTROLS_ON);
  assert.deepEqual(accountFeatures(h.env, 'ios'), CONTROLS_ON);
  assert.deepEqual(accountFeatures(h.env, 'android'), CONTROLS_ON);
  const open = createAccountHarness({ env: { ...PHASE4, ...TRADING } });
  const all = await open.send('/api/v1/account', { cookie: open.cookie });
  assert.deepEqual((await all.json()).accountFeatures, ALL_ON);
  for (const platform of ['web', 'ios', 'android', 'desktop']) assert.deepEqual(accountFeatures(open.env, platform), ALL_ON, platform);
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
    ['SUPABASE_PUBLISHABLE_KEY', undefined, ['deletion', 'sessions', 'export', 'shelf']],
    ['MARKET_BETA_ENABLED', undefined, ['tradingPost']],
    ['MARKET_BETA_ENABLED', 'false', ['tradingPost']],
    ['LEDGER_ENABLED', 'false', ['tradingPost']],
    ['HYPERDRIVE', undefined, ['tradingPost']],
    ['HYPERDRIVE', { connectionString: 'https://hyperdrive.invalid/' }, ['tradingPost']],
    ['HYPERDRIVE', {}, ['tradingPost']],
  ];
  for (const [name, value, off] of cases) {
    const env = { ...h.env, ...TRADING, [name]: value };
    if (value === undefined) delete env[name];
    const features = accountFeatures(env, 'web');
    for (const feature of ACCOUNT_FEATURES) {
      assert.equal(features[feature], !off.includes(feature), `${name}: ${feature}`);
    }
    for (const feature of off) assert.ok(accountFeatureGaps(env, 'web')[feature].length > 0, `${name}: ${feature} names a gap`);
  }
});

// ---- tradingPost: 萬象集市's entry follows the Trading Post routes' own checks (owner, 2026-12-10) ----

test('tradingPost: production\'s configuration (wrangler.jsonc: no MARKET_BETA_ENABLED, no Hyperdrive) reports false, web and native', async () => {
  const production = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(production.vars.MARKET_BETA_ENABLED, undefined);
  assert.equal(production.hyperdrive, undefined);
  const env = { ...production.vars, ...productionWorker().env };
  for (const platform of ['web', 'ios', 'android', 'desktop']) {
    assert.equal(accountFeatures(env, platform).tradingPost, false, platform);
  }
  assert.deepEqual(tradingPostGaps(env, 'web'), ['MARKET_BETA_ENABLED', 'HYPERDRIVE']);
  assert.deepEqual(tradingPostGaps(env, 'ios'), ['MARKET_BETA_ENABLED', 'NATIVE_ENABLED', 'HYPERDRIVE']);
  assert.deepEqual(accountFeatureGaps(env, 'web').tradingPost, ['MARKET_BETA_ENABLED', 'HYPERDRIVE']);
  // Signed in and signed out, GET account says the same.
  const prod = productionWorker({ extra: production.vars });
  assert.equal((await (await prod.send('/api/v1/account')).json()).accountFeatures.tradingPost, false);
  const anonymous = await createAccountHandler()(new Request(`${ORIGIN}/api/v1/account`), prod.env);
  assert.equal((await anonymous.json()).accountFeatures.tradingPost, false);
});

test('tradingPost: true only when every prerequisite is present; any one missing turns it off (web and native)', () => {
  const env = { ...TRADING };
  for (const platform of ['web', 'ios', 'android', 'desktop']) {
    assert.equal(accountFeatures(env, platform).tradingPost, true, platform);
    assert.deepEqual(tradingPostGaps(env, platform), [], platform);
  }
  // Nothing besides the Trading Post's own checks: no Supabase, limiter or account-controls flag.
  assert.equal(accountFeatures({ MARKET_BETA_ENABLED: 'true', HYPERDRIVE: TRADING.HYPERDRIVE }, 'web').tradingPost, true);
  assert.equal(accountFeatures({ ...env, LEDGER_ENABLED: 'true' }, 'web').tradingPost, true, 'only "false" closes the ledger');
  const missing = [
    ['MARKET_BETA_ENABLED', undefined, ['web', 'ios', 'android', 'desktop']],
    ['MARKET_BETA_ENABLED', 'TRUE', ['web', 'ios', 'android', 'desktop']],
    ['LEDGER_ENABLED', 'false', ['web', 'ios', 'android', 'desktop']],
    ['HYPERDRIVE', undefined, ['web', 'ios', 'android', 'desktop']],
    ['HYPERDRIVE', { connectionString: '' }, ['web', 'ios', 'android', 'desktop']],
    ['HYPERDRIVE', { connectionString: 'mysql://u:p@db.invalid/x' }, ['web', 'ios', 'android', 'desktop']],
    ['HYPERDRIVE', { connectionString: 'postgresql://' }, ['web', 'ios', 'android', 'desktop']],
    ['NATIVE_ENABLED', undefined, ['ios', 'android', 'desktop']],
    ['NATIVE_ENABLED', 'false', ['ios', 'android', 'desktop']],
  ];
  for (const [name, value, off] of missing) {
    const changed = { ...env, [name]: value };
    if (value === undefined) delete changed[name];
    for (const platform of ['web', 'ios', 'android', 'desktop']) {
      assert.equal(accountFeatures(changed, platform).tradingPost, !off.includes(platform), `${name}=${JSON.stringify(value)} on ${platform}`);
      assert.equal(tradingPostGaps(changed, platform).length > 0, off.includes(platform), `${name} names a gap on ${platform}`);
    }
  }
});

test('tradingPost: GET account reports it from configuration only, web and native, with no database or ledger call', async () => {
  const open = createAccountHarness({ env: TRADING });
  const web = await open.send('/api/v1/account');
  assert.equal(web.status, 200);
  assert.equal((await web.json()).accountFeatures.tradingPost, true);
  for (const origin of [IOS_ORIGIN, ANDROID_ORIGIN]) {
    const native = await open.send('/api/native/v1/account', { headers: { origin } });
    assert.equal(native.status, 200, origin);
    assert.equal((await native.json()).accountFeatures.tradingPost, true, origin);
  }
  const closed = createAccountHarness({ env: { ...TRADING, HYPERDRIVE: undefined } });
  assert.equal((await (await closed.send('/api/v1/account')).json()).accountFeatures.tradingPost, false);
  const native = await closed.send('/api/native/v1/account', { headers: { origin: IOS_ORIGIN } });
  assert.equal((await native.json()).accountFeatures.tradingPost, false);
  // The account handler makes no RPC for this flag (it has no ledger or pg import at all).
  assert.deepEqual(open.calls.filter(call => call[0] === 'rpc'), []);
  assert.deepEqual(closed.calls.filter(call => call[0] === 'rpc'), []);
});

test('tradingPost agrees with the Trading Post routes: true exactly when they get past their fail-closed checks', async () => {
  const GATE_CODES = new Set(['MARKET_BETA_DISABLED', 'LEDGER_DISABLED', 'NATIVE_DISABLED', 'TRADING_DB_UNAVAILABLE']);
  let reached = 0;
  const handler = createWorkersTradingHandler({ createPool: () => { reached += 1; throw new Error('past the gate'); } });
  const variants = [
    {},
    { MARKET_BETA_ENABLED: 'false' },
    { MARKET_BETA_ENABLED: undefined },
    { LEDGER_ENABLED: 'false' },
    { LEDGER_ENABLED: 'true' },
    { NATIVE_ENABLED: 'false' },
    { NATIVE_ENABLED: undefined },
    { HYPERDRIVE: undefined },
    { HYPERDRIVE: { connectionString: 'https://hyperdrive.invalid/' } },
  ];
  for (const variant of variants) {
    const env = { APP_ORIGIN: ORIGIN, ...TRADING, ...variant };
    for (const [key, value] of Object.entries(variant)) if (value === undefined) delete env[key];
    for (const [platform, path, headers] of [['web', '/api/v1/ledger/account', {}], ['ios', '/api/native/v1/ledger/account', { origin: IOS_ORIGIN }], ['android', '/api/native/v1/ledger/account', { origin: ANDROID_ORIGIN }]]) {
      const before = reached;
      const res = await handler(new Request(`${ORIGIN}${path}`, { headers }), env);
      const body = await res.json();
      const gated = res.status === 503 && GATE_CODES.has(body.error.code) && reached === before;
      assert.equal(accountFeatures(env, platform).tradingPost, !gated, `${JSON.stringify(variant)} on ${platform}: ${res.status} ${body.error.code}`);
    }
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
  assert.deepEqual(accountFeatures(h.env, 'web'), CONTROLS_ON);
  assert.deepEqual(accountFeatureGaps(h.env, 'web').shelf, []);
  const account = await h.send('/api/v1/account', { cookie: h.cookie });
  assert.deepEqual((await account.json()).accountFeatures, CONTROLS_ON);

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
