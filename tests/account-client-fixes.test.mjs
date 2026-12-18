// Client-side fixes from the 2026-12-04 account review and Supabase configuration check:
// L2 (Phase 3/4 controls only where accountFeatures says they work), config A1 (outage codes),
// C1 (older cloud copies stay restorable), C2 (web Mythseal-Client), C3/C6 (device list states),
// C4 (first-sign-in chooser; the copy not chosen goes to the shelf), D7 (pending deletion
// survives a reload). The production-today tests drive main's server/account-api.mjs as
// production runs it, to show this client keeps email sign-in and v1/v3 backup working there;
// the M10 tests drive it as a Phase 4 Worker over the account branch's known-writer shelving.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ACCOUNT_ERROR_MESSAGES, ACCOUNT_FEATURES, PENDING_DELETION_KEY, WEB_CLIENT_VERSION,
  createAccountController, readAccountFeatures,
} from '../account-client.mjs';
import { OFFLINE_ACCOUNT_STATE, createOfflineAccount } from '../account-offline.mjs';
import { accountMarkup } from '../account-ui.mjs';
import { createSnapshot, fingerprintProfile, restoreSnapshot } from '../cloud-save.mjs';
import { LEGACY_CARD_IDS } from '../engine.mjs';
import { createProfile } from '../progression.mjs';
import { createAccountHandler } from '../server/account-api.mjs';
import { base64UrlEncode } from '../server/auth-proofs.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const now = '2026-12-07T12:00:00.000Z';
const user = { id: 'owner-one', email: 'player@example.com' };
// Every account control on. The Trading Post's flag does not touch 旅程閣, so it stays as today's Workers send it.
const ALL = Object.freeze({ deletion: true, sessions: true, export: true, shelf: true, tradingPost: false });
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function profileWith({ coins = 420, played = 0 } = {}) {
  const profile = createProfile({ now });
  profile.coins = coins;
  profile.stats.played = played;
  return profile;
}
const saved = (revision = 1, coins = 420, extra = {}) => ({ revision, backup: { revision, updatedAt: now, snapshot: createSnapshot(profileWith({ coins })), ...extra } });
function legacyCloud(revision = 7, coins = 987) {
  const value = saved(revision, coins), p = value.backup.snapshot.profile;
  value.backup.snapshot.version = 1; p.version = 3; p.collectionVersion = 1; p.collectionExpansion = 1; delete p.wx01; delete p.expansion;
  p.instances.forEach(card => { delete card.printId; });
  for (const key of ['inventory', 'levels']) p[key] = Object.fromEntries(LEGACY_CARD_IDS.map(id => [id, p[key][id]]));
  return value;
}

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
  };
}

/** A scripted web controller: the account reply carries `features`; /api/v1/journey answers
 * `legacy`; every other request takes the next queued reply. */
function harness({ features, legacy = { backup: null, revision: 0 }, queue = [], profile = profileWith(), storage = null, clientVersion, platform, nowMs } = {}) {
  let local = profile;
  const requests = [], restores = [], erased = [];
  const pending = [...queue];
  const controller = createAccountController({
    getLocalProfile: () => local,
    restoreLocalProfile: async (snapshot, expected) => {
      assert.equal(fingerprintProfile(local), expected);
      restores.push(snapshot);
      local = restoreSnapshot(snapshot, { now });
    },
    eraseLocalProfile: async () => { erased.push(true); },
    withSessionLock: operation => operation(),
    storage,
    ...(clientVersion ? { clientVersion } : {}),
    ...(platform ? { platform } : {}),
    ...(nowMs ? { now: () => nowMs } : {}),
    fetchImpl: async (url, init) => {
      requests.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
      if (url === '/api/v1/journey' && init.method === 'GET') return reply(legacy);
      const next = pending.shift();
      assert.notEqual(next, undefined, `Unexpected request ${init.method} ${url}`);
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next(url, init) : next;
    },
  });
  return { controller, requests, restores, erased, pending, get profile() { return local; }, set profile(value) { local = value; } };
}
const accountReply = (features, extra = {}) => reply({ authenticated: true, user, emailEnabled: true, journeyVersions: [1, 3], ...(features !== undefined ? { accountFeatures: features } : {}), ...extra });
const signedInState = extra => ({ ...OFFLINE_ACCOUNT_STATE, initialized: true, backendAvailable: true, emailEnabled: true, account: user, cloudLoaded: true, journeyVersion: 3, journeyVersions: [1, 3], backupVersion: 3, ...extra });

// ---- L2: Phase 3/4 controls follow accountFeatures ----

test('L2 readAccountFeatures: absent or malformed means an older Worker (null); each flag is true only when exactly true', () => {
  assert.deepEqual(ACCOUNT_FEATURES, ['deletion', 'sessions', 'export', 'shelf', 'tradingPost']);
  for (const value of [{}, { accountFeatures: null }, { accountFeatures: [] }, { accountFeatures: 'all' }, null]) assert.equal(readAccountFeatures(value), null);
  assert.deepEqual(readAccountFeatures({ accountFeatures: { deletion: true, sessions: 'true', export: 1, extra: true } }),
    { deletion: true, sessions: false, export: false, shelf: false, tradingPost: false }, 'a Worker that sends no tradingPost reads as false');
  assert.deepEqual(readAccountFeatures({ accountFeatures: { tradingPost: true } }),
    { deletion: false, sessions: false, export: false, shelf: false, tradingPost: true });
  for (const value of ['true', 1, {}, null]) assert.equal(readAccountFeatures({ accountFeatures: { tradingPost: value } }).tradingPost, false, JSON.stringify(value));
});

test('L2 a Worker without accountFeatures shows no device list, shelf, export or deletion control; 登出其他裝置 stays', async () => {
  const game = harness({ queue: [accountReply(undefined), reply(saved())] });
  assert.equal(await game.controller.init(), true);
  assert.equal(game.controller.getState().accountFeatures, null);
  const html = accountMarkup(game.controller.getState(), game.profile);
  for (const action of ['account-load-sessions', 'account-load-shelf', 'account-export', 'account-confirm-delete-account']) {
    assert.doesNotMatch(html, new RegExp(`data-action="${action}"`), action);
  }
  assert.match(html, /data-action="account-logout-others"/);
  // Lists or a delete dialog left in state by an older code path still render nothing.
  const stale = accountMarkup({ ...game.controller.getState(), sessions: [], shelf: [], confirmation: { action: 'delete-account' } }, game.profile);
  assert.doesNotMatch(stale, /已登入裝置|30 日暫存架|永久刪除萬象契帳戶|目前沒有其他裝置/);
});

