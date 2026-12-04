import { createSnapshot, validateSnapshot, fingerprintProfile, backupProfile, SNAPSHOT_VERSION } from './cloud-save.mjs';

/** Authoritative zh-Hant error message table covering every server error code
 * in server/account-api.mjs and PLATFORM-AUTH-DESIGN-2026-12.md §5.4a. */
export const ACCOUNT_ERROR_MESSAGES = Object.freeze({
  unauthorized: '登入已失效，請重新登入。此裝置的旅程仍然保留。',
  unauthenticated: '登入已失效，請重新登入。此裝置的旅程仍然保留。',
  email_disabled: '登入暫未開放，你仍可繼續此裝置的旅程。',
  otp_disabled: '登入暫未開放，你仍可繼續此裝置的旅程。',
  invalid_otp: '驗證碼不正確或已過期，請檢查後再試。',
  invalid_token: '驗證碼不正確或已過期，請檢查後再試。',
  rate_limited: '操作太頻密，請稍候再試。',
  revision_conflict: '雲端旅程已有更新。請重新讀取、比較兩份旅程，再決定下一步。',
  backend_unavailable: '暫時連不上旅程閣。此裝置的旅程不受影響。',
  invalid_response: '暫時未能讀取旅程資料。此裝置的旅程不受影響。',
  network_error: '暫時連不上旅程閣。請檢查連線後再試。',
  sign_in_required: '登入已失效，請重新登入。此裝置的旅程仍然保留。',
  email_unavailable: '登入暫未開放，你仍可繼續此裝置的旅程。',
  invalid_email: '請輸入有效的電郵地址。',
  invalid_code: '驗證碼不正確或已過期，請檢查後再試。',
  cloud_unavailable: '暫時連不上雲端備份。此裝置的旅程不受影響。',
  account_unavailable: '暫時未能確認登入，請稍候再試。',
  invalid_snapshot: '這份旅程未能備份。請先完成對局，再重新讀取及比較旅程。',
  request_too_large: '這份旅程暫時超出備份容量，請保留此裝置的進度。',
  account_changed: '登入帳戶已在另一頁改變，請重新登入並確認旅程。此裝置的進度仍然保留。',
  journey_version_unsupported: '新版旅程的雲端備份尚未開放。你仍可下載本機備份，或讀取及恢復舊版雲端旅程。',
  // Phase 2-5 route & §5.4a contract codes
  client_upgrade_required: '請更新遊戲至最新版本才可備份。你仍可讀取及恢復雲端旅程。',
  native_unavailable: '帳戶服務暫停。此裝置的旅程不受影響，可繼續離線遊玩。',
  guard_unavailable: '暫時未能處理此要求，請稍後再試。此裝置的旅程不受影響，可繼續離線遊玩。',
  code_daily_limit: '此電郵今日的驗證碼已達上限，請明天再試。已登入的裝置不受影響。',
  code_window_closed: '錯誤次數太多，請重新索取驗證碼。',
  step_up_budget: '今日的確認碼已達上限，請明天再試。',
  step_up_required: '請先確認是你本人。',
  deletion_pending: '帳戶正在刪除，請稍候。',
  deletion_unavailable: '暫時未能完成刪除，請稍後再試。',
  shelf_full: '暫存架已滿：請先恢復或丟棄一份暫存旅程。',
  newer_format: '雲端有較新版本的旅程備份，請先更新遊戲。',
  sign_out_incomplete: '此裝置已登出，但未能確認雲端登出狀態。請稍候再試。',
  session_refresh_required: '正在更新登入狀態，請稍候。',
  origin_rejected: '無法從此來源連線至旅程閣，請改由正式遊戲入口開啟。',
  json_required: '要求格式不正確，請重新操作。',
  invalid_request: '要求資料不完整或無效，請重新檢查後再試。',
  invalid_revision: '雲端備份版本無效，請先重新讀取旅程。',
  method_not_allowed: '此操作不受支援。',
  not_found: '找不到指定的雲端紀錄。',
  request_cancelled: '操作已取消。',
});

const messages = ACCOUNT_ERROR_MESSAGES;

