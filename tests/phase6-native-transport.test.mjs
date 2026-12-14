import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  ACCOUNT_ERROR_MESSAGES,
  createAccountController,
} from '../account-client.mjs';
import {
  createNativeAccountTransport,
  createNativeSessionQueue,
  rewriteNativeUrl,
} from '../account-native-transport.mjs';
import { createOfflineAccount, OFFLINE_ACCOUNT_STATE } from '../account-offline.mjs';
import { accountMarkup } from '../account-ui.mjs';
import { createSnapshot, fingerprintProfile } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createAccountHandler } from '../server/account-api.mjs';
import { createInMemoryAuthGuardNamespace } from '../server/auth-guard.mjs';
import { base64UrlEncode, sha256Hex } from '../server/auth-proofs.mjs';
import { signDeviceSignature } from '../server/native-carrier.mjs';
import { createMailerBinding } from './support/mailer-binding.mjs';

const API_ORIGIN = 'https://staging.mythseal.com';
const IOS_ORIGIN = 'capacitor://localhost';
const USER = {
  id: 'de73b050-00b6-4f47-966c-abcd00000099',
  email: 'player@example.com',
  created_at: '2026-09-01T00:00:00Z',
  last_sign_in_at: '2026-12-03T18:00:00Z',
};
const SID = '22222222-3333-4444-8555-666666666666';
const OTHER_SID = '99999999-8888-4777-8666-555555555555';
const NATIVE_KEY_1 = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const NATIVE_KEY_2 = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';
const KEYS = {
  STEPUP_KEY: 'mythseal-phase6-stepup-key-v1-do-not-use-in-prod',
  RPC_PROOF_KEY: 'mythseal-phase6-rpc-proof-key-v1-do-not-use-in-prod',
  EMAIL_HMAC_KEY: 'mythseal-phase6-email-hmac-key-v1-do-not-use-in-prod',
  NATIVE_SESSION_KEYS: JSON.stringify({ 'stg-1': NATIVE_KEY_1, 'stg-2': NATIVE_KEY_2 }),
  NATIVE_SESSION_KID: 'stg-1',
};

function makeFakeJwt({ sub = USER.id, session_id = SID, exp } = {}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id, exp }));
  return `${header}.${payload}.sig`;
}

function makeProfile(coins = 100) {
  const p = createProfile({ now: '2026-12-03T12:00:00Z' });
  p.coins = coins;
  return p;
}

/** Simulates ios/App/App/MythsealSessionPlugin.swift method-for-method, including
 * SPKI DER base64url export of bk/dk and raw 64-byte ECDSA P-256 signatures. */