test('L2 each control appears only with its own flag', () => {
  const profile = profileWith();
  const cases = { deletion: 'account-confirm-delete-account', sessions: 'account-load-sessions', export: 'account-export', shelf: 'account-load-shelf' };
  for (const [name, action] of Object.entries(cases)) {
    const html = accountMarkup(signedInState({ accountFeatures: { deletion: false, sessions: false, export: false, shelf: false, [name]: true } }), profile);
    for (const [other, otherAction] of Object.entries(cases)) {
      assert.equal(new RegExp(`data-action="${otherAction}"`).test(html), other === name, `${name} flag → ${otherAction}`);
    }
  }
  const dialog = accountMarkup(signedInState({ accountFeatures: { ...ALL, export: false }, confirmation: { action: 'delete-account' } }), profile);
  assert.match(dialog, /永久刪除萬象契帳戶/);
  assert.doesNotMatch(dialog, /先下載帳戶資料|建議先下載/, 'the dialog offers export only where export works');
});

test('L2 the offline (store) controller state carries the same new fields, all off', () => {
  assert.equal(OFFLINE_ACCOUNT_STATE.accountFeatures, null);
  assert.deepEqual(OFFLINE_ACCOUNT_STATE.olderBackups, []);
  assert.equal(OFFLINE_ACCOUNT_STATE.chooser, null);
  assert.equal(OFFLINE_ACCOUNT_STATE.deletionInDoubt, false);
  const client = createAccountController({ getLocalProfile: () => null, restoreLocalProfile: async () => null, fetchImpl: async () => { throw new Error('not called'); } });
  assert.deepEqual(Object.keys(OFFLINE_ACCOUNT_STATE).sort(), Object.keys(client.getState()).sort());
  assert.deepEqual(Object.keys(createOfflineAccount()).sort(), Object.keys(client).sort());
});

// ---- Config A1: outages are "temporarily unavailable", never "not open yet" ----

test('A1 outage codes have their own temporary messages; none says sign-in is not open yet', () => {
  for (const code of ['auth_service_unavailable', 'account_service_unavailable', 'email_unavailable']) {
    const text = ACCOUNT_ERROR_MESSAGES[code];
    assert.equal(typeof text, 'string', code);
    assert.doesNotMatch(text, /暫未開放|尚未開放/, code);
    assert.match(text, /暫時/, code);
    assert.match(text, /此裝置的旅程仍然保留/, code);
    assert.match(text, /稍後再試/, code);
  }
  assert.match(ACCOUNT_ERROR_MESSAGES.auth_service_unavailable, /登入/);
  assert.match(ACCOUNT_ERROR_MESSAGES.account_service_unavailable, /雲端/);
  // Sign-in switched off by configuration still says so, from GET account's emailEnabled.
  assert.match(ACCOUNT_ERROR_MESSAGES.email_disabled, /登入暫未開放/);
  assert.match(accountMarkup({ ...OFFLINE_ACCOUNT_STATE, initialized: true, emailEnabled: false }, profileWith()), /登入暫未開放/);
});

test('A1 a sign-in outage keeps the form and shows the outage text; a signed-in outage offers reconnect', async () => {
  const signIn = harness({ queue: [reply({ authenticated: false, user: null, emailEnabled: true }), reply({ error: { code: 'auth_service_unavailable' } }, 503)] });
  await signIn.controller.init();
  assert.equal(await signIn.controller.requestCode('player@example.com'), false);
  const html = accountMarkup(signIn.controller.getState(), signIn.profile);
  assert.match(html, /登入服務暫時未能連線/);
  assert.match(html, /data-account-form="email"/);
  assert.doesNotMatch(html, /暫未開放/);

  const cloud = harness({ queue: [reply({ error: { code: 'account_service_unavailable' } }, 503)] });
  assert.equal(await cloud.controller.init(), false);
  const panel = accountMarkup(cloud.controller.getState(), cloud.profile);
  assert.match(panel, /雲端旅程閣暫時未能連線/);
  assert.match(panel, /data-action="account-retry"/);
  assert.doesNotMatch(panel, /暫未開放/);
});

// ---- C2: the web announces Mythseal-Client ----

test('C2 WEB_CLIENT_VERSION matches package.json, so the web announces the release it is', () => {
  assert.equal(WEB_CLIENT_VERSION, JSON.parse(read('package.json')).version);
  // app.mjs passes no clientVersion on the web, so the controller's default applies.
  assert.doesNotMatch(read('app.mjs').match(/const account = createAccountController\(\{[\s\S]*?\n\}\);/)[0], /clientVersion/);
});

test('C2 the web sends Mythseal-Client web/<version>: always on GET account, elsewhere only to a Worker that knows the contract', async () => {
  const header = request => request.headers['Mythseal-Client'];
  const expected = `web/${WEB_CLIENT_VERSION}`;

  // An older Worker (no accountFeatures): only GET account announces; journey writes stay as today.
  const old = harness({ queue: [accountReply(undefined), reply(saved(1)), reply(saved(2))] });
  await old.controller.init();
  assert.equal(await old.controller.upload(), true);
  assert.deepEqual(old.requests.map(r => [r.method, r.url, header(r) ?? null]), [
    ['GET', '/api/v1/account', expected], ['GET', '/api/v3/journey', null], ['GET', '/api/v1/journey', null], ['PUT', '/api/v3/journey', null],
  ]);

  // A contract-aware Worker without the account-controls migration (shelf off): announced
  // everywhere except journey calls, whose announced v3 PUT would need that migration.
  const noShelf = harness({ queue: [reply({ authenticated: false, user: null, emailEnabled: true, accountFeatures: { ...ALL, shelf: false } }), reply({ sent: true }), reply({ authenticated: true }), accountReply({ ...ALL, shelf: false }), reply(saved(1)), reply(saved(2))] });
  await noShelf.controller.init();
  await noShelf.controller.requestCode('player@example.com');
  noShelf.controller.setDraft('token', '123456');
  await noShelf.controller.verifyCode('123456');
  assert.equal(await noShelf.controller.upload(), true);
  for (const r of noShelf.requests) assert.equal(header(r) ?? null, r.url.endsWith('/journey') ? null : expected, `${r.method} ${r.url}`);

  // With the shelf (migration present) every call announces, journey included.
  const full = harness({ queue: [accountReply(ALL), reply(saved(1)), reply(saved(2))] });
  await full.controller.init();
  assert.equal(await full.controller.upload(), true);
  assert(full.requests.every(r => header(r) === expected));

  // Native builds always announce their own platform and version.
  const native = harness({ clientVersion: '0.7.0', platform: 'ios', queue: [accountReply(undefined), reply(saved(1))] });
  await native.controller.init();
  assert(native.requests.every(r => header(r) === 'ios/0.7.0'));
});

// ---- C1: older copies stay restorable after a v3 backup ----