function failure(code, status = 0) {
  const error = new Error(messages[code] || '操作未完成，請稍後再試。此裝置的旅程仍然保留。');
  error.code = code;
  error.status = status;
  return error;
}

const supportedVersions = value => [1, 2, 3].filter(version => version === 1 || Array.isArray(value.journeyVersions) && value.journeyVersions.includes(version));
const capability = value => { const journeyVersions = supportedVersions(value); return { journeyVersions, journeyVersion: journeyVersions.at(-1) }; };

function randomRequestId() {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function cloudResponse(value, version) {
  if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0) throw failure('invalid_response');
  if (value.backup === null) return { backup: null, revision: value.revision };
  const backup = value.backup;
  if (!backup || backup.revision !== value.revision || value.revision < 1
      || typeof backup.updatedAt !== 'string' || !Number.isFinite(Date.parse(backup.updatedAt))) throw failure('invalid_response');
  try {
    return {
      revision: value.revision,
      backup: {
        revision: backup.revision,
        updatedAt: backup.updatedAt,
        snapshot: validateSnapshot(backup.snapshot, { version }),
        ...(typeof backup.writerPlatform === 'string' ? { writerPlatform: backup.writerPlatform } : {}),
        ...(typeof backup.writerCode === 'string' ? { writerCode: backup.writerCode } : {}),
      },
    };
  } catch {
    throw failure('invalid_response');
  }
}

function browserSessionLock(operation, { signal } = {}) {
  return globalThis.navigator?.locks
    ? globalThis.navigator.locks.request('mythseal-account-session', { signal }, operation)
    : operation();
}

/** Cookie-only (web) or envelope-transport (native) account controller;
 * never reads or writes browser storage directly. */
