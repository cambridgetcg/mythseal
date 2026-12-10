import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAccountHandler } from '../server/account-api.mjs';
import { createInMemoryAuthGuardNamespace } from '../server/auth-guard.mjs';
import { base64UrlEncode } from '../server/auth-proofs.mjs';
import {
  runDeploy,
  requiredSecretsForConfig,
  STAGING_TARGETS,
  PRODUCTION_TARGETS,
  stampStagingNoIndexHeaders,
} from '../tools/deploy.mjs';
import {
  ACCEPTED_STAGING_ADVISOR_LINTS,
  advisorLintKey,
  isStagingHookRefusal,
  runFullStagingSmoke,
  runPublicStagingSmoke,
  stagingAuthConfigProblems,
  unexpectedAdvisorLints,
} from '../tools/staging-smoke.mjs';
import { readProductionConfig } from '../tools/supabase-guard.mjs';

const ROOT = new URL('../', import.meta.url);
const ACCOUNT_ID = 'cf4198e651bf3009877d49f688c9d88e';

async function stagingFixture(t, stagingConfigOverride = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'mythseal-staging-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prodConfig = JSON.parse(await readFile(new URL('wrangler.jsonc', ROOT), 'utf8'));
  const baseStaging = JSON.parse(await readFile(new URL('wrangler.staging.jsonc', ROOT), 'utf8'));
  await writeFile(join(dir, 'wrangler.jsonc'), JSON.stringify(prodConfig, null, 2));
  await writeFile(join(dir, 'wrangler.staging.jsonc'), JSON.stringify({
    ...baseStaging,
    ...stagingConfigOverride,
    vars: { ...baseStaging.vars, ...(stagingConfigOverride.vars ?? {}) },
  }, null, 2));
  await mkdir(join(dir, 'dist'), { recursive: true });
  await writeFile(join(dir, 'dist', '_headers'), '/*\n  X-Content-Type-Options: nosniff\n');
  await writeFile(join(dir, 'dist', 'release.json'), JSON.stringify({ schemaVersion: 1, hostingHeadersSHA256: 'old' }) + '\n');
  return dir;
}

test('Phase 1 §6.1a: wrangler.staging.jsonc defines isolated Worker, domain, flags, and +10 rate limiters', async () => {
  const staging = JSON.parse(await readFile(new URL('wrangler.staging.jsonc', ROOT), 'utf8'));
  const prod = readProductionConfig();

  assert.equal(staging.name, 'mythseal-staging');
  assert.equal(staging.main, 'server/account-api.mjs');
  assert.equal(staging.account_id, ACCOUNT_ID);
  assert.equal(staging.workers_dev, false);
  assert.equal(staging.preview_urls, false);
  assert.deepEqual(staging.routes, [{ pattern: 'staging.mythseal.com', custom_domain: true }]);

  assert.equal(staging.vars.APP_ORIGIN, 'https://staging.mythseal.com');
  assert.equal(staging.vars.OTP_ENABLED, 'true');
  assert.equal(staging.vars.JOURNEY_V3_ENABLED, 'true');
  assert.equal(staging.vars.JOURNEY_V2_ENABLED, 'false');
  assert.equal(staging.vars.ACCOUNT_CONTROLS_ENABLED, 'true');
  assert.equal(staging.vars.SESSION_REGISTRY_ENABLED, 'true');
  assert.equal(staging.vars.NATIVE_ENABLED, 'true');
  assert.equal(staging.vars.NATIVE_ORIGINS, 'capacitor://localhost,https://localhost');
  assert.equal(staging.vars.NATIVE_SESSION_KID, 'stg-1');
  assert.equal(staging.vars.AUTH_GUARD_PLAN, 'free');
  assert.equal(staging.vars.ALLOW_INSECURE_LOCAL_AUTH, undefined);
  assert.equal(staging.vars.SUPABASE_URL.includes(prod.ref), false);

  assert.deepEqual(staging.durable_objects, {
    bindings: [{ name: 'AUTH_GUARD', class_name: 'AuthGuard' }],
  });
  assert.deepEqual(staging.migrations, [
    { tag: 'v1', new_sqlite_classes: ['AuthGuard'] },
  ]);
  assert.deepEqual(staging.services, [
    { binding: 'MAILER', service: 'mythseal-mailer-staging' },
  ]);
  const hasRealHyperdrive =
    Array.isArray(staging.hyperdrive) &&
    staging.hyperdrive.length === 1 &&
    staging.hyperdrive[0]?.binding === 'HYPERDRIVE' &&
    /^[0-9a-f]{32}$/i.test(staging.hyperdrive[0]?.id ?? '');
  assert.ok(
    staging.hyperdrive === undefined || hasRealHyperdrive,
    'wrangler.staging.jsonc must omit hyperdrive or bind HYPERDRIVE to a real 32-hex id',
  );
  if (staging.vars.MARKET_BETA_ENABLED === 'true') {
    assert.ok(hasRealHyperdrive, 'MARKET_BETA_ENABLED "true" requires a real 32-hex HYPERDRIVE id');
  } else {
    assert.equal(staging.vars.MARKET_BETA_ENABLED, 'false');
  }

  const byName = Object.fromEntries(staging.ratelimits.map(r => [r.name, r.namespace_id]));
  assert.deepEqual(byName, {
    AUTH_OTP_IP: '26092111',
    BACKUP_RATE_LIMIT: '26092112',
    AUTH_VERIFY_IP: '26092113',
    ACCOUNT_SENSITIVE: '26092114',
    PUBLIC_IP: '26092115',
  });
});