async function createMockSwiftSessionPlugin({
  hasDk = true,
  allowPresence = true,
  nowSeconds = () => Math.floor(Date.now() / 1000),
} = {}) {
  const bkPair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const bkSpki = base64UrlEncode(new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', bkPair.publicKey)));

  let dkPair = null;
  let dkSpki = null;
  if (hasDk) {
    dkPair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    dkSpki = base64UrlEncode(new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', dkPair.publicKey)));
  }

  let storedEnvelope = null;
  const stats = {
    getCalls: 0,
    setCalls: 0,
    clearCalls: 0,
    bindingSigns: 0,
    presenceSigns: 0,
    presencePrompts: [],
    setHistory: [],
  };

  const plugin = {
    async get() {
      stats.getCalls += 1;
      return { envelope: storedEnvelope };
    },
    async set({ envelope }) {
      assert.equal(typeof envelope, 'string');
      assert.ok(Buffer.byteLength(envelope, 'utf8') <= 8192);
      stats.setCalls += 1;
      storedEnvelope = envelope;
      stats.setHistory.push(envelope);
      return { ok: true };
    },
    async clear() {
      // Mirrors Swift plugin: clears ONLY envelope; keeps bk and dk keys!
      stats.clearCalls += 1;
      storedEnvelope = null;
      return { ok: true };
    },
    async deviceKeys() {
      return {
        bk: bkSpki,
        dk: dkSpki,
        secureEnclaveAvailable: true,
        passcodeSet: hasDk,
        biometryAvailable: hasDk,
        biometryType: hasDk ? 'faceID' : 'none',
        bkHardware: 'secure_enclave',
        dkHardware: hasDk ? 'secure_enclave' : 'none',
        dkUnavailableReason: hasDk ? null : 'passcode_not_set',
      };
    },
    async signBinding({ method, pathQuery, body = '', envelope = '' }) {
      stats.bindingSigns += 1;
      const { header } = await signDeviceSignature(bkPair.privateKey, {
        kind: 'binding',
        method,
        pathAndQuery: pathQuery,
        ts: nowSeconds(),
        bodyBytes: new TextEncoder().encode(body),
        envelope: envelope || null,
      });
      return { header, hardware: 'secure_enclave' };
    },
    async signPresence({ method, pathQuery, body = '', envelope = '', prompt = '' }) {
      stats.presenceSigns += 1;
      stats.presencePrompts.push(prompt);
      if (!dkPair || !allowPresence) {
        throw new Error('User canceled biometric authentication.');
      }
      const { header } = await signDeviceSignature(dkPair.privateKey, {
        kind: 'presence',
        method,
        pathAndQuery: pathQuery,
        ts: nowSeconds(),
        bodyBytes: new TextEncoder().encode(body),
        envelope: envelope || null,
      });
      return { header, hardware: 'secure_enclave' };
    },
  };

  return {
    plugin,
    stats,
    getEnvelope: () => storedEnvelope,
    bkSpki,
    dkSpki,
  };
}

function createServerHarness({
  nowMs = Date.UTC(2026, 11, 3, 20, 0, 0),
  accessTtlSeconds = 3600,
  formatsWithData = [1, 3],
  envOverrides = {},
  rpcOverrides = {},
  initialCloudBackup = null,
} = {}) {
  let clock = nowMs;
  const now = () => clock;
  const nowSeconds = () => Math.floor(clock / 1000);
  const advanceMs = delta => { clock += delta; };

  const calls = [];
  const mailer = createMailerBinding();
  const mailSent = mailer.sent;
  const erasureKv = new Map();
  const authGuard = createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'pro' }, { now });

  let cloudBackup = initialCloudBackup;
  let sessionsList = [
    { id: SID, platform: 'ios', device: 'iphone', createdAt: '2026-12-03T18:00:00Z', lastSeenAt: '2026-12-03T20:00:00Z', current: true },
    { id: OTHER_SID, platform: 'web', device: 'safari-mac', createdAt: '2026-12-02T10:00:00Z', lastSeenAt: '2026-12-03T19:30:00Z', current: false },
  ];
  let shelfItems = [
    {
      id: 7,
      format: 3,
      bytes: 5139,
      reason: 'replaced',
      writerCode: 'safari-mac',
      shelvedAt: '2026-12-03T19:00:00Z',
      expiresAt: '2027-01-02T19:00:00Z',
      snapshot: createSnapshot(makeProfile(777)),
    },
  ];
  let refreshCount = 0;

  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => {
      calls.push(['setSession', value]);
      return { data: { session: { access_token: value.access_token, refresh_token: value.refresh_token } }, error: null };
    },
    refreshSession: async value => {
      refreshCount += 1;
      calls.push(['refreshSession', value]);
      const freshAccess = makeFakeJwt({ exp: nowSeconds() + 3600 });
      return { data: { session: { access_token: freshAccess, refresh_token: `rotated_refresh_${refreshCount}` } }, error: null };
    },
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async value => { calls.push(['signInWithOtp', value]); return { data: {}, error: null }; },
    verifyOtp: async value => {
      calls.push(['verifyOtp', value]);
      return {
        data: {
          user: USER,
          session: {
            access_token: makeFakeJwt({ exp: nowSeconds() + accessTtlSeconds }),
            refresh_token: 'initial_refresh_1',
          },
        },
        error: null,
      };
    },
    signOut: async value => { calls.push(['signOut', value]); return { error: null }; },
  };

  const rpc = async (name, params) => {
    calls.push(['rpc', name, params]);
    if (typeof rpcOverrides[name] === 'function') {
      return rpcOverrides[name](params);
    }
    if (name === 'mythseal_backup_v3_read') {
      return { data: cloudBackup, error: null };
    }
    if (name === 'mythseal_backup_v3_replace') {
      const nextRev = (cloudBackup?.revision ?? 0) + 1;
      cloudBackup = {
        revision: nextRev,
        updatedAt: new Date(clock).toISOString(),
        snapshot: params.p_snapshot,
        writerPlatform: params.p_writer_platform ?? 'ios',
        writerCode: params.p_writer_code ?? 'iphone',
      };
      return { data: cloudBackup, error: null };
    }
    if (name === 'mythseal_backup_read') {
      return { data: null, error: null };
    }
    if (name === 'mythseal_backup_formats') {
      return { data: formatsWithData, error: null };
    }
    if (name === 'mythseal_session_touch') {
      return { data: { revoked: false }, error: null };
    }
    if (name === 'mythseal_session_list') {
      return { data: { sessions: sessionsList }, error: null };
    }
    if (name === 'mythseal_session_revoke') {
      sessionsList = sessionsList.filter(s => s.id !== params.p_session_id);
      return { data: { revoked: true, pending: false }, error: null };
    }
    if (name === 'mythseal_shelf_list') {
      const items = shelfItems.map(({ snapshot: _s, ...meta }) => meta);
      return { data: { items, used: items.reduce((a, b) => a + b.bytes, 0), max: 8388608 }, error: null };
    }
    if (name === 'mythseal_shelf_put') {
      const id = 10 + shelfItems.length;
      shelfItems.push({
        id,
        format: params.p_format,
        bytes: 5139,
        reason: params.p_reason,
        writerCode: 'iphone',
        shelvedAt: new Date(clock).toISOString(),
        expiresAt: '2027-01-02T20:00:00Z',
        snapshot: params.p_snapshot,
      });
      return { data: { id, expiresAt: '2027-01-02T20:00:00Z' }, error: null };
    }
    if (name === 'mythseal_shelf_get') {
      const found = shelfItems.find(item => item.id === Number(params.p_id)) || null;
      return { data: found, error: null };
    }
    if (name === 'mythseal_shelf_delete') {
      shelfItems = shelfItems.filter(item => item.id !== Number(params.p_id));
      return { data: { deleted: true }, error: null };
    }
    if (name === 'mythseal_account_delete') {
      cloudBackup = null;
      shelfItems = [];
      return { data: { deleted: true, receipt: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }, error: null };
    }
    return { data: null, error: null };
  };

  const handle = createAccountHandler({ createClient: () => ({ auth, rpc }), now });

  const env = {
    APP_ORIGIN: API_ORIGIN,
    SUPABASE_URL: 'https://staging.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: IOS_ORIGIN,
    ACCOUNT_CONTROLS_ENABLED: 'true',
    SESSION_REGISTRY_ENABLED: 'true',
    AUTH_OTP_IP: { limit: async () => ({ success: true }) },
    AUTH_VERIFY_IP: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
    ACCOUNT_SENSITIVE: { limit: async () => ({ success: true }) },
    PUBLIC_IP: { limit: async () => ({ success: true }) },
    AUTH_GUARD: authGuard,
    MAILER: mailer.binding,
    ERASURE_LIST: { async put(k, v, o) { erasureKv.set(k, { v, o }); } },
    ...KEYS,
    ...envOverrides,
  };

  const requestLog = [];
  async function directFetch(url, init = {}) {
    const headers = new Headers(init.headers || {});
    headers.set('cf-connecting-ip', '198.51.100.42');
    headers.set('origin', IOS_ORIGIN);
    requestLog.push({
      url: String(url),
      method: init.method || 'GET',
      credentials: init.credentials,
      headers: Object.fromEntries(headers.entries()),
    });
    const req = new Request(String(url), {
      method: init.method || 'GET',
      headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
    });
    return handle(req, env);
  }

  return {
    directFetch,
    calls,
    mailSent,
    erasureKv,
    requestLog,
    now,
    nowSeconds,
    advanceMs,
    getRefreshCount: () => refreshCount,
  };
}