export function createAccountController({
  getLocalProfile,
  restoreLocalProfile,
  eraseLocalProfile = null,
  onChange = () => {},
  notify = () => {},
  fetchImpl,
  withSessionLock,
  clientVersion = null,
  platform = 'web',
} = {}) {
  // Online store builds (--target ios / --target android) register a frozen native transport
  // bridge via generated build-config.mjs before bootstrap.mjs executes.
  if (!fetchImpl) {
    const bridge = globalThis.__MYTHSEAL_NATIVE_ACCOUNT__;
    if (bridge?.config?.accounts === 'native' && typeof bridge.createTransport === 'function') {
      const target = bridge.config.target;
      const deviceCode = target === 'ios'
        ? (/iPad/i.test(globalThis.navigator?.userAgent || '') ? 'ipad' : 'iphone')
        : target === 'android'
          ? 'android-device'
          : 'desktop-app';
      const transport = bridge.createTransport({
        apiOrigin: bridge.config.apiOrigin,
        clientVersion: bridge.config.clientVersion || clientVersion || '0.7.0',
        platform: target,
        deviceCode,
      });
      fetchImpl = transport.fetch;
      if (!withSessionLock) withSessionLock = transport.withSessionLock;
      platform = target;
      clientVersion = bridge.config.clientVersion || clientVersion;
    } else {
      fetchImpl = globalThis.fetch;
    }
  }
  if (!withSessionLock) {
    withSessionLock = browserSessionLock;
  }
  let generation = 0;
  let activeController = null;
  let state = {
    account: null, initialized: false, backendAvailable: null, emailEnabled: false,
    busy: null, error: '', status: '', emailDraft: '', tokenDraft: '', codeSent: false,
    backup: null, revision: 0, cloudLoaded: false, conflict: false,
    confirmation: null, localChanged: false,
    journeyVersion: 1, journeyVersions: [1], backupVersion: 1, writeRevision: 0,
    formatsWithData: [], newerFormat: false, upgradeRequired: false, minClient: null,
    sessions: null, shelf: null, shelfUsed: 0, shelfMax: 8388608,
    stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '',
    pendingDeletionId: null, deletedReceipt: null, eraseLocalOnDelete: false,
  };

  const getState = () => structuredClone(state);
  const publish = patch => { state = { ...state, ...patch }; onChange(getState()); };
  const current = scope => scope.generation === generation && !scope.controller.signal.aborted && scope.accountId === (state.account?.id ?? null);
  const announce = message => { publish({ status: message }); notify(message); };
  const localDiffers = backup => {
    if (!backup) return true;
    // The local command ledger never enters a backup, so a ledger-only difference is not a change.
    try { return fingerprintProfile(backupProfile(getLocalProfile())) !== fingerprintProfile(backup.snapshot.profile); }
    catch { return true; } // Cloud size/format limits must never interrupt a committed offline action.
  };

  async function performFetch(scope, path, { method = 'GET', body, version = path === 'journey' ? state.journeyVersion : 1, extraHeaders = {} } = {}) {
    const response = await fetchImpl(`/api/v${version}/${path}`, {
      method, credentials: 'same-origin', cache: 'no-store', signal: scope.controller.signal,
      headers: {
        Accept: 'application/json',
        ...(path === 'journey' && scope.accountId ? { 'X-Mythseal-Account': scope.accountId } : {}),
        ...(clientVersion ? { 'Mythseal-Client': `${platform}/${clientVersion}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const value = await response.json().catch(() => null);
    return { response, value };
  }

  async function request(scope, path, options = {}) {
    const { method = 'GET' } = options;
    try {
      return await withSessionLock(async () => {
        // Another tab may change the session while this request waits for the lock.
        if (!current(scope)) throw failure('request_cancelled');
        const timeout = setTimeout(() => scope.controller.abort(), 15000);
        try {
          let { response, value } = await performFetch(scope, path, options);
          // §4.5 Refresh margin: silently refresh via GET /api/v1/account and retry once
          // inside the same session lock when a mutating call gets 401 session_refresh_required.
          if (method !== 'GET' && response.status === 401 && value?.error?.code === 'session_refresh_required') {
            const refreshed = await performFetch(scope, 'account', { method: 'GET', version: 1 });
            if (!refreshed.response.ok || !refreshed.value?.authenticated) {
              throw failure(refreshed.value?.error?.code || 'unauthenticated', refreshed.response.status || 401);
            }
            ({ response, value } = await performFetch(scope, path, options));
          }
          // Keep the session lock through the full response, including cookie/envelope rotation.
          if (!response.ok) throw failure(value?.error?.code || (response.status === 401 ? 'unauthenticated' : 'backend_unavailable'), response.status);
          if (!value || typeof value !== 'object') throw failure('invalid_response');
          return value;
        } finally {
          clearTimeout(timeout);
        }
      }, { signal: scope.controller.signal });
    } catch (error) {
      if (typeof error?.code === 'string' && Number.isInteger(error.status)) throw error;
      throw failure('network_error');
    }
  }

  function detectNewerFormat(value) {
    if (!Array.isArray(value?.formatsWithData)) return { formatsWithData: state.formatsWithData, newerFormat: state.newerFormat };
    const formats = value.formatsWithData.filter(n => Number.isSafeInteger(n) && n >= 1);
    const newerFormat = formats.some(n => n > SNAPSHOT_VERSION);
    return { formatsWithData: formats, newerFormat };
  }

  function acceptCloud(value, version = state.journeyVersion, writeRevision = value.revision) {
    const cloud = cloudResponse(value, version);
    const skew = detectNewerFormat(value);
    publish({
      ...cloud,
      backupVersion: version,
      writeRevision,
      cloudLoaded: true,
      localChanged: localDiffers(cloud.backup),
      ...skew,
      ...(skew.newerFormat ? { error: messages.newer_format } : {}),
    });
    return cloud;
  }

  async function readCloud(scope) {
    const value = await request(scope, 'journey');
    if (!current(scope)) return null;
    const skew = detectNewerFormat(value);
    if (skew.newerFormat) {
      publish({ ...skew, cloudLoaded: true, error: messages.newer_format });
    }
    // Preserve old namespaces for restoration, while retaining the newest
    // namespace's independent CAS revision for future writes.
    if (cloudResponse(value, state.journeyVersion).backup === null) {
      for (const version of state.journeyVersions.filter(version => version < state.journeyVersion).reverse()) {
        const legacy = await request(scope, 'journey', { version });
        if (!current(scope)) return null;
        if (cloudResponse(legacy, version).backup) {
          return acceptCloud({ ...legacy, ...(Array.isArray(value.formatsWithData) ? { formatsWithData: value.formatsWithData } : {}) }, version, value.revision);
        }
      }
    }
    return acceptCloud(value);
  }

  function clearSession(message = '', extra = {}) {
    generation += 1;
    activeController?.abort();
    activeController = null;
    publish({
      account: null, initialized: false, busy: null, backup: null, revision: 0, writeRevision: 0,
      journeyVersion: 1, journeyVersions: [1], backupVersion: 1, cloudLoaded: false, conflict: false,
      confirmation: null, codeSent: false, emailDraft: '', tokenDraft: '', error: message, status: '',
      localChanged: false, formatsWithData: [], newerFormat: false, upgradeRequired: false,
      sessions: null, shelf: null, shelfUsed: 0, stepUpRequired: false, stepUpCodeSent: false,
      stepUpDraft: '', eraseLocalOnDelete: false,
      ...extra,
    });
  }

  async function run(name, action, { authenticated = false } = {}) {
    if (state.busy) return false;
    if (authenticated && !state.account) { publish({ error: messages.unauthenticated }); return false; }
    const scope = { generation, accountId: state.account?.id ?? null, controller: new AbortController() };
    activeController = scope.controller;
    publish({ busy: name, error: '', status: '' });
    try {
      const result = await action(scope);
      return current(scope) && result !== false;
    } catch (error) {
      // Abort suppresses late responses after logout, but a timed-out current request still reports failure.
      if (scope.generation !== generation || scope.accountId !== (state.account?.id ?? null)) return false;
      if (error?.status === 401) { clearSession(error.code === 'account_changed' ? messages.account_changed : messages.unauthenticated); return false; }
      if (error?.status === 426 && error?.code === 'client_upgrade_required') {
        publish({ upgradeRequired: true, error: messages.client_upgrade_required, confirmation: null });
        return false;
      }
      if (error?.code === 'shelf_full') {
        publish({ error: messages.shelf_full });
        return false;
      }
      if (error?.code === 'deletion_pending') {
        publish({ error: messages.deletion_pending });
        return false;
      }
      if (error?.code === 'step_up_required') {
        publish({ stepUpRequired: true, error: messages.step_up_required });
        return false;
      }
      if (error?.status === 409 || error?.code === 'revision_conflict') {
        publish({ conflict: true, confirmation: null, error: messages.revision_conflict });
        try { await readCloud(scope); } catch { if (scope.generation === generation && scope.accountId === (state.account?.id ?? null)) publish({ cloudLoaded: false }); }
      } else {
        publish({ error: error?.code ? error.message : (error instanceof Error ? error.message : messages.network_error), confirmation: null });
      }
      return false;
    } finally {
      if (scope.generation === generation) { activeController = null; publish({ busy: null }); }
    }
  }

  function needsReview() {
    if (!state.cloudLoaded || state.conflict) {
      publish({ error: state.conflict ? messages.revision_conflict : '請先重新讀取雲端旅程，再決定是否備份。' });
      return true;
    }
    return false;
  }

  return {
    getState,
    async init() {
      if (state.initialized && state.backendAvailable) return true;
      return run('init', async scope => {
        const value = await request(scope, 'account');
        if (!current(scope)) return false;
        if (typeof value.authenticated !== 'boolean' || typeof value.emailEnabled !== 'boolean'
            || (value.authenticated && (!value.user || typeof value.user.id !== 'string' || !value.user.id || typeof value.user.email !== 'string'))) throw failure('invalid_response');
        const account = value.authenticated ? { id: value.user.id, email: value.user.email } : null;
        scope.accountId = account?.id ?? null;
        publish({
          account, initialized: true, backendAvailable: true, emailEnabled: value.emailEnabled,
          ...(value.minClient && typeof value.minClient === 'object' ? { minClient: value.minClient } : {}),
          ...capability(value),
        });
        if (account) await readCloud(scope);
      });
    },
    async requestCode(email) {
      if (state.account || !state.emailEnabled) { publish({ error: messages.email_disabled }); return false; }
      email = String(email ?? '').trim();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { publish({ error: '請輸入有效的電郵地址。' }); return false; }
      return run('request-code', async scope => {
        await request(scope, 'auth/otp', { method: 'POST', body: { email } });
        if (!current(scope)) return false;
        publish({ emailDraft: email, tokenDraft: '', codeSent: true, deletedReceipt: null });
        announce('驗證碼已寄出，請查看收件匣或垃圾郵件。');
      });
    },
    async verifyCode(token) {
      token = String(token ?? '').trim();
      if (!state.codeSent || !/^\d{6}$/.test(token)) { publish({ error: '請輸入電郵中的六位數字驗證碼。' }); return false; }
      return run('verify-code', async scope => {
        publish({ tokenDraft: '' });
        await request(scope, 'auth/verify', { method: 'POST', body: { email: state.emailDraft, token } });
        if (!current(scope)) return false;
        const value = await request(scope, 'account');
        if (!current(scope)) return false;
        if (!value.authenticated || !value.user?.id || typeof value.user.email !== 'string') throw failure('invalid_response');
        scope.accountId = value.user.id;
        publish({
          account: { id: value.user.id, email: value.user.email },
          codeSent: false, emailDraft: '', initialized: true, backendAvailable: true,
          deletedReceipt: null, pendingDeletionId: null,
          ...(value.minClient && typeof value.minClient === 'object' ? { minClient: value.minClient } : {}),
          ...capability(value),
        });
        await readCloud(scope);
        if (current(scope)) announce('已登入。兩份旅程會保持原樣，請自行選擇備份或恢復。');
      });
    },
    async refreshCloud() {
      return run('refresh', async scope => {
        const value = await readCloud(scope);
        if (!value || !current(scope)) return false;
        publish({ conflict: false, confirmation: null });
        announce('已重新讀取雲端旅程。請比較內容後再操作。');
      }, { authenticated: true });
    },
    async upload() {
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      if (state.upgradeRequired) { publish({ error: messages.client_upgrade_required }); return false; }
      if (state.journeyVersion !== SNAPSHOT_VERSION) { publish({ error: messages.journey_version_unsupported }); return false; }
      if (needsReview()) return false;
      return run('upload', async scope => {
        const snapshot = createSnapshot(getLocalProfile());
        if (snapshot.version !== SNAPSHOT_VERSION) throw failure('journey_version_unsupported');
        const expectedRevision = state.writeRevision;
        const value = await request(scope, 'journey', { method: 'PUT', body: { expectedRevision, snapshot } });
        if (!current(scope)) return false;
        acceptCloud(value);
        publish({ conflict: false, confirmation: null });
        announce('此裝置的旅程已備份。');
      }, { authenticated: true });
    },
    setConfirmation(action) {
      if (state.busy || !state.account) return false;
      if (action === 'delete-account') {
        publish({
          confirmation: { action: 'delete-account' },
          stepUpRequired: false,
          stepUpCodeSent: false,
          stepUpDraft: '',
          eraseLocalOnDelete: false,
          error: '',
          status: '',
        });
        return true;
      }
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      if (!state.backup || needsReview() || !['restore', 'delete'].includes(action)) return false;
      if (action === 'delete' && (state.journeyVersion !== SNAPSHOT_VERSION || state.backupVersion !== SNAPSHOT_VERSION)) { publish({ error: messages.journey_version_unsupported }); return false; }
      try {
        if (action === 'restore') createSnapshot(getLocalProfile());
        publish({ confirmation: { action, revision: state.revision, snapshotVersion: state.backupVersion, localFingerprint: action === 'restore' ? fingerprintProfile(getLocalProfile()) : null }, error: '', status: '' });
        return true;
      } catch (error) { publish({ error: error.message }); return false; }
    },
    cancelConfirmation() {
      if (!state.busy) publish({ confirmation: null, stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '', eraseLocalOnDelete: false });
    },
    async restore() {
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      const confirmation = state.confirmation;
      if (confirmation?.action !== 'restore') { publish({ error: '請先確認要恢復的雲端旅程。' }); return false; }
      return run('restore', async scope => {
        const expectedFingerprint = confirmation.localFingerprint;
        if (fingerprintProfile(getLocalProfile()) !== expectedFingerprint) throw new Error('此裝置的旅程已有變動，請重新比較後再恢復。');
        const latest = await readCloud(scope);
        if (!current(scope)) return false;
        if (state.newerFormat) throw failure('newer_format');
        if (!latest?.backup || latest.revision !== confirmation.revision || latest.backup.snapshot.version !== confirmation.snapshotVersion) throw failure('revision_conflict', 409);
        if (fingerprintProfile(getLocalProfile()) !== expectedFingerprint) throw new Error('此裝置的旅程已有變動，請重新比較後再恢復。');
        const restored = await restoreLocalProfile(structuredClone(latest.backup.snapshot), expectedFingerprint, { isCurrent: () => current(scope) });
        if (!current(scope)) return false;
        if (restored === false) throw new Error('旅程未有更改。請重新比較後再恢復。');
        publish({ confirmation: null, localChanged: localDiffers(latest.backup) });
        announce('已恢復雲端旅程；原本的裝置旅程已留作回復副本。');
      }, { authenticated: true });
    },
    async deleteBackup() {
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      if (state.upgradeRequired) { publish({ error: messages.client_upgrade_required }); return false; }
      if (state.journeyVersion !== SNAPSHOT_VERSION || state.backupVersion !== SNAPSHOT_VERSION) { publish({ error: messages.journey_version_unsupported }); return false; }
      const confirmation = state.confirmation;
      if (confirmation?.action !== 'delete') { publish({ error: '請先確認要刪除的雲端備份。' }); return false; }
      return run('delete', async scope => {
        const value = await request(scope, 'journey', { method: 'DELETE', body: { expectedRevision: confirmation.revision } });
        if (!current(scope)) return false;
        acceptCloud(value);
        publish({ confirmation: null });
        announce('雲端備份已刪除。此裝置的旅程仍然保留。');
      }, { authenticated: true });
    },
    async logout({ scope: logoutScope = 'this' } = {}) {
      if (logoutScope === 'others') {
        return run('logout-others', async scope => {
          await request(scope, 'auth/logout', { method: 'POST', version: 1, body: { scope: 'others' } });
          if (!current(scope)) return false;
          announce('已登出所有其他裝置。此裝置保持登入狀態。');
        }, { authenticated: true });
      }
      const previousAccount = state.account;
      const body = logoutScope === 'all' ? { scope: 'all' } : {};
      clearSession();
      publish({ initialized: true });
      return run('logout', async scope => {
        try { await request(scope, 'auth/logout', { method: 'POST', version: 1, body }); }
        catch (error) {
          if (scope.generation === generation && error?.code === 'sign_out_incomplete') {
            publish({ error: messages.sign_out_incomplete });
            return false;
          }
          if (scope.generation === generation && error?.status !== 401) {
            scope.accountId = previousAccount?.id ?? null;
            publish({ account: previousAccount });
            throw new Error('未能確認登出，請連線後再試。此裝置的旅程仍然保留。');
          }
        }
        if (!current(scope)) return false;
        announce(logoutScope === 'all' ? '已登出所有裝置。此裝置的旅程仍然保留。' : '已登出。此裝置的旅程仍然保留。');
      });
    },
    // ---- Phase 3: Step-up & Account Deletion (§4.7, §5.4a) ----
    setEraseLocalOnDelete(enabled) {
      if (!state.busy) publish({ eraseLocalOnDelete: Boolean(enabled) });
    },
    async requestStepUpCode(purpose = 'delete') {
      return run('step-up-otp', async scope => {
        await request(scope, 'account/step-up/otp', { method: 'POST', version: 1, body: { purpose } });
        if (!current(scope)) return false;
        publish({ stepUpRequired: true, stepUpCodeSent: true, stepUpDraft: '' });
        announce('確認碼已寄往你的帳戶電郵，請輸入六位數字確認碼。');
      }, { authenticated: true });
    },
    async verifyStepUpCode(code, purpose = 'delete') {
      code = String(code ?? '').trim();
      if (!/^\d{6}$/.test(code)) { publish({ error: '請輸入電郵中的六位數字確認碼。' }); return false; }
      return run('step-up-verify', async scope => {
        await request(scope, 'account/step-up/verify', { method: 'POST', version: 1, body: { purpose, code } });
        if (!current(scope)) return false;
        publish({ stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '' });
        announce('已完成身分確認，現在可繼續刪除帳戶。');
      }, { authenticated: true });
    },
    async deleteAccount({ skipPresence = false } = {}) {
      if (state.confirmation?.action !== 'delete-account') {
        publish({ error: '請先確認刪除帳戶。' });
        return false;
      }
      const d = state.pendingDeletionId || randomRequestId();
      const eraseLocal = Boolean(state.eraseLocalOnDelete);
      publish({ pendingDeletionId: d });
      let completed = false;
      const ok = await run('delete-account', async scope => {
        const value = await request(scope, 'account/delete', {
          method: 'POST',
          version: 1,
          body: { d, confirm: 'delete-account' },
          extraHeaders: skipPresence ? { 'X-Mythseal-Skip-Presence': 'true' } : {},
        });
        if (!current(scope)) return false;
        if (!value?.deleted || typeof value.receipt !== 'string') throw failure('invalid_response');
        if (eraseLocal && typeof eraseLocalProfile === 'function') {
          await eraseLocalProfile();
        }
        completed = true;
        clearSession('', {
          initialized: true,
          backendAvailable: true,
          emailEnabled: state.emailEnabled,
          pendingDeletionId: null,
          deletedReceipt: value.receipt,
          status: eraseLocal
            ? '帳戶與雲端備份已刪除，並已清除本機旅程。你仍可隨時以訪客身分重新展開旅程。'
            : '帳戶與雲端備份已刪除。此裝置的旅程仍然保留，你可繼續以訪客身分遊玩。',
        });
        notify('帳戶已永久刪除。');
      }, { authenticated: true });
      return completed || ok;
    },
    async pollDeletionStatus(requestId = state.pendingDeletionId) {
      if (!requestId) return false;
      const eraseLocal = Boolean(state.eraseLocalOnDelete);
      let completed = false;
      const ok = await run('delete-status', async scope => {
        const value = await request(scope, `account/delete/status?d=${encodeURIComponent(requestId)}`, { method: 'GET', version: 1 });
        if (scope.generation !== generation) return false;
        if (value.state === 'completed' && typeof value.receipt === 'string') {
          if (eraseLocal && typeof eraseLocalProfile === 'function') {
            await eraseLocalProfile();
          }
          completed = true;
          clearSession('', {
            initialized: true,
            backendAvailable: true,
            emailEnabled: state.emailEnabled,
            pendingDeletionId: null,
            deletedReceipt: value.receipt,
            status: '已確認帳戶刪除完成。此裝置的旅程可繼續以訪客身分遊玩。',
          });
          notify('已確認帳戶刪除完成。');
          return true;
        }
        if (value.state === 'pending') {
          publish({ status: messages.deletion_pending });
          return true;
        }
        publish({ status: '未找到此刪除紀錄，請重試或確認登入狀態。' });
        return true;
      });
      return completed || ok;
    },
    // ---- Phase 4: Sessions, Shelf & Account Data Export (§5.4a) ----
    async loadSessions() {
      return run('sessions', async scope => {
        const value = await request(scope, 'account/sessions', { method: 'GET', version: 1 });
        if (!current(scope)) return false;
        if (!Array.isArray(value.sessions)) throw failure('invalid_response');
        publish({ sessions: value.sessions });
      }, { authenticated: true });
    },
    async revokeSession(sessionId) {
      if (!sessionId) return false;
      return run('session-revoke', async scope => {
        const res = await request(scope, 'account/sessions/revoke', { method: 'POST', version: 1, body: { sessionId } });
        if (!current(scope)) return false;
        const refreshed = await request(scope, 'account/sessions', { method: 'GET', version: 1 });
        if (!current(scope)) return false;
        publish({ sessions: Array.isArray(refreshed.sessions) ? refreshed.sessions : state.sessions });
        announce(res.pending ? '已要求登出該裝置，將於下次驗證時生效。' : '已登出該裝置。');
      }, { authenticated: true });
    },
    async loadShelf() {
      return run('shelf-list', async scope => {
        const value = await request(scope, 'shelf', { method: 'GET', version: 3 });
        if (!current(scope)) return false;
        if (!Array.isArray(value.items)) throw failure('invalid_response');
        publish({ shelf: value.items, shelfUsed: Number(value.used ?? 0), shelfMax: Number(value.max ?? 8388608) });
      }, { authenticated: true });
    },
    async putShelf({ format = SNAPSHOT_VERSION, snapshot, clientKey = randomUuid(), reason = 'chooser' } = {}) {
      if (state.upgradeRequired) { publish({ error: messages.client_upgrade_required }); return false; }
      return run('shelf-put', async scope => {
        const snap = snapshot ?? createSnapshot(getLocalProfile());
        const res = await request(scope, 'shelf', {
          method: 'POST',
          version: 3,
          body: { format, snapshot: snap, clientKey, reason },
        });
        if (!current(scope)) return false;
        announce('已將旅程備份收入 30 日暫存架。');
        return res;
      }, { authenticated: true });
    },
    async restoreFromShelf(shelfId) {
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      return run('shelf-restore', async scope => {
        const expectedFingerprint = fingerprintProfile(getLocalProfile());
        const item = await request(scope, `shelf/${encodeURIComponent(String(shelfId))}`, { method: 'GET', version: 3 });
        if (!current(scope)) return false;
        const snap = validateSnapshot(item.snapshot, { version: item.format });
        if (fingerprintProfile(getLocalProfile()) !== expectedFingerprint) throw new Error('此裝置的旅程已有變動，請重新確認後再恢復。');
        const restored = await restoreLocalProfile(structuredClone(snap), expectedFingerprint, { isCurrent: () => current(scope) });
        if (!current(scope)) return false;
        if (restored === false) throw new Error('旅程未有更改。');
        publish({ localChanged: localDiffers(state.backup) });
        announce('已從暫存架恢復旅程；原本的裝置旅程已留作回復副本。');
      }, { authenticated: true });
    },
    async deleteShelfItem(shelfId) {
      if (state.upgradeRequired) { publish({ error: messages.client_upgrade_required }); return false; }
      return run('shelf-delete', async scope => {
        await request(scope, `shelf/${encodeURIComponent(String(shelfId))}`, { method: 'DELETE', version: 3 });
        if (!current(scope)) return false;
        const list = await request(scope, 'shelf', { method: 'GET', version: 3 });
        if (!current(scope)) return false;
        publish({ shelf: Array.isArray(list.items) ? list.items : [], shelfUsed: Number(list.used ?? 0), shelfMax: Number(list.max ?? 8388608) });
        announce('已丟棄該份暫存旅程。');
      }, { authenticated: true });
    },
    async exportAccount() {
      let exported = null;
      const ok = await run('export', async scope => {
        const data = await request(scope, 'account/export', { method: 'GET', version: 1 });
        if (!current(scope)) return false;
        const stamp = String(data.exportedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, '');
        exported = {
          filename: `mythseal-account-${stamp}.json`,
          data,
          text: JSON.stringify(data, null, 2) + '\n',
        };
        announce('帳戶資料已準備下載。');
      }, { authenticated: true });
      return ok ? exported : null;
    },
    changeEmail() { if (!state.busy && !state.account) publish({ codeSent: false, tokenDraft: '', error: '', status: '' }); },
    setDraft(field, value) {
      if (state.busy) return;
      if (field === 'stepUpCode' || field === 'stepUpDraft') { state = { ...state, stepUpDraft: String(value).slice(0, 6) }; return; }
      if (state.account) return;
      if (field === 'email' || field === 'emailDraft') state = { ...state, emailDraft: String(value).slice(0, 254) };
      if (field === 'token' || field === 'tokenDraft') state = { ...state, tokenDraft: String(value).slice(0, 6) };
    },
    markLocalChanged() {
      publish({ localChanged: localDiffers(state.backup), confirmation: null });
    },
    invalidateSession() { clearSession(messages.unauthenticated); },
  };
}