test('C1 a v1 copy stays listed and restorable after the first v3 upload', async () => {
  const legacy = legacyCloud(7, 987);
  const game = harness({ legacy, queue: [accountReply(undefined), reply({ backup: null, revision: 0 }), reply(saved(1, 420))] });
  await game.controller.init();
  assert.equal(game.controller.getState().backupVersion, 1, 'the v1 copy stands in for the empty v3 namespace');
  assert.deepEqual(game.controller.getState().olderBackups, []);
  assert.equal(await game.controller.upload(), true);
  const state = game.controller.getState();
  assert.equal(state.backupVersion, 3);
  assert.deepEqual(state.olderBackups.map(entry => [entry.version, entry.revision, entry.summary.coins]), [[1, 7, 987]], 'the v1 copy moved to the older list, not out of the game');

  // Every later read still offers it.
  game.pending.push(reply(saved(1, 420)));
  assert.equal(await game.controller.refreshCloud(), true);
  assert.deepEqual(game.controller.getState().olderBackups.map(entry => entry.version), [1]);
  const html = accountMarkup(game.controller.getState(), game.profile);
  assert.match(html, /較早的雲端備份/);
  assert.match(html, /data-action="account-confirm-restore-older" data-id="1"/);

  // Restore it: the namespace is read again and checked, then restored.
  assert.equal(game.controller.setConfirmation('restore', { version: 1 }), true);
  assert.equal(game.controller.getState().confirmation.older, true);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /將此裝置恢復至較早的雲端旅程/);
  assert.equal(await game.controller.restore(), true);
  assert.equal(game.restores.length, 1);
  assert.equal(game.restores[0].version, 1);
  assert.equal(game.profile.coins, 987);
  assert.equal(game.requests.at(-1).url, '/api/v1/journey');
  assert(game.requests.every(r => r.method === 'GET' || r.url === '/api/v3/journey'), 'nothing is ever written to the v1 namespace');
});

test('C1 an older copy that changed since confirmation is refused, and an unknown version cannot be confirmed', async () => {
  const legacy = legacyCloud(7);
  const game = harness({ legacy, queue: [accountReply(undefined), reply(saved(2)), reply(saved(2))] });
  await game.controller.init();
  assert.equal(game.controller.setConfirmation('restore', { version: 2 }), false);
  assert.equal(game.controller.setConfirmation('restore', { version: 1 }), true);
  legacy.revision = 8; legacy.backup.revision = 8;
  assert.equal(await game.controller.restore(), false);
  assert.equal(game.restores.length, 0);
  assert.equal(game.controller.getState().conflict, true);
});

test('C1 after the v3 copy is deleted, the listed v1 copy can still be confirmed and restored', async () => {
  const game = harness({ legacy: legacyCloud(7, 987), queue: [accountReply(undefined), reply(saved(2, 420)), reply({ backup: null, revision: 3 })] });
  await game.controller.init();
  assert.equal(game.controller.setConfirmation('delete'), true);
  assert.equal(await game.controller.deleteBackup(), true);
  let state = game.controller.getState();
  assert.equal(state.backup, null);
  assert.deepEqual(state.olderBackups.map(entry => entry.version), [1]);
  assert.match(accountMarkup(state, game.profile), /data-action="account-confirm-restore-older" data-id="1"(?! disabled)/);
  assert.equal(game.controller.setConfirmation('restore', { version: 1 }), true, 'the enabled button does something');
  state = game.controller.getState();
  assert.equal(state.confirmation.older, true);
  assert.equal(state.confirmation.revision, 7);
  assert.equal(await game.controller.restore(), true);
  assert.equal(game.profile.coins, 987);
  // With nothing older to offer, a restore without a copy is still refused.
  assert.equal(game.controller.setConfirmation('restore'), false);
});

test('C1 app.mjs wires the older-copy restore button to setConfirmation with its version', () => {
  assert.match(read('app.mjs'), /'account-confirm-restore-older': \(\) => account\.setConfirmation\('restore', \{ version: Number\(id\) \}\),/);
});

// ---- C4: first-sign-in chooser and shelving the device journey ----

function signInHarness({ features = ALL, cloud = saved(3, 900, { writerPlatform: 'ios', writerCode: 'iphone' }), played = 4, after = [] } = {}) {
  return harness({
    profile: profileWith({ coins: 150, played }),
    queue: [reply({ authenticated: false, user: null, emailEnabled: true, accountFeatures: features }), reply({ sent: true }), reply({ authenticated: true }), accountReply(features), reply(cloud), ...after],
  });
}
async function signIn(game) {
  await game.controller.init();
  await game.controller.requestCode('player@example.com');
  await game.controller.verifyCode('123456');
}

test('C4 first sign-in with two played journeys opens the chooser; keeping the account copy shelves this device first', async () => {
  const cloud = saved(3, 900, { writerPlatform: 'ios', writerCode: 'iphone' });
  const order = [];
  const game = signInHarness({ cloud, after: [
    reply(cloud),
    (url, init) => { order.push('shelf'); return reply({ id: 41, expiresAt: '2027-01-06T12:00:00Z' }); },
  ] });
  await signIn(game);
  assert.deepEqual(game.controller.getState().chooser, { reason: 'first_sign_in' });
  const html = accountMarkup(game.controller.getState(), game.profile);
  assert.match(html, /此裝置與帳戶各有一段旅程/);
  assert.match(html, /保留此裝置的旅程/);
  assert.match(html, /改用帳戶的旅程/);
  assert.match(html, /來自iPhone/);

  const device = structuredClone(game.profile);
  assert.equal(game.controller.setConfirmation('restore'), true);
  const { shelve } = game.controller.getState().confirmation;
  assert.equal(shelve.reason, 'first_sign_in');
  assert.match(shelve.clientKey, /^[0-9a-f-]{36}$/);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /收入 30 日暫存架/);
  assert.equal(await game.controller.restore(), true);
  const post = game.requests.find(r => r.method === 'POST' && r.url === '/api/v3/shelf');
  assert.deepEqual(post.body, { format: 3, snapshot: createSnapshot(device), clientKey: shelve.clientKey, reason: 'first_sign_in' });
  assert.deepEqual(game.requests.slice(-2).map(r => `${r.method} ${r.url}`), ['GET /api/v1/journey', 'POST /api/v3/shelf'], 'shelved after the strict re-read, before the local restore');
  assert.equal(game.profile.coins, 900);
  assert.equal(game.controller.getState().chooser, null);
});