test('Phase 1 §6.1a: deploy:staging dry-run targets only mythseal-staging and stamps X-Robots-Tag: noindex', async t => {
  const dir = await stagingFixture(t);
  const calls = [];
  const release = { clientVersion: '0.6.1', gitCommit: 'c'.repeat(40), hostingHeadersSHA256: 'old' };

  const result = await runDeploy({
    args: ['--staging', '--dry-run'],
    root: dir,
    env: { PATH: '/shared/tools' },
    log: () => {},
    buildProject: async () => release,
    execute(command, args) {
      const cli = command === 'git' ? args : args.slice(1);
      calls.push(cli);
      if (cli[0] === '--version') return '4.136.1';
      return '';
    },
  });

  assert.equal(result.dryRun, true);
  assert.equal(result.staging, true);
  assert.equal(calls.filter(cli => cli[0] === 'deploy').length, 1);
  assert.equal(calls.find(cli => cli[0] === 'deploy')[2], 'wrangler.staging.jsonc');

  const stamped = await readFile(join(dir, 'dist', '_headers'), 'utf8');
  assert.match(stamped, /X-Robots-Tag:\s*noindex/);
  const updatedRelease = JSON.parse(await readFile(join(dir, 'dist', 'release.json'), 'utf8'));
  assert.equal(updatedRelease.hostingHeadersSHA256, release.hostingHeadersSHA256);
  assert.notEqual(updatedRelease.hostingHeadersSHA256, 'old');

  // Idempotent second stamp does not duplicate header.
  await stampStagingNoIndexHeaders(dir);
  const twice = await readFile(join(dir, 'dist', '_headers'), 'utf8');
  assert.equal(twice.match(/X-Robots-Tag:/g).length, 1);
});

test('Phase 1 §6.1a: deploy:staging refuses production names, production ref, placeholder URL, and local auth override', async t => {
  const prod = readProductionConfig();
  const baseOpts = {
    env: { PATH: '/shared/tools' },
    log: () => {},
    buildProject: async () => ({ clientVersion: '0.6.1', gitCommit: 'd'.repeat(40) }),
    execute: () => '4.136.1',
  };

  for (const prodName of ['mythseal', 'mythseal-www']) {
    const dir = await stagingFixture(t, { name: prodName });
    await assert.rejects(runDeploy({ ...baseOpts, root: dir, args: ['--staging', '--dry-run'] }), /refuses production Worker name/);
  }

  const prodRefDir = await stagingFixture(t, { vars: { SUPABASE_URL: prod.supabaseUrl } });
  await assert.rejects(runDeploy({ ...baseOpts, root: prodRefDir, args: ['--staging', '--dry-run'] }), /production Supabase project/);

  const prodOriginDir = await stagingFixture(t, { vars: { APP_ORIGIN: prod.appOrigin } });
  await assert.rejects(runDeploy({ ...baseOpts, root: prodOriginDir, args: ['--staging', '--dry-run'] }), /production APP_ORIGIN/);

  const localAuthDir = await stagingFixture(t, { vars: { ALLOW_INSECURE_LOCAL_AUTH: 'true' } });
  await assert.rejects(runDeploy({ ...baseOpts, root: localAuthDir, args: ['--staging', '--dry-run'] }), /ALLOW_INSECURE_LOCAL_AUTH/);

  // Real staging deploy refuses placeholder SUPABASE_URL before any provider call.
  const placeholderDir = await stagingFixture(t, { vars: { SUPABASE_URL: 'https://staging-unconfigured.supabase.co' } });
  await assert.rejects(runDeploy({ ...baseOpts, root: placeholderDir, args: ['--staging'] }), /placeholder SUPABASE_URL/);

  // §6.5 secret preflight: refuses missing NATIVE_SESSION_KID/NATIVE_ORIGINS when NATIVE_ENABLED=true.
  const badNativeVarsDir = await stagingFixture(t, { vars: { NATIVE_SESSION_KID: '' } });
  await assert.rejects(runDeploy({ ...baseOpts, root: badNativeVarsDir, args: ['--staging', '--dry-run'] }), /NATIVE_SESSION_KID/);

  // §6.5 secret preflight: real staging deploy refuses when required AUTH_GUARD / NATIVE secrets are absent
  // (succeeds without a HYPERDRIVE binding so first staging deploy works before Hyperdrive exists).
  const realDir = await stagingFixture(t, {
    vars: { SUPABASE_URL: 'https://staging0000000000001.supabase.co' },
  });
  await assert.rejects(
    runDeploy({
      ...baseOpts,
      root: realDir,
      args: ['--staging'],
      execute(command, args) {
        const cli = command === 'git' ? args : args.slice(1);
        if (command === 'git') return cli[0] === 'status' ? '' : 'd'.repeat(40);
        if (cli[0] === '--version') return '4.136.1';
        if (cli[0] === 'whoami') return JSON.stringify({ loggedIn: true, accounts: [{ id: ACCOUNT_ID }] });
        if (cli[0] === 'secret') return JSON.stringify([{ name: 'SUPABASE_PUBLISHABLE_KEY', type: 'secret_text' }]);
        return '';
      },
    }),
    /EMAIL_HMAC_KEY, STEPUP_KEY, RPC_PROOF_KEY, NATIVE_SESSION_KEYS are missing/,
  );

  // Real staging deploy with valid non-prod ref and all 5 §6.5 staging secrets deploys ONLY wrangler.staging.jsonc.
  const allStagingSecrets = [
    'SUPABASE_PUBLISHABLE_KEY',
    'EMAIL_HMAC_KEY',
    'STEPUP_KEY',
    'RPC_PROOF_KEY',
    'NATIVE_SESSION_KEYS',
  ].map(name => ({ name, type: 'secret_text' }));
  const writes = [];
  await runDeploy({
    ...baseOpts,
    root: realDir,
    args: ['--staging'],
    execute(command, args) {
      const cli = command === 'git' ? args : args.slice(1);
      if (command === 'git') return cli[0] === 'status' ? '' : 'd'.repeat(40);
      if (cli[0] === '--version') return '4.136.1';
      if (cli[0] === 'whoami') return JSON.stringify({ loggedIn: true, accounts: [{ id: ACCOUNT_ID }] });
      if (cli[0] === 'secret') return JSON.stringify(allStagingSecrets);
      if (cli[0] === 'deploy' && !cli.includes('--dry-run')) writes.push(cli[cli.indexOf('--config') + 1]);
      return '';
    },
  });
  assert.deepEqual(writes, ['wrangler.staging.jsonc']);
  assert.deepEqual(STAGING_TARGETS.map(x => x.name), ['mythseal-staging']);
  assert.deepEqual(PRODUCTION_TARGETS.map(x => x.name), ['mythseal', 'mythseal-www']);

  const prodConfig = JSON.parse(await readFile(new URL('wrangler.jsonc', ROOT), 'utf8'));
  const stgConfig = JSON.parse(await readFile(new URL('wrangler.staging.jsonc', ROOT), 'utf8'));
  assert.deepEqual(requiredSecretsForConfig(prodConfig), ['SUPABASE_PUBLISHABLE_KEY']);
  assert.deepEqual(requiredSecretsForConfig(stgConfig), [
    'SUPABASE_PUBLISHABLE_KEY',
    'EMAIL_HMAC_KEY',
    'STEPUP_KEY',
    'RPC_PROOF_KEY',
    'NATIVE_SESSION_KEYS',
  ]);
});

