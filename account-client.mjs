import { createSnapshot, validateSnapshot, fingerprintProfile, backupProfile, snapshotSummary, SNAPSHOT_VERSION } from './cloud-save.mjs';

/** zh-Hant text for every server error code (§5.4a); a test checks coverage. */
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
  email_unavailable: '暫時未能寄出驗證電郵。此裝置的旅程仍然保留，請稍後再試。',
  auth_service_unavailable: '登入服務暫時未能連線。此裝置的旅程仍然保留，請稍後再試。',
  account_service_unavailable: '雲端旅程閣暫時未能連線。此裝置的旅程仍然保留，請稍後再試。',
  invalid_email: '請輸入有效的電郵地址。',
  invalid_code: '驗證碼不正確或已過期，請檢查後再試。',
  cloud_unavailable: '暫時連不上雲端備份。此裝置的旅程不受影響。',
  account_unavailable: '暫時未能確認登入，請稍候再試。',
  invalid_snapshot: '這份旅程未能備份。請先完成對局，再重新讀取及比較旅程。',
  request_too_large: '這份旅程暫時超出備份容量，請保留此裝置的進度。',
  account_changed: '登入帳戶已在另一頁改變，請重新登入並確認旅程。此裝置的進度仍然保留。',
  journey_version_unsupported: '新版旅程的雲端備份尚未開放。你仍可下載本機備份，或讀取及恢復舊版雲端旅程。',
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

// Announced as Mythseal-Client web/<version>; tests pin it (and native transport's default) to package.json.
export const WEB_CLIENT_VERSION = '0.6.1';
export const APP_STORE_URL = 'https://apps.apple.com/app/id6824981414';

const CLIENT_SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseClientSemver(value) {
  if (typeof value !== 'string') return null;
  const match = CLIENT_SEMVER_RE.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareClientSemver(a, b) {
  const va = Array.isArray(a) ? a : parseClientSemver(a);
  const vb = Array.isArray(b) ? b : parseClientSemver(b);
  if (!va || !vb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (va[i] !== vb[i]) return va[i] < vb[i] ? -1 : 1;
  }
  return 0;
}

function platformSemver(map, platform) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const raw = map[platform];
  return typeof raw === 'string' && parseClientSemver(raw) ? raw.trim() : null;
}

/**
 * Pure update classification for 旅程閣's soft update card.
 * - 'required' when the app's version is below minClient[platform], or after a 426 refusal.
 * - 'recommended' when at/above minClient but below optional recommendedClient[platform].
 * - 'none' otherwise. Never blocks offline play, reading, or restoring.
 */
export function resolveClientUpdate({
  platform = 'web',
  clientVersion = null,
  minClient = null,
  recommendedClient = null,
  upgradeRequired = false,
} = {}) {
  const minVersion = platformSemver(minClient, platform);
  const recVersion = platformSemver(recommendedClient, platform);
  const currentParts = parseClientSemver(clientVersion);
  if (currentParts && minVersion && compareClientSemver(currentParts, minVersion) < 0) {
    return { level: 'required', targetVersion: minVersion };
  }
  if (upgradeRequired) {
    // Mid-session 426 when cached minClient is absent or already met by our version:
    // omit the stale floor so the UI falls back to 「最新版本」.
    return { level: 'required', targetVersion: null };
  }
  if (currentParts && recVersion && compareClientSemver(currentParts, recVersion) < 0) {
    return { level: 'recommended', targetVersion: recVersion };
  }
  return { level: 'none', targetVersion: null };
}

// The four account controls, and tradingPost: whether the Trading Post (萬象集市) answers, which
// app.mjs needs before it shows the entry (docs/TRADING-POST-SCREEN.md). Absent reads as false.
export const ACCOUNT_FEATURES = Object.freeze(['deletion', 'sessions', 'export', 'shelf', 'tradingPost']);

export function readAccountFeatures(value) {
  const features = value?.accountFeatures;
  if (!features || typeof features !== 'object' || Array.isArray(features)) return null;
  return Object.fromEntries(ACCOUNT_FEATURES.map(name => [name, features[name] === true]));
}

// §4.7 deletion pending d, kept until settled (at most 30 days).
export const PENDING_DELETION_KEY = 'mythseal.account.pending-deletion.v1';
const PENDING_DELETION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// Refused before any intent opened; other failures leave the outcome in doubt.
const DELETION_REFUSALS = new Set(['invalid_request', 'json_required', 'origin_rejected', 'step_up_required', 'step_up_budget', 'rate_limited', 'request_cancelled']);
// Shelf refusals a restore goes on after (the recovery copy is still made).
const SHELF_REFUSED = new Set([400, 413, 426, 429, 503]);