test('C4 a refused shelf put (shelf_full) restores nothing, and the retry reuses the same idempotency key', async () => {
  const cloud = saved(3, 900);
  const game = signInHarness({ cloud, after: [
    reply(cloud), reply({ error: { code: 'shelf_full' } }, 409),
    reply(cloud), reply({ id: 42, expiresAt: '2027-01-06T12:00:00Z' }),
  ] });
  await signIn(game);
  const before = structuredClone(game.profile);
  game.controller.setConfirmation('restore');
  const key = game.controller.getState().confirmation.shelve.clientKey;
  assert.equal(await game.controller.restore(), false);
  assert.equal(game.controller.getState().error, ACCOUNT_ERROR_MESSAGES.shelf_full);
  assert.deepEqual(game.profile, before);
  assert.equal(await game.controller.restore(), true);
  const keys = game.requests.filter(r => r.url === '/api/v3/shelf').map(r => r.body.clientKey);
  assert.deepEqual(keys, [key, key]);
});

test('C4 keeping this device shelves the account copy itself, then uploads over it, and closes the chooser', async () => {
  const cloud = saved(3, 900, { writerPlatform: 'ios', writerCode: 'iphone' });
  const game = signInHarness({ cloud, after: [reply({ id: 43, expiresAt: '2027-01-06T12:00:00Z' }), reply(saved(4, 150))] });
  await signIn(game);
  const html = accountMarkup(game.controller.getState(), game.profile);
  assert.match(html, /保留此裝置時，帳戶旅程會先收入 30 日暫存架/);
  assert.match(html, /改用帳戶旅程時，此裝置的旅程會留作本機回復副本，並在可行時先收入暫存架/, 'the restore side promises the recovery copy, and the shelf only when it can be used');
  assert.equal(await game.controller.upload(), true);
  assert.deepEqual(game.requests.slice(-2).map(r => `${r.method} ${r.url}`), ['POST /api/v3/shelf', 'PUT /api/v3/journey'], 'shelved before anything is replaced');
  const post = game.requests.at(-2);
  assert.deepEqual(post.body.snapshot, cloud.backup.snapshot, 'the account copy, not this device');
  assert.equal(post.body.format, 3);
  assert.equal(post.body.reason, 'first_sign_in');
  assert.match(post.body.clientKey, /^[0-9a-f-]{36}$/);
  assert.equal(game.requests.at(-1).body.expectedRevision, 3);
  assert.equal(game.controller.getState().chooser, null);
  // Later backups are routine: no client shelving.
  game.pending.push(reply(saved(5, 150)));
  game.profile = profileWith({ coins: 160, played: 5 });
  assert.equal(await game.controller.upload(), true);
  assert.equal(game.requests.filter(r => r.url === '/api/v3/shelf').length, 1);
});

test('C4 keeping this device replaces nothing until the account copy is shelved; the retry after a lost reply reuses its key', async () => {
  const cloud = saved(3, 900);
  for (const failure of [new TypeError('Failed to fetch'), reply({ error: { code: 'cloud_unavailable' } }, 503), reply({ error: { code: 'shelf_full' } }, 409)]) {
    const game = signInHarness({ cloud, after: [failure] });
    await signIn(game);
    assert.equal(await game.controller.upload(), false);
    assert(!game.requests.some(r => r.method === 'PUT'), 'the account copy was not replaced');
    assert.deepEqual(game.controller.getState().chooser, { reason: 'first_sign_in' }, 'the decision stays open');
    assert.equal(game.controller.getState().backup.revision, 3);
  }
  const game = signInHarness({ cloud, after: [new TypeError('Failed to fetch'), reply({ id: 44, expiresAt: '2027-01-06T12:00:00Z' }), reply(saved(4, 150))] });
  await signIn(game);
  assert.equal(await game.controller.upload(), false);
  assert.equal(await game.controller.upload(), true);
  const keys = game.requests.filter(r => r.url === '/api/v3/shelf').map(r => r.body.clientKey);
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], 'one idempotency key: a committed first POST is not shelved twice');
});

test('C4 keeping this device over a v1 stand-in posts nothing to the shelf: the v1 copy stays an older copy', async () => {
  const game = harness({
    legacy: legacyCloud(7, 987), profile: profileWith({ coins: 150, played: 4 }),
    queue: [reply({ authenticated: false, user: null, emailEnabled: true, accountFeatures: ALL }), reply({ sent: true }), reply({ authenticated: true }), accountReply(ALL), reply({ backup: null, revision: 0 }), reply(saved(1, 150))],
  });
  await signIn(game);
  assert.equal(game.controller.getState().backupVersion, 1);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /帳戶旅程會保留為舊版副本/);
  assert.equal(await game.controller.upload(), true);
  assert(!game.requests.some(r => r.url === '/api/v3/shelf'));
  assert.deepEqual(game.controller.getState().olderBackups.map(entry => entry.version), [1]);
});

test('C4 a client below minClient still restores over a played device: no shelf step, the recovery copy is kept', async () => {
  const cloud = saved(3, 900);
  const game = signInHarness({ cloud, after: [reply({ error: { code: 'client_upgrade_required' } }, 426), reply(cloud)] });
  await signIn(game);
  // The keep-this-device shelf POST is refused first, as the Worker checks minClient before anything else.
  assert.equal(await game.controller.upload(), false);
  assert.equal(game.controller.getState().upgradeRequired, true);
  assert(!game.requests.some(r => r.method === 'PUT'));
  const before = game.requests.length;
  const chooser = accountMarkup(game.controller.getState(), game.profile);
  assert.equal(game.controller.getState().error, ACCOUNT_ERROR_MESSAGES.client_upgrade_required);
  assert.match(chooser, /data-update-level="required"/);
  assert.match(chooser, /讀取及恢復雲端旅程仍然正常運作/);
  assert.doesNotMatch(chooser, /account-message is-error/, 'required card replaces duplicate client_upgrade_required banner');
  assert.match(chooser, /此裝置的旅程會留作本機回復副本。/);
  assert.doesNotMatch(chooser, /並在可行時先收入暫存架/, 'no shelf promise for a client the shelf refuses');
  const device = structuredClone(game.profile);
  assert.equal(game.controller.setConfirmation('restore'), true);
  assert.equal(game.controller.getState().confirmation.shelve, undefined);
  assert.equal(await game.controller.restore(), true);
  assert.deepEqual(game.requests.slice(before).map(r => `${r.method} ${r.url}`), ['GET /api/v3/journey', 'GET /api/v1/journey'], 'the strict re-read, and no shelf POST');
  assert.equal(game.restores.length, 1, 'restored through restoreLocalProfile, which keeps the recovery copy');
  assert.equal(game.profile.coins, 900);
  assert.notEqual(device.coins, 900);
  assert.match(game.controller.getState().status, /留作回復副本/);
});