test('Phase 1 §6.1a: supabase/staging/before-user-created.sql lives outside migrations and restricts execute to supabase_auth_admin', async () => {
  const sql = await readFile(new URL('supabase/staging/before-user-created.sql', ROOT), 'utf8');
  assert.match(sql, /create schema if not exists staging_gate/i);
  assert.match(sql, /create table if not exists staging_gate\.allowed_emails/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /create or replace function staging_gate\.allowed_email/i);
  assert.match(sql, /create or replace function staging_gate\.before_user_created/i);
  assert.match(sql, /revoke all on function staging_gate\.before_user_created\(jsonb\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function staging_gate\.before_user_created\(jsonb\) to supabase_auth_admin/i);

  const pkg = JSON.parse(await readFile(new URL('package.json', ROOT), 'utf8'));
  assert.equal(pkg.scripts['deploy:staging'], 'node tools/deploy.mjs --staging');

  const runbook = await readFile(new URL('docs/STAGING-RUNBOOK.md', ROOT), 'utf8');
  assert.match(runbook, /(?:supabase-safe\.mjs|npm run supabase --) db push/);
  assert.match(runbook, /mythseal-mailer-staging/);
  assert.match(runbook, /wrangler logout && npx supabase logout/);
  assert.match(runbook, /staging-smoke\.mjs/);
});

function makeSmokeJwt(sub, sessionId, expSeconds = Math.floor(Date.now() / 1000) + 3600) {
  const h = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = base64UrlEncode(JSON.stringify({ sub, session_id: sessionId, exp: expSeconds }));
  return `${h}.${p}.sig`;
}

const claimsOf = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
const STAGING_REF = 'stg00000000000000001';
const STAGING_ORIGIN = 'https://staging.mythseal.com';
const NATIVE_KEYS = JSON.stringify({ 'stg-1': '11'.repeat(32) });
const STEPUP_KEY = 'cd'.repeat(32);
const MANAGEMENT_TOKEN = 'sbp_01234567890123456789012345678901';

/** In-process staging: the real Worker handler over a mock Supabase, plus a mock Management API. */
function stagingHarness(overrides = {}) {
  const userId = '11111111-2222-4333-8444-555555555555';
  const state = {
    v3Backup: null,
    v3Revision: 0,
    shelf: new Map(),
    shelfSeq: 1,
    users: new Map(),
    sessionSeq: 0,
    registry: new Set(),
    authSessions: new Set(),
    receipts: new Map(),
    managementPaths: [],
  };
  const mockSupabaseClient = () => {
    let current = null;
    return {
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        setSession: async ({ access_token, refresh_token }) => {
          current = claimsOf(access_token).session_id;
          return { data: { session: { access_token, refresh_token } }, error: null };
        },
        getUser: async () => (state.users.has(userId)
          ? {
            data: {
              user: {
                id: userId,
                email: state.users.get(userId).email,
                created_at: '2026-01-01T00:00:00Z',
                last_sign_in_at: '2026-12-04T12:00:00Z',
              },
            },
            error: null,
          }
          : { data: { user: null }, error: { status: 401, message: 'user not found' } }),
        signInWithOtp: async () => overrides.otpResult ?? ({
          data: null,
          error: { status: 403, message: 'Sign-ups on staging are restricted to allowlisted testers.' },
        }),
        signInWithPassword: async ({ email }) => {
          const entry = [...state.users.values()].find(u => u.email === email);
          if (!entry) return { data: null, error: { status: 400, message: 'invalid' } };
          state.sessionSeq += 1;
          const sessionId = `aaaaaaaa-bbbb-4ccc-8ddd-${String(state.sessionSeq).padStart(12, '0')}`;
          state.authSessions.add(sessionId);
          current = sessionId;
          return {
            data: {
              user: { id: entry.id, email: entry.email },
              session: { access_token: makeSmokeJwt(entry.id, sessionId), refresh_token: `rt-${sessionId}` },
            },
            error: null,
          };
        },
        admin: {
          createUser: async ({ email }) => {
            state.users.set(userId, { id: userId, email });
            return { data: { user: { id: userId, email } }, error: null };
          },
          deleteUser: async id => {
            state.users.delete(id);
            state.v3Backup = null;
            return { data: {}, error: null };
          },
        },
      },
      rpc: async (name, params = {}) => {
        if (name === 'mythseal_health') return { data: { ok: true }, error: null };
        if (name === 'mythseal_deletion_status') {
          const receipt = state.receipts.get(params.p_request_hash) ?? null;
          return { data: { completed: Boolean(receipt), receipt }, error: null };
        }
        if (name === 'mythseal_backup_v3_replace' || name === 'mythseal_backup_v3_write') {
          if (params.p_expected_revision !== state.v3Revision) {
            return { data: null, error: { code: 'PT409', message: 'conflict' } };
          }
          state.v3Revision += 1;
          state.v3Backup = {
            revision: state.v3Revision,
            updatedAt: '2026-12-04T12:00:00.000Z',
            snapshot: params.p_snapshot,
          };
          return { data: state.v3Backup, error: null };
        }
        if (name === 'mythseal_backup_read') return { data: null, error: null };
        if (name === 'mythseal_backup_v3_read') return { data: state.v3Backup, error: null };
        if (name === 'mythseal_backup_formats') return { data: state.v3Backup ? [3] : [], error: null };
        if (name === 'mythseal_shelf_put') {
          const id = state.shelfSeq++;
          const item = {
            id,
            format: params.p_format,
            bytes: JSON.stringify(params.p_snapshot).length,
            reason: params.p_reason,
            writerCode: 'web-smoke',
            shelvedAt: '2026-12-04T12:00:00.000Z',
            expiresAt: '2027-01-03T12:00:00.000Z',
            snapshot: params.p_snapshot,
          };
          state.shelf.set(id, item);
          return { data: { id, expiresAt: item.expiresAt }, error: null };
        }
        if (name === 'mythseal_shelf_list') {
          const items = [...state.shelf.values()].map(({ snapshot: _s, ...meta }) => meta);
          return { data: { items, used: items.length, max: 3 }, error: null };
        }
        if (name === 'mythseal_shelf_delete') {
          state.shelf.delete(params.p_id);
          return { data: { deleted: true }, error: null };
        }
        if (name === 'mythseal_session_touch') {
          state.registry.add(current);
          return { data: { revoked: false }, error: null };
        }
        if (name === 'mythseal_session_list') {
          return {
            data: { sessions: [...state.registry].map(id => ({ id, platform: 'web', device: 'web-smoke', current: id === current })) },
            error: null,
          };
        }
        if (name === 'mythseal_session_revoke') {
          if (!state.registry.has(params.p_session_id)) return { data: null, error: { code: 'PT404', message: 'Session not found' } };
          state.registry.delete(params.p_session_id);
          if (overrides.revokePending) return { data: { revoked: true, pending: true }, error: null };
          state.authSessions.delete(params.p_session_id);
          return { data: { revoked: true, pending: false }, error: null };
        }
        if (name === 'mythseal_account_delete') {
          if (overrides.deleteError) return { data: null, error: overrides.deleteError };
          if (!/^rp1\./.test(params.p_proof || '') || !/^[a-f0-9]{64}$/.test(params.p_request_hash || '')) {
            return { data: null, error: { code: '42501', message: 'Step-up proof required' } };
          }
          const receipt = '99999999-8888-4777-8666-555555555555';
          state.receipts.set(params.p_request_hash, receipt);
          state.users.delete(userId);
          state.v3Backup = null;
          return { data: { deleted: true, receipt }, error: null };
        }
        return { data: null, error: { code: '42883', message: `Unhandled RPC ${name}` } };
      },
    };
  };

  const workerHandler = createAccountHandler({ createClient: mockSupabaseClient });
  const passLimiter = { limit: async () => ({ success: true }) };
  const guardNamespace = createInMemoryAuthGuardNamespace({ AUTH_GUARD_PLAN: 'pro' });
  const workerEnv = {
    APP_ORIGIN: STAGING_ORIGIN,
    SUPABASE_URL: `https://${STAGING_REF}.supabase.co`,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    JOURNEY_V2_ENABLED: 'false',
    ACCOUNT_CONTROLS_ENABLED: 'true',
    SESSION_REGISTRY_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: 'capacitor://localhost,https://localhost',
    NATIVE_SESSION_KID: 'stg-1',
    NATIVE_SESSION_KEYS: NATIVE_KEYS,
    AUTH_GUARD: guardNamespace,
    EMAIL_HMAC_KEY: 'ef'.repeat(32),
    STEPUP_KEY,
    RPC_PROOF_KEY: '12'.repeat(32),
    ERASURE_LIST: { put: async () => {} },
    // Staging binds the route-less mailer; the smoke mints its own step-up proof, so nothing is sent.
    MAILER: { fetch: async () => Response.json({ ok: true }) },
    AUTH_OTP_IP: passLimiter,
    AUTH_VERIFY_IP: passLimiter,
    BACKUP_RATE_LIMIT: passLimiter,
    ACCOUNT_SENSITIVE: passLimiter,
    PUBLIC_IP: passLimiter,
  };
  for (const name of overrides.unbind ?? []) delete workerEnv[name];

  const acceptedLints = Object.keys(ACCEPTED_STAGING_ADVISOR_LINTS).map(key => {
    const [name, object] = key.split(':');
    const [schema, objectName] = object.split('.');
    return { name, level: 'WARN', metadata: { schema, name: objectName }, cache_key: 'opaque', description: 'text' };
  });
  const authConfig = {
    mailer_otp_length: 6,
    mailer_otp_exp: 600,
    site_url: STAGING_ORIGIN,
    smtp_host: 'smtp.example.invalid',
    smtp_admin_email: 'noreply@staging.example.invalid',
    mailer_templates_magic_link_content: '<p>{{ .Token }}</p>',
    mailer_templates_confirmation_content: '<p>{{ .Token }}</p>',
    hook_before_user_created_enabled: true,
    hook_before_user_created_uri: 'pg-functions://postgres/staging_gate/before_user_created',
    ...overrides.authConfig,
  };
  const json = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const fetchImpl = async input => {
    const req = input instanceof Request ? input : new Request(input);
    const url = new URL(req.url);
    if (url.hostname === 'api.supabase.com') {
      state.managementPaths.push(`${url.pathname}${url.search}`);
      if (url.pathname.endsWith('/api-keys')) {
        return json(overrides.apiKeys ?? [
          { name: 'anon', type: 'legacy', api_key: null },
          { type: 'publishable', api_key: 'sb_publishable_staging_test' },
          { type: 'secret', api_key: url.searchParams.get('reveal') === 'true' ? 'sb_secret_staging_test_value' : null },
        ]);
      }
      if (url.pathname.endsWith('/config/auth')) return json(authConfig);
      if (url.pathname.endsWith('/advisors/security')) return json({ lints: [...acceptedLints, ...(overrides.extraLints ?? [])] });
      if (url.pathname.endsWith('/database/query')) {
        const { query } = await req.json();
        if (/has_table_privilege/.test(query)) return json([{ users_delete: true, sessions_delete: true, vault_select: true, ...overrides.privileges }]);
        if (/from auth\.sessions where id/.test(query)) {
          const id = query.match(/'([0-9a-f-]{36})'/)[1];
          return json([{ remaining: state.authSessions.has(id) ? 1 : 0 }]);
        }
        return json([{ users_remaining: state.users.size, v1_remaining: 0, v3_remaining: state.v3Backup ? 1 : 0 }]);
      }
    }
    if (url.pathname === '/release.json') {
      return new Response(JSON.stringify({ clientVersion: '0.6.1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Robots-Tag': 'noindex' },
      });
    }
    // A Worker reply other than the one this checkout's Worker gives (for example the 503 a
    // newer Worker answers to an RPC 42501), keyed `<METHOD> <path>`.
    const injected = overrides.workerReplies?.[`${req.method} ${url.pathname}`];
    if (injected) return Response.json(injected.body, { status: injected.status });
    const headers = new Headers(req.headers);
    if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', '192.0.2.9');
    const response = await workerHandler(new Request(req, { headers }), workerEnv);
    if (overrides.accountFeatures && url.pathname === '/api/v1/account' && req.method === 'GET') {
      const body = JSON.stringify({ ...(await response.json()), accountFeatures: overrides.accountFeatures });
      return new Response(body, { status: response.status, headers: response.headers });
    }
    return response;
  };

  const run = (extra = {}) => runFullStagingSmoke({
    origin: STAGING_ORIGIN,
    projectRef: STAGING_REF,
    managementToken: MANAGEMENT_TOKEN,
    nativeSessionKeys: NATIVE_KEYS,
    nativeSessionKid: 'stg-1',
    stepUpKey: STEPUP_KEY,
    fetchImpl,
    createSupabaseClient: mockSupabaseClient,
    ...extra,
  });
  return { state, run, fetchImpl };
}

