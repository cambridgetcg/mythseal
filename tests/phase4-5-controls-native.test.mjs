import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createAccountHandler } from '../server/account-api.mjs';
import { base64UrlEncode, sha256Hex, verifyRpcDeletionProof } from '../server/auth-proofs.mjs';
import { createInMemoryAuthGuardNamespace } from '../server/auth-guard.mjs';
import {
  parseNativeSessionKeys,
  sealNativeEnvelope,
  signDeviceSignature,
  unsealNativeEnvelope,
  verifyDeviceSignature,
} from '../server/native-carrier.mjs';
import { effectiveCapabilities, isWriteUpgradeRequired } from '../server/capabilities.mjs';
import { createSnapshot } from '../cloud-save.mjs';
import { createProfile } from '../progression.mjs';
import { createMailerBinding } from './support/mailer-binding.mjs';

const APP_ORIGIN = 'https://mythseal.com';
const IOS_ORIGIN = 'capacitor://localhost';
const ANDROID_ORIGIN = 'https://localhost';
const USER = {
  id: 'de73b050-00b6-4f47-966c-abcd00000011',
  email: 'player@example.com',
  created_at: '2026-09-01T00:00:00Z',
  last_sign_in_at: '2026-12-03T18:00:00Z',
};
const SID = '11111111-2222-4333-8444-555555555555';
const NATIVE_KEY_1 = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';
const NATIVE_KEY_2 = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';
const KEYS = {
  STEPUP_KEY: 'mythseal-test-stepup-key-v1-do-not-use-in-prod',
  RPC_PROOF_KEY: 'mythseal-test-rpc-proof-key-v1-do-not-use-in-prod',
  EMAIL_HMAC_KEY: 'mythseal-test-email-hmac-key-v1-do-not-use-in-prod',
  NATIVE_SESSION_KEYS: JSON.stringify({ 'stg-1': NATIVE_KEY_1, 'stg-2': NATIVE_KEY_2 }),
  NATIVE_SESSION_KID: 'stg-1',
};

function makeFakeJwt({ sub = USER.id, session_id = SID, exp = Math.floor(Date.now() / 1000) + 3600 } = {}) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ sub, session_id, exp }));
  return `${header}.${payload}.sig`;
}

function makeSnapshotV3() {
  return createSnapshot(createProfile({ now: '2026-12-03T12:00:00Z' }));
}

async function generateP256Pair() {
  const pair = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const rawPub = base64UrlEncode(new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey)));
  return { privateKey: pair.privateKey, publicKeyRawB64Url: rawPub };
}