test('C4 a shelf POST the server refuses (426, 503, 429, or full outside the chooser) still restores and says it was not shelved', async () => {
  const cloud = saved(3, 900);
  const cases = [
    [426, 'client_upgrade_required'], [503, 'cloud_unavailable'], [503, 'account_unavailable'], [429, 'rate_limited'], [409, 'shelf_full'],
  ];
  for (const [status, code] of cases) {
    const game = harness({ profile: profileWith({ coins: 150, played: 2 }), queue: [accountReply(ALL), reply(cloud), reply(cloud), reply({ error: { code } }, status)] });
    await game.controller.init();
    assert.equal(game.controller.setConfirmation('restore'), true);
    assert.equal(game.controller.getState().confirmation.shelve.reason, 'chooser');
    assert.equal(await game.controller.restore(), true, code);
    assert.equal(game.profile.coins, 900, code);
    assert.equal(game.restores.length, 1, code);
    assert.match(game.controller.getState().status, /暫存架暫時未能使用，原本的裝置旅程只留作本機回復副本/, code);
    assert.equal(game.controller.getState().upgradeRequired, status === 426, code);
  }
});

test('C4 a lost shelf reply stops the restore; re-confirming reuses the clientKey, so the retry adds no second row', async () => {
  const cloud = saved(3, 900);
  for (const lost of [new TypeError('Failed to fetch'), reply({ error: { code: 'backend_unavailable' } }, 500)]) {
    const game = harness({ profile: profileWith({ coins: 150, played: 2 }), queue: [accountReply(ALL), reply(cloud), reply(cloud), lost, reply(cloud), reply({ id: 45, expiresAt: '2027-01-06T12:00:00Z' })] });
    await game.controller.init();
    game.controller.setConfirmation('restore');
    const key = game.controller.getState().confirmation.shelve.clientKey;
    assert.equal(await game.controller.restore(), false);
    assert.equal(game.restores.length, 0);
    assert.equal(game.profile.coins, 150);
    assert.equal(game.controller.getState().confirmation, null);
    assert.equal(game.controller.setConfirmation('restore'), true);
    assert.equal(game.controller.getState().confirmation.shelve.clientKey, key);
    assert.equal(await game.controller.restore(), true);
    assert.deepEqual(game.requests.filter(r => r.url === '/api/v3/shelf').map(r => r.body.clientKey), [key, key]);
    assert.match(game.controller.getState().status, /已收入 30 日暫存架/);
    // A new decision after the restore gets a new key.
    game.profile = profileWith({ coins: 160, played: 3 });
    game.controller.markLocalChanged();
    game.controller.setConfirmation('restore');
    assert.notEqual(game.controller.getState().confirmation.shelve.clientKey, key);
  }
});

test('C4 a device with no battles is offered "continue from the cloud", with nothing to shelve', async () => {
  const cloud = saved(3, 900);
  const game = signInHarness({ cloud, played: 0, after: [reply(cloud)] });
  await signIn(game);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /從雲端旅程繼續/);
  game.controller.setConfirmation('restore');
  assert.equal(game.controller.getState().confirmation.shelve, undefined);
  assert.equal(await game.controller.restore(), true);
  assert(!game.requests.some(r => r.url === '/api/v3/shelf'));
});

test('C4 without the shelf feature there is no chooser and a restore never posts to the shelf', async () => {
  const cloud = saved(3, 900);
  const game = signInHarness({ cloud, features: { ...ALL, shelf: false }, after: [reply(cloud)] });
  await signIn(game);
  assert.equal(game.controller.getState().chooser, null);
  assert.doesNotMatch(accountMarkup(game.controller.getState(), game.profile), /各有一段旅程/);
  game.controller.setConfirmation('restore');
  assert.equal(await game.controller.restore(), true);
  assert(!game.requests.some(r => r.url === '/api/v3/shelf'));
});

test('C4 a later manual restore over a played device journey shelves it with reason chooser; "later" dismisses the chooser', async () => {
  const cloud = saved(3, 900);
  const game = harness({ profile: profileWith({ coins: 150, played: 2 }), queue: [accountReply(ALL), reply(cloud), reply(cloud), reply({ id: 9, expiresAt: '2027-01-06T12:00:00Z' })] });
  await game.controller.init();
  assert.equal(game.controller.getState().chooser, null, 'a page load is not a sign-in');
  game.controller.setConfirmation('restore');
  assert.equal(game.controller.getState().confirmation.shelve.reason, 'chooser');
  assert.equal(await game.controller.restore(), true);
  assert.equal(game.requests.find(r => r.url === '/api/v3/shelf').body.reason, 'chooser');

  const later = signInHarness();
  await signIn(later);
  later.controller.cancelConfirmation();
  assert.equal(later.controller.getState().chooser, null);
});

// ---- C3 / C6: the device list never claims "no other devices" ----

test('C3 an empty device list says it cannot tell; a failed load shows no list at all', async () => {
  const empty = accountMarkup(signedInState({ accountFeatures: ALL, sessions: [] }), profileWith());
  assert.doesNotMatch(empty, /目前沒有其他裝置/);
  assert.match(empty, /未能說明其他裝置是否仍然登入/);
  assert.match(empty, /登出其他裝置/);

  const game = harness({ queue: [accountReply(ALL), reply(saved()), reply({ sessions: [{ id: 's1', platform: 'web', device: 'web-browser', lastSeenAt: now, current: true }] }), reply({ error: { code: 'account_service_unavailable' } }, 503)] });
  await game.controller.init();
  assert.equal(await game.controller.loadSessions(), true);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /清單只列出旅程閣記錄到的登入/);
  assert.equal(await game.controller.loadSessions(), false);
  assert.equal(game.controller.getState().sessions, null, 'a stale list is not left on screen');
  assert.doesNotMatch(accountMarkup(game.controller.getState(), game.profile), /已登入裝置/);
});

test('C6 signing out other devices reloads a device list that is on screen', async () => {
  const both = [{ id: 's1', platform: 'web', device: 'web-browser', lastSeenAt: now, current: true }, { id: 's2', platform: 'ios', device: 'iphone', lastSeenAt: now, current: false }];
  const game = harness({ queue: [accountReply(ALL), reply(saved()), reply({ sessions: both }), reply({ signedOut: 'others' }), reply({ sessions: both.slice(0, 1) })] });
  await game.controller.init();
  await game.controller.loadSessions();
  assert.equal(await game.controller.logout({ scope: 'others' }), true);
  assert.deepEqual(game.requests.slice(-2).map(r => `${r.method} ${r.url}`), ['POST /api/v1/auth/logout', 'GET /api/v1/account/sessions']);
  assert.deepEqual(game.controller.getState().sessions.map(s => s.id), ['s1']);
  // A failed reload clears the list rather than keep the signed-out phone on screen.
  const failing = harness({ queue: [accountReply(ALL), reply(saved()), reply({ sessions: both }), reply({ signedOut: 'others' }), new TypeError('offline')] });
  await failing.controller.init();
  await failing.controller.loadSessions();
  assert.equal(await failing.controller.logout({ scope: 'others' }), true);
  assert.equal(failing.controller.getState().sessions, null);
});