test('Phases 1–6 staging-smoke.mjs: refuses production ref/origin and passes public + full lifecycle in-process', async () => {
  const prod = readProductionConfig();
  let networkTouches = 0;
  const failFetch = async () => {
    networkTouches += 1;
    throw new Error('Must not issue network calls when refusing production target');
  };

  const refusedProdOrigin = await runPublicStagingSmoke({ origin: prod.appOrigin, fetchImpl: failFetch });
  assert.equal(refusedProdOrigin.passed, false);
  assert.equal(refusedProdOrigin.failure.check, 'production_origin_forbidden');
  assert.equal(networkTouches, 0);

  const refusedProdRef = await runFullStagingSmoke({
    origin: STAGING_ORIGIN,
    projectRef: prod.ref,
    managementToken: MANAGEMENT_TOKEN,
    fetchImpl: failFetch,
  });
  assert.equal(refusedProdRef.passed, false);
  assert.equal(refusedProdRef.failure.check, 'production_ref_forbidden');
  assert.equal(networkTouches, 0);

  const { state, run } = stagingHarness();
  const full = await run();
  assert.equal(full.passed, true, `Expected full staging smoke to pass, got: ${JSON.stringify(full)}`);
  for (const check of [
    'release_json_and_noindex', 'health_endpoint', 'native_preflight_ios', 'native_preflight_android',
    'native_preflight_evil_rejected', 'native_text_plain_csrf_rejected', 'native_unauth_error_cors',
    'auth_config_read_back', 'security_advisors_accepted', 'hosted_owner_privileges',
    'staging_allowlist_hook_blocks_unlisted', 'web_v3_round_trip_and_conflict', 'web_shelf_lifecycle',
    'web_sessions_and_export', 'native_envelope_and_i1_isolation', 'session_revoke_round_trip', 'deletion_round_trip',
  ]) {
    assert.equal(full.checks[check], true, check);
  }
  assert.equal(full.secretKeyKind, 'secret');
  assert.ok(state.managementPaths.some(path => /\/api-keys\?reveal=true$/.test(path)), 'keys are fetched with reveal=true (W5)');
  assert.equal(full.cleanup.verified, true);
  assert.equal(full.cleanup.syntheticUsersDeleted, 1);
  assert.equal(state.users.size, 0, 'the fixture was deleted through the Worker, not the admin API');
  assert.equal(state.receipts.size, 1);
  assert.ok(!JSON.stringify(full).includes('sb_secret_staging_test_value'));

  // Without the staging STEPUP_KEY the deletion round trip is skipped visibly and admin cleanup runs.
  const skipped = await stagingHarness().run({ stepUpKey: '' });
  assert.equal(skipped.passed, true, JSON.stringify(skipped));
  assert.equal(skipped.checks.deletion_round_trip_skipped_no_stepup_key, true);
  assert.equal(skipped.cleanup.syntheticUsersDeleted, 1);
});