function readPendingDeletion(storage, nowMs) {
  let r = null;
  try { r = JSON.parse(storage?.getItem(PENDING_DELETION_KEY) ?? 'null'); } catch { r = 0; }
  if (r?.v === 1 && /^[\w-]{16,64}$/.test(r.d) && typeof r.accountId === 'string' && r.accountId
      && Math.abs(nowMs - r.savedAt) < PENDING_DELETION_MAX_AGE_MS) return { v: 1, d: r.d, accountId: r.accountId, savedAt: r.savedAt, eraseLocal: false };
  if (r !== null) { try { storage.removeItem(PENDING_DELETION_KEY); } catch {} }
  return null;
}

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
 * its only storage is the injected pending-deletion record. */
export function createAccountController({
  getLocalProfile,
  restoreLocalProfile,
  eraseLocalProfile = null,
  onChange = () => {},
  notify = () => {},
  fetchImpl = globalThis.fetch,
  withSessionLock = browserSessionLock,
  clientVersion = null,
  platform = 'web',
  storage = null,
  now = () => Date.now(),
} = {}) {
  let generation = 0;
  let activeController = null;
  const announcedVersion = clientVersion ?? (platform === 'web' ? WEB_CLIENT_VERSION : null);
  let pendingDeletion = readPendingDeletion(storage, now());
  let state = {
    account: null, initialized: false, backendAvailable: null, emailEnabled: false,
    platform, clientVersion: announcedVersion,
    busy: null, error: '', status: '', emailDraft: '', tokenDraft: '', codeSent: false,
    backup: null, revision: 0, cloudLoaded: false, conflict: false,
    confirmation: null, localChanged: false,
    journeyVersion: 1, journeyVersions: [1], backupVersion: 1, writeRevision: 0,
    formatsWithData: [], newerFormat: false, upgradeRequired: false, minClient: null,
    recommendedClient: null, clientUpdate: { level: 'none', targetVersion: null }, updateDismissedVersion: null,
    sessions: null, shelf: null, shelfUsed: 0, shelfMax: 8388608,
    stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '',
    pendingDeletionId: pendingDeletion?.d ?? null, deletedReceipt: null, eraseLocalOnDelete: false,
    accountFeatures: null, olderBackups: [], chooser: null, deletionInDoubt: Boolean(pendingDeletion),
  };

  // §5.2/G4: one shelf key per content until its action succeeds; a retry adds no row.
  const shelfKeys = new Map();
  const shelfKey = id => shelfKeys.get(id) ?? shelfKeys.set(id, randomUuid()).get(id);
  const settleShelf = key => shelfKeys.forEach((value, id) => value === key && shelfKeys.delete(id));
  const getState = () => structuredClone(state);
  const publish = patch => { state = { ...state, ...patch }; onChange(getState()); };
  const current = scope => scope.generation === generation && !scope.controller.signal.aborted && scope.accountId === (state.account?.id ?? null);
  const announce = message => { publish({ status: message }); notify(message); };
  const feature = name => state.accountFeatures?.[name] === true;
  const localPlayed = () => { try { return Math.max(0, Number(getLocalProfile()?.stats?.played) || 0); } catch { return 0; } };
  const localDiffers = backup => {
    if (!backup) return true;
    // The local command ledger never enters a backup, so a ledger-only difference is not a change.
    try { return fingerprintProfile(backupProfile(getLocalProfile())) !== fingerprintProfile(backup.snapshot.profile); }
    catch { return true; } // Cloud size/format limits must never interrupt a committed offline action.
  };

  function savePendingDeletion(record) {
    pendingDeletion = record;
    if (!storage) return;
    try {
      if (record) storage.setItem(PENDING_DELETION_KEY, JSON.stringify({ v: 1, d: record.d, accountId: record.accountId, savedAt: record.savedAt }));
      else storage.removeItem(PENDING_DELETION_KEY);
    } catch {}
  }

  // Web: an announced v3 PUT needs the account-controls migration, so journey calls wait for shelf.
  function announces(path, method) {
    if (!announcedVersion) return false;
    if (platform !== 'web') return true;
    if (path === 'account' && method === 'GET') return true;
    if (state.accountFeatures === null) return false;
    return path === 'journey' ? feature('shelf') : true;
  }

  async function performFetch(scope, path, { method = 'GET', body, version = path === 'journey' ? state.journeyVersion : 1, extraHeaders = {} } = {}) {
    const response = await fetchImpl(`/api/v${version}/${path}`, {
      method, credentials: 'same-origin', cache: 'no-store', signal: scope.controller.signal,
      headers: {
        Accept: 'application/json',
        ...(path === 'journey' && scope.accountId ? { 'X-Mythseal-Account': scope.accountId } : {}),
        ...(announces(path, method) ? { 'Mythseal-Client': `${platform}/${announcedVersion}` } : {}),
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
          // §4.5: a write refused with session_refresh_required refreshes (GET account) and retries once.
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

  function acceptCloud(value, version = state.journeyVersion, writeRevision = value.revision, olderBackups = []) {
    const cloud = cloudResponse(value, version);
    const skew = detectNewerFormat(value);
    publish({
      ...cloud,
      backupVersion: version,
      writeRevision,
      olderBackups,
      cloudLoaded: true,
      localChanged: localDiffers(cloud.backup),
      ...skew,
      ...(skew.newerFormat ? { error: messages.newer_format } : {}),
    });
    return cloud;
  }

  function olderEntry(version, parsed) {
    const { backup } = parsed;
    let summary;
    try { summary = snapshotSummary(backup.snapshot); } catch { throw failure('invalid_response'); }
    return {
      version, revision: backup.revision, updatedAt: backup.updatedAt, summary,
      ...(backup.writerPlatform ? { writerPlatform: backup.writerPlatform } : {}),
      ...(backup.writerCode ? { writerCode: backup.writerCode } : {}),
    };
  }

  async function readCloud(scope) {
    const value = await request(scope, 'journey');
    if (!current(scope)) return null;
    const skew = detectNewerFormat(value);
    if (skew.newerFormat) {
      publish({ ...skew, cloudLoaded: true, error: messages.newer_format });
    }
    // §5.2: older copies stay restorable; writes keep the newest namespace's revision.
    const newest = cloudResponse(value, state.journeyVersion);
    const older = [];
    for (const version of state.journeyVersions.filter(version => version < state.journeyVersion).reverse()) {
      const legacy = await request(scope, 'journey', { version });
      if (!current(scope)) return null;
      const parsed = cloudResponse(legacy, version);
      if (parsed.backup) older.push({ version, legacy, parsed });
    }
    if (newest.backup === null && older.length) {
      const [shown, ...rest] = older;
      return acceptCloud({ ...shown.legacy, ...(Array.isArray(value.formatsWithData) ? { formatsWithData: value.formatsWithData } : {}) },
        shown.version, value.revision, rest.map(item => olderEntry(item.version, item.parsed)));
    }
    return acceptCloud(value, state.journeyVersion, value.revision, older.map(item => olderEntry(item.version, item.parsed)));
  }

  function chooserFor(reason) {
    if (!feature('shelf') || !state.cloudLoaded || state.conflict || state.newerFormat || !state.backup || !state.localChanged) return null;
    return { reason };
  }

  function policyUpdatePatch(value = null, { forceUpgradeRequired = false } = {}) {
    const hasMin = Boolean(value?.minClient && typeof value.minClient === 'object' && !Array.isArray(value.minClient));
    const hasRecProp = Boolean(value && Object.prototype.hasOwnProperty.call(value, 'recommendedClient'));
    const validRec = hasRecProp && value.recommendedClient && typeof value.recommendedClient === 'object' && !Array.isArray(value.recommendedClient)
      ? value.recommendedClient : null;
    const minClient = hasMin ? value.minClient : state.minClient;
    const recommendedClient = hasRecProp ? validRec : (hasMin ? null : state.recommendedClient);
    const byPolicy = resolveClientUpdate({ platform, clientVersion: announcedVersion, minClient, recommendedClient, upgradeRequired: false });
    const upgradeRequired = Boolean(forceUpgradeRequired || byPolicy.level === 'required');
    const clientUpdate = resolveClientUpdate({ platform, clientVersion: announcedVersion, minClient, recommendedClient, upgradeRequired });
    return { minClient, recommendedClient, upgradeRequired, clientUpdate };
  }

  function clearSession(message = '', extra = {}) {
    generation += 1;
    activeController?.abort();
    activeController = null;
    publish({
      account: null, initialized: false, busy: null, backup: null, revision: 0, writeRevision: 0,
      journeyVersion: 1, journeyVersions: [1], backupVersion: 1, cloudLoaded: false, conflict: false,
      confirmation: null, codeSent: false, emailDraft: '', tokenDraft: '', error: message, status: '',
      localChanged: false, formatsWithData: [], newerFormat: false,
      ...policyUpdatePatch(null),
      sessions: null, shelf: null, shelfUsed: 0, stepUpRequired: false, stepUpCodeSent: false,
      stepUpDraft: '', eraseLocalOnDelete: false, olderBackups: [], chooser: null,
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
        publish({
          ...policyUpdatePatch(null, { forceUpgradeRequired: true }),
          error: messages.client_upgrade_required,
          confirmation: null,
        });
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

  const shelve = (scope, body) => request(scope, 'shelf', { method: 'POST', version: 3, body });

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
          accountFeatures: readAccountFeatures(value),
          ...policyUpdatePatch(value),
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
          deletedReceipt: null, accountFeatures: readAccountFeatures(value),
          ...policyUpdatePatch(value),
          ...capability(value),
        });
        await readCloud(scope);
        if (!current(scope)) return false;
        publish({ chooser: chooserFor('first_sign_in') });
        announce('已登入。兩份旅程會保持原樣，請自行選擇備份或恢復。');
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
        // §5.2: the chooser shelves the account copy (the server shelves only known writers).
        let key = null;
        if (state.chooser && feature('shelf') && state.backup && state.backupVersion === state.journeyVersion && localDiffers(state.backup)) {
          key = shelfKey(`${scope.accountId}:${state.backupVersion}:${state.revision}`);
          await shelve(scope, { format: SNAPSHOT_VERSION, snapshot: state.backup.snapshot, clientKey: key, reason: state.chooser.reason });
          if (!current(scope)) return false;
        }
        const value = await request(scope, 'journey', { method: 'PUT', body: { expectedRevision, snapshot } });
        if (!current(scope)) return false;
        settleShelf(key);
        // A copy that stood in for an empty newest namespace becomes an older backup.
        const older = state.backup && state.backupVersion !== state.journeyVersion
          ? [olderEntry(state.backupVersion, { backup: state.backup }), ...state.olderBackups] : state.olderBackups;
        acceptCloud(value, state.journeyVersion, value.revision, older);
        publish({ conflict: false, confirmation: null, chooser: null });
        announce('此裝置的旅程已備份。');
      }, { authenticated: true });
    },
    setConfirmation(action, { version = null } = {}) {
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
      if (needsReview() || !['restore', 'delete'].includes(action)) return false;
      if (action === 'delete' && (state.journeyVersion !== SNAPSHOT_VERSION || state.backupVersion !== SNAPSHOT_VERSION)) { publish({ error: messages.journey_version_unsupported }); return false; }
      const asked = action === 'restore' && version !== null && Number(version) !== state.backupVersion;
      const older = asked ? state.olderBackups.find(entry => entry.version === Number(version)) : null;
      if (asked ? !older : !state.backup) return false;
      try {
        if (action === 'restore') createSnapshot(getLocalProfile());
        const differs = older ? true : localDiffers(state.backup);
        const localFingerprint = action === 'restore' ? fingerprintProfile(getLocalProfile()) : null;
        const shelve = action === 'restore' && feature('shelf') && !state.upgradeRequired && differs && localPlayed() > 0
          ? { clientKey: shelfKey(`${state.account.id}:${localFingerprint}`), reason: state.chooser?.reason === 'first_sign_in' ? 'first_sign_in' : 'chooser' } : null;
        publish({ confirmation: {
          action,
          revision: older ? older.revision : state.revision,
          snapshotVersion: older ? older.version : state.backupVersion,
          localFingerprint,
          ...(older ? { older: true, updatedAt: older.updatedAt } : {}),
          ...(shelve ? { shelve } : {}),
        }, error: '', status: '' });
        return true;
      } catch (error) { publish({ error: error.message }); return false; }
    },
    cancelConfirmation() {
      if (!state.busy) publish({ confirmation: null, chooser: null, stepUpRequired: false, stepUpCodeSent: false, stepUpDraft: '', eraseLocalOnDelete: false });
    },
    async restore() {
      if (state.newerFormat) { publish({ error: messages.newer_format }); return false; }
      const confirmation = state.confirmation;
      if (confirmation?.action !== 'restore') { publish({ error: '請先確認要恢復的雲端旅程。' }); return false; }
      return run('restore', async scope => {
        const changed = '此裝置的旅程已有變動，請重新比較後再恢復。';
        const expectedFingerprint = confirmation.localFingerprint;
        if (fingerprintProfile(getLocalProfile()) !== expectedFingerprint) throw new Error(changed);
        let latest;
        if (confirmation.older) {
          const value = await request(scope, 'journey', { version: confirmation.snapshotVersion });
          if (!current(scope)) return false;
          latest = cloudResponse(value, confirmation.snapshotVersion);
        } else {
          latest = await readCloud(scope);
          if (!current(scope)) return false;
          if (state.newerFormat) throw failure('newer_format');
        }
        if (!latest?.backup || latest.revision !== confirmation.revision || latest.backup.snapshot.version !== confirmation.snapshotVersion) throw failure('revision_conflict', 409);
        const { shelve: plan } = confirmation;
        let shelved = plan ? false : null;
        if (plan && !state.upgradeRequired) {
          const local = getLocalProfile();
          if (fingerprintProfile(local) !== expectedFingerprint) throw new Error(changed);
          try {
            await shelve(scope, { format: SNAPSHOT_VERSION, snapshot: createSnapshot(local), clientKey: plan.clientKey, reason: plan.reason });
            shelved = true;
          } catch (error) {
            // A lost reply stops (the key is kept), as does a full shelf behind the chooser.
            if (!SHELF_REFUSED.has(error?.status) && !(error?.code === 'shelf_full' && plan.reason !== 'first_sign_in')) throw error;
            if (error.status === 426) publish(policyUpdatePatch(null, { forceUpgradeRequired: true }));
          }
          if (!current(scope)) return false;
        }
        if (fingerprintProfile(getLocalProfile()) !== expectedFingerprint) throw new Error(changed);
        const restored = await restoreLocalProfile(structuredClone(latest.backup.snapshot), expectedFingerprint, { isCurrent: () => current(scope) });
        if (!current(scope)) return false;
        if (restored === false) throw new Error('旅程未有更改。請重新比較後再恢復。');
        settleShelf(plan?.clientKey);
        publish({ confirmation: null, chooser: null, localChanged: localDiffers(state.backup) });
        announce(`已恢復雲端旅程；${shelved ? '原本的裝置旅程已收入 30 日暫存架，並留作本機' : shelved === false ? '暫存架暫時未能使用，原本的裝置旅程只留作本機' : '原本的裝置旅程已留作'}回復副本。`);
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
        acceptCloud(value, state.journeyVersion, value.revision, state.olderBackups);
        publish({ confirmation: null, chooser: null });
        announce('雲端備份已刪除。此裝置的旅程仍然保留。');
      }, { authenticated: true });
    },
    async logout({ scope: logoutScope = 'this' } = {}) {
      if (logoutScope === 'others') {
        return run('logout-others', async scope => {
          await request(scope, 'auth/logout', { method: 'POST', version: 1, body: { scope: 'others' } });
          if (!current(scope)) return false;
          if (Array.isArray(state.sessions)) {
            let sessions = null;
            if (feature('sessions')) {
              try {
                const value = await request(scope, 'account/sessions', { method: 'GET', version: 1 });
                if (Array.isArray(value.sessions)) sessions = value.sessions;
              } catch {}
              if (!current(scope)) return false;
            }
            publish({ sessions });
          }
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
    // Phase 3: step-up and deletion (§4.7)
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
      if (!state.account || state.busy) return false;
      const accountId = state.account.id;
      const reuse = pendingDeletion?.accountId === accountId && state.pendingDeletionId === pendingDeletion.d;
      const d = reuse ? pendingDeletion.d : randomRequestId();
      const eraseLocal = Boolean(state.eraseLocalOnDelete);
      savePendingDeletion({ v: 1, d, accountId, eraseLocal, savedAt: now() });
      publish({ pendingDeletionId: d });
      let completed = false;
      const ok = await run('delete-account', async scope => {
        let value;
        try {
          value = await request(scope, 'account/delete', {
            method: 'POST',
            version: 1,
            body: { d, confirm: 'delete-account' },
            extraHeaders: skipPresence ? { 'X-Mythseal-Skip-Presence': 'true' } : {},
          });
        } catch (error) {
          if (DELETION_REFUSALS.has(error?.code)) {
            savePendingDeletion(null);
            pendingDeletion = { v: 1, d, accountId, eraseLocal, savedAt: now() };
            publish({ deletionInDoubt: false });
          } else {
            publish({ deletionInDoubt: true });
          }
          throw error;
        }
        if (!current(scope)) return false;
        if (!value?.deleted || typeof value.receipt !== 'string') throw failure('invalid_response');
        savePendingDeletion(null);
        if (eraseLocal && typeof eraseLocalProfile === 'function') {
          await eraseLocalProfile();
        }
        completed = true;
        clearSession('', {
          initialized: true,
          backendAvailable: true,
          emailEnabled: state.emailEnabled,
          pendingDeletionId: null,
          deletionInDoubt: false,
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
      const record = pendingDeletion?.d === requestId ? pendingDeletion : null;
      // The opt-in erase lives in memory: after a reload the device journey may have moved on.
      const eraseLocal = record ? record.eraseLocal : Boolean(state.eraseLocalOnDelete);
      const otherAccount = Boolean(state.account && record && record.accountId !== state.account.id);
      let completed = false;
      const ok = await run('delete-status', async scope => {
        const value = await request(scope, `account/delete/status?d=${encodeURIComponent(requestId)}`, { method: 'GET', version: 1 });
        if (scope.generation !== generation) return false;
        if (value.state === 'pending') {
          publish({ status: messages.deletion_pending });
          return true;
        }
        if (pendingDeletion?.d === requestId) savePendingDeletion(null);
        const done = value.state === 'completed' && typeof value.receipt === 'string';
        if (!done || otherAccount) {
          publish({
            pendingDeletionId: null, deletionInDoubt: false,
            status: done ? `已確認先前的帳戶刪除已完成（收據編號：${value.receipt}）。目前登入的帳戶不受影響。` : '未找到此刪除要求的紀錄：帳戶未有因這次要求而刪除。',
          });
          return true;
        }
        if (eraseLocal && typeof eraseLocalProfile === 'function') {
          await eraseLocalProfile();
        }
        completed = true;
        clearSession('', {
          initialized: true,
          backendAvailable: true,
          emailEnabled: state.emailEnabled,
          pendingDeletionId: null,
          deletionInDoubt: false,
          deletedReceipt: value.receipt,
          status: eraseLocal
            ? '已確認帳戶刪除完成，並已清除本機旅程。你仍可隨時以訪客身分重新展開旅程。'
            : '已確認帳戶刪除完成。此裝置的旅程可繼續以訪客身分遊玩。',
        });
        notify('已確認帳戶刪除完成。');
        return true;
      });
      return completed || ok;
    },
    // Phase 4: sessions, shelf, export
    async loadSessions() {
      return run('sessions', async scope => {
        try {
          const value = await request(scope, 'account/sessions', { method: 'GET', version: 1 });
          if (!current(scope)) return false;
          if (!Array.isArray(value.sessions)) throw failure('invalid_response');
          publish({ sessions: value.sessions });
        } catch (error) {
          if (current(scope)) publish({ sessions: null });
          throw error;
        }
      }, { authenticated: true });
    },
    async revokeSession(sessionId) {
      if (!sessionId) return false;
      return run('session-revoke', async scope => {
        const res = await request(scope, 'account/sessions/revoke', { method: 'POST', version: 1, body: { sessionId } });
        if (!current(scope)) return false;
        let sessions = null;
        try {
          const refreshed = await request(scope, 'account/sessions', { method: 'GET', version: 1 });
          if (Array.isArray(refreshed.sessions)) sessions = refreshed.sessions;
        } catch {}
        if (!current(scope)) return false;
        publish({ sessions });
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
        const res = await shelve(scope, { format, snapshot: snapshot ?? createSnapshot(getLocalProfile()), clientKey, reason });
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
    dismissUpdateNotice() {
      if (state.clientUpdate?.level !== 'recommended') return false;
      publish({ updateDismissedVersion: state.clientUpdate.targetVersion || '__recommended__' });
      return true;
    },
    invalidateSession() { clearSession(messages.unauthenticated); },
    // The Trading Post's carrier: this controller's own fetch and lock (docs/TRADING-POST-SCREEN.md).
    getTransport: () => Object.freeze({ fetchImpl, withSessionLock, platform }),
  };
}
