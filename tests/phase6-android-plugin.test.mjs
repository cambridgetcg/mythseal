import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import { createAccountController } from '../account-client.mjs';
import { createNativeAccountTransport } from '../account-native-transport.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createAccountHandler } from '../server/account-api.mjs';
import { createInMemoryAuthGuardNamespace } from '../server/auth-guard.mjs';
import { base64UrlEncode, sha256Hex } from '../server/auth-proofs.mjs';
import { signDeviceSignature } from '../server/native-carrier.mjs';
import { checkBundleEntries, checkMergedManifestXml } from '../tools/android-aab-guard.mjs';
import { build, PUBLIC_FILES } from '../tools/build.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const repository = new URL('../', import.meta.url);

const API_ORIGIN = 'https://staging.mythseal.com';
const ANDROID_ORIGIN = 'https://localhost';
const USER = {
  id: 'de73b050-00b6-4f47-966c-abcd00000077',
  email: 'android-player@example.com',
  created_at: '2026-09-01T00:00:00Z',
  last_sign_in_at: '2026-12-04T11:00:00Z',
};
const SID = '33333333-4444-4555-8666-777777777777';
const KEYS = {
  STEPUP_KEY: 'mythseal-android-phase6-stepup-key-v1-test',
  RPC_PROOF_KEY: 'mythseal-android-phase6-rpc-proof-key-v1-test',
  EMAIL_HMAC_KEY: 'mythseal-android-phase6-email-hmac-key-v1-test',
  NATIVE_SESSION_KEYS: JSON.stringify({
    'stg-1': '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff',
  }),
  NATIVE_SESSION_KID: 'stg-1',
};

function makeFakeJwt({ sub = USER.id, session_id = SID, exp } = {}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id, exp }));
  return `${header}.${payload}.sig`;
}

function makeProfile(coins = 320) {
  const p = createProfile({ now: '2026-12-04T10:00:00Z' });
  p.coins = coins;
  return p;
}

// ---- 1. Static Android Phase 6 Security, Manifest, Backup & Capacitor Invariants ----

