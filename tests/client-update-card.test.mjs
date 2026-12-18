import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ACCOUNT_ERROR_MESSAGES,
  APP_STORE_URL,
  WEB_CLIENT_VERSION,
  compareClientSemver,
  createAccountController,
  parseClientSemver,
  resolveClientUpdate,
} from '../account-client.mjs';
import { createNativeAccountTransport } from '../account-native-transport.mjs';
import { OFFLINE_ACCOUNT_STATE } from '../account-offline.mjs';
import { accountMarkup } from '../account-ui.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createAccountHandler } from '../server/account-api.mjs';
import {
  DEFAULT_MIN_CLIENT,
  isWriteUpgradeRequired,
  resolveMinClientPolicy,
  resolveRecommendedClientPolicy,
} from '../server/capabilities.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const FIXED_NOW = '2026-12-14T17:00:00Z';

function makeProfile(coins = 500) {
  const profile = createProfile({ now: FIXED_NOW });
  profile.coins = coins;
  return profile;
}

function jsonReply(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

test('parseClientSemver, compareClientSemver, and resolveClientUpdate handle all version states cleanly', () => {
  assert.deepEqual(parseClientSemver('0.7.0'), [0, 7, 0]);
  assert.deepEqual(parseClientSemver(' 1.12.3 '), [1, 12, 3]);
  assert.equal(parseClientSemver('0.7'), null);
  assert.equal(parseClientSemver('0.7.0-rc1'), null);
  assert.equal(parseClientSemver(null), null);

  assert.equal(compareClientSemver('0.7.0', '0.10.0'), -1);
  assert.equal(compareClientSemver('0.10.0', '0.7.0'), 1);
  assert.equal(compareClientSemver('0.7.0', '0.7.0'), 0);
  assert.equal(compareClientSemver('bad', '0.7.0'), null);

  // Up to date -> none
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'ios',
      clientVersion: '0.7.0',
      minClient: { ios: '0.7.0' },
      recommendedClient: { ios: '0.7.0' },
    }),
    { level: 'none', targetVersion: null },
  );

  // At/above minClient, below recommendedClient -> recommended
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'ios',
      clientVersion: '0.7.0',
      minClient: { ios: '0.7.0' },
      recommendedClient: { ios: '0.7.1' },
    }),
    { level: 'recommended', targetVersion: '0.7.1' },
  );

  // Below minClient -> required (takes precedence over recommendedClient)
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'ios',
      clientVersion: '0.7.0',
      minClient: { ios: '0.8.0' },
      recommendedClient: { ios: '0.9.0' },
    }),
    { level: 'required', targetVersion: '0.8.0' },
  );

  // 426 upgradeRequired forces required even without clientVersion or minClient
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'ios',
      clientVersion: null,
      minClient: null,
      upgradeRequired: true,
    }),
    { level: 'required', targetVersion: null },
  );

  // Mid-session 426 when cached minClient is already met by current version:
  // never quote the stale floor (e.g. telling web 0.6.1 to update to v0.5.1).
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'web',
      clientVersion: '0.6.1',
      minClient: { web: '0.5.1' },
      upgradeRequired: true,
    }),
    { level: 'required', targetVersion: null },
  );

  // Unlisted platform or malformed strings fail closed to none
  assert.deepEqual(
    resolveClientUpdate({
      platform: 'android',
      clientVersion: '0.7.0',
      minClient: { ios: '0.9.0', android: 'invalid' },
      recommendedClient: { ios: '0.9.5' },
    }),
    { level: 'none', targetVersion: null },
  );
});

test('account-native-transport default clientVersion is pinned to package.json and WEB_CLIENT_VERSION', async () => {
  const pkgVersion = JSON.parse(read('package.json')).version;
  assert.equal(WEB_CLIENT_VERSION, pkgVersion);

  let seenHeader = null;
  const plugin = {
    get: async () => ({ envelope: '' }),
    set: async () => {},
    clear: async () => {},
  };
  const transport = createNativeAccountTransport({
    apiOrigin: 'https://mythseal.com',
    platform: 'ios',
    plugin,
    fetchImpl: async (_url, init) => {
      seenHeader = new Headers(init.headers).get('mythseal-client');
      return jsonReply({ authenticated: false, user: null, emailEnabled: true, journeyVersions: [1, 3] });
    },
  });
  assert.equal(transport.clientVersion, pkgVersion);
  await transport.fetch('/api/v1/account');
  assert.equal(seenHeader, `ios/${pkgVersion}`);
});