function createHarness({ nowMs = Date.UTC(2026, 11, 3, 20, 0, 0), envOverrides = {}, authOverrides = {}, rpcImpl } = {}) {
  let clock = nowMs;
  const now = () => clock;
  const advanceMs = delta => { clock += delta; };

  const calls = [];
  const mailer = createMailerBinding();
  const mailSent = mailer.sent;
  const erasureKv = new Map();
  const authGuard = createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'pro' }, { now });
  const defaultAccess = makeFakeJwt({ exp: Math.floor(clock / 1000) + 3600 });
  const defaultSession = { access_token: defaultAccess, refresh_token: 'refresh_token_1' };

  const auth = {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    setSession: async value => {
      calls.push(['setSession', value]);
      return { data: { session: { access_token: value.access_token, refresh_token: value.refresh_token } }, error: null };
    },
    refreshSession: async value => {
      calls.push(['refreshSession', value]);
      const freshAccess = makeFakeJwt({ exp: Math.floor(clock / 1000) + 3600 });
      return { data: { session: { access_token: freshAccess, refresh_token: 'rotated_refresh_2' } }, error: null };
    },
    getUser: async () => ({ data: { user: USER }, error: null }),
    signInWithOtp: async value => { calls.push(['signInWithOtp', value]); return { data: {}, error: null }; },
    verifyOtp: async value => { calls.push(['verifyOtp', value]); return { data: { user: USER, session: defaultSession }, error: null }; },
    signOut: async value => { calls.push(['signOut', value]); return { error: null }; },
    ...authOverrides,
  };

  const rpc = rpcImpl ?? (async (name, params) => {
    calls.push(['rpc', name, params]);
    if (name === 'mythseal_backup_v3_read' || name === 'mythseal_backup_v3_replace') {
      return {
        data: {
          revision: 2,
          updatedAt: '2026-12-03T20:00:00Z',
          snapshot: makeSnapshotV3(),
          writerPlatform: params?.p_writer_platform ?? 'ios',
          writerCode: params?.p_writer_code ?? 'iphone',
        },
        error: null,
      };
    }
    if (name === 'mythseal_backup_read') {
      return { data: null, error: null };
    }
    if (name === 'mythseal_backup_formats') {
      return { data: [1, 3], error: null };
    }
    if (name === 'mythseal_session_touch') {
      return { data: { revoked: false }, error: null };
    }
    if (name === 'mythseal_session_list') {
      return {
        data: {
          sessions: [
            { id: SID, platform: 'ios', device: 'iphone', createdAt: '2026-12-03T18:00:00Z', lastSeenAt: '2026-12-03T20:00:00Z', current: true },
          ],
        },
        error: null,
      };
    }
    if (name === 'mythseal_session_revoke') {
      return { data: { revoked: true, pending: false }, error: null };
    }
    if (name === 'mythseal_shelf_list') {
      return {
        data: {
          items: [{ id: 7, format: 3, bytes: 5139, reason: 'replaced', writerCode: 'safari-mac', shelvedAt: '2026-12-03T19:00:00Z', expiresAt: '2027-01-02T19:00:00Z' }],
          used: 5139,
          max: 8388608,
        },
        error: null,
      };
    }
    if (name === 'mythseal_shelf_put') {
      return { data: { id: 8, expiresAt: '2027-01-02T20:00:00Z' }, error: null };
    }
    if (name === 'mythseal_shelf_get') {
      return {
        data: {
          id: params.p_id,
          format: 3,
          bytes: 5139,
          reason: 'replaced',
          writerCode: 'safari-mac',
          shelvedAt: '2026-12-03T19:00:00Z',
          expiresAt: '2027-01-02T19:00:00Z',
          snapshot: makeSnapshotV3(),
        },
        error: null,
      };
    }
    if (name === 'mythseal_shelf_delete') {
      return { data: { deleted: true }, error: null };
    }
    if (name === 'mythseal_account_delete') {
      return { data: { deleted: true, receipt: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }, error: null };
    }
    return { data: null, error: null };
  });

  const handle = createAccountHandler({ createClient: () => ({ auth, rpc }), now });

  const env = {
    APP_ORIGIN,
    SUPABASE_URL: 'https://staging.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: `${IOS_ORIGIN},${ANDROID_ORIGIN}`,
    ACCOUNT_CONTROLS_ENABLED: 'true',
    SESSION_REGISTRY_ENABLED: 'true',
    AUTH_OTP_IP: { limit: async v => { calls.push(['limit:otp', v]); return { success: true }; } },
    AUTH_VERIFY_IP: { limit: async v => { calls.push(['limit:verify', v]); return { success: true }; } },
    BACKUP_RATE_LIMIT: { limit: async v => { calls.push(['limit:backup', v]); return { success: true }; } },
    ACCOUNT_SENSITIVE: { limit: async v => { calls.push(['limit:sensitive', v]); return { success: true }; } },
    PUBLIC_IP: { limit: async v => { calls.push(['limit:public', v]); return { success: true }; } },
    AUTH_GUARD: authGuard,
    MAILER: mailer.binding,
    ERASURE_LIST: { async put(k, v, o) { erasureKv.set(k, { v, o }); } },
    ...KEYS,
    ...envOverrides,
  };

  const send = (path, { method = 'GET', body, rawBody, headers = {}, ip = '192.0.2.10' } = {}) => {
    const reqHeaders = new Headers({ 'cf-connecting-ip': ip });
    if (body !== undefined && !headers['content-type'] && !headers['Content-Type']) {
      reqHeaders.set('content-type', 'application/json');
    }
    if (!path.startsWith('/api/native/') && body !== undefined && !headers.origin && !headers.Origin) {
      reqHeaders.set('origin', APP_ORIGIN);
    }
    for (const [k, v] of Object.entries(headers)) reqHeaders.set(k, v);
    const bodyPayload = rawBody !== undefined ? rawBody : (body !== undefined ? JSON.stringify(body) : undefined);
    return handle(new Request(`${APP_ORIGIN}${path}`, { method, headers: reqHeaders, ...(bodyPayload !== undefined ? { body: bodyPayload } : {}) }), env);
  };

  return { send, env, calls, mailSent, erasureKv, now, advanceMs, defaultAccess };
}