// ---- 1. Static §5.4a Error-Code Contract Test ----

test('§5.4a contract: every error code emitted by server/account-api.mjs has a zh-Hant entry in ACCOUNT_ERROR_MESSAGES', async () => {
  const apiSrc = await readFile(new URL('../server/account-api.mjs', import.meta.url), 'utf8');
  const carrierSrc = await readFile(new URL('../server/native-carrier.mjs', import.meta.url), 'utf8');

  const codes = new Set();
  for (const match of apiSrc.matchAll(/failure\([^,]+,\s*'([a-z0-9_]+)'/g)) {
    codes.add(match[1]);
  }
  for (const match of apiSrc.matchAll(/error:\s*\{\s*code:\s*'([a-z0-9_]+)'/g)) {
    codes.add(match[1]);
  }
  for (const match of apiSrc.matchAll(/\|\|\s*'([a-z0-9_]+)'/g)) {
    if (/_/.test(match[1]) && !match[1].startsWith('mythseal')) codes.add(match[1]);
  }
  for (const match of carrierSrc.matchAll(/code:\s*'([a-z0-9_]+)'/g)) {
    codes.add(match[1]);
  }

  assert.ok(codes.size >= 20, `expected >= 20 server error codes, found ${codes.size}`);
  const missing = [...codes].filter(code => typeof ACCOUNT_ERROR_MESSAGES[code] !== 'string' || ACCOUNT_ERROR_MESSAGES[code].trim().length === 0);
  assert.deepEqual(missing, [], `Missing zh-Hant error messages in ACCOUNT_ERROR_MESSAGES: ${missing.join(', ')}`);
});

// ---- 2. URL Rewriting & Session Queue Unit Tests ----

test('rewriteNativeUrl maps /api/v1/* and /api/v3/* routes to /api/native/v1/* with format queries', () => {
  assert.equal(rewriteNativeUrl('/api/v1/account', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/account`);
  assert.equal(rewriteNativeUrl('/api/v1/journey', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/journey?format=1`);
  assert.equal(rewriteNativeUrl('/api/v3/journey', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/journey?format=3`);
  assert.equal(rewriteNativeUrl('/api/v3/shelf', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/shelf`);
  assert.equal(rewriteNativeUrl('/api/v3/shelf/42', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/shelf/42`);
  assert.equal(
    rewriteNativeUrl('/api/v1/account/delete/status?d=req-123', API_ORIGIN).url,
    `${API_ORIGIN}/api/native/v1/account/delete/status?d=req-123`,
  );
  assert.equal(rewriteNativeUrl('/api/native/v1/account', API_ORIGIN).url, `${API_ORIGIN}/api/native/v1/account`);
  assert.throws(() => rewriteNativeUrl('/api/v2/unknown', API_ORIGIN), /Unsupported native account path/);
  assert.throws(() => rewriteNativeUrl('/api/v1/account', 'not-a-url'), /Invalid native apiOrigin/);
});

test('createNativeSessionQueue serializes overlapping work in FIFO order and honors AbortSignal', async () => {
  const lock = createNativeSessionQueue();
  const order = [];

  let releaseFirst;
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });

  const p1 = lock(async () => {
    order.push('start-1');
    await firstGate;
    order.push('end-1');
    return 'one';
  });
  const ac = new AbortController();
  ac.abort();
  const pAborted = lock(async () => {
    order.push('should-not-run');
  }, { signal: ac.signal });
  const p2 = lock(async () => {
    order.push('run-2');
    throw new Error('boom');
  });
  const p3 = lock(async () => {
    order.push('run-3');
    return 'three';
  });

  releaseFirst();
  assert.equal(await p1, 'one');
  await assert.rejects(pAborted, { name: 'AbortError' });
  await assert.rejects(p2, /boom/);
  assert.equal(await p3, 'three');
  assert.deepEqual(order, ['start-1', 'end-1', 'run-2', 'run-3']);
});

// ---- 3. End-to-End Native Flow: Sign-In -> 401 Silent Refresh -> Controls -> Face ID Deletion ----

test('Phase 6 E2E native flow: SPKI bk/dk sign-in, silent 401 refresh rotation, sessions/shelf/export, and Face ID deletion', async () => {
  // Start with a fresh 60-min access token; we'll advance clock by 58 min right before upload()
  // so PUT /journey hits 401 session_refresh_required and triggers silent GET /account + retry!
  const server = createServerHarness({ accessTtlSeconds: 3600 });
  const swift = await createMockSwiftSessionPlugin({ hasDk: true, nowSeconds: server.nowSeconds });

  let localProfile = makeProfile(250);
  const restoredSnapshots = [];
  let eraseCalls = 0;

  const transport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    platform: 'ios',
    deviceCode: 'iphone',
    plugin: swift.plugin,
    fetchImpl: server.directFetch,
  });

  const controller = createAccountController({
    fetchImpl: transport.fetch,
    withSessionLock: transport.withSessionLock,
    getLocalProfile: () => localProfile,
    restoreLocalProfile: async (snapshot, expectedFingerprint) => {
      assert.equal(expectedFingerprint, fingerprintProfile(localProfile));
      restoredSnapshots.push(snapshot);
      localProfile = snapshot.profile;
      return true;
    },
    eraseLocalProfile: async () => { eraseCalls += 1; },
    notify: () => {},
  });

  // 1. Anonymous init
  assert.equal(await controller.init(), true);
  assert.equal(controller.getState().account, null);
  assert.equal(swift.getEnvelope(), null);
  assert.equal(controller.getState().minClient?.ios, '0.7.0');
  assert.equal(server.requestLog.at(-1).credentials, 'omit');
  assert.equal(server.requestLog.at(-1).headers['mythseal-client'], 'ios/0.7.0');

  // 2. Request OTP with SPKI bk + signed X-Mythseal-Binding (envelope '')
  assert.equal(await controller.requestCode(USER.email), true);
  const otpReq = server.requestLog.at(-1);
  assert.equal(otpReq.url, `${API_ORIGIN}/api/native/v1/auth/otp`);
  assert.ok(otpReq.headers['x-mythseal-binding']?.startsWith('v1.'));

  // 3. Verify OTP -> ms1. sealed into Keychain BEFORE Response returns; stepUp kept in memory only
  assert.equal(await controller.verifyCode('123456'), true);
  const initialEnvelope = swift.getEnvelope();
  assert.ok(initialEnvelope?.startsWith('ms1.stg-1.'), 'envelope sealed into Keychain');
  assert.equal(controller.getState().account?.email, USER.email);
  assert.equal(transport.hasMemoryStepUp(), true);
  assert.equal(JSON.stringify(controller.getState()).includes('su1.'), false, 'stepUp proof never leaks into state');

  // 4. Advance clock 58 min (120s left < 5 min margin): upload hits 401 session_refresh_required
  // -> silent GET /account with X-Mythseal-Binding -> Keychain reseal -> retry PUT succeeds!
  assert.equal(server.getRefreshCount(), 0);
  server.advanceMs(58 * 60 * 1000);
  const beforeUploadEnv = swift.getEnvelope();
  const reqCountBeforeUpload = server.requestLog.length;
  assert.equal(await controller.upload(), true);
  assert.equal(server.getRefreshCount(), 1, 'server rotated refresh token on silent refresh');
  const uploadCycle = server.requestLog.slice(reqCountBeforeUpload).map(r => `${r.method} ${new URL(r.url).pathname}`);
  assert.deepEqual(uploadCycle, [
    'PUT /api/native/v1/journey',
    'GET /api/native/v1/account',
    'PUT /api/native/v1/journey',
  ], 'exact 401 -> silent GET /account -> retry PUT sequence inside session lock');
  const rotatedEnvelope = swift.getEnvelope();
  assert.ok(rotatedEnvelope?.startsWith('ms1.stg-1.'));
  assert.notEqual(rotatedEnvelope, beforeUploadEnv, 'Keychain resealed with rotated envelope');
  assert.equal(controller.getState().backup?.revision, 1);
  assert.equal(controller.getState().backup?.writerCode, 'iphone');

  // 5. Sessions list, revoke other session, scoped logout others (keeps this session alive!)
  assert.equal(await controller.loadSessions(), true);
  assert.equal(controller.getState().sessions.length, 2);
  assert.equal(await controller.revokeSession(OTHER_SID), true);
  assert.equal(controller.getState().sessions.length, 1);
  assert.equal(await controller.logout({ scope: 'others' }), true);
  assert.equal(controller.getState().account?.id, USER.id, 'logout others keeps current device signed in');

  // 6. Shelf list, put, restore, delete
  assert.equal(await controller.loadShelf(), true);
  assert.equal(controller.getState().shelf.length, 1);
  assert.equal(await controller.restoreFromShelf(7), true);
  assert.equal(restoredSnapshots.length, 1);
  assert.equal(localProfile.coins, 777);
  assert.equal(await controller.putShelf({ reason: 'chooser' }), true);
  assert.equal(await controller.deleteShelfItem(7), true);

  // 7. JSON Account Export
  const exported = await controller.exportAccount();
  assert.ok(exported);
  assert.match(exported.filename, /^mythseal-account-\d{8}\.json$/);
  assert.equal(exported.data.account.email, USER.email);

  // 8. Face ID (Secure Enclave dk) Account Deletion — default eraseLocalOnDelete = false
  assert.equal(controller.setConfirmation('delete-account'), true);
  assert.equal(controller.getState().eraseLocalOnDelete, false);
  assert.equal(await controller.deleteAccount(), true);

  assert.equal(swift.stats.presenceSigns, 1, 'Face ID presence invoked once');
  assert.equal(swift.stats.clearCalls, 1, 'Keychain envelope cleared by X-Mythseal-Session: cleared');
  assert.equal(swift.getEnvelope(), null);
  assert.equal((await swift.plugin.deviceKeys()).bk, swift.bkSpki, 'bk preserved after clear');
  assert.equal((await swift.plugin.deviceKeys()).dk, swift.dkSpki, 'dk preserved after clear');
  assert.equal(eraseCalls, 0, 'local profile NOT erased when checkbox left unchecked');
  assert.equal(controller.getState().account, null);
  assert.equal(controller.getState().deletedReceipt, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
  assert.equal(server.erasureKv.has(await sha256Hex(USER.id)), true);
});

// ---- 4. End-to-End Native Flow: Fallback Email Step-Up + Opt-In Local Erase + Sessionless Status Poll ----

test('Phase 6 E2E native flow: email step-up fallback (no dk), opt-in local erase, and sessionless delete/status recovery', async () => {
  const server = createServerHarness({ accessTtlSeconds: 3600 });
  const swift = await createMockSwiftSessionPlugin({ hasDk: false, nowSeconds: server.nowSeconds });

  let localProfile = makeProfile(999);
  let eraseCalls = 0;

  const transport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    platform: 'ios',
    deviceCode: 'iphone',
    plugin: swift.plugin,
    fetchImpl: server.directFetch,
  });

  const controller = createAccountController({
    fetchImpl: transport.fetch,
    withSessionLock: transport.withSessionLock,
    getLocalProfile: () => localProfile,
    restoreLocalProfile: async () => true,
    eraseLocalProfile: async () => {
      eraseCalls += 1;
      localProfile = makeProfile(0);
    },
    notify: () => {},
  });

  assert.equal(await controller.init(), true);
  assert.equal(await controller.requestCode(USER.email), true);
  assert.equal(await controller.verifyCode('123456'), true);

  // Simulate expired initial sign-in step-up so server enforces fresh step-up
  transport.clearMemoryStepUp();
  assert.equal(await transport.hasPresenceKey(), false);

  assert.equal(controller.setConfirmation('delete-account'), true);
  controller.setEraseLocalOnDelete(true);
  assert.equal(controller.getState().eraseLocalOnDelete, true);

  // First delete attempt gets 403 step_up_required and retains pendingDeletionId
  assert.equal(await controller.deleteAccount(), false);
  const pendingD = controller.getState().pendingDeletionId;
  assert.ok(pendingD, 'pendingDeletionId retained for retry / status polling');
  assert.equal(controller.getState().stepUpRequired, true);
  assert.equal(eraseCalls, 0);

  // Request & verify Worker-issued 6-digit email step-up code
  assert.equal(await controller.requestStepUpCode('delete'), true);
  assert.equal(server.mailSent.length, 1);
  assert.equal(await controller.verifyStepUpCode(server.mailSent[0].code, 'delete'), true);
  assert.equal(controller.getState().stepUpRequired, false);
  assert.equal(transport.hasMemoryStepUp(), true);

  // Second delete attempt uses X-Mythseal-Step-Up without prompting Face ID again, and erases local profile!
  const presenceBefore = swift.stats.presenceSigns;
  assert.equal(await controller.deleteAccount(), true);
  assert.equal(swift.stats.presenceSigns, presenceBefore, 'did not re-prompt Face ID after email step-up');
  assert.equal(eraseCalls, 1, 'opt-in local erase ran once');
  assert.equal(localProfile.coins, 0);
  assert.equal(controller.getState().deletedReceipt, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');

  // Sessionless GET /account/delete/status?d=... confirms receipt even after envelope cleared
  assert.equal(swift.getEnvelope(), null);
  assert.equal(await controller.pollDeletionStatus(pendingD), true);
  assert.equal(controller.getState().deletedReceipt, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
});

// ---- 5. Format Skew, 426 Upgrade-Required Write Lock, 409 shelf_full, Missing Plugin ----

test('Phase 6 guards: newerFormat blocks upload+restore; 426 blocks upload only; 409 shelf_full keeps conflict=false; missing plugin returns 503', async () => {
  // 5a. Format skew: server reports format 4 in formatsWithData (> SNAPSHOT_VERSION 3)
  const skewServer = createServerHarness({
    formatsWithData: [1, 3, 4],
    initialCloudBackup: {
      revision: 3,
      updatedAt: '2026-12-03T19:00:00Z',
      snapshot: createSnapshot(makeProfile(500)),
      writerPlatform: 'ios',
      writerCode: 'iphone',
    },
  });
  const skewSwift = await createMockSwiftSessionPlugin({ nowSeconds: skewServer.nowSeconds });
  const skewTransport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    plugin: skewSwift.plugin,
    fetchImpl: skewServer.directFetch,
  });
  const skewCtrl = createAccountController({
    fetchImpl: skewTransport.fetch,
    withSessionLock: skewTransport.withSessionLock,
    getLocalProfile: () => makeProfile(100),
    restoreLocalProfile: async () => true,
  });
  await skewCtrl.init();
  await skewCtrl.requestCode(USER.email);
  await skewCtrl.verifyCode('123456');
  assert.equal(skewCtrl.getState().newerFormat, true);
  assert.equal(await skewCtrl.upload(), false);
  assert.equal(skewCtrl.getState().error, ACCOUNT_ERROR_MESSAGES.newer_format);
  assert.equal(skewCtrl.setConfirmation('restore'), false);

  // 5b. 426 client_upgrade_required write lock: upload refused, restore STILL succeeds!
  const upgradeServer = createServerHarness({
    envOverrides: { MIN_CLIENT_JSON: JSON.stringify({ ios: '1.0.0' }) },
    initialCloudBackup: {
      revision: 2,
      updatedAt: '2026-12-03T19:00:00Z',
      snapshot: createSnapshot(makeProfile(888)),
      writerPlatform: 'ios',
      writerCode: 'iphone',
    },
  });
  const upgradeSwift = await createMockSwiftSessionPlugin({ nowSeconds: upgradeServer.nowSeconds });
  const upgradeTransport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    platform: 'ios',
    plugin: upgradeSwift.plugin,
    fetchImpl: upgradeServer.directFetch,
  });
  let localP = makeProfile(100);
  const upgradeCtrl = createAccountController({
    fetchImpl: upgradeTransport.fetch,
    withSessionLock: upgradeTransport.withSessionLock,
    getLocalProfile: () => localP,
    restoreLocalProfile: async snap => { localP = snap.profile; return true; },
  });
  await upgradeCtrl.init();
  await upgradeCtrl.requestCode(USER.email);
  await upgradeCtrl.verifyCode('123456');
  assert.equal(await upgradeCtrl.upload(), false);
  assert.equal(upgradeCtrl.getState().upgradeRequired, true);
  assert.equal(upgradeCtrl.getState().error, ACCOUNT_ERROR_MESSAGES.client_upgrade_required);
  assert.equal(upgradeCtrl.setConfirmation('restore'), true);
  assert.equal(await upgradeCtrl.restore(), true, 'restore stays available even under 426 write lock');
  assert.equal(localP.coins, 888);

  // 5c. 409 shelf_full sets zh-Hant error without falsely triggering revision conflict
  const fullServer = createServerHarness({
    rpcOverrides: {
      mythseal_shelf_put: async () => ({
        data: null,
        error: { message: 'shelf_full', code: 'MS409' },
      }),
    },
  });
  const fullSwift = await createMockSwiftSessionPlugin({ nowSeconds: fullServer.nowSeconds });
  const fullTransport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    plugin: fullSwift.plugin,
    fetchImpl: fullServer.directFetch,
  });
  const fullCtrl = createAccountController({
    fetchImpl: fullTransport.fetch,
    withSessionLock: fullTransport.withSessionLock,
    getLocalProfile: () => makeProfile(100),
    restoreLocalProfile: async () => true,
  });
  await fullCtrl.init();
  await fullCtrl.requestCode(USER.email);
  await fullCtrl.verifyCode('123456');
  assert.equal(await fullCtrl.putShelf(), false);
  assert.equal(fullCtrl.getState().conflict, false);
  assert.equal(fullCtrl.getState().error, ACCOUNT_ERROR_MESSAGES.shelf_full);

  // 5d. Missing MythsealSession plugin returns synthetic 503 native_unavailable cleanly
  const missingTransport = createNativeAccountTransport({ apiOrigin: API_ORIGIN, plugin: null });
  const res = await missingTransport.fetch('/api/v1/account');
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error.code, 'native_unavailable');
});

// ---- 6. UI Rendering & Offline Parity Tests ----

test('accountMarkup renders Phase 3–4 dialogs, opt-in local erase off by default, sessions/shelf, and compatibility banners', () => {
  const localProfile = makeProfile(120);
  const backup = {
    revision: 2,
    updatedAt: '2026-12-03T19:00:00Z',
    snapshot: createSnapshot(localProfile),
    writerPlatform: 'ios',
    writerCode: 'iphone',
  };

  // Delete-account dialog with step-up form + unchecked local erase checkbox + sessions + shelf
  const html = accountMarkup({
    ...OFFLINE_ACCOUNT_STATE,
    initialized: true,
    backendAvailable: true,
    emailEnabled: true,
    account: { id: USER.id, email: USER.email },
    cloudLoaded: true,
    backup,
    backupVersion: 3,
    journeyVersion: 3,
    confirmation: { action: 'delete-account' },
    stepUpRequired: true,
    stepUpCodeSent: true,
    pendingDeletionId: 'req-abc',
    deletionInDoubt: true,
    eraseLocalOnDelete: false,
    // The Worker says every Phase 3/4 route works here; without this field nothing is offered.
    accountFeatures: { deletion: true, sessions: true, export: true, shelf: true },
    sessions: [
      { id: SID, platform: 'ios', device: 'iphone', lastSeenAt: '2026-12-03T20:00:00Z', current: true },
      { id: OTHER_SID, platform: 'web', device: 'safari-mac', lastSeenAt: '2026-12-03T19:00:00Z', current: false },
    ],
    shelf: [
      { id: 7, format: 3, bytes: 5139, reason: 'replaced', expiresAt: '2027-01-02T19:00:00Z' },
    ],
    shelfUsed: 5139,
    shelfMax: 8388608,
  }, localProfile);

  assert.match(html, /來源：iPhone/);
  assert.match(html, /永久刪除萬象契帳戶/);
  assert.match(html, /data-action="account-toggle-erase-local"(?! checked)/);
  assert.match(html, /data-account-form="step-up"/);
  assert.match(html, /data-action="account-poll-deletion"/);
  assert.match(html, /Mac · Safari/);
  assert.match(html, /data-action="account-revoke-session" data-id="99999999-8888-4777-8666-555555555555"/);
  assert.doesNotMatch(html, /data-action="account-revoke-session" data-id="22222222-3333-4444-8555-666666666666"/);
  assert.match(html, /30 日暫存架容量/);
  assert.match(html, /data-action="account-shelf-restore" data-id="7"/);
  assert.match(html, /data-action="account-shelf-delete" data-id="7"/);

  // Post-deletion receipt banner when signed out
  const receiptHtml = accountMarkup({
    ...OFFLINE_ACCOUNT_STATE,
    initialized: true,
    backendAvailable: true,
    emailEnabled: true,
    deletedReceipt: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  }, localProfile);
  assert.match(receiptHtml, /收據編號：dddddddd-dddd-4ddd-8ddd-dddddddddddd/);

  // Format skew disables both backup and restore; upgradeRequired disables backup only
  const skewHtml = accountMarkup({
    ...OFFLINE_ACCOUNT_STATE,
    initialized: true,
    backendAvailable: true,
    emailEnabled: true,
    account: { id: USER.id, email: USER.email },
    cloudLoaded: true,
    backup,
    backupVersion: 3,
    journeyVersion: 3,
    newerFormat: true,
  }, localProfile);
  assert.match(skewHtml, /雲端有較新版本的旅程備份/);
  assert.match(skewHtml, /data-action="account-upload" disabled/);
  assert.match(skewHtml, /data-action="account-confirm-restore" disabled/);

  const upgradeHtml = accountMarkup({
    ...OFFLINE_ACCOUNT_STATE,
    initialized: true,
    backendAvailable: true,
    emailEnabled: true,
    account: { id: USER.id, email: USER.email },
    cloudLoaded: true,
    backup,
    backupVersion: 3,
    journeyVersion: 3,
    upgradeRequired: true,
  }, localProfile);
  assert.match(upgradeHtml, /請更新遊戲至最新版本才可備份/);
  assert.match(upgradeHtml, /data-action="account-upload" disabled/);
  assert.match(upgradeHtml, /data-action="account-confirm-restore"(?! disabled)/);
});

test('createOfflineAccount exposes every Phase 3–4 controller method inertly', async () => {
  const offline = createOfflineAccount();
  assert.equal(await offline.requestStepUpCode('delete'), false);
  assert.equal(await offline.verifyStepUpCode('123456', 'delete'), false);
  assert.equal(await offline.deleteAccount(), false);
  assert.equal(await offline.pollDeletionStatus('req-1'), false);
  assert.equal(offline.setEraseLocalOnDelete(true), undefined);
  assert.equal(await offline.loadSessions(), false);
  assert.equal(await offline.revokeSession('sid'), false);
  assert.equal(await offline.loadShelf(), false);
  assert.equal(await offline.putShelf(), false);
  assert.equal(await offline.restoreFromShelf(1), false);
  assert.equal(await offline.deleteShelfItem(1), false);
  assert.equal(await offline.exportAccount(), null);
  assert.equal(offline.dismissUpdateNotice(), false);
});