// ---- D7: the pending deletion id survives a reload, and the status check stays reachable ----

function deletionHarness({ storage = memoryStorage(), after = [], nowMs = Date.parse(now) } = {}) {
  const game = harness({ storage, nowMs, queue: [accountReply(ALL), reply(saved()), ...after] });
  return { game, storage };
}

test('D7 a lost delete reply keeps d on this device, and a reload still offers 查詢刪除狀態', async () => {
  const { game, storage } = deletionHarness({ after: [new TypeError('connection reset')] });
  await game.controller.init();
  game.controller.setConfirmation('delete-account');
  assert.equal(await game.controller.deleteAccount(), false);
  const d = game.controller.getState().pendingDeletionId;
  assert.match(d, /^[\w-]{22}$/);
  assert.equal(game.controller.getState().deletionInDoubt, true);
  const record = JSON.parse(storage.getItem(PENDING_DELETION_KEY));
  assert.deepEqual(Object.keys(record).sort(), ['accountId', 'd', 'savedAt', 'v']);
  assert.equal(record.d, d);
  assert.doesNotMatch(JSON.stringify(record), /player@example\.com/, 'no email on the device');
  // The dialog closed on the error; the check is still on the signed-in panel.
  assert.equal(game.controller.getState().confirmation, null);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /data-action="account-poll-deletion"/);

  // Reload: a fresh controller reads the record and offers the check before any sign-in.
  const reloaded = harness({ storage, nowMs: Date.parse(now) + 60_000, queue: [reply({ authenticated: false, user: null, emailEnabled: true }), reply({ state: 'completed', receipt: 'rcpt-1' })] });
  assert.equal(reloaded.controller.getState().pendingDeletionId, d);
  await reloaded.controller.init();
  const signedOut = accountMarkup(reloaded.controller.getState(), reloaded.profile);
  assert.match(signedOut, /尚有未確認結果的帳戶刪除要求/);
  assert.match(signedOut, /data-action="account-poll-deletion"/);
  assert.equal(await reloaded.controller.pollDeletionStatus(), true);
  assert.equal(reloaded.requests.at(-1).url, `/api/v1/account/delete/status?d=${d}`);
  assert.equal(reloaded.controller.getState().deletedReceipt, 'rcpt-1');
  assert.equal(storage.getItem(PENDING_DELETION_KEY), null, 'settled: the record is gone');
  assert.deepEqual(reloaded.erased, [], 'after a reload the device journey is never erased unasked');
});

test('D7 the retry after a lost reply reuses d, and a 401 (account already gone) keeps the check', async () => {
  const { game, storage } = deletionHarness({ after: [new TypeError('timeout'), reply({ error: { code: 'sign_in_required' } }, 401)] });
  await game.controller.init();
  game.controller.setConfirmation('delete-account');
  game.controller.setEraseLocalOnDelete(true);
  await game.controller.deleteAccount();
  const d = game.controller.getState().pendingDeletionId;
  // Reopening the dialog starts unticked; the player ticks again for this attempt.
  game.controller.setConfirmation('delete-account');
  game.controller.setEraseLocalOnDelete(true);
  await game.controller.deleteAccount();
  const bodies = game.requests.filter(r => r.url === '/api/v1/account/delete').map(r => r.body.d);
  assert.deepEqual(bodies, [d, d]);
  assert.equal(game.controller.getState().account, null, '401 signs this device out');
  assert.equal(game.controller.getState().deletionInDoubt, true);
  assert.equal(JSON.parse(storage.getItem(PENDING_DELETION_KEY)).d, d);
  assert.match(accountMarkup(game.controller.getState(), game.profile), /data-action="account-poll-deletion"/);
  // In the same page the opt-in erase still runs once the status route confirms (review D6).
  game.pending.push(reply({ state: 'completed', receipt: 'rcpt-2' }));
  assert.equal(await game.controller.pollDeletionStatus(), true);
  assert.deepEqual(game.erased, [true]);
});

test('D7 a refusal before anything opened keeps d for the retry but shows no status check', async () => {
  const { game, storage } = deletionHarness({ after: [reply({ error: { code: 'step_up_required' } }, 403), reply({ deleted: true, receipt: 'rcpt-3' })] });
  await game.controller.init();
  game.controller.setConfirmation('delete-account');
  assert.equal(await game.controller.deleteAccount(), false);
  const d = game.controller.getState().pendingDeletionId;
  assert.equal(game.controller.getState().deletionInDoubt, false);
  assert.equal(storage.getItem(PENDING_DELETION_KEY), null);
  assert.doesNotMatch(accountMarkup(game.controller.getState(), game.profile), /account-poll-deletion/);
  assert.equal(await game.controller.deleteAccount(), true);
  assert.deepEqual(game.requests.filter(r => r.url === '/api/v1/account/delete').map(r => r.body.d), [d, d]);
  assert.equal(game.controller.getState().deletedReceipt, 'rcpt-3');
  assert.equal(storage.getItem(PENDING_DELETION_KEY), null);
});

test('D7 "unknown" settles the record; a completed deletion of another account keeps the current session', async () => {
  const storage = memoryStorage({ [PENDING_DELETION_KEY]: JSON.stringify({ v: 1, d: 'AAAAAAAAAAAAAAAAAAAAAA', accountId: 'gone-account', savedAt: Date.parse(now) }) });
  const unknown = harness({ storage, nowMs: Date.parse(now), queue: [reply({ state: 'unknown' })] });
  assert.equal(await unknown.controller.pollDeletionStatus(), true);
  assert.equal(unknown.controller.getState().pendingDeletionId, null);
  assert.match(unknown.controller.getState().status, /未有因這次要求而刪除/);
  assert.equal(storage.getItem(PENDING_DELETION_KEY), null);

  storage.setItem(PENDING_DELETION_KEY, JSON.stringify({ v: 1, d: 'BBBBBBBBBBBBBBBBBBBBBB', accountId: 'gone-account', savedAt: Date.parse(now) }));
  const other = harness({ storage, nowMs: Date.parse(now), queue: [accountReply(ALL), reply(saved()), reply({ state: 'completed', receipt: 'rcpt-4' })] });
  await other.controller.init();
  assert.equal(await other.controller.pollDeletionStatus(), true);
  assert.equal(other.controller.getState().account?.id, user.id, 'signed into a different account: not signed out');
  assert.match(other.controller.getState().status, /rcpt-4/);
  assert.equal(other.controller.getState().pendingDeletionId, null);
});