test('server policy parsers accept both JSON strings and wrangler JSON-object vars without triggering 426 for recommended', () => {
  assert.equal(resolveRecommendedClientPolicy({}), null);
  assert.equal(resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: '  ' }), null);
  assert.equal(resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: '{bad json' }), null);
  assert.equal(resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: '[]' }), null);
  assert.equal(resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: ['0.9.0'] }), null);
  assert.equal(resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: JSON.stringify({ ios: 'nope', extra: '1.0.0' }) }), null);

  const env = {
    RECOMMENDED_CLIENT_JSON: JSON.stringify({ ios: ' 0.7.2 ', web: '0.8.0', android: 'invalid', unknown: '9.9.9' }),
  };
  assert.deepEqual(resolveRecommendedClientPolicy(env), { ios: '0.7.2', web: '0.8.0' });
  // Informational only: never triggers write upgrade refusal!
  assert.equal(isWriteUpgradeRequired('ios/0.7.0', env), false);
  assert.equal(isWriteUpgradeRequired('ios/0.6.9', env), true);

  // Wrangler plain-object vars work identically for both MIN_CLIENT_JSON and RECOMMENDED_CLIENT_JSON.
  assert.deepEqual(
    resolveMinClientPolicy({ MIN_CLIENT_JSON: { ios: ' 0.8.0 ', web: 'invalid', extra: '9.9.9' } }),
    { ...DEFAULT_MIN_CLIENT, ios: '0.8.0' },
  );
  assert.deepEqual(
    resolveRecommendedClientPolicy({ RECOMMENDED_CLIENT_JSON: { ios: ' 0.8.2 ', desktop: '1.0.0', web: 'bad' } }),
    { ios: '0.8.2', desktop: '1.0.0' },
  );
});

test('GET /api/v1/account returns recommendedClient beside minClient when configured and omits it when unset', async () => {
  const handle = createAccountHandler();
  const baseEnv = {
    APP_ORIGIN: 'https://mythseal.com',
    OTP_ENABLED: 'true',
    SUPABASE_URL: 'https://supabase.example.invalid',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    AUTH_RATE_LIMIT: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
  };
  const req = () => new Request('https://mythseal.com/api/v1/account', {
    method: 'GET',
    headers: { 'Mythseal-Client': `web/${WEB_CLIENT_VERSION}` },
  });

  const withoutRec = await handle(req(), baseEnv);
  assert.equal(withoutRec.status, 200);
  const bodyWithout = await withoutRec.json();
  assert.deepEqual(bodyWithout.minClient, DEFAULT_MIN_CLIENT);
  assert.equal(Object.prototype.hasOwnProperty.call(bodyWithout, 'recommendedClient'), false);

  const withRec = await handle(req(), {
    ...baseEnv,
    RECOMMENDED_CLIENT_JSON: JSON.stringify({ ios: '0.7.1', web: '0.7.0' }),
  });
  assert.equal(withRec.status, 200);
  const bodyWith = await withRec.json();
  assert.deepEqual(bodyWith.minClient, DEFAULT_MIN_CLIENT);
  assert.deepEqual(bodyWith.recommendedClient, { ios: '0.7.1', web: '0.7.0' });
});

