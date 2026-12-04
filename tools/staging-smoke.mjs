#!/usr/bin/env node
/** Phases 1–6 Staging Smoke & Readiness Verifier (PLATFORM-AUTH-DESIGN-2026-12.md §6.1a, G1–G5).
 * Mechanically refuses the production origin and production Supabase project ref from wrangler.jsonc.
 *
 * Usage:
 *   node tools/staging-smoke.mjs --origin https://staging.mythseal.com
 *   node tools/staging-smoke.mjs --mode full --origin https://staging.mythseal.com
 *     (requires env MYTHSEAL_STAGING_PROJECT_REF and MYTHSEAL_MANAGEMENT_TOKEN;
 *      optional env NATIVE_SESSION_KEYS + NATIVE_SESSION_KID for native ms1. carrier checks) */
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { createProfile } from '../progression.mjs';
import { createSnapshot, fingerprintProfile } from '../cloud-save.mjs';
import { sealNativeEnvelope } from '../server/native-carrier.mjs';
import {
  assertNotProductionOrigin,
  assertNotProductionRef,
  isValidSupabaseRef,
} from './supabase-guard.mjs';

const DEFAULT_STAGING_ORIGIN = 'https://staging.mythseal.com';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_IOS_ORIGIN = 'capacitor://localhost';
const DEFAULT_ANDROID_ORIGIN = 'https://localhost';
const EVIL_ORIGIN = 'https://evil.example';
const DEFAULT_TIMEOUT_MS = 15_000;

class SmokeCheckError extends Error {
  constructor(check, details = {}) {
    super(`Staging smoke check failed: ${check}`);
    this.name = 'SmokeCheckError';
    this.check = check;
    this.details = details;
  }
}

function assertCheck(condition, check, details = {}) {
  if (!condition) throw new SmokeCheckError(check, details);
}

function makeBoundedFetch(fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return (input, init = {}) => fetchImpl(input, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(timeoutMs),
  });
}

function validateStagingOrigin(rawOrigin, { allowLocal = false, rootDir } = {}) {
  const clean = String(rawOrigin || '').trim();
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new SmokeCheckError('invalid_staging_origin', { origin: clean });
  }
  const isLoopbackHttp = allowLocal
    && parsed.protocol === 'http:'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  assertCheck(
    parsed.origin === clean && (parsed.protocol === 'https:' || isLoopbackHttp),
    'invalid_staging_origin',
    { origin: clean },
  );
  try {
    assertNotProductionOrigin(clean, { rootDir, context: 'staging-smoke' });
  } catch {
    throw new SmokeCheckError('production_origin_forbidden', { origin: clean });
  }
  return { origin: parsed.origin, isHttps: parsed.protocol === 'https:' };
}

/**
 * Runs zero-credential Phases 1–6 public readiness probes against a non-production staging origin.
 * Safe to run immediately after `npm run deploy:staging` with no secrets or database tokens.
 */