test('D7 stale or malformed records are dropped; without injected storage nothing is read or written', () => {
  const old = memoryStorage({ [PENDING_DELETION_KEY]: JSON.stringify({ v: 1, d: 'CCCCCCCCCCCCCCCCCCCCCC', accountId: 'a', savedAt: Date.parse(now) - 31 * 86400000 }) });
  assert.equal(harness({ storage: old, nowMs: Date.parse(now) }).controller.getState().pendingDeletionId, null);
  assert.equal(old.getItem(PENDING_DELETION_KEY), null);
  for (const raw of ['{', '"x"', JSON.stringify({ v: 1, d: 'short', accountId: 'a', savedAt: Date.parse(now) })]) {
    const bad = memoryStorage({ [PENDING_DELETION_KEY]: raw });
    assert.equal(harness({ storage: bad, nowMs: Date.parse(now) }).controller.getState().pendingDeletionId, null, raw);
    assert.equal(bad.getItem(PENDING_DELETION_KEY), null, raw);
  }
  assert.match(read('app.mjs'), /eraseLocalProfile: eraseLocalJourney,\n  storage: localStorage,/, 'the web app injects localStorage');
});

// ---- Production today: main's Worker, production bindings, only the v1/v2/v3 migrations ----

const ORIGIN = 'https://mythseal.com';
const SID = '11111111-2222-4333-8444-555555555555';
const jwt = exp => `${base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${base64UrlEncode(JSON.stringify({ sub: 'de73b050-00b6-4f47-966c-abcd00000077', session_id: SID, exp }))}.sig`;

/** server/account-api.mjs from this branch with production's bindings (AUTH_RATE_LIMIT,
 * BACKUP_RATE_LIMIT, SUPABASE_PUBLISHABLE_KEY) and JOURNEY_V3_ENABLED "true", against a
 * database holding only 20260921210000/…210100 (v1), 20260922210000 (v2) and 20260923000000
 * (v3): any other RPC answers PGRST202 (function not found). */
function productionWorker({ injectFeatures } = {}) {
  const USER = { id: 'de73b050-00b6-4f47-966c-abcd00000077', email: 'player@example.com', created_at: '2026-01-01T00:00:00Z' };
  const rows = new Map([[1, legacyCloud(5, 321).backup]]);
  const rpcs = [];
  const known = {
    mythseal_backup_read: () => rows.get(1) ?? null,
    mythseal_backup_v3_read: () => rows.get(3) ?? null,
    mythseal_backup_v3_write: ({ p_expected_revision, p_snapshot }) => {
      const current = rows.get(3)?.revision ?? 0;
      if (current !== p_expected_revision) return { error: { code: 'PT409' } };
      const row = { revision: current + 1, updatedAt: now, snapshot: p_snapshot };
      rows.set(3, row);
      return row;
    },
  };
  const rpc = async (name, params) => {
    rpcs.push(name);
    if (!known[name]) return { data: null, error: { code: 'PGRST202', message: `function ${name} not found` } };
    const out = known[name](params);
    return out?.error ? { data: null, error: out.error } : { data: out, error: null };
  };
  const session = { access_token: jwt(Math.floor(Date.parse(now) / 1000) + 3600), refresh_token: 'refresh-1' };
  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => ({ data: { session: value }, error: null }),
    refreshSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    verifyOtp: async () => ({ data: { user: USER, session }, error: null }),
    signOut: async () => ({ error: null }),
  };
  const handle = createAccountHandler({ createClient: () => ({ auth, rpc }), now: () => Date.parse(now) });
  const env = {
    APP_ORIGIN: ORIGIN, SUPABASE_URL: 'https://example.supabase.co', OTP_ENABLED: 'true', JOURNEY_V3_ENABLED: 'true',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const jar = new Map();
  const sent = [];
  const fetchImpl = async (url, init) => {
    const headers = new Headers(init.headers);
    headers.set('origin', ORIGIN);
    headers.set('cf-connecting-ip', '192.0.2.44');
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    sent.push({ url, method: init.method, client: headers.get('mythseal-client') });
    const response = await handle(new Request(`${ORIGIN}${url}`, { method: init.method, headers, body: init.body }), env);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (!value || attributes.some(a => /max-age=0/i.test(a.trim()))) jar.delete(name); else jar.set(name, value);
    }
    if (injectFeatures && url === '/api/v1/account') {
      const body = await response.json();
      return reply({ ...body, accountFeatures: injectFeatures }, response.status);
    }
    return response;
  };
  return { fetchImpl, rpcs, rows, sent, jar };
}

test('production today: email sign-in, v1 restore offer and v3 backup work with this client, and no RPC outside v1-v3 is called', async () => {
  const worker = productionWorker();
  let local = profileWith({ coins: 640, played: 3 });
  const controller = createAccountController({
    getLocalProfile: () => local,
    restoreLocalProfile: async snapshot => { local = restoreSnapshot(snapshot, { now }); },
    fetchImpl: worker.fetchImpl,
    withSessionLock: operation => operation(),
  });
  assert.equal(await controller.init(), true);
  assert.equal(controller.getState().emailEnabled, true);
  assert.equal(await controller.requestCode('player@example.com'), true);
  assert.equal(await controller.verifyCode('123456'), true);
  assert(worker.jar.size > 0, 'signed in with cookies');
  let state = controller.getState();
  // main's Worker sends no accountFeatures; a contract-aware Worker with production's bindings sends all false.
  assert(state.accountFeatures === null || Object.values(state.accountFeatures).every(flag => flag === false), JSON.stringify(state.accountFeatures));
  assert.equal(state.backupVersion, 1, 'the v1 copy is offered');
  assert.equal(state.chooser, null);
  assert.equal(await controller.upload(), true);
  state = controller.getState();
  assert.equal(state.backupVersion, 3);
  assert.equal(worker.rows.get(3).revision, 1);
  assert.deepEqual(state.olderBackups.map(entry => entry.version), [1]);
  assert.equal(await controller.upload(), true, 'a second backup from the same session');
  assert.equal(worker.rows.get(3).revision, 2);
  assert.deepEqual([...new Set(worker.rpcs)].sort(), ['mythseal_backup_read', 'mythseal_backup_v3_read', 'mythseal_backup_v3_write']);
  if (state.accountFeatures === null) {
    assert(worker.sent.every(r => r.client === null || (r.url === '/api/v1/account' && r.method === 'GET')), 'only GET account announces to this Worker');
  } else {
    assert(worker.sent.filter(r => r.url.endsWith('/journey')).every(r => r.client === null), 'shelf off: journey calls never announce');
  }
  const html = accountMarkup(state, local);
  assert.doesNotMatch(html, /account-load-sessions|account-load-shelf|account-export|account-confirm-delete-account/);
});