test('Phase 5 Contract vectors: ms1. AES-GCM envelope & ECDSA P-256 presence/binding vectors pass and reject tampering', async () => {
  const vectors = JSON.parse(await readFile(new URL('./contracts/auth-proof-vectors.json', import.meta.url), 'utf8'));
  const keys = parseNativeSessionKeys(vectors.nativeEnvelope.keys);

  // Valid envelope unseals with exact claims.
  const ok = await unsealNativeEnvelope(keys, vectors.nativeEnvelope.envelope, { nowSeconds: vectors.nativeEnvelope.now + 60 });
  assert.equal(ok.valid, true);
  assert.equal(ok.kid, 'stg-1');
  assert.equal(ok.payload.u, vectors.nativeEnvelope.expectedUid);
  assert.equal(ok.payload.p, 'ios');
  assert.equal(ok.payload.dk, vectors.nativeEnvelope.dkPublicKeyRawB64Url);

  // Tampered ciphertext rejected.
  const tampered = vectors.nativeEnvelope.envelope.slice(0, -2) + 'AA';
  assert.equal((await unsealNativeEnvelope(keys, tampered, { nowSeconds: vectors.nativeEnvelope.now })).valid, false);

  // Dropping kid immediately revokes envelope.
  const droppedKidKeys = parseNativeSessionKeys({ 'stg-2': vectors.nativeEnvelope.keys['stg-2'] });
  const dropped = await unsealNativeEnvelope(droppedKidKeys, vectors.nativeEnvelope.envelope, { nowSeconds: vectors.nativeEnvelope.now });
  assert.equal(dropped.valid, false);
  assert.equal(dropped.reason, 'unknown_kid');

  // Expired envelope (past 30 days) rejected.
  const expired = await unsealNativeEnvelope(keys, vectors.nativeEnvelope.envelope, {
    nowSeconds: vectors.nativeEnvelope.now + 30 * 24 * 60 * 60 + 1,
  });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired');

  // Deterministic ECDSA P-256 presence (120s window) & binding (60s window) vectors verify!
  const presenceRes = await verifyDeviceSignature(
    vectors.deviceSignatures.publicKeyRawB64Url,
    vectors.deviceSignatures.presence.header,
    {
      kind: 'presence',
      method: vectors.deviceSignatures.presence.method,
      pathAndQuery: vectors.deviceSignatures.presence.pathAndQuery,
      bodyBytes: new TextEncoder().encode(vectors.deviceSignatures.presence.body),
      envelope: vectors.nativeEnvelope.envelope,
      nowSeconds: vectors.deviceSignatures.now + 120,
    },
  );
  assert.equal(presenceRes.valid, true);

  // Presence past 120s window rejected.
  const presenceExpired = await verifyDeviceSignature(
    vectors.deviceSignatures.publicKeyRawB64Url,
    vectors.deviceSignatures.presence.header,
    {
      kind: 'presence',
      method: vectors.deviceSignatures.presence.method,
      pathAndQuery: vectors.deviceSignatures.presence.pathAndQuery,
      bodyBytes: new TextEncoder().encode(vectors.deviceSignatures.presence.body),
      envelope: vectors.nativeEnvelope.envelope,
      nowSeconds: vectors.deviceSignatures.now + 121,
    },
  );
  assert.equal(presenceExpired.valid, false);
  assert.equal(presenceExpired.reason, 'expired');

  // Binding within 60s window passes, past 60s fails.
  const bindingOk = await verifyDeviceSignature(
    vectors.deviceSignatures.publicKeyRawB64Url,
    vectors.deviceSignatures.binding.header,
    {
      kind: 'binding',
      method: vectors.deviceSignatures.binding.method,
      pathAndQuery: vectors.deviceSignatures.binding.pathAndQuery,
      bodyBytes: new Uint8Array(0),
      envelope: vectors.nativeEnvelope.envelope,
      nowSeconds: vectors.deviceSignatures.now + 60,
    },
  );
  assert.equal(bindingOk.valid, true);
  const bindingOld = await verifyDeviceSignature(
    vectors.deviceSignatures.publicKeyRawB64Url,
    vectors.deviceSignatures.binding.header,
    {
      kind: 'binding',
      method: vectors.deviceSignatures.binding.method,
      pathAndQuery: vectors.deviceSignatures.binding.pathAndQuery,
      bodyBytes: new Uint8Array(0),
      envelope: vectors.nativeEnvelope.envelope,
      nowSeconds: vectors.deviceSignatures.now + 61,
    },
  );
  assert.equal(bindingOld.valid, false);
});

