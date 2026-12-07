#!/usr/bin/env node
/** Phases 1–6 Staging Smoke & Readiness Verifier (PLATFORM-AUTH-DESIGN-2026-12.md §6.1a, G1–G5).
 * Mechanically refuses the production origin and production Supabase project ref from wrangler.jsonc.
 *
 * Usage:
 *   node tools/staging-smoke.mjs --origin https://staging.mythseal.com
 *   node tools/staging-smoke.mjs --mode full --origin https://staging.mythseal.com
 *     (requires env MYTHSEAL_STAGING_PROJECT_REF and MYTHSEAL_MANAGEMENT_TOKEN, a token that may
 *      read API key secrets (api-keys?reveal=true);
 *      optional env NATIVE_SESSION_KEYS + NATIVE_SESSION_KID for native ms1. carrier checks;
 *      optional env MYTHSEAL_STAGING_STEPUP_KEY (the staging Worker's STEPUP_KEY) for the deletion
 *      round trip through the Worker, which proves RPC_PROOF_KEY matches Vault)
 *
 * Full mode also reads back the staging Auth settings (OTP length 6 and expiry 600 s, site URL,
 * custom SMTP, code templates, the allowlist hook), fails on any security-advisor lint not in
 * ACCEPTED_STAGING_ADVISOR_LINTS, checks the database owner's privileges on auth.users,
 * auth.sessions and vault.decrypted_secrets, and revokes a second session through the Worker. */
import { randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { createProfile } from '../progression.mjs';
import { createSnapshot, fingerprintProfile } from '../cloud-save.mjs';
import { sealNativeEnvelope } from '../server/native-carrier.mjs';
import { mintStepUpProof } from '../server/auth-proofs.mjs';
import {
  assertNotProductionOrigin,
  assertNotProductionRef,
  isValidSupabaseRef,
  selectProjectApiKeys,
} from './supabase-guard.mjs';

const DEFAULT_STAGING_ORIGIN = 'https://staging.mythseal.com';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_IOS_ORIGIN = 'capacitor://localhost';
const DEFAULT_ANDROID_ORIGIN = 'https://localhost';
const EVIL_ORIGIN = 'https://evil.example';
const DEFAULT_TIMEOUT_MS = 15_000;

/** The staging Before User Created hook's own refusal (supabase/staging/before-user-created.sql). */
export const STAGING_HOOK_URI = 'pg-functions://postgres/staging_gate/before_user_created';
export const STAGING_HOOK_MESSAGE = 'Sign-ups on staging are restricted to allowlisted testers.';

/** Auth settings staging must match (config U2, U3, U5; design §6.1a; production uses 6 / 600 s). */
export const EXPECTED_STAGING_AUTH = Object.freeze({ otpLength: 6, otpExpirySeconds: 600 });

const DEFINER_RPC = 'definer RPC that checks auth.uid() itself; execute granted to authenticated only';
const PUBLIC_RPC = 'takes no user identity by design (design §5.3, §6.6); granted to anon for the Worker and the watcher';
const DENY_ALL = 'deny-all table (RLS on, no policies); reached only through definer RPCs';
const PURGE_RPC = 'global retention purge (review C5): deletes only expired rows, at most once an hour; '
  + 'execute granted to authenticated only, never anon';
/**
 * Security-advisor lints accepted on staging, keyed `<lint>:<schema>.<object>` (config D8). 29 were
 * seen on 2026-12-04 and match the design. 4 more are expected once the 20261213* migrations reach
 * staging, each checked against its SQL before it was added: private_account.db_usage_limit
 * (20261213000300) and private_account.purge_state (20261213000400) are deny-all tables;
 * mythseal_purge_expired (20261213000400) and mythseal_session_end (20261213000500) are definer
 * functions executable by authenticated only. A key that is not seen does no harm. Any other lint
 * fails the full smoke, so a new grant or table is reviewed before it reaches production. Add a key
 * here, with its reason, only after that review. staging_gate exists only on staging.
 */
export const ACCEPTED_STAGING_ADVISOR_LINTS = Object.freeze({
  'rls_enabled_no_policy:private_account.db_usage_limit': DENY_ALL,
  'rls_enabled_no_policy:private_account.deletion_receipts': DENY_ALL,
  'rls_enabled_no_policy:private_account.purge_state': DENY_ALL,
  'rls_enabled_no_policy:private_account.sessions': DENY_ALL,
  'rls_enabled_no_policy:private_backup.journey_shelf': DENY_ALL,
  'rls_enabled_no_policy:staging_gate.allowed_emails': 'staging-only allowlist read by the Auth hook (supabase_auth_admin)',
  'anon_security_definer_function_executable:public.mythseal_db_usage': PUBLIC_RPC,
  'anon_security_definer_function_executable:public.mythseal_deletion_status': 'sessionless status check by request hash (design §4.7)',
  'anon_security_definer_function_executable:public.mythseal_health': PUBLIC_RPC,
  ...Object.fromEntries([
    'mythseal_account_delete', 'mythseal_backup_delete', 'mythseal_backup_formats', 'mythseal_backup_read',
    'mythseal_backup_v2_delete', 'mythseal_backup_v2_read', 'mythseal_backup_v2_write', 'mythseal_backup_v3_delete',
    'mythseal_backup_v3_read', 'mythseal_backup_v3_replace', 'mythseal_backup_v3_write', 'mythseal_backup_write',
    'mythseal_session_end', 'mythseal_session_list', 'mythseal_session_revoke', 'mythseal_session_touch',
    'mythseal_shelf_delete', 'mythseal_shelf_get', 'mythseal_shelf_list', 'mythseal_shelf_put',
  ].map(name => [`authenticated_security_definer_function_executable:public.${name}`, DEFINER_RPC])),
  'authenticated_security_definer_function_executable:public.mythseal_purge_expired': PURGE_RPC,
  'authenticated_security_definer_function_executable:public.mythseal_db_usage': PUBLIC_RPC,
  'authenticated_security_definer_function_executable:public.mythseal_deletion_status': 'sessionless status check by request hash (design §4.7)',
  'authenticated_security_definer_function_executable:public.mythseal_health': PUBLIC_RPC,
});

/** Key for one advisor lint; only lint and object names, never descriptions or cache keys. */
export function advisorLintKey(lint) {
  const meta = lint?.metadata ?? {};
  const object = [meta.schema, meta.name ?? meta.entity].filter(value => typeof value === 'string' && value).join('.');
  return `${typeof lint?.name === 'string' ? lint.name : 'unknown'}:${object}`;
}

/** Lints not on the accepted list, as sorted keys. */
export function unexpectedAdvisorLints(lints, accepted = ACCEPTED_STAGING_ADVISOR_LINTS) {
  if (!Array.isArray(lints)) return null;
  return [...new Set(lints.map(advisorLintKey))].filter(key => !Object.hasOwn(accepted, key)).sort();
}

/** Problems in a GET /v1/projects/{ref}/config/auth body for staging, as fixed check names. */
export function stagingAuthConfigProblems(auth, { origin }) {
  const problems = [];
  if (!auth || typeof auth !== 'object') return ['auth_config_shape'];
  if (auth.mailer_otp_length !== EXPECTED_STAGING_AUTH.otpLength) problems.push('auth_otp_length_6');
  if (auth.mailer_otp_exp !== EXPECTED_STAGING_AUTH.otpExpirySeconds) problems.push('auth_otp_expiry_600');
  if (auth.site_url !== origin) problems.push('auth_site_url_staging');
  if (!(typeof auth.smtp_host === 'string' && auth.smtp_host.trim()) || !(typeof auth.smtp_admin_email === 'string' && auth.smtp_admin_email.trim())) {
    problems.push('auth_custom_smtp_configured');
  }
  for (const field of ['mailer_templates_magic_link_content', 'mailer_templates_confirmation_content']) {
    if (typeof auth[field] !== 'string' || !/\{\{\s*\.Token\s*\}\}/.test(auth[field])) {
      problems.push('auth_templates_send_code');
      break;
    }
  }
  if (auth.hook_before_user_created_enabled !== true || auth.hook_before_user_created_uri !== STAGING_HOOK_URI) {
    problems.push('staging_allowlist_hook_enabled');
  }
  return problems;
}

/** True only for the staging hook's own 403, not for any other sign-up error (config S2). */
export function isStagingHookRefusal(error) {
  return Boolean(error) && error.status === 403 && typeof error.message === 'string' && error.message.includes(STAGING_HOOK_MESSAGE);
}

function jwtClaims(token) {
  try {
    const part = String(token).split('.')[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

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
  stepUpKey = process.env.MYTHSEAL_STAGING_STEPUP_KEY || '',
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

    // Phase B: fetch staging publishable & secret keys via Management API (config W5: reveal=true
    // returns the new sb_secret_ key; the legacy service_role JWT is only a fallback).
    phase = 'project_keys';
    const selectedKeys = selectProjectApiKeys(await management('/api-keys?reveal=true'));
    assertCheck(!selectedKeys.error, selectedKeys.error || 'project_keys_missing');
    const { publishable, secret: service } = selectedKeys;
    report.secretKeyKind = selectedKeys.secretKind;

    // Phase B2: Auth settings read back (config U2, U3, S2).
    phase = 'auth_config';
    const authProblems = stagingAuthConfigProblems(await management('/config/auth'), { origin: cleanOrigin });
    assertCheck(authProblems.length === 0, authProblems[0], { problems: authProblems });
    record('auth_config_read_back');

    // Phase B3: security advisor lints against the accepted list (config D8).
    phase = 'security_advisors';
    const advisors = await management('/advisors/security');
    const unexpected = unexpectedAdvisorLints(advisors?.lints);
    assertCheck(Array.isArray(unexpected), 'security_advisor_shape');
    assertCheck(unexpected.length === 0, 'security_advisor_new_lints', { lints: unexpected });
    record('security_advisors_accepted');

    // Phase B4: hosted owner privileges the deletion and revoke RPCs need (config M7, read-only).
    phase = 'hosted_privileges';
    const privileges = await management('/database/query', {
      query: `select
        pg_catalog.has_table_privilege('postgres', 'auth.users', 'DELETE') as users_delete,
        pg_catalog.has_table_privilege('postgres', 'auth.sessions', 'DELETE') as sessions_delete,
        pg_catalog.has_table_privilege('postgres', 'vault.decrypted_secrets', 'SELECT') as vault_select;`,
    });
    const privilegeRow = Array.isArray(privileges) ? privileges[0] : null;
    for (const column of ['users_delete', 'sessions_delete', 'vault_select']) {
      assertCheck(privilegeRow?.[column] === true, `hosted_privilege_${column}`);
    }
    record('hosted_owner_privileges');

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
    // Any error is not enough: with the hook off, the default mailer, a rate limit or the .invalid
    // domain also refuse (config S2). Require the hook's own 403 and message.
    assertCheck(isStagingHookRefusal(blockedSignup.error), 'staging_allowlist_hook_blocks_unlisted', {
      status: Number.isInteger(blockedSignup.error?.status) ? blockedSignup.error.status : null,
    });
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

    fixture.password = password;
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
      if (res.status !== expectedStatus) {
        // Only the Worker's short error code goes in the report, never the rest of the body.
        const code = await res.clone().json().then(value => value?.error?.code, () => null);
        const safeCode = typeof code === 'string' && /^[a-z0-9_]{1,64}$/.test(code) ? code : null;
        assertCheck(false, `web_${method.toLowerCase()}_${path}`, { status: res.status, expectedStatus, ...(safeCode ? { code: safeCode } : {}) });
      }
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

    // Phase G: session revoke round trip through the Worker (config M7). pending:false proves the
    // hosted owner may delete from auth.sessions; pending:true means the hour-long fallback.
    phase = 'session_revoke';
    const secondSdk = createSupabaseClient(projectUrl, publishable, sdkOpts);
    const second = await secondSdk.auth.signInWithPassword({ email: fixture.email, password: fixture.password });
    assertCheck(!second.error && second.data?.session?.access_token, 'sign_in_second_session');
    const secondSessionId = jwtClaims(second.data.session.access_token)?.session_id;
    assertCheck(UUID_RE.test(secondSessionId || ''), 'second_session_id');
    const touched = await secondSdk.rpc('mythseal_session_touch', { p_platform: 'web', p_device_code: 'smoke-revoke' });
    assertCheck(!touched.error, 'second_session_registered');
    const listed = await webCall('/api/v1/account/sessions');
    assertCheck(listed?.sessions?.some(entry => entry.id === secondSessionId), 'session_listed_before_revoke');
    const revoked = await webCall('/api/v1/account/sessions/revoke', { method: 'POST', body: { sessionId: secondSessionId } });
    assertCheck(revoked?.revoked === true, 'session_revoke_answer');
    assertCheck(revoked?.pending === false, 'session_revoke_not_pending', { pending: revoked?.pending });
    const relisted = await webCall('/api/v1/account/sessions');
    assertCheck(!relisted?.sessions?.some(entry => entry.id === secondSessionId), 'session_gone_after_revoke');
    const authSessions = await management('/database/query', {
      query: `select count(*)::int as remaining from auth.sessions where id = '${secondSessionId}'::uuid;`,
    });
    assertCheck(Array.isArray(authSessions) && authSessions[0]?.remaining === 0, 'auth_session_row_deleted');
    record('session_revoke_round_trip');

    // Phase H: deletion through the Worker (config M7, W1). Needs the staging STEPUP_KEY to mint a
    // delete step-up proof. A Worker that reports accountFeatures.deletion false (for example
    // ERASURE_LIST unbound, review D2) refuses on purpose, so that is named first. Otherwise a
    // refusal (503 deletion_unavailable; 403 on Workers before review D4) means the Worker's
    // RPC_PROOF_KEY and Vault's mythseal_rpc_proof_key differ, or the owner lacks a hosted privilege.
    if (stepUpKey) {
      phase = 'deletion_round_trip';
      if (acct.accountFeatures && acct.accountFeatures.deletion !== true) {
        throw new SmokeCheckError('deletion_feature_off_on_worker', { accountFeatures: acct.accountFeatures });
      }
      const sid = jwtClaims(fixture.session.access_token)?.session_id || 'web-session';
      const { proof } = await mintStepUpProof(stepUpKey, {
        uid: fixture.id, sid, purpose: 'delete', method: 'email_code', platform: 'web',
      });
      fixture.cookies.set('__Host-mythseal-stepup', proof);
      const requestId = `smoke-${randomUUID()}`;
      let deleted;
      try {
        deleted = await webCall('/api/v1/account/delete', { method: 'POST', body: { confirm: 'delete-account', d: requestId } });
      } catch (error) {
        // Older Workers answered the RPC's 42501 with 403; the current Worker answers 503
        // deletion_unavailable (keep d, retry later) and alerts the owner.
        const refused = error instanceof SmokeCheckError
          && (error.details?.status === 403 || (error.details?.status === 503 && error.details?.code === 'deletion_unavailable'));
        if (refused) {
          throw new SmokeCheckError('deletion_refused_check_rpc_proof_key_and_vault', { status: error.details.status, code: error.details.code ?? null });
        }
        throw error;
      }
      assertCheck(deleted?.deleted === true && UUID_RE.test(deleted?.receipt || ''), 'deletion_answer');
      fixture.deletedViaWorker = true;
      const status = await http(new Request(`${cleanOrigin}/api/v1/account/delete/status?d=${encodeURIComponent(requestId)}`, { method: 'GET' }));
      assertCheck(status.status === 200, 'deletion_status_http', { status: status.status });
      const statusJson = await status.json();
      assertCheck(statusJson?.state === 'completed' && statusJson?.receipt === deleted.receipt, 'deletion_status_completed');
      record('deletion_round_trip');
    } else {
      report.checks.deletion_round_trip_skipped_no_stepup_key = true;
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
          if (f.id && UUID_RE.test(f.id) && !f.deletedViaWorker) {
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