test('production today with a contract-aware Worker whose shelf is off: journey calls still use the v3 RPCs production has', async () => {
  const worker = productionWorker({ injectFeatures: { deletion: false, sessions: false, export: false, shelf: false } });
  let local = profileWith({ coins: 640, played: 3 });
  const controller = createAccountController({
    getLocalProfile: () => local,
    restoreLocalProfile: async snapshot => { local = restoreSnapshot(snapshot, { now }); },
    fetchImpl: worker.fetchImpl,
    withSessionLock: operation => operation(),
  });
  await controller.init();
  await controller.requestCode('player@example.com');
  await controller.verifyCode('123456');
  assert.equal(await controller.upload(), true);
  assert(!worker.rpcs.includes('mythseal_backup_v3_replace'));
  assert(!worker.rpcs.includes('mythseal_backup_formats'));
  assert(worker.sent.filter(r => r.url.endsWith('/journey')).every(r => r.client === null));
  assert(worker.sent.some(r => r.url === '/api/v1/auth/verify' && r.client === `web/${WEB_CLIENT_VERSION}`));
});

// ---- M10 integration: the chooser's promise holds when the server shelves only known writers ----

/** main's server/account-api.mjs as a Phase 4 Worker, with RPC stubs that follow the account
 * branch's 20261213000200_shelf_known_writer_only.sql: mythseal_backup_v3_replace shelves the
 * overwritten copy only when its writer_session is non-null and differs from the caller's, and
 * mythseal_shelf_put is idempotent on (user, clientKey) under the 8 MiB budget. */
function phase4Worker({ writerSession }) {
  const USER = { id: 'de73b050-00b6-4f47-966c-abcd00000077', email: 'player@example.com', created_at: '2026-01-01T00:00:00Z' };
  const cloud = saved(3, 900).backup;
  const rows = new Map([[3, { ...cloud, writerSession }]]);
  const shelf = [];
  const view = row => row && { revision: row.revision, updatedAt: row.updatedAt, snapshot: row.snapshot, ...(row.writerCode ? { writerPlatform: row.writerPlatform, writerCode: row.writerCode } : {}) };
  const bytes = snapshot => new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
  const room = more => shelf.reduce((sum, item) => sum + item.bytes, 0) + more <= 8388608;
  const known = {
    mythseal_backup_read: () => null,
    mythseal_backup_v3_read: () => view(rows.get(3)),
    mythseal_backup_formats: () => [...rows].filter(([, row]) => row.snapshot).map(([format]) => format),
    mythseal_backup_v3_replace: ({ p_expected_revision, p_snapshot, p_writer_platform, p_writer_code }) => {
      const old = rows.get(3);
      if ((old?.revision ?? 0) !== p_expected_revision) return { error: { code: 'PT409' } };
      if (old?.snapshot && p_snapshot && old.writerSession !== null && old.writerSession !== SID) {
        if (!room(bytes(old.snapshot))) return { error: { code: 'MS409' } };
        shelf.push({ id: shelf.length + 1, reason: 'replaced', snapshot: old.snapshot, bytes: bytes(old.snapshot), clientKey: null });
      }
      rows.set(3, { revision: p_expected_revision + 1, updatedAt: now, snapshot: p_snapshot, writerSession: SID, writerPlatform: p_writer_platform, writerCode: p_writer_code });
      return view(rows.get(3));
    },
    mythseal_shelf_put: ({ p_snapshot, p_client_key, p_reason }) => {
      const existing = shelf.find(item => item.clientKey === p_client_key);
      if (existing) return { id: existing.id, expiresAt: '2027-01-06T12:00:00Z' };
      if (!room(bytes(p_snapshot))) return { error: { code: 'MS409' } };
      shelf.push({ id: shelf.length + 1, reason: p_reason, snapshot: p_snapshot, bytes: bytes(p_snapshot), clientKey: p_client_key });
      return { id: shelf.length, expiresAt: '2027-01-06T12:00:00Z' };
    },
  };
  const rpcs = [];
  const rpc = async (name, params) => {
    rpcs.push(name);
    if (!known[name]) return { data: null, error: { code: 'PGRST202', message: `function ${name} not found` } };
    const out = known[name](params);
    return out?.error ? { data: null, error: out.error } : { data: out, error: null };
  };
  const session = { access_token: jwt(Math.floor(Date.parse(now) / 1000) + 3600), refresh_token: 'refresh-1' };
  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => ({ data: { session: value }, error: null }),
    refreshSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    verifyOtp: async () => ({ data: { user: USER, session }, error: null }),
    signOut: async () => ({ error: null }),
  };
  const handle = createAccountHandler({ createClient: () => ({ auth, rpc }), now: () => Date.parse(now) });
  const env = {
    APP_ORIGIN: ORIGIN, SUPABASE_URL: 'https://example.supabase.co', OTP_ENABLED: 'true', JOURNEY_V3_ENABLED: 'true', ACCOUNT_CONTROLS_ENABLED: 'true',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const jar = new Map();
  const fetchImpl = async (url, init) => {
    const headers = new Headers(init.headers);
    headers.set('origin', ORIGIN);
    headers.set('cf-connecting-ip', '192.0.2.44');
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await handle(new Request(`${ORIGIN}${url}`, { method: init.method, headers, body: init.body }), env);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (!value || attributes.some(a => /max-age=0/i.test(a.trim()))) jar.delete(name); else jar.set(name, value);
    }
    if (url === '/api/v1/account') return reply({ ...(await response.json()), accountFeatures: ALL }, response.status);
    return response;
  };
  return { fetchImpl, rows, shelf, rpcs, cloud };
}

for (const [label, writerSession] of [['no recorded writer session (a v3 save from before 20261212)', null], ['a known other session', '99999999-2222-4333-8444-555555555555']]) {
  test(`M10 integration: keeping this device over an account copy with ${label} leaves that copy on the shelf`, async () => {
    const worker = phase4Worker({ writerSession });
    let local = profileWith({ coins: 150, played: 4 });
    const controller = createAccountController({
      getLocalProfile: () => local,
      restoreLocalProfile: async snapshot => { local = restoreSnapshot(snapshot, { now }); },
      fetchImpl: worker.fetchImpl,
      withSessionLock: operation => operation(),
    });
    await controller.init();
    await controller.requestCode('player@example.com');
    assert.equal(await controller.verifyCode('123456'), true);
    assert.deepEqual(controller.getState().chooser, { reason: 'first_sign_in' });
    assert.match(accountMarkup(controller.getState(), local), /帳戶旅程會先收入 30 日暫存架/);
    assert.equal(await controller.upload(), true);
    assert(worker.rpcs.includes('mythseal_backup_v3_replace'), 'the Phase 4 write path');
    assert.equal(worker.rows.get(3).snapshot.profile.coins, 150, 'this device now holds the account slot');
    const kept = worker.shelf.filter(item => item.snapshot.profile.coins === 900);
    assert(kept.some(item => item.reason === 'first_sign_in'), 'the copy not chosen is on the shelf');
    // A known writer is also shelved by the server: two copies, no loss (see the account branch handoff).
    assert.equal(kept.length, writerSession === null ? 1 : 2);
  });
}