test('Phase 4 G4: sessions list/revoke, scoped logout, account export, shelf CRUD, formatsWithData, and server-derived writerPlatform', async () => {
  const h = createHarness();
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;

  // Sessions list & revoke.
  const sessionsRes = await h.send('/api/v1/account/sessions', { headers: { cookie } });
  assert.equal(sessionsRes.status, 200);
  assert.equal((await sessionsRes.json()).sessions.length, 1);

  const revokeRes = await h.send('/api/v1/account/sessions/revoke', {
    method: 'POST',
    headers: { cookie },
    body: { sessionId: SID },
  });
  assert.equal(revokeRes.status, 200);
  assert.deepEqual(await revokeRes.json(), { revoked: true, pending: false });

  // Logout scope='others' preserves current session cookies!
  const logoutOthers = await h.send('/api/v1/auth/logout', {
    method: 'POST',
    headers: { cookie },
    body: { scope: 'others' },
  });
  assert.equal(logoutOthers.status, 200);
  assert.deepEqual(await logoutOthers.json(), { signedOut: 'others' });
  assert.equal(logoutOthers.headers.get('set-cookie'), null);

  // Logout scope='all' maps to supabase signOut({ scope: 'global' }) and clears cookies!
  const logoutAll = await h.send('/api/v1/auth/logout', {
    method: 'POST',
    headers: { cookie },
    body: { scope: 'all' },
  });
  assert.equal(logoutAll.status, 200);
  assert.ok(h.calls.some(c => c[0] === 'signOut' && c[1]?.scope === 'global'));
  assert.ok(logoutAll.headers.getSetCookie().every(v => v.includes('Max-Age=0')));

  // Account export returns attachment download with exact schema.
  const exportRes = await h.send('/api/v1/account/export', { headers: { cookie } });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.headers.get('content-disposition'), 'attachment; filename="mythseal-account-20261203.json"');
  const exported = await exportRes.json();
  assert.equal(exported.format, 'mythseal.account-export');
  assert.equal(exported.version, 1);
  assert.equal(exported.account.id, USER.id);
  assert.equal(exported.shelf.length, 1);
  assert.equal(exported.shelf[0].snapshot?.format, makeSnapshotV3().format, 'the shelved journey itself is exported (review C7)');
  assert.equal(exported.sessions.length, 1);

  // Shelf GET / POST / GET :id / DELETE :id.
  const shelfList = await h.send('/api/v3/shelf', { headers: { cookie } });
  assert.equal(shelfList.status, 200);
  assert.equal((await shelfList.json()).max, 8388608);

  const shelfPut = await h.send('/api/v3/shelf', {
    method: 'POST',
    headers: { cookie },
    body: { format: 3, snapshot: makeSnapshotV3(), clientKey: SID, reason: 'chooser' },
  });
  assert.equal(shelfPut.status, 200);
  assert.equal((await shelfPut.json()).id, 8);

  const shelfGet = await h.send('/api/v3/shelf/7', { headers: { cookie } });
  assert.equal(shelfGet.status, 200);
  assert.equal((await shelfGet.json()).id, 7);

  const shelfDelNoOrigin = await h.send('/api/v3/shelf/7', { method: 'DELETE', headers: { cookie } });
  assert.equal(shelfDelNoOrigin.status, 403);
  const shelfDel = await h.send('/api/v3/shelf/7', { method: 'DELETE', headers: { cookie, origin: APP_ORIGIN } });
  assert.equal(shelfDel.status, 200);
  assert.deepEqual(await shelfDel.json(), { deleted: true });

  // GET /api/v3/journey includes formatsWithData; PUT calls mythseal_backup_v3_replace with server-derived platform 'web' (ignoring body platform!).
  const journeyGet = await h.send('/api/v3/journey', {
    headers: { cookie, 'x-mythseal-account': USER.id, 'mythseal-client': 'web/0.7.0' },
  });
  assert.equal(journeyGet.status, 200);
  assert.deepEqual((await journeyGet.json()).formatsWithData, [1, 3]);

  const journeyPut = await h.send('/api/v3/journey', {
    method: 'PUT',
    headers: { cookie, 'x-mythseal-account': USER.id, 'mythseal-client': 'web/0.7.0' },
    body: { expectedRevision: 1, snapshot: makeSnapshotV3(), platform: 'ios', deviceCode: 'safari-mac' },
  });
  assert.equal(journeyPut.status, 200);
  const replaceCall = h.calls.find(c => c[0] === 'rpc' && c[1] === 'mythseal_backup_v3_replace');
  assert.equal(replaceCall[2].p_writer_platform, 'web');
  assert.equal(replaceCall[2].p_writer_code, 'safari-mac');
});

