import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAccountHandler } from '../server/account-api.mjs';
import { base64UrlEncode } from '../server/auth-proofs.mjs';
import {
  runDeploy,
  requiredSecretsForConfig,
  STAGING_TARGETS,
  PRODUCTION_TARGETS,
  stampStagingNoIndexHeaders,
} from '../tools/deploy.mjs';
import { runFullStagingSmoke, runPublicStagingSmoke } from '../tools/staging-smoke.mjs';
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

  // §6.5 secret preflight: real staging deploy refuses when required AUTH_GUARD / NATIVE secrets are absent.
  const realDir = await stagingFixture(t, { vars: { SUPABASE_URL: 'https://staging0000000000001.supabase.co' } });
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
  assert.match(runbook, /supabase-safe\.mjs db push/);
  assert.match(runbook, /mythseal-mailer-staging/);
  assert.match(runbook, /wrangler logout && npx supabase logout/);
  assert.match(runbook, /staging-smoke\.mjs/);
});

function makeSmokeJwt(sub, expSeconds = Math.floor(Date.now() / 1000) + 3600) {
  const h = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = base64UrlEncode(JSON.stringify({ sub, sid: 'sid-smoke-1', exp: expSeconds }));
  return `${h}.${p}.sig`;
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
    origin: 'https://staging.mythseal.com',
    projectRef: prod.ref,
    managementToken: 'sbp_01234567890123456789012345678901',
    fetchImpl: failFetch,
  });
  assert.equal(refusedProdRef.passed, false);
  assert.equal(refusedProdRef.failure.check, 'production_ref_forbidden');
  assert.equal(networkTouches, 0);

  // Build an in-process staging Worker + mock Supabase backing store matching wrangler.staging.jsonc.
  const stagingRef = 'stg00000000000000001';
  const stagingOrigin = 'https://staging.mythseal.com';
  const nativeKeys = JSON.stringify({ 'stg-1': '11'.repeat(32) });
  const userId = '11111111-2222-4333-8444-555555555555';
  const accessToken = makeSmokeJwt(userId);
  const refreshToken = 'rt-smoke-1';
  const state = {
    v3Backup: null,
    v3Revision: 0,
    shelf: new Map(),
    shelfSeq: 1,
    users: new Map(),
  };

  const mockSupabaseClient = () => ({
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      setSession: async ({ access_token, refresh_token }) => ({
        data: { session: { access_token, refresh_token } },
        error: null,
      }),
      getUser: async () => ({
        data: {
          user: {
            id: userId,
            email: state.users.get(userId)?.email || 'smoke@example.invalid',
            created_at: '2026-01-01T00:00:00Z',
            last_sign_in_at: '2026-12-04T12:00:00Z',
          },
        },
        error: null,
      }),
      signInWithOtp: async () => ({ data: null, error: { status: 403, message: 'Sign-ups on staging are restricted.' } }),
      signInWithPassword: async ({ email }) => {
        const entry = [...state.users.values()].find(u => u.email === email);
        if (!entry) return { data: null, error: { status: 400, message: 'invalid' } };
        return {
          data: {
            user: { id: entry.id, email: entry.email },
            session: { access_token: accessToken, refresh_token: refreshToken },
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
      if (name === 'mythseal_deletion_status') return { data: { completed: false, receipt: null }, error: null };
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
      if (name === 'mythseal_backup_read') {
        return { data: null, error: null };
      }
      if (name === 'mythseal_backup_v3_read') {
        return { data: state.v3Backup, error: null };
      }
      if (name === 'mythseal_backup_formats') {
        return { data: state.v3Backup ? [3] : [], error: null };
      }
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
      if (name === 'mythseal_session_list') {
        return {
          data: { sessions: [{ sessionId: 'sid-smoke-1', platform: 'web', deviceCode: 'web-smoke', current: true }] },
          error: null,
        };
      }
      return { data: null, error: { code: '42883', message: `Unhandled RPC ${name}` } };
    },
  });

  const workerHandler = createAccountHandler({ createClient: mockSupabaseClient });
  const passLimiter = { limit: async () => ({ success: true }) };
  const workerEnv = {
    APP_ORIGIN: stagingOrigin,
    SUPABASE_URL: `https://${stagingRef}.supabase.co`,
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging_test',
    OTP_ENABLED: 'true',
    JOURNEY_V3_ENABLED: 'true',
    JOURNEY_V2_ENABLED: 'false',
    ACCOUNT_CONTROLS_ENABLED: 'true',
    SESSION_REGISTRY_ENABLED: 'true',
    NATIVE_ENABLED: 'true',
    NATIVE_ORIGINS: 'capacitor://localhost,https://localhost',
    NATIVE_SESSION_KID: 'stg-1',
    NATIVE_SESSION_KEYS: nativeKeys,
    AUTH_OTP_IP: passLimiter,
    AUTH_VERIFY_IP: passLimiter,
    BACKUP_RATE_LIMIT: passLimiter,
    ACCOUNT_SENSITIVE: passLimiter,
    PUBLIC_IP: passLimiter,
  };

  const inProcessFetch = async input => {
    const req = input instanceof Request ? input : new Request(input);
    const url = new URL(req.url);
    if (url.hostname === 'api.supabase.com') {
      if (url.pathname.endsWith('/api-keys')) {
        return new Response(JSON.stringify([
          { type: 'publishable', api_key: 'sb_publishable_staging_test' },
          { name: 'service_role', api_key: 'sb_secret_staging_test' },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname.endsWith('/database/query')) {
        return new Response(JSON.stringify([{
          users_remaining: state.users.size,
          v1_remaining: 0,
          v3_remaining: state.v3Backup ? 1 : 0,
        }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
    }
    if (url.pathname === '/release.json') {
      return new Response(JSON.stringify({ clientVersion: '0.6.1' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-Robots-Tag': 'noindex',
        },
      });
    }
    const headers = new Headers(req.headers);
    if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', '192.0.2.9');
    const cloned = new Request(req, { headers });
    return workerHandler(cloned, workerEnv);
  };

  const full = await runFullStagingSmoke({
    origin: stagingOrigin,
    projectRef: stagingRef,
    managementToken: 'sbp_01234567890123456789012345678901',
    nativeSessionKeys: nativeKeys,
    nativeSessionKid: 'stg-1',
    fetchImpl: inProcessFetch,
    createSupabaseClient: mockSupabaseClient,
  });

  assert.equal(full.passed, true, `Expected full staging smoke to pass, got: ${JSON.stringify(full)}`);
  assert.equal(full.checks.release_json_and_noindex, true);
  assert.equal(full.checks.health_endpoint, true);
  assert.equal(full.checks.native_preflight_ios, true);
  assert.equal(full.checks.native_preflight_android, true);
  assert.equal(full.checks.native_preflight_evil_rejected, true);
  assert.equal(full.checks.native_text_plain_csrf_rejected, true);
  assert.equal(full.checks.native_unauth_error_cors, true);
  assert.equal(full.checks.staging_allowlist_hook_blocks_unlisted, true);
  assert.equal(full.checks.web_v3_round_trip_and_conflict, true);
  assert.equal(full.checks.web_shelf_lifecycle, true);
  assert.equal(full.checks.web_sessions_and_export, true);
  assert.equal(full.checks.native_envelope_and_i1_isolation, true);
  assert.equal(full.cleanup.verified, true);
  assert.equal(full.cleanup.syntheticUsersDeleted, 1);
});
