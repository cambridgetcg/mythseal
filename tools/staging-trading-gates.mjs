#!/usr/bin/env node
/** Phase T Trading Post Staging LG-Gate Verifier (LG1–LG11 & G-T readiness against staging).
 * Mechanically refuses the production origin and production Supabase project ref from wrangler.jsonc (PR0.3).
 *
 * Usage:
 *   node tools/staging-trading-gates.mjs --origin https://staging.mythseal.com
 *     (public readiness probe: native ledger CORS preflight, I1 carrier separation, auth gate,
 *      and LG6 /beta-health conservation audit when MARKET_BETA_HEALTH_TOKEN is exported)
 *
 *   node tools/staging-trading-gates.mjs --mode full --origin https://staging.mythseal.com
 *     (full staging LG gate verification over real Workers + Hyperdrive; requires
 *      MYTHSEAL_STAGING_PROJECT_REF and staging-scoped MYTHSEAL_MANAGEMENT_TOKEN;
 *      optional NATIVE_SESSION_KEYS + NATIVE_SESSION_KID for LG3 native platform check;
 *      optional MYTHSEAL_STAGING_STEPUP_KEY for Worker-driven LG1 deletion check;
 *      optional MARKET_BETA_HEALTH_TOKEN for ops health probe check) */
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { DAILY_CLAIM_CARD_COUNT, DAILY_CLAIM_COINS, PRESET_TRADER_HANDLES } from '../market-core.mjs';
import { mintStepUpProof } from '../server/auth-proofs.mjs';
import { sealNativeEnvelope } from '../server/native-carrier.mjs';
import {
  assertNotProductionOrigin,
  assertNotProductionRef,
  isValidSupabaseRef,
  readWranglerConfig,
  selectProjectApiKeys,
} from './supabase-guard.mjs';

const DEFAULT_STAGING_ORIGIN = 'https://staging.mythseal.com';
const DEFAULT_IOS_ORIGIN = 'capacitor://localhost';
const DEFAULT_ANDROID_ORIGIN = 'https://localhost';
const EVIL_ORIGIN = 'https://evil.example';
const DEFAULT_TIMEOUT_MS = 15_000;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const PUBLIC_ID_RE = /^ms-trd-[0-9a-f]{12}$/;

class GateCheckError extends Error {
  constructor(check, details = {}) {
    super(`Staging trading gate check failed: ${check}`);
    this.name = 'GateCheckError';
    this.check = check;
    this.details = details;
  }
}

function assertCheck(condition, check, details = {}) {
  if (!condition) throw new GateCheckError(check, details);
}

function makeBoundedFetch(fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return (input, init = {}) =>
    fetchImpl(input, {
      redirect: 'manual',
      ...init,
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });
}

function readProductionWorkerHosts(rootDir) {
  const hosts = new Set();
  const base = rootDir || fileURLToPath(new URL('../', import.meta.url));
  for (const file of ['wrangler.jsonc', 'wrangler.www.jsonc']) {
    try {
      const cfg = readWranglerConfig(join(base, file));
      if (typeof cfg?.vars?.APP_ORIGIN === 'string') {
        hosts.add(new URL(cfg.vars.APP_ORIGIN).hostname.toLowerCase());
      }
      for (const route of cfg?.routes ?? []) {
        const pattern = typeof route === 'string' ? route : route?.pattern;
        if (typeof pattern !== 'string' || !pattern.trim()) continue;
        const raw = pattern.trim().replace(/\/\*$/, '');
        const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        try {
          hosts.add(new URL(candidate).hostname.toLowerCase());
        } catch {
          // Ignore non-URL wildcard patterns.
        }
      }
    } catch {
      // Ignore absent config in isolated test fixtures.
    }
  }
  return hosts;
}

function validateStagingOrigin(rawOrigin, { allowLocal = false, rootDir } = {}) {
  const clean = String(rawOrigin || '').trim();
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new GateCheckError('invalid_staging_origin', { origin: clean });
  }
  const isLoopbackHttp =
    allowLocal &&
    parsed.protocol === 'http:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  assertCheck(
    parsed.origin === clean && (parsed.protocol === 'https:' || isLoopbackHttp),
    'invalid_staging_origin',
    { origin: clean },
  );
  try {
    assertNotProductionOrigin(clean, { rootDir, context: 'staging-trading-gates' });
  } catch {
    throw new GateCheckError('production_origin_forbidden', { origin: clean });
  }
  if (readProductionWorkerHosts(rootDir).has(parsed.hostname.toLowerCase())) {
    throw new GateCheckError('production_origin_forbidden', { origin: clean });
  }
  return { origin: parsed.origin, isHttps: parsed.protocol === 'https:' };
}