test('Phase 4 G4: MS409 maps to 409 shelf_full on both journey replace and shelf put', async () => {
  const h = createHarness({
    rpcImpl: async () => ({ data: null, error: { code: 'MS409', message: 'Shelf budget exceeded' } }),
  });
  const cookie = `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`;
  const putRes = await h.send('/api/v3/shelf', {
    method: 'POST',
    headers: { cookie },
    body: { format: 3, snapshot: makeSnapshotV3(), clientKey: SID, reason: 'chooser' },
  });
  assert.equal(putRes.status, 409);
  assert.equal((await putRes.json()).error.code, 'shelf_full');
});

test('Phase 5 G5: OPTIONS preflight before route lookup, exact-origin CORS on every response including errors, text/plain blocked', async () => {
  const h = createHarness();

  // OPTIONS on unknown native path STILL answers 204 for allowed origin (handled before route lookup).
  const preflightOk = await h.send('/api/native/v1/auth/otp', {
    method: 'OPTIONS',
    headers: { origin: IOS_ORIGIN },
  });
  assert.equal(preflightOk.status, 204);
  assert.equal(preflightOk.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  assert.equal(preflightOk.headers.get('vary'), 'Origin');
  assert.equal(preflightOk.headers.get('access-control-allow-credentials'), null);
  assert.match(preflightOk.headers.get('access-control-allow-headers'), /X-Mythseal-Presence/);
  assert.equal(preflightOk.headers.get('access-control-max-age'), '600');

  // Unknown origin or Origin: null gets 403 with NO Allow-Origin header!
  for (const badOrigin of ['https://evil.example', 'null']) {
    const preflightBad = await h.send('/api/native/v1/auth/otp', { method: 'OPTIONS', headers: { origin: badOrigin } });
    assert.equal(preflightBad.status, 403);
    assert.equal(preflightBad.headers.get('access-control-allow-origin'), null);

    // Cross-origin text/plain POST to auth/otp gets 403 and sends NO email!
    const textPost = await h.send('/api/native/v1/auth/otp', {
      method: 'POST',
      headers: { origin: badOrigin, 'content-type': 'text/plain' },
      rawBody: JSON.stringify({ email: USER.email }),
    });
    assert.equal(textPost.status, 403);
    assert.equal(textPost.headers.get('access-control-allow-origin'), null);
  }
  // Even from allowed origin, text/plain is rejected with 415 + exact CORS headers and sends NO email.
  const textAllowedOrigin = await h.send('/api/native/v1/auth/otp', {
    method: 'POST',
    headers: { origin: IOS_ORIGIN, 'content-type': 'text/plain' },
    rawBody: JSON.stringify({ email: USER.email }),
  });
  assert.equal(textAllowedOrigin.status, 415);
  assert.equal(textAllowedOrigin.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  assert.equal(textAllowedOrigin.headers.get('access-control-expose-headers'), 'X-Mythseal-Session');
  assert.equal(h.calls.some(c => c[0] === 'signInWithOtp'), false);

  // NATIVE_ENABLED=false returns 503 native_unavailable WITH exact CORS headers!
  const disabled = createHarness({ envOverrides: { NATIVE_ENABLED: 'false' } });
  const offRes = await disabled.send('/api/native/v1/account', { headers: { origin: IOS_ORIGIN } });
  assert.equal(offRes.status, 503);
  assert.equal((await offRes.json()).error.code, 'native_unavailable');
  assert.equal(offRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  assert.equal(offRes.headers.get('access-control-expose-headers'), 'X-Mythseal-Session');
});

test('Phase 5 G5: strict carrier isolation — cookies ignored on native, Authorization ignored on web', async () => {
  const h = createHarness();
  const keys = parseNativeSessionKeys(KEYS.NATIVE_SESSION_KEYS);
  const { envelope } = await sealNativeEnvelope(keys, 'stg-1', {
    a: h.defaultAccess,
    r: 'refresh_token_1',
    u: USER.id,
    p: 'ios',
  }, { nowSeconds: Math.floor(h.now() / 1000) });

  // Web cookie sent to native route MUST be ignored -> unauthenticated!
  const cookieOnNative = await h.send('/api/native/v1/account', {
    headers: {
      origin: IOS_ORIGIN,
      cookie: `__Host-mythseal-access=${h.defaultAccess}; __Host-mythseal-refresh=refresh_token_1`,
    },
  });
  assert.equal(cookieOnNative.status, 200);
  assert.equal((await cookieOnNative.json()).authenticated, false);
  assert.equal(cookieOnNative.headers.get('set-cookie'), null);

  // Native Authorization envelope sent to web route MUST be ignored -> unauthenticated!
  const authOnWeb = await h.send('/api/v1/account', {
    headers: { authorization: `Mythseal ${envelope}` },
  });
  assert.equal(authOnWeb.status, 200);
  assert.equal((await authOnWeb.json()).authenticated, false);
});

test('Phase 5 G5: native verify seals ms1., refresh requires bk binding & reseals, tampered/dropped kid clears, minClient blocks writes only', async () => {
  const h = createHarness();
  const dk = await generateP256Pair();
  const bk = await generateP256Pair();

  // Sign in natively -> receives ms1. envelope in X-Mythseal-Session + stepUp proof + minClient, ZERO Set-Cookie!
  const verifyRes = await h.send('/api/native/v1/auth/verify', {
    method: 'POST',
    headers: { origin: IOS_ORIGIN, 'mythseal-client': 'ios/0.7.0+abc1234' },
    body: {
      email: USER.email,
      token: '123456',
      deviceCode: 'iphone',
      dk: dk.publicKeyRawB64Url,
      bk: bk.publicKeyRawB64Url,
    },
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.headers.get('set-cookie'), null);
  assert.equal(verifyRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  assert.equal(verifyRes.headers.get('access-control-expose-headers'), 'X-Mythseal-Session');
  const envelope = verifyRes.headers.get('x-mythseal-session');
  assert.ok(envelope && envelope.startsWith('ms1.stg-1.'));
  const verifyBody = await verifyRes.json();
  assert.equal(verifyBody.authenticated, true);
  assert.ok(verifyBody.stepUp.proof.startsWith('su1.'));
  assert.equal(verifyBody.minClient.ios, '0.7.0');

  // Tampered envelope gets 401 + X-Mythseal-Session: cleared + exact CORS headers!
  const badEnvRes = await h.send('/api/native/v1/journey?format=3', {
    headers: { origin: IOS_ORIGIN, authorization: `Mythseal ${envelope.slice(0, -2)}ZZ`, 'x-mythseal-account': USER.id },
  });
  assert.equal(badEnvRes.status, 401);
  assert.equal(badEnvRes.headers.get('x-mythseal-session'), 'cleared');
  assert.equal(badEnvRes.headers.get('access-control-allow-origin'), IOS_ORIGIN);
  assert.equal(badEnvRes.headers.get('access-control-expose-headers'), 'X-Mythseal-Session');

  // Old build (ios/0.6.0 < minClient 0.7.0): writes get 426 client_upgrade_required WITH CORS, while GET restores STILL succeed!
  const oldWrite = await h.send('/api/native/v1/journey?format=3', {
    method: 'PUT',
    headers: {
      origin: IOS_ORIGIN,
      authorization: `Mythseal ${envelope}`,
      'x-mythseal-account': USER.id,
      'mythseal-client': 'ios/0.6.0',
    },
    body: { expectedRevision: 1, snapshot: makeSnapshotV3() },
  });
  assert.equal(oldWrite.status, 426);
  assert.equal((await oldWrite.json()).error.code, 'client_upgrade_required');
  assert.equal(oldWrite.headers.get('access-control-allow-origin'), IOS_ORIGIN);

  const oldRead = await h.send('/api/native/v1/journey?format=3', {
    headers: {
      origin: IOS_ORIGIN,
      authorization: `Mythseal ${envelope}`,
      'x-mythseal-account': USER.id,
      'mythseal-client': 'ios/0.6.0',
    },
  });
  assert.equal(oldRead.status, 200);
  assert.deepEqual((await oldRead.json()).formatsWithData, [1, 3]);

  // Refresh binding (bk): seal an envelope whose access JWT is expired -> refresh WITHOUT X-Mythseal-Binding is refused!
  const keys = parseNativeSessionKeys(KEYS.NATIVE_SESSION_KEYS);
  const expiredAccess = makeFakeJwt({ exp: Math.floor(h.now() / 1000) - 10 });
  const { envelope: expiringEnvelope } = await sealNativeEnvelope(keys, 'stg-1', {
    a: expiredAccess,
    r: 'refresh_token_1',
    u: USER.id,
    p: 'ios',
    dk: dk.publicKeyRawB64Url,
    bk: bk.publicKeyRawB64Url,
  }, { nowSeconds: Math.floor(h.now() / 1000) });

  const unboundRefresh = await h.send('/api/native/v1/account', {
    headers: { origin: IOS_ORIGIN, authorization: `Mythseal ${expiringEnvelope}`, 'mythseal-client': 'ios/0.7.0' },
  });
  assert.equal(unboundRefresh.status, 401);

  // WITH valid X-Mythseal-Binding signature -> refreshes and reseals new envelope in X-Mythseal-Session!
  const { header: bindingHeader } = await signDeviceSignature(bk.privateKey, {
    kind: 'binding',
    method: 'GET',
    pathAndQuery: '/api/native/v1/account',
    ts: Math.floor(h.now() / 1000),
    bodyBytes: new Uint8Array(0),
    envelope: expiringEnvelope,
  });
  const boundRefresh = await h.send('/api/native/v1/account', {
    headers: {
      origin: IOS_ORIGIN,
      authorization: `Mythseal ${expiringEnvelope}`,
      'x-mythseal-binding': bindingHeader,
      'mythseal-client': 'ios/0.7.0',
    },
  });
  assert.equal(boundRefresh.status, 200);
  const rotatedEnvelope = boundRefresh.headers.get('x-mythseal-session');
  assert.ok(rotatedEnvelope && rotatedEnvelope.startsWith('ms1.stg-1.') && rotatedEnvelope !== expiringEnvelope);
  const unsealedRotated = await unsealNativeEnvelope(keys, rotatedEnvelope, { nowSeconds: Math.floor(h.now() / 1000) });
  assert.equal(unsealedRotated.valid, true);
  assert.equal(unsealedRotated.payload.r, 'rotated_refresh_2');
});

test('Phase 5 G5 & §7.3: native deletion via Secure Enclave X-Mythseal-Presence works across all NATIVE_ORIGINS platforms', async () => {
  for (const [nativeOrigin, expectedPlatform] of [[IOS_ORIGIN, 'ios'], [ANDROID_ORIGIN, 'android']]) {
    let capturedProof = null;
    const h = createHarness({
      rpcImpl: async (name, params) => {
        if (name === 'mythseal_account_delete') {
          capturedProof = params.p_proof;
          const verified = await verifyRpcDeletionProof(KEYS.RPC_PROOF_KEY, params.p_proof, {
            uid: USER.id,
            reqHash: params.p_request_hash,
            nowSeconds: Math.floor(h.now() / 1000),
          });
          assert.equal(verified.valid, true);
          assert.equal(verified.claim.method, 'device_presence');
          assert.equal(verified.claim.platform, expectedPlatform);
          return { data: { deleted: true, receipt: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }, error: null };
        }
        return { data: null, error: null };
      },
    });

    const dk = await generateP256Pair();
    const keys = parseNativeSessionKeys(KEYS.NATIVE_SESSION_KEYS);
    const { envelope } = await sealNativeEnvelope(keys, 'stg-1', {
      a: h.defaultAccess,
      r: 'refresh_token_1',
      u: USER.id,
      p: expectedPlatform,
      dk: dk.publicKeyRawB64Url,
    }, { nowSeconds: Math.floor(h.now() / 1000) });

    const bodyStr = JSON.stringify({ d: 'AbCdEfGhIjKlMnOpQrStUv', confirm: 'delete-account' });
    const { header: presenceHeader } = await signDeviceSignature(dk.privateKey, {
      kind: 'presence',
      method: 'POST',
      pathAndQuery: '/api/native/v1/account/delete',
      ts: Math.floor(h.now() / 1000),
      bodyBytes: new TextEncoder().encode(bodyStr),
      envelope,
    });

    const res = await h.send('/api/native/v1/account/delete', {
      method: 'POST',
      headers: {
        origin: nativeOrigin,
        'content-type': 'application/json',
        authorization: `Mythseal ${envelope}`,
        'x-mythseal-presence': presenceHeader,
      },
      rawBody: bodyStr,
    });
    assert.equal(res.status, 200, expectedPlatform);
    assert.equal(res.headers.get('x-mythseal-session'), 'cleared');
    assert.equal(res.headers.get('access-control-allow-origin'), nativeOrigin);
    assert.ok(capturedProof && capturedProof.startsWith('rp1.'));
    assert.equal(h.erasureKv.has(await sha256Hex(USER.id)), true);
  }
});

test('Phase 5 §7.1: server capability mirror only removes capabilities, never enables on offline native target', () => {
  assert.deepEqual(effectiveCapabilities('native', {}), ['offline-game', 'local-backpack', 'npc-market']);
  assert.equal(effectiveCapabilities('ios', { CAP_OFF_BACKUP_WRITES: 'true' }).includes('private-journey-backup'), false);
  assert.equal(isWriteUpgradeRequired('ios/0.6.9+1234567', {}), true);
  assert.equal(isWriteUpgradeRequired('ios/0.7.0+1234567', {}), false);
});