export async function runPublicStagingSmoke({
  origin = DEFAULT_STAGING_ORIGIN,
  allowLocal = false,
  requireNoIndex = undefined,
  fetchImpl = globalThis.fetch,
  rootDir,
} = {}) {
  const checkedAt = new Date().toISOString();
  const report = {
    checkedAt,
    mode: 'public',
    origin: String(origin || '').trim(),
    passed: false,
    checks: {},
  };
  const http = makeBoundedFetch(fetchImpl);
  let phase = 'configuration';
  const record = name => { report.checks[name] = true; };

  try {
    const { origin: cleanOrigin, isHttps } = validateStagingOrigin(origin, { allowLocal, rootDir });
    report.origin = cleanOrigin;
    const mustCheckNoIndex = requireNoIndex ?? isHttps;

    // 1. /release.json + X-Robots-Tag: noindex (OD3c)
    phase = 'release_json_and_noindex';
    const releaseRes = await http(new Request(`${cleanOrigin}/release.json`, { method: 'GET' }));
    assertCheck(releaseRes.status === 200, 'release_json_status', { status: releaseRes.status });
    if (mustCheckNoIndex) {
      assertCheck(
        /\bnoindex\b/i.test(releaseRes.headers.get('x-robots-tag') || ''),
        'staging_noindex_header',
        { header: releaseRes.headers.get('x-robots-tag') },
      );
    }
    const releaseJson = await releaseRes.json();
    assertCheck(typeof releaseJson?.clientVersion === 'string' && releaseJson.clientVersion.length > 0, 'release_json_shape');
    report.clientVersion = releaseJson.clientVersion;
    record('release_json_and_noindex');

    // 2. GET /api/v1/health (Phase 2 health probe)
    phase = 'health_endpoint';
    const healthRes = await http(new Request(`${cleanOrigin}/api/v1/health`, { method: 'GET' }));
    assertCheck(healthRes.status === 200, 'health_status', { status: healthRes.status });
    assertCheck(healthRes.headers.get('x-content-type-options') === 'nosniff', 'health_nosniff');
    const healthJson = await healthRes.json();
    assertCheck(healthJson?.ok === true, 'health_payload', { body: healthJson });
    record('health_endpoint');

    // 3. GET /api/v1/account anonymous metadata (Phases 1–4)
    phase = 'web_account_anonymous';
    const acctRes = await http(new Request(`${cleanOrigin}/api/v1/account`, { method: 'GET' }));
    assertCheck(acctRes.status === 200, 'web_account_status', { status: acctRes.status });
    assertCheck((acctRes.headers.get('cache-control') || '').includes('no-store'), 'web_account_no_store');
    const acctJson = await acctRes.json();
    assertCheck(acctJson?.authenticated === false && acctJson?.user === null, 'web_account_anonymous_shape');
    assertCheck(acctJson?.emailEnabled === true, 'web_account_email_enabled');
    assertCheck(
      Array.isArray(acctJson?.journeyVersions) && acctJson.journeyVersions.includes(1) && acctJson.journeyVersions.includes(3),
      'web_account_journey_versions',
      { journeyVersions: acctJson?.journeyVersions },
    );
    record('web_account_anonymous');

    // 4. OPTIONS /api/native/v1/account for iOS (capacitor://localhost)
    phase = 'native_preflight_ios';
    const preIos = await http(new Request(`${cleanOrigin}/api/native/v1/account`, {
      method: 'OPTIONS',
      headers: { Origin: DEFAULT_IOS_ORIGIN },
    }));
    assertCheck(preIos.status === 204, 'native_preflight_ios_status', { status: preIos.status });
    assertCheck(preIos.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_preflight_ios_acao');
    assertCheck(/\bOrigin\b/i.test(preIos.headers.get('vary') || ''), 'native_preflight_ios_vary');
    assertCheck(preIos.headers.get('access-control-allow-credentials') === null, 'native_preflight_no_credentials');
    const allowHeaders = preIos.headers.get('access-control-allow-headers') || '';
    for (const h of ['Authorization', 'Content-Type', 'X-Mythseal-Account', 'X-Mythseal-Binding', 'X-Mythseal-Presence']) {
      assertCheck(allowHeaders.includes(h), 'native_preflight_allow_headers', { missing: h });
    }
    record('native_preflight_ios');

    // 5. OPTIONS /api/native/v1/account for Android (https://localhost)
    phase = 'native_preflight_android';
    const preAnd = await http(new Request(`${cleanOrigin}/api/native/v1/account`, {
      method: 'OPTIONS',
      headers: { Origin: DEFAULT_ANDROID_ORIGIN },
    }));
    assertCheck(preAnd.status === 204, 'native_preflight_android_status', { status: preAnd.status });
    assertCheck(preAnd.headers.get('access-control-allow-origin') === DEFAULT_ANDROID_ORIGIN, 'native_preflight_android_acao');
    record('native_preflight_android');

    // 6. OPTIONS /api/native/v1/account rejects unknown origin with zero CORS headers
    phase = 'native_preflight_evil_rejected';
    const preEvil = await http(new Request(`${cleanOrigin}/api/native/v1/account`, {
      method: 'OPTIONS',
      headers: { Origin: EVIL_ORIGIN },
    }));
    assertCheck(preEvil.status === 403, 'native_preflight_evil_status', { status: preEvil.status });
    assertCheck(preEvil.headers.get('access-control-allow-origin') === null, 'native_preflight_evil_no_acao');
    record('native_preflight_evil_rejected');

    // 7. GET /api/native/v1/account anonymous + CORS Expose-Headers (Phase 5/6)
    phase = 'native_account_anonymous';
    const natAcct = await http(new Request(`${cleanOrigin}/api/native/v1/account`, {
      method: 'GET',
      headers: {
        Origin: DEFAULT_IOS_ORIGIN,
        'Mythseal-Client': 'ios/0.7.0+staging',
      },
    }));
    assertCheck(natAcct.status === 200, 'native_account_status', { status: natAcct.status });
    assertCheck(natAcct.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_account_acao');
    assertCheck(
      (natAcct.headers.get('access-control-expose-headers') || '').includes('X-Mythseal-Session'),
      'native_account_expose_session',
    );
    const natAcctJson = await natAcct.json();
    assertCheck(natAcctJson?.authenticated === false, 'native_account_anonymous_shape');
    assertCheck(Array.isArray(natAcctJson?.journeyVersions) && natAcctJson.journeyVersions.includes(3), 'native_account_v3_enabled');
    record('native_account_anonymous');

    // 8. Cross-origin text/plain POST /api/native/v1/auth/otp rejected 403 before Supabase (§4.3)
    phase = 'native_text_plain_csrf_rejected';
    const badPost = await http(new Request(`${cleanOrigin}/api/native/v1/auth/otp`, {
      method: 'POST',
      headers: {
        Origin: EVIL_ORIGIN,
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({ email: 'blocked-csrf@example.invalid' }),
    }));
    assertCheck(badPost.status === 403, 'native_text_plain_status', { status: badPost.status });
    assertCheck(badPost.headers.get('access-control-allow-origin') === null, 'native_text_plain_no_acao');
    record('native_text_plain_csrf_rejected');

    // 9. Unauthenticated GET /api/native/v1/journey?format=3 carries CORS on 401 (§4.3)
    phase = 'native_unauth_error_cors';
    const natUnauth = await http(new Request(`${cleanOrigin}/api/native/v1/journey?format=3`, {
      method: 'GET',
      headers: { Origin: DEFAULT_IOS_ORIGIN },
    }));
    assertCheck(natUnauth.status === 401, 'native_unauth_status', { status: natUnauth.status });
    assertCheck(natUnauth.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_unauth_acao');
    assertCheck(
      (natUnauth.headers.get('access-control-expose-headers') || '').includes('X-Mythseal-Session'),
      'native_unauth_expose_session',
    );
    record('native_unauth_error_cors');

    // 10. Sessionless GET /api/v1/account/delete/status returns state='unknown' (Phase 3)
    phase = 'sessionless_delete_status';
    const delStatus = await http(new Request(`${cleanOrigin}/api/v1/account/delete/status?d=smoke00000000000000000001`, {
      method: 'GET',
    }));
    assertCheck(delStatus.status === 200, 'delete_status_http', { status: delStatus.status });
    const delStatusJson = await delStatus.json();
    assertCheck(delStatusJson?.state === 'unknown', 'delete_status_shape', { body: delStatusJson });
    record('sessionless_delete_status');

    report.passed = true;
  } catch (error) {
    report.failure = {
      phase,
      check: error instanceof SmokeCheckError ? error.check : 'network_or_runtime_error',
      ...(error instanceof SmokeCheckError ? error.details : {}),
    };
  } finally {
    report.finishedAt = new Date().toISOString();
  }
  return report;
}

/**
 * Runs full Phases 1–6 staging verification: public probes PLUS synthetic authenticated web v3,
 * shelf, session list, account export, optional native ms1. envelope + I1 carrier isolation,
 * and verified zero-fixture cleanup. Refuses production ref and origin before any remote call.
 */
export async function runFullStagingSmoke({
  origin = process.env.MYTHSEAL_STAGING_ORIGIN || DEFAULT_STAGING_ORIGIN,
  projectRef = process.env.MYTHSEAL_STAGING_PROJECT_REF || process.env.SUPABASE_STAGING_REF || '',
  managementToken = process.env.MYTHSEAL_MANAGEMENT_TOKEN || '',
  nativeSessionKeys = process.env.NATIVE_SESSION_KEYS || '',
  nativeSessionKid = process.env.NATIVE_SESSION_KID || 'stg-1',
  allowLocal = false,
  fetchImpl = globalThis.fetch,
  createSupabaseClient = createClient,
  rootDir,
} = {}) {
  const cleanRef = String(projectRef || '').trim().toLowerCase();
  const report = {
    checkedAt: new Date().toISOString(),
    mode: 'full',
    origin: String(origin || '').trim(),
    project: cleanRef || null,
    passed: false,
    checks: {},
    cleanup: { verified: false },
  };
  const http = makeBoundedFetch(fetchImpl);
  const fixtures = [];
  let admin = null;
  let phase = 'configuration';
  const record = name => { report.checks[name] = true; };

  async function management(path, body) {
    const res = await http(new Request(`https://api.supabase.com/v1/projects/${cleanRef}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${managementToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }));
    assertCheck(res.ok, 'management_request', { path, status: res.status });
    return res.json();
  }

  try {
    const { origin: cleanOrigin } = validateStagingOrigin(origin, { allowLocal, rootDir });
    report.origin = cleanOrigin;
    assertCheck(isValidSupabaseRef(cleanRef), 'staging_ref_missing');
    try {
      assertNotProductionRef(cleanRef, { rootDir, context: 'staging-smoke' });
    } catch {
      throw new SmokeCheckError('production_ref_forbidden');
    }
    assertCheck(
      typeof managementToken === 'string' && managementToken.length > 20 && !/[\r\n]/.test(managementToken),
      'management_token_missing',
    );

    // Phase A: public probes first.
    phase = 'public_probes';
    const pub = await runPublicStagingSmoke({ origin: cleanOrigin, allowLocal, fetchImpl, rootDir });
    Object.assign(report.checks, pub.checks);
    if (!pub.passed) {
      throw new SmokeCheckError(pub.failure?.check || 'public_probes_failed', pub.failure || {});
    }
    report.clientVersion = pub.clientVersion;

    // Phase B: fetch staging publishable & service keys via Management API.
    phase = 'project_keys';
    const keys = await management('/api-keys');
    assertCheck(Array.isArray(keys), 'project_keys_shape');
    const publishable = keys.find(k => k.type === 'publishable')?.api_key ?? keys.find(k => k.name === 'anon')?.api_key;
    const service = keys.find(k => k.name === 'service_role')?.api_key ?? keys.find(k => k.type === 'secret')?.api_key;
    assertCheck(typeof publishable === 'string' && typeof service === 'string', 'project_keys_missing');

    const projectUrl = `https://${cleanRef}.supabase.co`;
    const sdkOpts = {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: http },
    };
    admin = createSupabaseClient(projectUrl, service, sdkOpts);

    // Phase C: verify staging Before User Created hook blocks unlisted addresses.
    phase = 'before_user_created_hook';
    const publicSdk = createSupabaseClient(projectUrl, publishable, sdkOpts);
    const blockedEmail = `mythseal-unlisted-${randomUUID()}@example.invalid`;
    const blockedSignup = await publicSdk.auth.signInWithOtp({
      email: blockedEmail,
      options: { shouldCreateUser: true },
    });
    assertCheck(Boolean(blockedSignup.error), 'staging_allowlist_hook_blocks_unlisted');
    record('staging_allowlist_hook_blocks_unlisted');

    // Phase D: create synthetic fixture user via Admin API (no emails sent).
    phase = 'create_fixture';
    const fixture = {
      email: `mythseal-stage-smoke-${randomUUID()}@example.invalid`,
      id: null,
      cookies: new Map(),
      session: null,
    };
    fixtures.push(fixture);
    const password = `${randomBytes(32).toString('base64url')}!s9`;
    const created = await admin.auth.admin.createUser({
      email: fixture.email,
      password,
      email_confirm: true,
      user_metadata: { mythseal_staging_smoke: true },
    });
    assertCheck(!created.error && UUID_RE.test(created.data?.user?.id || ''), 'create_fixture_user');
    fixture.id = created.data.user.id;

    const signedIn = await publicSdk.auth.signInWithPassword({ email: fixture.email, password });
    assertCheck(!signedIn.error && signedIn.data?.session && signedIn.data.user?.id === fixture.id, 'sign_in_fixture_user');
    fixture.session = signedIn.data.session;
    fixture.cookies.set('__Host-mythseal-access', fixture.session.access_token);
    fixture.cookies.set('__Host-mythseal-refresh', fixture.session.refresh_token);

    async function webCall(path, { method = 'GET', body, expectedStatus = 200 } = {}) {
      const headers = new Headers({
        Accept: 'application/json',
        'Mythseal-Client': 'web/0.7.0+staging',
      });
      if (fixture.cookies.size) {
        headers.set('Cookie', [...fixture.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
      }
      if (path.startsWith('/api/v3/journey') || path.startsWith('/api/v3/shelf') || path.startsWith('/api/v1/journey')) {
        headers.set('X-Mythseal-Account', fixture.id);
      }
      if (body !== undefined) {
        headers.set('Content-Type', 'application/json');
        headers.set('Origin', cleanOrigin);
      } else if (method !== 'GET') {
        headers.set('Origin', cleanOrigin);
      }
      const res = await http(new Request(`${cleanOrigin}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }));
      assertCheck(res.status === expectedStatus, `web_${method.toLowerCase()}_${path}`, { status: res.status, expectedStatus });
      for (const cookie of res.headers.getSetCookie?.() || []) {
        const sep = cookie.indexOf('=');
        if (sep < 1) continue;
        const name = cookie.slice(0, sep);
        const value = cookie.slice(sep + 1).split(';')[0];
        if (/Max-Age=0(?:;|$)/.test(cookie)) fixture.cookies.delete(name);
        else fixture.cookies.set(name, value);
      }
      return res.json();
    }

    // Phase E: Web v3 journey round-trip, 409 conflict, shelf, sessions, export.
    phase = 'web_v3_and_controls';
    const acct = await webCall('/api/v1/account');
    assertCheck(acct.authenticated === true && acct.user?.id === fixture.id, 'web_authenticated_identity');
    const v3Snapshot = createSnapshot(createProfile({ now: '2026-12-04T12:00:00.000Z' }));
    const savedV3 = await webCall('/api/v3/journey', {
      method: 'PUT',
      body: { expectedRevision: 0, snapshot: v3Snapshot, deviceCode: 'web-smoke' },
    });
    assertCheck(
      savedV3.revision === 1 && fingerprintProfile(savedV3.backup?.snapshot?.profile) === fingerprintProfile(v3Snapshot.profile),
      'web_v3_write_round_trip',
    );
    const readV3 = await webCall('/api/v3/journey');
    assertCheck(readV3.revision === 1 && Array.isArray(readV3.formatsWithData) && readV3.formatsWithData.includes(3), 'web_v3_read_and_formats');
    const conflictV3 = await webCall('/api/v3/journey', {
      method: 'PUT',
      body: { expectedRevision: 0, snapshot: v3Snapshot },
      expectedStatus: 409,
    });
    assertCheck(conflictV3?.error?.code === 'revision_conflict', 'web_v3_conflict');
    record('web_v3_round_trip_and_conflict');

    // Shelf put -> list -> delete
    const shelfPut = await webCall('/api/v3/shelf', {
      method: 'POST',
      body: { format: 3, snapshot: v3Snapshot, clientKey: randomUUID(), reason: 'chooser' },
    });
    assertCheck(Number.isSafeInteger(shelfPut?.id), 'web_shelf_put');
    const shelfList = await webCall('/api/v3/shelf');
    assertCheck(Array.isArray(shelfList?.items) && shelfList.items.some(i => i.id === shelfPut.id), 'web_shelf_list');
    const shelfDel = await webCall(`/api/v3/shelf/${shelfPut.id}`, { method: 'DELETE' });
    assertCheck(shelfDel?.deleted === true, 'web_shelf_delete');
    record('web_shelf_lifecycle');

    // Sessions list + account export
    const sessions = await webCall('/api/v1/account/sessions');
    assertCheck(Array.isArray(sessions?.sessions), 'web_sessions_list');
    const exported = await webCall('/api/v1/account/export');
    assertCheck(exported?.format === 'mythseal.account-export' && exported?.account?.id === fixture.id, 'web_account_export');
    record('web_sessions_and_export');

    // Phase F: Native carrier ms1. envelope + strict I1 carrier isolation (when staging NATIVE_SESSION_KEYS provided).
    if (nativeSessionKeys) {
      phase = 'native_envelope_and_i1';
      const { envelope } = await sealNativeEnvelope(nativeSessionKeys, nativeSessionKid, {
        a: fixture.session.access_token,
        r: fixture.session.refresh_token,
        u: fixture.id,
        p: 'ios',
      });

      const natRead = await http(new Request(`${cleanOrigin}/api/native/v1/journey?format=3`, {
        method: 'GET',
        headers: {
          Origin: DEFAULT_IOS_ORIGIN,
          Authorization: `Mythseal ${envelope}`,
          'X-Mythseal-Account': fixture.id,
          'Mythseal-Client': 'ios/0.7.0+staging',
        },
      }));
      assertCheck(natRead.status === 200, 'native_v3_journey_read', { status: natRead.status });
      assertCheck(natRead.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_v3_read_acao');
      const natReadJson = await natRead.json();
      assertCheck(natReadJson.revision === 1, 'native_v3_read_revision');

      // I1: web cookies sent to native route MUST be ignored (401).
      const cookieToNative = await http(new Request(`${cleanOrigin}/api/native/v1/journey?format=3`, {
        method: 'GET',
        headers: {
          Origin: DEFAULT_IOS_ORIGIN,
          Cookie: [...fixture.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          'X-Mythseal-Account': fixture.id,
        },
      }));
      assertCheck(cookieToNative.status === 401, 'i1_cookies_ignored_on_native', { status: cookieToNative.status });

      // I1: native bearer sent to web route MUST be ignored (401).
      const bearerToWeb = await http(new Request(`${cleanOrigin}/api/v3/journey`, {
        method: 'GET',
        headers: {
          Authorization: `Mythseal ${envelope}`,
          'X-Mythseal-Account': fixture.id,
        },
      }));
      assertCheck(bearerToWeb.status === 401, 'i1_bearer_ignored_on_web', { status: bearerToWeb.status });
      record('native_envelope_and_i1_isolation');
    } else {
      report.checks.native_envelope_skipped_no_key = true;
    }

    report.passed = true;
  } catch (error) {
    report.failure = {
      phase,
      check: error instanceof SmokeCheckError ? error.check : 'request_or_provider_failed',
      ...(error instanceof SmokeCheckError ? error.details : {}),
    };
  } finally {
    if (admin && fixtures.length) {
      try {
        for (const f of fixtures) {
          if (f.id && UUID_RE.test(f.id)) {
            const del = await admin.auth.admin.deleteUser(f.id, false);
            assertCheck(!del.error, 'cleanup_delete_user');
          }
        }
        const ids = fixtures.map(f => f.id).filter(id => id && UUID_RE.test(id));
        if (ids.length) {
          const literals = ids.map(id => `'${id}'::uuid`).join(',');
          const receipt = await management('/database/query', {
            query: `select
              (select count(*)::int from auth.users where id in (${literals})) as users_remaining,
              (select count(*)::int from private_backup.journeys where user_id in (${literals})) as v1_remaining,
              (select count(*)::int from private_backup.journeys_v3 where user_id in (${literals})) as v3_remaining;`,
          });
          assertCheck(
            Array.isArray(receipt)
              && receipt[0]?.users_remaining === 0
              && receipt[0]?.v1_remaining === 0
              && receipt[0]?.v3_remaining === 0,
            'cleanup_database_receipt',
          );
        }
        report.cleanup = { verified: true, syntheticUsersDeleted: ids.length };
      } catch (err) {
        report.passed = false;
        report.cleanup = { verified: false, check: err instanceof SmokeCheckError ? err.check : 'cleanup_failed' };
      }
    } else if (!fixtures.length) {
      report.cleanup = { verified: true, syntheticUsersDeleted: 0 };
    }
    report.finishedAt = new Date().toISOString();
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      mode: { type: 'string', default: 'public' },
      origin: { type: 'string', default: process.env.MYTHSEAL_STAGING_ORIGIN || DEFAULT_STAGING_ORIGIN },
      'allow-local': { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (!['public', 'full'].includes(values.mode)) {
    console.error(JSON.stringify({ passed: false, failure: { check: 'invalid_mode', mode: values.mode } }));
    process.exit(1);
  }

  const report = values.mode === 'full'
    ? await runFullStagingSmoke({ origin: values.origin, allowLocal: values['allow-local'] })
    : await runPublicStagingSmoke({ origin: values.origin, allowLocal: values['allow-local'] });

  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exitCode = 1;
}