test('S2/U2/D8/M7/W5: the full smoke fails on the specific gaps the config check found', async () => {
  const cases = [
    // S2: any other sign-up error (default mailer refusal, rate limit, wrong message) is not the hook.
    [{ otpResult: { data: null, error: { status: 400, message: 'Email address not authorized' } } }, 'staging_allowlist_hook_blocks_unlisted'],
    [{ otpResult: { data: null, error: { status: 429, message: 'Email rate limit exceeded' } } }, 'staging_allowlist_hook_blocks_unlisted'],
    [{ otpResult: { data: null, error: { status: 403, message: 'Sign-ups not allowed' } } }, 'staging_allowlist_hook_blocks_unlisted'],
    [{ authConfig: { hook_before_user_created_enabled: false } }, 'staging_allowlist_hook_enabled'],
    // U2/U3: today's staging values.
    [{ authConfig: { mailer_otp_length: 8 } }, 'auth_otp_length_6'],
    [{ authConfig: { mailer_otp_exp: 3600 } }, 'auth_otp_expiry_600'],
    [{ authConfig: { site_url: 'http://localhost:3000' } }, 'auth_site_url_staging'],
    [{ authConfig: { smtp_host: null } }, 'auth_custom_smtp_configured'],
    [{ authConfig: { mailer_templates_magic_link_content: '{{ .ConfirmationURL }}' } }, 'auth_templates_send_code'],
    // D8: a lint not on the accepted list.
    [{ extraLints: [{ name: 'anon_security_definer_function_executable', metadata: { schema: 'public', name: 'mythseal_new_rpc' } }] }, 'security_advisor_new_lints'],
    // M7: hosted privileges and the revoke fallback.
    [{ privileges: { sessions_delete: false } }, 'hosted_privilege_sessions_delete'],
    [{ revokePending: true }, 'session_revoke_not_pending'],
    [{ deleteError: { code: '42501', message: 'Step-up proof required' } }, 'deletion_refused_check_rpc_proof_key_and_vault'],
    // A Worker that reports deletion off refuses on purpose; the smoke names that, not the proof keys.
    [{ accountFeatures: { deletion: false, sessions: true, export: true, shelf: true, tradingPost: false } }, 'deletion_feature_off_on_worker'],
    // W5: a masked secret key with no legacy fallback.
    [{ apiKeys: [{ type: 'publishable', api_key: 'sb_publishable_staging_test' }, { type: 'secret', api_key: null }] }, 'project_secret_key_masked'],
  ];
  for (const [overrides, check] of cases) {
    const report = await stagingHarness(overrides).run();
    assert.equal(report.passed, false, JSON.stringify(overrides));
    assert.equal(report.failure.check, check, `${JSON.stringify(overrides)} -> ${JSON.stringify(report.failure)}`);
  }
  const lintReport = await stagingHarness({ extraLints: [{ name: 'x_lint', metadata: { schema: 'public', name: 'mythseal_new_rpc' } }] }).run();
  assert.deepEqual(lintReport.failure.lints, ['x_lint:public.mythseal_new_rpc']);
});