test('Android MythsealSession plugin is wired into MainActivity, Keystore/StrongBox/BiometricPrompt, backup exclusions, and silenced logs', () => {
  const mainActivity = read('android/app/src/main/java/com/mythseal/game/MainActivity.java');
  assert.match(mainActivity, /registerPlugin\(MythsealSessionPlugin\.class\);/, 'MainActivity registers MythsealSessionPlugin before super.onCreate');
  assert.ok(mainActivity.indexOf('registerPlugin(MythsealSessionPlugin.class)') < mainActivity.indexOf('super.onCreate(savedInstanceState)'));

  const plugin = read('android/app/src/main/java/com/mythseal/game/MythsealSessionPlugin.java');
  assert.match(plugin, /@CapacitorPlugin\(name = "MythsealSession"\)/);
  for (const method of ['get(PluginCall', 'set(PluginCall', 'clear(PluginCall', 'deviceKeys(PluginCall', 'signBinding(PluginCall', 'signPresence(PluginCall']) {
    assert.ok(plugin.includes(method), `MythsealSessionPlugin implements ${method}`);
  }
  assert.match(plugin, /AndroidKeyStore/);
  assert.match(plugin, /setIsStrongBoxBacked\(true\)/, 'prefers StrongBox with TEE fallback');
  assert.match(plugin, /BiometricPrompt\.CryptoObject/, 'presence signing uses hardware CryptoObject');
  assert.match(plugin, /AUTH_BIOMETRIC_STRONG \| KeyProperties\.AUTH_DEVICE_CREDENTIAL/);
  assert.match(plugin, /KeyPermanentlyInvalidatedException/);

  const crypto = read('android/app/src/main/java/com/mythseal/game/MythsealSessionCrypto.java');
  assert.match(crypto, /MAX_ENVELOPE_BYTES = 8192/);
  assert.match(crypto, /AES\/GCM\/NoPadding/);
  assert.match(crypto, /mythseal-device-v1\\n/);
  assert.doesNotMatch(crypto, /import\s+java\.util\.Base64|java\.util\.Base64\./, 'API 24+ safe without java.util.Base64');

  // Offline Ring 1 manifest stays strictly offline (zero INTERNET) while excluding session prefs from backup.
  const offlineManifest = read('android/app/src/main/AndroidManifest.xml');
  assert.doesNotMatch(offlineManifest, /android\.permission\.INTERNET/);
  assert.doesNotMatch(offlineManifest, /android\.permission\.USE_BIOMETRIC/);
  assert.match(offlineManifest, /android:fullBackupContent="@xml\/mythseal_backup_rules"/);
  assert.match(offlineManifest, /android:dataExtractionRules="@xml\/mythseal_data_extraction_rules"/);

  // Opt-in online manifest adds ONLY INTERNET + USE_BIOMETRIC while preserving all hardening flags.
  const onlineManifest = read('android/app/src/online/AndroidManifest.xml');
  assert.match(onlineManifest, /android\.permission\.INTERNET/);
  assert.match(onlineManifest, /android\.permission\.USE_BIOMETRIC/);
  assert.match(onlineManifest, /android:usesCleartextTraffic="false"/);
  assert.match(onlineManifest, /android:screenOrientation="portrait"/);
  assert.match(onlineManifest, /android:appCategory="game"/);
  assert.match(onlineManifest, /android\.webkit\.WebView\.MetricsOptOut" android:value="true"/);
  assert.match(onlineManifest, /android:fullBackupContent="@xml\/mythseal_backup_rules"/);
  assert.match(onlineManifest, /android:dataExtractionRules="@xml\/mythseal_data_extraction_rules"/);

  const backupRules = read('android/app/src/main/res/xml/mythseal_backup_rules.xml');
  const extractRules = read('android/app/src/main/res/xml/mythseal_data_extraction_rules.xml');
  assert.match(backupRules, /com\.mythseal\.game\.session\.prefs\.xml/);
  assert.match(backupRules, /com\.mythseal\.game\.staging\.session\.prefs\.xml/);
  assert.match(extractRules, /<cloud-backup>[\s\S]*com\.mythseal\.game\.session\.prefs\.xml/);
  assert.match(extractRules, /<device-transfer>[\s\S]*com\.mythseal\.game\.session\.prefs\.xml/);

  // Gradle opt-in flags preserve default Ring 1 offline guest build and add OD4c .staging suffix option.
  const gradle = read('android/app/build.gradle');
  assert.match(gradle, /findProperty\('mythsealAccounts'\)/);
  assert.match(gradle, /findProperty\('mythsealStaging'\)/);
  assert.match(gradle, /manifest\.srcFile 'src\/online\/AndroidManifest\.xml'/);
  assert.match(gradle, /applicationIdSuffix "\.staging"/);

  // Capacitor silences Android bridge console logs to avoid printing ms1. envelopes in adb logcat.
  const cap = JSON.parse(read('capacitor.config.json'));
  assert.equal(cap.android?.loggingBehavior, 'none');
  assert.equal(cap.android?.resolveServiceWorkerRequests, false);
});

// ---- 2. android-aab-guard Online & Staging Mode Checks ----

test('android-aab-guard validates --mode online and --staging bundles while rejecting transport leaks in offline mode', () => {
  const onlineEntries = [
    { size: 120, name: 'BundleConfig.pb' },
    { size: 6400, name: 'base/manifest/AndroidManifest.xml' },
    { size: 9000, name: 'base/dex/classes.dex' },
    { size: 1024, name: 'base/assets/public/index.html' },
    { size: 2048, name: 'base/assets/public/account-client.mjs' },
    { size: 2048, name: 'base/assets/public/account-ui.mjs' },
    { size: 2048, name: 'base/assets/public/account-native-transport.mjs' },
    { size: 512, name: 'base/assets/public/build-config.mjs' },
    { size: 500, name: 'base/assets/public/release.json' },
  ];
  const onlineRelease = { target: 'android', accountsMode: 'native', apiOrigin: 'https://staging.mythseal.com' };
  assert.deepEqual(
    checkBundleEntries({ entries: onlineEntries, releaseJson: onlineRelease, expectSigned: false, mode: 'online' }).problems,
    [],
  );

  // Missing build-config.mjs or wrong target must fail online guard.
  const missingCfg = onlineEntries.filter(e => !e.name.endsWith('build-config.mjs'));
  assert.ok(
    checkBundleEntries({ entries: missingCfg, releaseJson: { target: 'native' }, expectSigned: false, mode: 'online' }).problems.length >= 2,
  );

  // Offline guard rejects leaked account-native-transport.mjs.
  const offlineLeaked = [
    { size: 120, name: 'BundleConfig.pb' },
    { size: 6400, name: 'base/manifest/AndroidManifest.xml' },
    { size: 5000, name: 'base/dex/classes.dex' },
    { size: 1024, name: 'base/assets/public/index.html' },
    { size: 2440, name: 'base/assets/public/account-offline.mjs' },
    { size: 2048, name: 'base/assets/public/account-native-transport.mjs' },
    { size: 500, name: 'base/assets/public/release.json' },
  ];
  assert.ok(
    checkBundleEntries({ entries: offlineLeaked, releaseJson: { target: 'native' }, expectSigned: false, mode: 'offline' }).problems.some(p =>
      p.includes('account-native-transport.mjs'),
    ),
  );

  const onlineManifestXml = `
    <manifest package="com.mythseal.game.staging">
      <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36" />
      <uses-permission android:name="android.permission.INTERNET" />
      <uses-permission android:name="android.permission.USE_BIOMETRIC" />
      <application android:appCategory="game" android:usesCleartextTraffic="false">
        <meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />
        <activity android:name="com.mythseal.game.MainActivity" android:screenOrientation="portrait" />
      </application>
    </manifest>
  `;
  assert.deepEqual(checkMergedManifestXml(onlineManifestXml, { mode: 'online', staging: true }), []);
  assert.ok(checkMergedManifestXml(onlineManifestXml, { mode: 'online', staging: false }).some(p => p.includes('com.mythseal.game')));
  assert.ok(checkMergedManifestXml(onlineManifestXml, { mode: 'offline', staging: true }).some(p => p.includes('INTERNET')));
});

// ---- 3. Generated build-config.mjs Runtime Bootstrap Test (--target android) ----

test('--target android generates runnable build-config.mjs bootstrapping globalThis.__MYTHSEAL_NATIVE_ACCOUNT__', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mythseal-android-build-'));
  t.after(async () => {
    delete globalThis.__MYTHSEAL_NATIVE_ACCOUNT__;
    await rm(root, { recursive: true, force: true });
  });
  for (const path of [...PUBLIC_FILES, 'account-native-transport.mjs', 'package.json', 'hosting/_headers']) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(
      join(root, path),
      /\.(?:mjs|css|html|json)$/.test(path) || path === 'hosting/_headers'
        ? readFileSync(new URL(path, repository))
        : `asset ${path}`,
    );
  }
  const release = await build(root, { target: 'android', apiOrigin: API_ORIGIN });
  assert.equal(release.target, 'android');
  assert.equal(release.accountsMode, 'native');

  // Importing the generated dist/build-config.mjs must register the frozen global bridge.
  delete globalThis.__MYTHSEAL_NATIVE_ACCOUNT__;
  const mod = await import(`${pathToFileURL(join(root, 'dist/build-config.mjs')).href}?t=${Date.now()}`);
  assert.equal(mod.BUILD_CONFIG.target, 'android');
  assert.equal(mod.BUILD_CONFIG.accounts, 'native');
  assert.equal(mod.BUILD_CONFIG.apiOrigin, API_ORIGIN);
  assert.equal(globalThis.__MYTHSEAL_NATIVE_ACCOUNT__?.config, mod.BUILD_CONFIG);
  assert.equal(typeof globalThis.__MYTHSEAL_NATIVE_ACCOUNT__?.createTransport, 'function');
  assert.equal(typeof globalThis.__MYTHSEAL_NATIVE_ACCOUNT__?.transportOptions, 'function');
  const opts = globalThis.__MYTHSEAL_NATIVE_ACCOUNT__.transportOptions();
  assert.equal(typeof opts.fetchImpl, 'function');
  assert.equal(typeof opts.withSessionLock, 'function');
  assert.equal(opts.platform, 'android');
  assert.ok(Object.isFrozen(globalThis.__MYTHSEAL_NATIVE_ACCOUNT__));
});

