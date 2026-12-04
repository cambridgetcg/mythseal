import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runDeploy, STAGING_TARGETS, PRODUCTION_TARGETS, stampStagingNoIndexHeaders } from '../tools/deploy.mjs';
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

  // Real staging deploy with valid non-prod ref deploys ONLY wrangler.staging.jsonc.
  const realDir = await stagingFixture(t, { vars: { SUPABASE_URL: 'https://staging0000000000001.supabase.co' } });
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
      if (cli[0] === 'secret') return JSON.stringify([{ name: 'SUPABASE_PUBLISHABLE_KEY', type: 'secret_text' }]);
      if (cli[0] === 'deploy' && !cli.includes('--dry-run')) writes.push(cli[cli.indexOf('--config') + 1]);
      return '';
    },
  });
  assert.deepEqual(writes, ['wrangler.staging.jsonc']);
  assert.deepEqual(STAGING_TARGETS.map(x => x.name), ['mythseal-staging']);
  assert.deepEqual(PRODUCTION_TARGETS.map(x => x.name), ['mythseal', 'mythseal-www']);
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
});