test('review D2/D4: the smoke reads the Worker error code and tells a proof-key refusal from other 503s', async () => {
  const deleteReply = (status, code) => ({ workerReplies: { 'POST /api/v1/account/delete': { status, body: { error: { code, message: 'text' } } } } });

  // A newer Worker answers the RPC's 42501 with 503 deletion_unavailable, not 403.
  const refused = await stagingHarness(deleteReply(503, 'deletion_unavailable')).run();
  assert.equal(refused.passed, false);
  assert.equal(refused.failure.check, 'deletion_refused_check_rpc_proof_key_and_vault', JSON.stringify(refused.failure));
  assert.equal(refused.failure.status, 503);
  assert.equal(refused.failure.code, 'deletion_unavailable');

  // The RPC's own 42501 through this checkout's Worker: 403 before review D4, 503
  // deletion_unavailable after it. Either way the hint applies.
  const rpc = await stagingHarness({ deleteError: { code: '42501', message: 'Step-up proof required' } }).run();
  assert.equal(rpc.failure.check, 'deletion_refused_check_rpc_proof_key_and_vault');
  assert.ok(rpc.failure.status === 403 || (rpc.failure.status === 503 && rpc.failure.code === 'deletion_unavailable'), JSON.stringify(rpc.failure));

  // Any other 503 is not blamed on the proof keys; the report names the Worker's code.
  const guardDown = await stagingHarness(deleteReply(503, 'guard_unavailable')).run();
  assert.equal(guardDown.failure.check, 'web_post_/api/v1/account/delete', JSON.stringify(guardDown.failure));
  assert.equal(guardDown.failure.status, 503);
  assert.equal(guardDown.failure.code, 'guard_unavailable');

  // Only a short code is copied; anything else in the body stays out of the report.
  const odd = await stagingHarness(deleteReply(500, 'Not A Code <script>')).run();
  assert.equal(odd.failure.check, 'web_post_/api/v1/account/delete');
  assert.equal(odd.failure.status, 500);
  assert.equal(Object.hasOwn(odd.failure, 'code'), false);
  assert.ok(!JSON.stringify(odd).includes('script'));

  // A Worker that reports deletion off is named before the delete is sent.
  const off = await stagingHarness({ accountFeatures: { deletion: false, sessions: true, export: true, shelf: true, tradingPost: false } }).run();
  assert.equal(off.failure.check, 'deletion_feature_off_on_worker');
  assert.deepEqual(off.failure.accountFeatures, { deletion: false, sessions: true, export: true, shelf: true, tradingPost: false });

  // Review D2 with no injection: a Worker without ERASURE_LIST. One that reports accountFeatures
  // (fix/account-server-sql) turns deletion off and the smoke names it; one that reports none
  // (main today) still deletes.
  const unbound = stagingHarness({ unbind: ['ERASURE_LIST'] });
  const signedOut = await (await unbound.fetchImpl(new Request(`${STAGING_ORIGIN}/api/v1/account`, { headers: { Accept: 'application/json' } }))).json();
  const unboundReport = await unbound.run();
  if (signedOut.accountFeatures) {
    assert.equal(signedOut.accountFeatures.deletion, false);
    assert.equal(unboundReport.failure?.check, 'deletion_feature_off_on_worker', JSON.stringify(unboundReport.failure));
  } else {
    assert.equal(unboundReport.passed, true, JSON.stringify(unboundReport.failure));
  }
});