// ---- 4. End-to-End Zero-Socket Android Native Flow (Origin: https://localhost) ----

async function createMockAndroidSessionPlugin({ hasDk = true, nowSeconds }) {
  const bkPair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const bkSpki = base64UrlEncode(new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', bkPair.publicKey)));
  let dkPair = null;
  let dkSpki = null;
  if (hasDk) {
    dkPair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    dkSpki = base64UrlEncode(new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', dkPair.publicKey)));
  }
  let storedEnvelope = null;
  const stats = { presencePrompts: 0, clearCalls: 0 };

  const plugin = {
    async get() { return { envelope: storedEnvelope }; },
    async set({ envelope }) { storedEnvelope = envelope; return { ok: true }; },
    async clear() { stats.clearCalls += 1; storedEnvelope = null; return { ok: true }; },
    async deviceKeys() {
      return {
        bk: bkSpki,
        dk: dkSpki,
        secureEnclaveAvailable: true,
        strongBoxAvailable: true,
        passcodeSet: hasDk,
        biometryAvailable: hasDk,
        biometryType: hasDk ? 'fingerprint' : 'none',
        bkHardware: true,
        dkHardware: hasDk,
        dkUnavailableReason: hasDk ? null : 'passcode_not_set',
      };
    },
    async signBinding({ method, pathQuery, body = '', envelope = '' }) {
      const { header } = await signDeviceSignature(bkPair.privateKey, {
        kind: 'binding',
        method,
        pathAndQuery: pathQuery,
        ts: nowSeconds(),
        bodyBytes: new TextEncoder().encode(body),
        envelope: envelope || null,
      });
      return { header, hardware: true };
    },
    async signPresence({ method, pathQuery, body = '', envelope = '' }) {
      stats.presencePrompts += 1;
      if (!dkPair) throw new Error('presence_unavailable');
      const { header } = await signDeviceSignature(dkPair.privateKey, {
        kind: 'presence',
        method,
        pathAndQuery: pathQuery,
        ts: nowSeconds(),
        bodyBytes: new TextEncoder().encode(body),
        envelope: envelope || null,
      });
      return { header, hardware: true };
    },
  };

  return { plugin, stats, getEnvelope: () => storedEnvelope, bkSpki, dkSpki };
}

test('Android E2E native channel: https://localhost CORS, SPKI bk/dk, android-device backup writer, and BiometricPrompt deletion', async () => {
  const clock = Date.UTC(2026, 11, 4, 11, 30, 0);
  const now = () => clock;
  const nowSeconds = () => Math.floor(clock / 1000);
  const erasureKv = new Map();
  const authGuard = createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'pro' }, { now });
  let cloudBackup = null;
  let lastWriter = null;

  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async v => ({ data: { session: v }, error: null }),
    refreshSession: async () => ({
      data: { session: { access_token: makeFakeJwt({ exp: nowSeconds() + 3600 }), refresh_token: 'android_ref_2' } },
      error: null,
    }),
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async () => ({ data: {}, error: null }),
    verifyOtp: async () => ({
      data: { user: USER, session: { access_token: makeFakeJwt({ exp: nowSeconds() + 3600 }), refresh_token: 'android_ref_1' } },
      error: null,
    }),
    signOut: async () => ({ error: null }),
  };

  const rpc = async (name, params) => {
    if (name === 'mythseal_backup_v3_read') return { data: cloudBackup, error: null };
    if (name === 'mythseal_backup_v3_replace') {
      lastWriter = { platform: params.p_writer_platform, code: params.p_writer_code };
      cloudBackup = {
        revision: (cloudBackup?.revision ?? 0) + 1,
        updatedAt: new Date(clock).toISOString(),
        snapshot: params.p_snapshot,
        writerPlatform: params.p_writer_platform,
        writerCode: params.p_writer_code,
      };
      return { data: cloudBackup, error: null };
    }
    if (name === 'mythseal_backup_read') return { data: null, error: null };
    if (name === 'mythseal_backup_formats') return { data: [1, 3], error: null };
    if (name === 'mythseal_session_touch') return { data: { revoked: false }, error: null };
    if (name === 'mythseal_account_delete') {
      cloudBackup = null;
      return { data: { deleted: true, receipt: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }, error: null };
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
    NATIVE_ORIGINS: `capacitor://localhost,${ANDROID_ORIGIN}`,
    ACCOUNT_CONTROLS_ENABLED: 'true',
    SESSION_REGISTRY_ENABLED: 'true',
    AUTH_OTP_IP: { limit: async () => ({ success: true }) },
    AUTH_VERIFY_IP: { limit: async () => ({ success: true }) },
    BACKUP_RATE_LIMIT: { limit: async () => ({ success: true }) },
    ACCOUNT_SENSITIVE: { limit: async () => ({ success: true }) },
    PUBLIC_IP: { limit: async () => ({ success: true }) },
    AUTH_GUARD: authGuard,
    ERASURE_LIST: { async put(k, v, o) { erasureKv.set(k, { v, o }); } },
    ...KEYS,
  };

  const responses = [];
  const directFetch = async (url, init = {}) => {
    const headers = new Headers(init.headers || {});
    headers.set('cf-connecting-ip', '203.0.113.19');
    headers.set('origin', ANDROID_ORIGIN);
    const res = await handle(new Request(String(url), { method: init.method || 'GET', headers, ...(init.body !== undefined ? { body: init.body } : {}) }), env);
    responses.push({ url: String(url), status: res.status, acao: res.headers.get('access-control-allow-origin') });
    return res;
  };

  const androidPlugin = await createMockAndroidSessionPlugin({ hasDk: true, nowSeconds });
  const transport = createNativeAccountTransport({
    apiOrigin: API_ORIGIN,
    clientVersion: '0.7.0',
    platform: 'android',
    deviceCode: 'android-device',
    plugin: androidPlugin.plugin,
    fetchImpl: directFetch,
  });

  const controller = createAccountController({
    fetchImpl: transport.fetch,
    withSessionLock: transport.withSessionLock,
    getLocalProfile: () => makeProfile(450),
    restoreLocalProfile: async () => true,
  });

  assert.equal(await controller.init(), true);
  assert.equal(await controller.requestCode(USER.email), true);
  assert.equal(await controller.verifyCode('654321'), true);
  assert.ok(androidPlugin.getEnvelope()?.startsWith('ms1.stg-1.'));

  assert.equal(await controller.upload(), true);
  assert.deepEqual(lastWriter, { platform: 'android', code: 'android-device' });
  assert.equal(controller.getState().backup?.writerPlatform, 'android');
  assert.equal(controller.getState().backup?.writerCode, 'android-device');

  assert.equal(controller.setConfirmation('delete-account'), true);
  assert.equal(await controller.deleteAccount(), true);
  assert.equal(androidPlugin.stats.presencePrompts, 1);
  assert.equal(androidPlugin.stats.clearCalls, 1);
  assert.equal(androidPlugin.getEnvelope(), null);
  assert.equal((await androidPlugin.plugin.deviceKeys()).bk, androidPlugin.bkSpki, 'bk preserved after envelope clear');
  assert.equal(controller.getState().deletedReceipt, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
  assert.equal(erasureKv.has(await sha256Hex(USER.id)), true);

  // Every native response carries exact Android Origin CORS header.
  assert.ok(responses.length >= 4);
  for (const r of responses) {
    assert.equal(r.acao, ANDROID_ORIGIN, `exact CORS origin on ${r.url}`);
  }
});