test('account controller transitions between none, recommended (dismissible/reappearing/clearing), mid-session 426, and required (soft-gating writes only)', async () => {
  let local = makeProfile(120);
  const cloudProfile = makeProfile(900);
  const shelfProfile = makeProfile(777);
  const cloudBackup = { revision: 3, updatedAt: FIXED_NOW, snapshot: createSnapshot(cloudProfile) };
  let minClient = { ios: '0.7.0' };
  let recommendedClient = { ios: '0.7.1' };
  let writeCalls = 0;

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (url === '/api/v1/account' && method === 'GET') {
      return jsonReply({
        authenticated: true,
        user: { id: 'u-1', email: 'player@example.test' },
        emailEnabled: true,
        journeyVersions: [1, 3],
        minClient,
        ...(recommendedClient ? { recommendedClient } : {}),
      });
    }
    if (url === '/api/v1/journey' && method === 'GET') {
      return jsonReply({ revision: 0, backup: null });
    }
    if (url === '/api/v3/journey' && method === 'GET') {
      return jsonReply({ revision: 3, backup: cloudBackup });
    }
    if (url === '/api/v3/journey' && (method === 'PUT' || method === 'DELETE')) {
      writeCalls += 1;
      return jsonReply({ revision: 4, backup: { revision: 4, updatedAt: FIXED_NOW, snapshot: JSON.parse(init.body).snapshot } });
    }
    if (url === '/api/v3/shelf/shelf-1' && method === 'GET') {
      return jsonReply({ id: 'shelf-1', format: 3, snapshot: createSnapshot(shelfProfile) });
    }
    if (url.startsWith('/api/v3/shelf') && (method === 'POST' || method === 'DELETE')) {
      writeCalls += 1;
      return jsonReply({ ok: true });
    }
    if (url === '/api/v1/account/export' && method === 'GET') {
      return jsonReply({ exportedAt: FIXED_NOW, account: { id: 'u-1' }, journey: cloudBackup });
    }
    if (url === '/api/v1/auth/logout' && method === 'POST') {
      return jsonReply({ authenticated: false });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  // 1. Recommended state: writes stay open, dismiss hides until a newer recommended version arrives,
  // and removing recommendedClient clears the notice cleanly.
  const ctrl = createAccountController({
    platform: 'ios',
    clientVersion: '0.7.0',
    fetchImpl,
    getLocalProfile: () => local,
    restoreLocalProfile: async snap => { local = snap.profile; return true; },
  });
  assert.equal(await ctrl.init(), true);
  assert.equal(ctrl.getState().upgradeRequired, false);
  assert.deepEqual(ctrl.getState().clientUpdate, { level: 'recommended', targetVersion: '0.7.1' });
  assert.equal(await ctrl.upload(), true, 'recommended update must not block cloud upload');
  assert.equal(writeCalls, 1);

  assert.equal(ctrl.dismissUpdateNotice(), true);
  assert.equal(ctrl.getState().updateDismissedVersion, '0.7.1');
  assert.doesNotMatch(accountMarkup(ctrl.getState(), local), /account-update-card/);

  // Newer recommendedClient makes the dismissed note reappear; then removing it clears the state.
  recommendedClient = { ios: '0.7.2' };
  ctrl.invalidateSession();
  assert.equal(await ctrl.init(), true);
  assert.deepEqual(ctrl.getState().clientUpdate, { level: 'recommended', targetVersion: '0.7.2' });
  assert.match(accountMarkup(ctrl.getState(), local), /data-update-level="recommended"/);
  assert.match(accountMarkup(ctrl.getState(), local), /v0\.7\.2/);

  recommendedClient = null;
  ctrl.invalidateSession();
  assert.equal(await ctrl.init(), true);
  assert.equal(ctrl.getState().recommendedClient, null);
  assert.deepEqual(ctrl.getState().clientUpdate, { level: 'none', targetVersion: null });
  assert.doesNotMatch(accountMarkup(ctrl.getState(), local), /account-update-card/);

  // 2. Required state: pauses all cloud writes proactively, cannot be dismissed (and ignores any
  // prior recommended dismissal), while refresh, restore, shelf restore and account export all succeed.
  minClient = { ios: '0.8.0' };
  recommendedClient = { ios: '0.8.1' };
  const reqCtrl = createAccountController({
    platform: 'ios',
    clientVersion: '0.7.0',
    fetchImpl,
    getLocalProfile: () => local,
    restoreLocalProfile: async snap => { local = snap.profile; return true; },
  });
  assert.equal(await reqCtrl.init(), true);
  assert.equal(reqCtrl.getState().upgradeRequired, true);
  assert.deepEqual(reqCtrl.getState().clientUpdate, { level: 'required', targetVersion: '0.8.0' });
  assert.equal(reqCtrl.dismissUpdateNotice(), false, 'required update cannot be dismissed');

  const writesBefore = writeCalls;
  assert.equal(await reqCtrl.upload(), false);
  assert.equal(reqCtrl.setConfirmation('delete'), true);
  assert.equal(await reqCtrl.deleteBackup(), false);
  assert.equal(await reqCtrl.putShelf({ snapshot: createSnapshot(local) }), false);
  assert.equal(await reqCtrl.deleteShelfItem('shelf-1'), false);
  assert.equal(writeCalls, writesBefore, 'required update pauses all cloud write mutations before hitting server');
  assert.equal(reqCtrl.getState().error, ACCOUNT_ERROR_MESSAGES.client_upgrade_required);

  // Reading, refreshing, restoring main backup, restoring from shelf, and exporting all stay unblocked.
  assert.equal(await reqCtrl.refreshCloud(), true);
  assert.equal(reqCtrl.setConfirmation('restore'), true);
  assert.equal(await reqCtrl.restore(), true);
  assert.equal(local.coins, 900);
  assert.equal(await reqCtrl.restoreFromShelf('shelf-1'), true);
  assert.equal(local.coins, 777);
  const exported = await reqCtrl.exportAccount();
  assert.equal(exported?.filename, 'mythseal-account-20261214.json');

  // Signing out preserves the known platform policy state.
  assert.equal(await reqCtrl.logout(), true);
  assert.deepEqual(reqCtrl.getState().clientUpdate, { level: 'required', targetVersion: '0.8.0' });
  assert.equal(reqCtrl.getState().upgradeRequired, true);
});

test('mid-session 426 with a stale cached minClient omits the outdated version number and prompts for latest', async () => {
  const local = makeProfile(250);
  const ctrl = createAccountController({
    platform: 'web',
    clientVersion: '0.6.1',
    fetchImpl: async (url, init = {}) => {
      const method = (init.method || 'GET').toUpperCase();
      if (url === '/api/v1/account' && method === 'GET') {
        return jsonReply({
          authenticated: true,
          user: { id: 'u-1', email: 'player@example.test' },
          emailEnabled: true,
          journeyVersions: [1, 3],
          minClient: { web: '0.5.1' },
        });
      }
      if (url === '/api/v1/journey' && method === 'GET') return jsonReply({ revision: 0, backup: null });
      if (url === '/api/v3/journey' && method === 'GET') return jsonReply({ revision: 0, backup: null });
      if (url === '/api/v3/journey' && method === 'PUT') return jsonReply({ error: { code: 'client_upgrade_required' } }, 426);
      throw new Error(`Unexpected request: ${method} ${url}`);
    },
    getLocalProfile: () => local,
    restoreLocalProfile: async () => true,
  });
  assert.equal(await ctrl.init(), true);
  assert.deepEqual(ctrl.getState().clientUpdate, { level: 'none', targetVersion: null });

  assert.equal(await ctrl.upload(), false);
  assert.equal(ctrl.getState().upgradeRequired, true);
  assert.deepEqual(ctrl.getState().clientUpdate, { level: 'required', targetVersion: null });

  const html = accountMarkup(ctrl.getState(), local);
  assert.match(html, /data-update-level="required"/);
  assert.match(html, /請更新遊戲至最新版本才可備份/);
  assert.doesNotMatch(html, /v0\.5\.1/, 'must never tell a 0.6.1 player to update to stale v0.5.1');
  assert.doesNotMatch(html, /account-message is-error/, 'required card replaces duplicate client_upgrade_required error banner');

  // Unrelated errors still display in .account-messages even while the required card is shown.
  const withOtherError = accountMarkup({ ...ctrl.getState(), error: ACCOUNT_ERROR_MESSAGES.network_error }, local);
  assert.match(withOtherError, /account-message is-error/);
  assert.match(withOtherError, new RegExp(ACCOUNT_ERROR_MESSAGES.network_error.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('accountMarkup renders platform-specific required and recommended update cards in 旅程閣', () => {
  const localProfile = makeProfile(300);
  const backup = { revision: 2, updatedAt: FIXED_NOW, snapshot: createSnapshot(makeProfile(600)) };
  const base = {
    ...OFFLINE_ACCOUNT_STATE,
    initialized: true,
    backendAvailable: true,
    emailEnabled: true,
    account: { id: 'u-1', email: 'player@example.test' },
    cloudLoaded: true,
    backup,
    backupVersion: 3,
    journeyVersion: 3,
  };

  // iOS required: external App Store link (no data-action intercept), upload disabled, restore enabled.
  const iosRequired = accountMarkup({
    ...base,
    platform: 'ios',
    upgradeRequired: true,
    clientUpdate: { level: 'required', targetVersion: '0.8.0' },
  }, localProfile);
  assert.match(iosRequired, /data-update-level="required"/);
  assert.match(iosRequired, /v0\.8\.0/);
  assert.match(iosRequired, /雲端備份目前已暫停/);
  assert.match(iosRequired, /離線遊玩、讀取及恢復雲端旅程仍然正常運作/);
  assert.match(iosRequired, new RegExp(`<a class="account-action gold" href="${APP_STORE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" target="_blank" rel="noopener noreferrer">前往 App Store 更新</a>`));
  assert.doesNotMatch(iosRequired, /data-action="account-dismiss-update"/);
  assert.match(iosRequired, /data-action="account-upload" disabled/);
  assert.match(iosRequired, /data-action="account-confirm-restore"(?! disabled)/);

  // Web required: reload hint + button, no App Store link.
  const webRequired = accountMarkup({
    ...base,
    platform: 'web',
    upgradeRequired: true,
    clientUpdate: { level: 'required', targetVersion: '0.8.0' },
  }, localProfile);
  assert.match(webRequired, /data-update-level="required"/);
  assert.match(webRequired, /重新整理/);
  assert.match(webRequired, /data-action="account-reload"/);
  assert.doesNotMatch(webRequired, /apps\.apple\.com/);

  // Android & desktop required: text only (no App Store link, no reload button).
  for (const platform of ['android', 'desktop']) {
    const html = accountMarkup({
      ...base,
      platform,
      upgradeRequired: true,
      clientUpdate: { level: 'required', targetVersion: '0.8.0' },
    }, localProfile);
    assert.match(html, /data-update-level="required"/, `${platform}: required card shown`);
    assert.match(html, /請透過原下載平台更新至最新版本/, `${platform}: text-only update guidance`);
    assert.doesNotMatch(html, /apps\.apple\.com/, `${platform}: no App Store link`);
    assert.doesNotMatch(html, /data-action="account-reload"/, `${platform}: no web reload button`);
  }

  // iOS recommended: quiet note with App Store link + dismiss button; hidden once dismissed,
  // reappears for a newer version, and never suppresses a required card.
  const iosRec = accountMarkup({
    ...base,
    platform: 'ios',
    upgradeRequired: false,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
  }, localProfile);
  assert.match(iosRec, /data-update-level="recommended"/);
  assert.match(iosRec, /v0\.7\.1/);
  assert.match(iosRec, new RegExp(`<a class="account-text-button" href="${APP_STORE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" target="_blank" rel="noopener noreferrer">前往 App Store</a>`));
  assert.match(iosRec, /data-action="account-dismiss-update"/);
  assert.match(iosRec, /data-action="account-upload"(?! disabled)/);

  const iosRecDismissed = accountMarkup({
    ...base,
    platform: 'ios',
    upgradeRequired: false,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
    updateDismissedVersion: '0.7.1',
  }, localProfile);
  assert.doesNotMatch(iosRecDismissed, /account-update-card/);

  const iosRecNewerVersion = accountMarkup({
    ...base,
    platform: 'ios',
    upgradeRequired: false,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.2' },
    updateDismissedVersion: '0.7.1',
  }, localProfile);
  assert.match(iosRecNewerVersion, /data-update-level="recommended"/);
  assert.match(iosRecNewerVersion, /v0\.7\.2/);

  const reqAfterDismissal = accountMarkup({
    ...base,
    platform: 'ios',
    upgradeRequired: true,
    clientUpdate: { level: 'required', targetVersion: '0.8.0' },
    updateDismissedVersion: '0.8.0',
  }, localProfile);
  assert.match(reqAfterDismissal, /data-update-level="required"/, 'earlier recommended dismissal never suppresses required card');

  // Web recommended: reload button, no App Store link.
  const webRec = accountMarkup({
    ...base,
    platform: 'web',
    upgradeRequired: false,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
  }, localProfile);
  assert.match(webRec, /data-update-level="recommended"/);
  assert.match(webRec, /data-action="account-reload"/);
  assert.match(webRec, /data-action="account-dismiss-update"/);
  assert.doesNotMatch(webRec, /apps\.apple\.com/);

  // Android & desktop recommended: text-only (no App Store link, no reload button, still dismissible).
  for (const platform of ['android', 'desktop']) {
    const html = accountMarkup({
      ...base,
      platform,
      upgradeRequired: false,
      clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
    }, localProfile);
    assert.match(html, /data-update-level="recommended"/, `${platform}: recommended note shown`);
    assert.match(html, /data-action="account-dismiss-update"/, `${platform}: dismiss button present`);
    assert.doesNotMatch(html, /apps\.apple\.com/, `${platform}: no App Store link`);
    assert.doesNotMatch(html, /data-action="account-reload"/, `${platform}: no web reload button`);
  }

  // newerFormat copy branching across none, recommended, and required (never contradicts paused restore/backup).
  const newerNone = accountMarkup({
    ...base,
    platform: 'ios',
    newerFormat: true,
    upgradeRequired: false,
    clientUpdate: { level: 'none', targetVersion: null },
  }, localProfile);
  assert.doesNotMatch(newerNone, /account-update-card/);
  assert.match(newerNone, /目前版本已暫停備份與恢復/);

  const newerRec = accountMarkup({
    ...base,
    platform: 'ios',
    newerFormat: true,
    upgradeRequired: false,
    error: ACCOUNT_ERROR_MESSAGES.network_error,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
  }, localProfile);
  assert.match(newerRec, /data-update-level="recommended"/);
  assert.match(newerRec, /目前版本已暫停備份與恢復，離線遊玩仍不受影響/);
  assert.doesNotMatch(newerRec, /與雲端備份|讀取及恢復雲端旅程仍然正常運作/);
  assert.doesNotMatch(newerRec, /account-message is-conflict/, 'recommended card replaces duplicate newerFormat paused warning while shown');
  assert.equal((newerRec.match(/目前版本已暫停備份與恢復/g) || []).length, 1);
  assert.match(newerRec, new RegExp(ACCOUNT_ERROR_MESSAGES.network_error.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'unrelated errors remain visible under newerFormat + recommended');

  const newerRecDismissed = accountMarkup({
    ...base,
    platform: 'ios',
    newerFormat: true,
    upgradeRequired: false,
    clientUpdate: { level: 'recommended', targetVersion: '0.7.1' },
    updateDismissedVersion: '0.7.1',
  }, localProfile);
  assert.doesNotMatch(newerRecDismissed, /account-update-card/);
  assert.match(newerRecDismissed, /account-message is-conflict/, 'newerFormat paused warning returns once recommended card is dismissed');
  assert.match(newerRecDismissed, /目前版本已暫停備份與恢復/);

  const newerReq = accountMarkup({
    ...base,
    platform: 'ios',
    newerFormat: true,
    upgradeRequired: true,
    error: ACCOUNT_ERROR_MESSAGES.client_upgrade_required,
    clientUpdate: { level: 'required', targetVersion: '0.8.0' },
  }, localProfile);
  assert.match(newerReq, /data-update-level="required"/);
  assert.match(newerReq, /雲端有較新版本的旅程備份/);
  assert.match(newerReq, /目前版本已暫停備份與恢復，離線遊玩仍不受影響/);
  assert.doesNotMatch(newerReq, /讀取及恢復雲端旅程仍然正常運作/);
  assert.doesNotMatch(newerReq, /account-message is-conflict/, 'required card replaces duplicate newerFormat banner');
  assert.doesNotMatch(newerReq, /account-message is-error/, 'required card suppresses duplicate client_upgrade_required error under newerFormat');

  // Signed-out renders the auth form before the update card (so email + submit stay on entry);
  // signed-in renders the update card before the cloud heading.
  const signedOutBase = { ...base, account: null, cloudLoaded: false, backup: null };
  for (const level of ['required', 'recommended']) {
    const outHtml = accountMarkup({
      ...signedOutBase,
      platform: 'web',
      upgradeRequired: level === 'required',
      clientUpdate: { level, targetVersion: '0.8.0' },
    }, localProfile);
    const authIdx = outHtml.indexOf('class="account-auth"');
    const cardIdx = outHtml.indexOf('account-update-card');
    assert(authIdx >= 0 && cardIdx > authIdx, `signed-out ${level}: auth form must precede update card`);
  }
  const inCardIdx = webRequired.indexOf('account-update-card');
  const inCloudHeadingIdx = webRequired.indexOf('封存在此的相逢');
  assert(inCardIdx >= 0 && inCloudHeadingIdx > inCardIdx, 'signed-in required: update card must precede cloud heading');

  // targetVersion is HTML-escaped in both required and recommended cards.
  const injected = '<img src=x onerror=1>';
  for (const level of ['required', 'recommended']) {
    const html = accountMarkup({
      ...base,
      platform: 'ios',
      upgradeRequired: level === 'required',
      clientUpdate: { level, targetVersion: injected },
    }, localProfile);
    assert.match(html, /&lt;img src=x onerror=1&gt;/, `${level}: targetVersion must be HTML-escaped`);
    assert.doesNotMatch(html, /<img src=x/, `${level}: raw tag must not appear`);
  }
});

test('Capacitor config keeps apps.apple.com outside allowNavigation so iOS opens App Store links outside WKWebView', () => {
  const cap = JSON.parse(read('capacitor.config.json'));
  const allow = Array.isArray(cap?.server?.allowNavigation) ? cap.server.allowNavigation : [];
  assert.equal(allow.some(host => /apple\.com|\*/i.test(String(host))), false);
});