/** Advisor keys the account migrations should raise: deny-all tables (RLS on, no policy) and
 * public security-definer functions granted to anon or authenticated. Comments are dropped first. */
function advisorKeysFromMigrations(sqlText) {
  const sql = sqlText.replace(/--[^\n]*/g, '');
  const definers = new Set();
  for (const [, name, header] of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(([\s\S]*?)\bas\s+\$/gi)) {
    if (/\bsecurity\s+definer\b/i.test(header)) definers.add(name);
  }
  const keys = new Set();
  for (const [, name, roles] of sql.matchAll(/grant\s+execute\s+on\s+function\s+public\.(\w+)\s*\([^)]*\)\s+to\s+([^;]+);/gi)) {
    if (!definers.has(name)) continue;
    for (const role of roles.split(',').map(value => value.trim().toLowerCase())) {
      if (role === 'anon' || role === 'authenticated') keys.add(`${role}_security_definer_function_executable:public.${name}`);
    }
  }
  const rls = [...sql.matchAll(/alter\s+table\s+(\w+\.\w+)\s+enable\s+row\s+level\s+security/gi)].map(match => match[1]);
  const policies = new Set([...sql.matchAll(/create\s+policy\s+\w+\s+on\s+(\w+\.\w+)/gi)].map(match => match[1]));
  for (const table of rls) if (!policies.has(table)) keys.add(`rls_enabled_no_policy:${table}`);
  return [...keys].sort();
}