async function readJsonSafe(res) {
  const text = await res.text();
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

/**
 * Zero-account public readiness probe for the Trading Post Workers + Hyperdrive routes on staging.
 * Checks native CORS preflight, I1 carrier separation, auth enforcement, and optional LG6 beta-health.
 */
export async function runPublicTradingGateSmoke({
  origin = DEFAULT_STAGING_ORIGIN,
  allowLocal = false,
  healthToken = '',
  fetchImpl = globalThis.fetch,
  rootDir,
} = {}) {
  const report = {
    checkedAt: new Date().toISOString(),
    mode: 'public',
    origin: String(origin || '').trim(),
    passed: false,
    checks: {},
  };
  const http = makeBoundedFetch(fetchImpl);
  let phase = 'configuration';
  const record = name => {
    report.checks[name] = true;
  };

  try {
    const { origin: cleanOrigin } = validateStagingOrigin(origin, { allowLocal, rootDir });
    report.origin = cleanOrigin;

    // 1. Native CORS preflight for iOS & Android on /api/native/v1/ledger/market/events
    phase = 'native_ledger_preflight_ios';
    const preIos = await http(
      new Request(`${cleanOrigin}/api/native/v1/ledger/market/events`, {
        method: 'OPTIONS',
        headers: { Origin: DEFAULT_IOS_ORIGIN },
      }),
    );
    assertCheck(preIos.status === 204, 'native_ledger_preflight_ios_status', { status: preIos.status });
    assertCheck(preIos.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_ledger_preflight_ios_acao');
    assertCheck(/idempotency-key/i.test(preIos.headers.get('access-control-allow-headers') || ''), 'native_ledger_preflight_idempotency');
    record('native_ledger_preflight_ios');

    phase = 'native_ledger_preflight_android';
    const preAnd = await http(
      new Request(`${cleanOrigin}/api/native/v1/ledger/market/events`, {
        method: 'OPTIONS',
        headers: { Origin: DEFAULT_ANDROID_ORIGIN },
      }),
    );
    assertCheck(preAnd.status === 204, 'native_ledger_preflight_android_status', { status: preAnd.status });
    assertCheck(preAnd.headers.get('access-control-allow-origin') === DEFAULT_ANDROID_ORIGIN, 'native_ledger_preflight_android_acao');
    record('native_ledger_preflight_android');

    phase = 'native_ledger_preflight_evil_rejected';
    const preEvil = await http(
      new Request(`${cleanOrigin}/api/native/v1/ledger/market/events`, {
        method: 'OPTIONS',
        headers: { Origin: EVIL_ORIGIN },
      }),
    );
    assertCheck(preEvil.status === 403, 'native_ledger_preflight_evil_status', { status: preEvil.status });
    assertCheck(preEvil.headers.get('access-control-allow-origin') === null, 'native_ledger_preflight_evil_no_acao');
    record('native_ledger_preflight_evil_rejected');

    // 2. Web unauthenticated polling endpoint requires session (401; surfaces 503 clearly if Trading Post is off/unbound).
    phase = 'web_ledger_auth_gate';
    const unauthWeb = await http(new Request(`${cleanOrigin}/api/v1/ledger/market/events`, { method: 'GET' }));
    const { json: unauthWebJson } = await readJsonSafe(unauthWeb);
    assertCheck(unauthWeb.status === 401, 'web_ledger_auth_gate', {
      status: unauthWeb.status,
      code: unauthWebJson?.error?.code ?? null,
    });
    assertCheck((unauthWeb.headers.get('cache-control') || '').includes('no-store'), 'web_ledger_no_store');
    record('web_ledger_auth_gate');

    // 3. I1 carrier separation: cookies are ignored on native ledger routes, with exact ACAO preserved.
    phase = 'native_ledger_i1_isolation';
    const cookieOnNative = await http(
      new Request(`${cleanOrigin}/api/native/v1/ledger/market/events`, {
        method: 'GET',
        headers: {
          Origin: DEFAULT_IOS_ORIGIN,
          Cookie: '__Host-mythseal-access=fake.jwt.value; __Host-mythseal-refresh=fake_rt',
        },
      }),
    );
    const { json: nativeErrJson } = await readJsonSafe(cookieOnNative);
    assertCheck(cookieOnNative.status === 401, 'native_ledger_i1_status', {
      status: cookieOnNative.status,
      code: nativeErrJson?.error?.code ?? null,
    });
    assertCheck(cookieOnNative.headers.get('access-control-allow-origin') === DEFAULT_IOS_ORIGIN, 'native_ledger_i1_acao');
    record('native_ledger_i1_isolation');

    // 4. LG6 / LG9: optional ops-token health probe verifying live coin + card conservation on Workers + Hyperdrive.
    const cleanHealthToken = String(healthToken || '').trim();
    if (cleanHealthToken) {
      phase = 'lg6_beta_health';
      const healthRes = await http(
        new Request(`${cleanOrigin}/api/v1/ledger/market/beta-health`, {
          method: 'GET',
          headers: { 'X-Mythseal-Health-Token': cleanHealthToken },
        }),
      );
      const { text: healthText, json: healthJson } = await readJsonSafe(healthRes);
      assertCheck(healthRes.status === 200, 'lg6_beta_health_status', {
        status: healthRes.status,
        code: healthJson?.error?.code ?? null,
      });
      assertCheck(healthJson?.ok === true, 'lg6_beta_health_ok');
      assertCheck(healthJson?.economy?.ledgerBalanced === true, 'lg6_coins_balanced');
      assertCheck(healthJson?.economy?.cardsConserved === true, 'lg6_cards_conserved');
      assertCheck(healthJson?.economy?.duplicateEscrowAssets === 0, 'lg6_zero_duplicate_escrow');
      assertCheck(!UUID_RE.test(healthText), 'lg2_beta_health_zero_uuids');
      record('lg6_beta_health');
    } else {
      record('lg6_beta_health_skipped_no_token');
    }

    report.passed = true;
    return report;
  } catch (error) {
    report.passed = false;
    report.failure =
      error instanceof GateCheckError
        ? { check: error.check, phase, ...error.details }
        : { check: 'unexpected_error', phase, message: error?.message || String(error) };
    return report;
  }
}

/**
 * Full staging LG-gate runner (LG1–LG11) over a live staging Worker + Hyperdrive + staging Supabase.
 * Creates one disposable synthetic trader, exercises real HTTP routes, proves LG1 deletion + zero UUIDs,
 * and cleans up any synthetic user in `finally`.
 */
export async function runFullTradingGateSmoke({
  origin = DEFAULT_STAGING_ORIGIN,
  projectRef = '',
  managementToken = '',
  healthToken = '',
  nativeSessionKeys = '',
  nativeSessionKid = 'stg-1',
  stepUpKey = '',
  allowLocal = false,
  fetchImpl = globalThis.fetch,
  createSupabaseClient = createClient,
  rootDir,
} = {}) {
  const report = {
    checkedAt: new Date().toISOString(),
    mode: 'full',
    origin: String(origin || '').trim(),
    projectRef: String(projectRef || '').trim(),
    passed: false,
    checks: {},
    cleanup: { syntheticUsersDeleted: 0, verified: false },
  };
  const http = makeBoundedFetch(fetchImpl);
  let phase = 'configuration';
  const record = name => {
    report.checks[name] = true;
  };

  let adminClient = null;
  let syntheticUserId = null;

  try {
    const { origin: cleanOrigin, isHttps } = validateStagingOrigin(origin, { allowLocal, rootDir });
    report.origin = cleanOrigin;
    const cleanRef = String(projectRef || '').trim().toLowerCase();
    assertCheck(isValidSupabaseRef(cleanRef), 'invalid_staging_ref');
    try {
      assertNotProductionRef(cleanRef, { rootDir, context: 'staging-trading-gates' });
    } catch {
      throw new GateCheckError('production_ref_forbidden', { projectRef: cleanRef });
    }
    report.projectRef = cleanRef;
    const cleanToken = String(managementToken || '').trim();
    assertCheck(cleanToken.length >= 20, 'management_token_missing');

    // Run public probes first.
    phase = 'public_probes';
    const pubReport = await runPublicTradingGateSmoke({ origin: cleanOrigin, allowLocal, healthToken, fetchImpl, rootDir });
    assertCheck(pubReport.passed, pubReport.failure?.check || 'public_probes_failed', pubReport.failure || {});
    Object.assign(report.checks, pubReport.checks);

    const mgmtQuery = async query => {
      const res = await http(
        new Request(`https://api.supabase.com/v1/projects/${cleanRef}/database/query`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ query }),
        }),
      );
      assertCheck(res.ok, 'management_sql_query_failed', { status: res.status });
      return res.json();
    };

    // 1. LG5 & LG10 staging catalogue checks (least-privilege game_api_worker role + monotonic ledger schema)
    phase = 'lg5_game_api_worker_role';
    const roleRows = await mgmtQuery(
      `SELECT rolcanlogin, rolinherit, rolsuper, rolbypassrls,
              pg_has_role('game_api_worker', 'game_api', 'MEMBER') AS is_member
       FROM pg_catalog.pg_roles WHERE rolname = 'game_api_worker'`,
    );
    const role = Array.isArray(roleRows) ? roleRows[0] : null;
    assertCheck(
      role &&
        role.rolcanlogin === true &&
        role.rolinherit === false &&
        role.rolsuper === false &&
        role.rolbypassrls === false &&
        role.is_member === true,
      'lg5_game_api_worker_role',
      { role },
    );
    record('lg5_game_api_worker_role');

    phase = 'lg10_ledger_schema_and_order';
    const schemaRows = await mgmtQuery(
      `SELECT
         (SELECT count(*)::int FROM information_schema.tables
          WHERE table_schema = 'game_ledger'
            AND table_name IN ('accounts','card_assets','trade_listings','market_events','daily_claims','daily_claim_cards','ugc_reports','blocked_traders')) AS expected_tables,
         (SELECT count(*)::int FROM supabase_migrations.schema_migrations
          WHERE version IN ('20261201220000','20261202103000','20261202110500','20261202153000','20261202161500','20261203080000','20261203093000','20261203174000','20261209230000')) AS legacy_unretimes`,
    );
    const schemaInfo = Array.isArray(schemaRows) ? schemaRows[0] : null;
    assertCheck(Number(schemaInfo?.expected_tables) === 8, 'lg10_ledger_tables_missing', { schemaInfo });
    assertCheck(Number(schemaInfo?.legacy_unretimes) === 0, 'lg10_legacy_timestamps_present', { schemaInfo });
    record('lg10_ledger_schema_and_order');

    // 2. Fetch staging project keys and create one disposable synthetic trader.
    phase = 'fetch_staging_keys';
    const keysRes = await http(
      new Request(`https://api.supabase.com/v1/projects/${cleanRef}/api-keys?reveal=true`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${cleanToken}` },
      }),
    );
    assertCheck(keysRes.ok, 'management_api_keys_failed', { status: keysRes.status });
    const keys = selectProjectApiKeys(await keysRes.json());
    assertCheck(!keys.error && Boolean(keys.publishable), keys.error || 'staging_publishable_key_missing');
    assertCheck(Boolean(keys.secret), 'staging_secret_key_missing');

    const supabaseUrl = `https://${cleanRef}.supabase.co`;
    const clientOpts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
    adminClient = createSupabaseClient(supabaseUrl, keys.secret, clientOpts);
    const anonClient = createSupabaseClient(supabaseUrl, keys.publishable, clientOpts);

    phase = 'create_synthetic_trader';
    const runTag = randomBytes(6).toString('hex');
    const email = `lg-gate-${runTag}@staging.mythseal.invalid`;
    const password = `LgGate!${randomBytes(18).toString('hex')}`;
    const created = await adminClient.auth.admin.createUser({ email, password, email_confirm: true });
    assertCheck(!created.error && created.data?.user?.id, 'create_synthetic_trader_failed');
    syntheticUserId = created.data.user.id;

    const signedIn = await anonClient.auth.signInWithPassword({ email, password });
    assertCheck(!signedIn.error && signedIn.data?.session?.access_token && signedIn.data?.session?.refresh_token, 'sign_in_synthetic_trader_failed');
    const { access_token: accessToken, refresh_token: refreshToken } = signedIn.data.session;
    const cookiePrefix = isHttps ? '__Host-mythseal-' : 'mythseal-local-';
    const webCookie = `${cookiePrefix}access=${accessToken}; ${cookiePrefix}refresh=${refreshToken}`;

    const webCall = async (method, path, { body = undefined, key = null } = {}) => {
      const headers = new Headers({
        Cookie: webCookie,
        'X-Mythseal-Account': syntheticUserId,
      });
      if (method !== 'GET') {
        headers.set('Origin', cleanOrigin);
        headers.set('Content-Type', 'application/json');
      }
      if (key) headers.set('Idempotency-Key', key);
      const res = await http(
        new Request(`${cleanOrigin}${path}`, {
          method,
          headers,
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
      );
      const parsed = await readJsonSafe(res);
      return { res, ...parsed };
    };

    // 3. Starter grant + account snapshot + LG2 opaque publicId & zero auth UUIDs
    phase = 'lg2_starter_and_public_ids';
    const starter = await webCall('POST', '/api/v1/ledger/starter', { body: {}, key: `lg-st-${runTag}` });
    assertCheck(starter.res.status === 201, 'starter_grant_failed', { status: starter.res.status, code: starter.json?.error?.code });
    assertCheck(PUBLIC_ID_RE.test(starter.json?.publicId || ''), 'lg2_starter_public_id');
    assertCheck(!UUID_RE.test(starter.text), 'lg2_starter_zero_uuids');
    const traderPublicId = starter.json.publicId;

    const snapshot = await webCall('GET', '/api/v1/ledger/account');
    assertCheck(snapshot.res.status === 200, 'account_snapshot_failed', { status: snapshot.res.status });
    assertCheck(!UUID_RE.test(snapshot.text), 'lg2_account_zero_uuids');

    const rawProf = await webCall('GET', `/api/v1/ledger/market/profile/${syntheticUserId}`);
    assertCheck(rawProf.res.status === 404, 'lg2_raw_uuid_profile_rejected', { status: rawProf.res.status });

    const pubProf = await webCall('GET', `/api/v1/ledger/market/profile/${traderPublicId}`);
    assertCheck(pubProf.res.status === 200, 'lg2_public_profile_ok', { status: pubProf.res.status });
    assertCheck(!UUID_RE.test(pubProf.text), 'lg2_public_profile_zero_uuids');
    record('lg2_public_ids_and_zero_uuids');

    // 4. Decision 4 (c) daily claim (100 coins + 3 distinct base cards) + Decision 3 (b) 24 h account age
    phase = 'v070_daily_claim_and_account_age';
    const claimStatus = await webCall('GET', '/api/v1/ledger/daily-claim');
    assertCheck(claimStatus.res.status === 200, 'daily_claim_status_ok', { status: claimStatus.res.status });
    assertCheck(claimStatus.json?.coins === DAILY_CLAIM_COINS, 'daily_claim_coins_100', { coins: claimStatus.json?.coins });
    assertCheck(claimStatus.json?.cardsPerClaim === DAILY_CLAIM_CARD_COUNT, 'daily_claim_cards_3', { cards: claimStatus.json?.cardsPerClaim });

    const claim = await webCall('POST', '/api/v1/ledger/daily-claim', { body: {}, key: `lg-claim-${runTag}` });
    assertCheck(claim.res.status === 201, 'daily_claim_post_ok', { status: claim.res.status, code: claim.json?.error?.code });
    assertCheck(claim.json?.coins === DAILY_CLAIM_COINS && claim.json?.cards?.length === DAILY_CLAIM_CARD_COUNT, 'daily_claim_receipt_shape');
    assertCheck(!UUID_RE.test(claim.text), 'lg2_daily_claim_zero_uuids');

    // LG2: scan Card Passport route for zero auth/internal UUIDs.
    const passport = await webCall('GET', `/api/v1/ledger/market/assets/${claim.json.cards[0].assetId}/passport`);
    assertCheck(passport.res.status === 200, 'lg2_passport_ok', { status: passport.res.status });
    assertCheck(!UUID_RE.test(passport.text), 'lg2_passport_zero_uuids');
    record('lg2_passport_zero_uuids');

    const claimDup = await webCall('POST', '/api/v1/ledger/daily-claim', { body: {}, key: `lg-claim-dup-${runTag}` });
    assertCheck(claimDup.res.status === 409 && claimDup.json?.error?.code === 'DAILY_CLAIM_ALREADY_TAKEN', 'daily_claim_second_refused', {
      status: claimDup.res.status,
      code: claimDup.json?.error?.code,
    });

    const tooNewList = await webCall('POST', '/api/v1/ledger/market/listings', {
      body: { assetId: claim.json.cards[0].assetId, priceCoins: 50, note: 'fair-swap' },
      key: `lg-age-${runTag}`,
    });
    assertCheck(
      tooNewList.res.status === 403 && tooNewList.json?.error?.code === 'TRADE_ACCOUNT_TOO_NEW',
      'decision3_account_age_enforced',
      { status: tooNewList.res.status, code: tooNewList.json?.error?.code },
    );
    assertCheck(Number(tooNewList.res.headers.get('retry-after')) > 0, 'decision3_retry_after_header');
    record('v070_daily_claim_and_account_age');

    // 5. LG4 (client battle / legacy listings removed; matches disabled) & LG7/LG8/C17 (wallet/seal disabled)
    phase = 'lg4_lg7_lg8_disabled_routes';
    const battle404 = await webCall('POST', `/api/v1/ledger/market/assets/${claim.json.cards[0].assetId}/battle`, {
      body: { won: true },
      key: `lg4-b-${runTag}`,
    });
    assertCheck(battle404.res.status === 404, 'lg4_client_battle_removed', { status: battle404.res.status });
    const legacyList404 = await webCall('POST', '/api/v1/ledger/listings', {
      body: { assetId: claim.json.cards[0].assetId, priceCoins: 50 },
      key: `lg4-l-${runTag}`,
    });
    assertCheck(legacyList404.res.status === 404, 'lg4_legacy_listings_removed', { status: legacyList404.res.status });
    const matchesOff = await webCall('POST', '/api/v1/ledger/matches', { body: {}, key: `lg4-m-${runTag}` });
    assertCheck(matchesOff.res.status === 503 && matchesOff.json?.error?.code === 'MATCHES_DISABLED', 'matches_default_off', {
      status: matchesOff.res.status,
      code: matchesOff.json?.error?.code,
    });
    for (const path of ['/api/v1/ledger/wallet/challenge', '/api/v1/ledger/wallet/link', '/api/v1/ledger/seal']) {
      const res = await webCall('POST', path, { body: {}, key: `c17-${path}-${runTag}` });
      assertCheck(res.res.status === 503 && res.json?.error?.code === 'WALLET_SEAL_DISABLED', 'lg7_lg8_wallet_seal_off', {
        path,
        status: res.res.status,
        code: res.json?.error?.code,
      });
    }
    record('lg4_lg7_lg8_disabled_routes');

    // 6. LG9: Workers polling route works & SSE stream answers 501 SSE_NOT_SUPPORTED
    phase = 'lg9_polling_events_and_no_sse';
    const poll = await webCall('GET', '/api/v1/ledger/market/events?after=0');
    assertCheck(poll.res.status === 200, 'lg9_events_poll_status', { status: poll.res.status });
    assertCheck(Array.isArray(poll.json?.events), 'lg9_events_array');
    assertCheck(typeof poll.json?.cursor === 'string' && /^\d+$/.test(poll.json.cursor), 'lg9_events_cursor');
    assertCheck(Number.isInteger(poll.json?.retryAfterSeconds) && poll.json.retryAfterSeconds > 0, 'lg9_events_retry_after');
    assertCheck(!UUID_RE.test(poll.text), 'lg2_events_zero_uuids');

    const badCursor = await webCall('GET', '/api/v1/ledger/market/events?after=not-a-cursor');
    assertCheck(badCursor.res.status === 400 && badCursor.json?.error?.code === 'INVALID_CURSOR', 'lg9_bad_cursor_400');

    const sseRes = await webCall('GET', '/api/v1/ledger/market/stream');
    assertCheck(sseRes.res.status === 501 && sseRes.json?.error?.code === 'SSE_NOT_SUPPORTED', 'lg9_workers_no_sse', {
      status: sseRes.res.status,
      code: sseRes.json?.error?.code,
    });
    record('lg9_polling_events_and_no_sse');

    // 7. LG11: Apple 1.2 UGC preset-only enforcement + report endpoint
    phase = 'lg11_ugc_presets_and_reports';
    const badBio = await webCall('POST', '/api/v1/ledger/market/profile', { body: { bio: 'DM me free text' } });
    assertCheck(badBio.res.status === 400 && badBio.json?.error?.code === 'FREE_TEXT_DISABLED', 'lg11_free_bio_rejected');
    const badHandle = await webCall('POST', '/api/v1/ledger/market/profile', { body: { handle: 'CustomHandle99' } });
    assertCheck(badHandle.res.status === 400 && badHandle.json?.error?.code === 'INVALID_TRADER_HANDLE', 'lg11_free_handle_rejected');
    const okProfile = await webCall('POST', '/api/v1/ledger/market/profile', {
      body: { handle: PRESET_TRADER_HANDLES[0], bio: 'craft-collector', platform: 'steam' },
    });
    assertCheck(okProfile.res.status === 200 && okProfile.json?.platform === 'web', 'lg3_web_platform_derived');

    const reportRes = await webCall('POST', '/api/v1/ledger/market/reports', {
      body: { targetPublicId: traderPublicId, reason: 'spam' },
    });
    assertCheck(reportRes.res.status === 201 && /^ms-rep-/.test(reportRes.json?.reportId || ''), 'lg11_ugc_report_created');

    const blocksList = await webCall('GET', '/api/v1/ledger/market/blocks');
    assertCheck(blocksList.res.status === 200 && Array.isArray(blocksList.json?.blockedPublicIds), 'lg11_blocks_list_ok', {
      status: blocksList.res.status,
    });
    assertCheck(!UUID_RE.test(blocksList.text), 'lg2_blocks_zero_uuids');
    const selfBlock = await webCall('POST', '/api/v1/ledger/market/blocks', {
      body: { targetPublicId: traderPublicId },
    });
    assertCheck(selfBlock.res.status === 400 && selfBlock.json?.error?.code === 'SELF_BLOCK_FORBIDDEN', 'lg11_self_block_rejected', {
      status: selfBlock.res.status,
      code: selfBlock.json?.error?.code,
    });
    record('lg11_ugc_presets_and_reports');

    // 8. LG3: Native channel platform derivation (when NATIVE_SESSION_KEYS is supplied)
    if (String(nativeSessionKeys || '').trim()) {
      phase = 'lg3_native_platform';
      const sealed = await sealNativeEnvelope(nativeSessionKeys, nativeSessionKid, {
        a: accessToken,
        r: refreshToken,
        u: syntheticUserId,
        p: 'ios',
        dk: null,
        bk: null,
      });
      const nativeProfRes = await http(
        new Request(`${cleanOrigin}/api/native/v1/ledger/market/profile`, {
          method: 'POST',
          headers: {
            Origin: DEFAULT_IOS_ORIGIN,
            Authorization: `Mythseal ${sealed.envelope}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ bio: 'craft-collector', platform: 'steam' }),
        }),
      );
      const nativeProf = await readJsonSafe(nativeProfRes);
      assertCheck(
        nativeProfRes.status === 200 && nativeProf.json?.platform === 'ios',
        'lg3_native_platform_derived',
        { status: nativeProfRes.status, platform: nativeProf.json?.platform },
      );
      record('lg3_native_platform');
    } else {
      record('lg3_native_platform_skipped_no_keys');
    }

    // 9. LG6: Authenticated economy conservation audit
    phase = 'lg6_authenticated_audit';
    const authHealth = await webCall('GET', '/api/v1/ledger/market/beta-health');
    assertCheck(
      authHealth.res.status === 200 &&
        authHealth.json?.ok === true &&
        authHealth.json?.economy?.ledgerBalanced === true &&
        authHealth.json?.economy?.cardsConserved === true &&
        authHealth.json?.economy?.duplicateEscrowAssets === 0,
      'lg6_authenticated_audit',
      { status: authHealth.res.status, economy: authHealth.json?.economy },
    );
    record('lg6_authenticated_audit');

    // 10. LG1: Trader-safe deletion succeeds with coin/claim/report history and erases auth UUID from game_ledger.
    phase = 'lg1_trader_deletion';
    const cleanStepUpKey = String(stepUpKey || '').trim();
    if (cleanStepUpKey) {
      let sid = 'web-session';
      try {
        const parts = String(accessToken).split('.');
        if (parts.length === 3) {
          const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
          if (payload?.session_id) sid = String(payload.session_id);
        }
      } catch {
        // Fallback to default sid.
      }
      const requestId = `lg-gate-${randomUUID()}`;
      const { proof: stepUpProof } = await mintStepUpProof(cleanStepUpKey, {
        uid: syntheticUserId,
        sid,
        purpose: 'delete',
        platform: 'web',
        method: 'email_code',
      });
      const delHeaders = new Headers({
        Cookie: `${webCookie}; ${cookiePrefix}stepup=${stepUpProof}`,
        Origin: cleanOrigin,
        'Content-Type': 'application/json',
        'X-Mythseal-Account': syntheticUserId,
      });
      const delRes = await http(
        new Request(`${cleanOrigin}/api/v1/account/delete`, {
          method: 'POST',
          headers: delHeaders,
          body: JSON.stringify({ confirm: 'delete-account', d: requestId }),
        }),
      );
      const delParsed = await readJsonSafe(delRes);
      assertCheck(delRes.status === 200 && delParsed.json?.deleted === true, 'lg1_worker_delete_failed', {
        status: delRes.status,
        code: delParsed.json?.error?.code,
      });
      syntheticUserId = null;
      report.cleanup.syntheticUsersDeleted = 1;
      record('lg1_worker_trader_deletion');
    } else {
      const deleted = await adminClient.auth.admin.deleteUser(syntheticUserId);
      assertCheck(!deleted.error, 'lg1_admin_delete_failed');
      syntheticUserId = null;
      report.cleanup.syntheticUsersDeleted = 1;
      record('lg1_admin_trader_deletion');
    }

    const residualRows = await mgmtQuery(
      `SELECT
         (SELECT count(*)::int FROM auth.users WHERE email = '${email.replace(/'/g, "''")}') AS auth_left,
         (SELECT count(*)::int FROM game_ledger.accounts WHERE public_id = '${traderPublicId}') AS pub_left`,
    );
    const residual = Array.isArray(residualRows) ? residualRows[0] : null;
    assertCheck(Number(residual?.auth_left) === 0, 'lg1_auth_user_still_present', { residual });
    assertCheck(Number(residual?.pub_left) === 0, 'lg1_public_id_not_rotated', { residual });
    report.cleanup.verified = true;
    record('lg1_pseudonymized_and_cleaned');

    report.passed = true;
    return report;
  } catch (error) {
    report.passed = false;
    report.failure =
      error instanceof GateCheckError
        ? { check: error.check, phase, ...error.details }
        : { check: 'unexpected_error', phase, message: error?.message || String(error) };
    return report;
  } finally {
    if (adminClient && syntheticUserId) {
      try {
        await adminClient.auth.admin.deleteUser(syntheticUserId);
        report.cleanup.syntheticUsersDeleted += 1;
      } catch {
        // Best-effort cleanup.
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      mode: { type: 'string', default: 'public' },
      origin: { type: 'string', default: DEFAULT_STAGING_ORIGIN },
      'allow-local': { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  const mode = values.mode;
  let report;
  if (mode === 'public') {
    report = await runPublicTradingGateSmoke({
      origin: values.origin,
      allowLocal: values['allow-local'],
      healthToken: process.env.MARKET_BETA_HEALTH_TOKEN || '',
    });
  } else if (mode === 'full') {
    report = await runFullTradingGateSmoke({
      origin: values.origin,
      projectRef: process.env.MYTHSEAL_STAGING_PROJECT_REF || '',
      managementToken: process.env.MYTHSEAL_MANAGEMENT_TOKEN || '',
      healthToken: process.env.MARKET_BETA_HEALTH_TOKEN || '',
      nativeSessionKeys: process.env.NATIVE_SESSION_KEYS || '',
      nativeSessionKid: process.env.NATIVE_SESSION_KID || 'stg-1',
      stepUpKey: process.env.MYTHSEAL_STAGING_STEPUP_KEY || '',
      allowLocal: values['allow-local'],
    });
  } else {
    console.error(`Unknown --mode ${JSON.stringify(mode)}; use "public" or "full".`);
    process.exit(2);
  }
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