test('D8: every deny-all table and definer grant in supabase/migrations is on the accepted advisor list', async () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
  const sql = (await Promise.all(files.map(name => readFile(new URL(name, dir), 'utf8')))).join('\n');
  const keys = advisorKeysFromMigrations(sql);
  assert.ok(keys.includes('rls_enabled_no_policy:private_account.sessions'), 'the parser finds the known deny-all tables');
  assert.ok(keys.includes('authenticated_security_definer_function_executable:public.mythseal_account_delete'), 'the parser finds the known definer grants');
  assert.ok(!keys.includes('rls_enabled_no_policy:private_backup.journeys_v3'), 'a table with a policy is not deny-all');
  assert.deepEqual(keys.filter(key => !Object.hasOwn(ACCEPTED_STAGING_ADVISOR_LINTS, key)), [],
    'a migration added a table or grant the advisor will report; review it and add it to ACCEPTED_STAGING_ADVISOR_LINTS');
  // The parser catches a new grant that is not on the list.
  assert.deepEqual(advisorKeysFromMigrations(`
    create or replace function public.mythseal_new_rpc() returns jsonb language sql security definer set search_path = '' as $$ select '{}'::jsonb $$;
    grant execute on function public.mythseal_new_rpc() to anon, authenticated;
    create or replace function public.mythseal_invoker() returns jsonb language sql as $$ select '{}'::jsonb $$;
    grant execute on function public.mythseal_invoker() to authenticated;
    create table private_account.new_table (id int);
    alter table private_account.new_table enable row level security;
  `), [
    'anon_security_definer_function_executable:public.mythseal_new_rpc',
    'authenticated_security_definer_function_executable:public.mythseal_new_rpc',
    'rls_enabled_no_policy:private_account.new_table',
  ]);
});

test('D8: the accepted advisor list holds the 29 lints seen on staging on 2026-12-04 and the 4 the 20261213* migrations add', () => {
  assert.equal(Object.keys(ACCEPTED_STAGING_ADVISOR_LINTS).length, 33);
  // Checked against the SQL: two deny-all tables and two authenticated-only definer functions.
  const expectedAfter20261213 = [
    'rls_enabled_no_policy:private_account.db_usage_limit',
    'rls_enabled_no_policy:private_account.purge_state',
    'authenticated_security_definer_function_executable:public.mythseal_purge_expired',
    'authenticated_security_definer_function_executable:public.mythseal_session_end',
  ];
  for (const key of expectedAfter20261213) assert.ok(Object.hasOwn(ACCEPTED_STAGING_ADVISOR_LINTS, key), key);
  // Neither new function is accepted for anon.
  for (const name of ['mythseal_purge_expired', 'mythseal_session_end']) {
    assert.deepEqual(unexpectedAdvisorLints([{ name: 'anon_security_definer_function_executable', metadata: { schema: 'public', name } }]),
      [`anon_security_definer_function_executable:public.${name}`]);
  }
  assert.deepEqual(unexpectedAdvisorLints([{ name: 'rls_enabled_no_policy', metadata: { schema: 'private_account', name: 'sessions', type: 'table' } }]), []);
  assert.deepEqual(unexpectedAdvisorLints([{ name: 'auth_leaked_password_protection', metadata: { type: 'auth', entity: 'Auth' } }]), ['auth_leaked_password_protection:Auth']);
  assert.equal(unexpectedAdvisorLints(undefined), null);
  assert.equal(advisorLintKey({ name: 'n', metadata: { schema: 's', name: 'o' } }), 'n:s.o');
  assert.equal(isStagingHookRefusal({ status: 403, message: 'Sign-ups on staging are restricted to allowlisted testers.' }), true);
  assert.equal(isStagingHookRefusal(null), false);
  assert.deepEqual(stagingAuthConfigProblems({
    mailer_otp_length: 8, mailer_otp_exp: 3600, site_url: 'http://localhost:3000', smtp_host: null,
    mailer_templates_magic_link_content: '{{ .ConfirmationURL }}', mailer_templates_confirmation_content: '{{ .ConfirmationURL }}',
    hook_before_user_created_enabled: false, hook_before_user_created_uri: null,
  }, { origin: STAGING_ORIGIN }), [
    'auth_otp_length_6', 'auth_otp_expiry_600', 'auth_site_url_staging', 'auth_custom_smtp_configured',
    'auth_templates_send_code', 'staging_allowlist_hook_enabled',
  ]);
});
